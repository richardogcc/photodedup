use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Instant, UNIX_EPOCH};

use jwalk::{Parallelism, WalkDir};
use rayon::prelude::*;

use crate::cache::{CachedFileRecord, ScanCache};
use crate::exif_thumb::{compute_visual_dhash_fast, rgb_signature_mae};
use crate::models::{
    DuplicateGroup, FolderSummary, PhotoFile, ScanDiagnostics, ScanMode, ScanProgress, ScanResult,
};
use crate::quarantine::QUARANTINE_DIR_NAME;

const PARTIAL_CHUNK_BYTES: usize = 16 * 1024;
const FULL_BUFFER_BYTES: usize = 64 * 1024;
const WALK_THREADS: usize = 8;
const NAS_IO_THREADS: usize = 8;
const CACHE_FLUSH_BATCH_SIZE: usize = 150;
const MAX_SAMPLE_ERRORS: usize = 10;
const VISUAL_MAX_HAMMING: u32 = 4;
const RGB_MAX_MAE: f32 = 11.5;

const PHOTO_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "jpe", "jfif", "png", "webp", "heic", "heif", "gif", "bmp", "tif", "tiff",
    "avif", "jp2", "mpo", "dng", "cr2", "cr3", "nef", "arw", "orf", "rw2", "raf", "srw",
];

const IGNORED_DIRS: &[&str] = &[
    QUARANTINE_DIR_NAME,
    "@eaDir",
    "#recycle",
    ".Trashes",
    ".Spotlight-V100",
    ".fseventsd",
    ".TemporaryItems",
    "$RECYCLE.BIN",
    "System Volume Information",
    ".git",
];

#[derive(Debug, Clone)]
struct FileCandidate {
    path: PathBuf,
    path_str: String,
    size: u64,
    modified_ms: u64,
    extension: String,
    width: Option<u32>,
    height: Option<u32>,
}

fn is_ignored_dir_name(name: &str) -> bool {
    IGNORED_DIRS
        .iter()
        .any(|ignored| name.eq_ignore_ascii_case(ignored))
}

fn is_supported_photo(path: &Path) -> Option<String> {
    let file_name = path.file_name()?.to_string_lossy();
    // Skip macOS AppleDouble resource forks and system metadata files on SMB/NAS volumes
    if file_name.starts_with("._")
        || file_name.eq_ignore_ascii_case(".DS_Store")
        || file_name.eq_ignore_ascii_case("Thumbs.db")
    {
        return None;
    }

    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    if PHOTO_EXTENSIONS.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

/// Normalizes a photo filename stem so `IMG_4821.HEIC`, `IMG_4821.JPG`, `IMG_4821 (1).jpg`,
/// and `IMG_4821_copy.jpg` share the same canonical key (`img_4821`).
fn normalized_stem(path: &Path) -> String {
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    let mut s = stem.trim().to_string();

    if let Some(open_idx) = s.rfind('(') {
        if s.ends_with(')') && open_idx > 0 {
            let inside = &s[open_idx + 1..s.len() - 1];
            if !inside.is_empty() && inside.chars().all(|c| c.is_ascii_digit()) {
                s = s[..open_idx].trim_end().to_string();
            }
        }
    }

    for suffix in ["_copy", "-copy", " copy", "_copia", "-copia", " copia"] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            if !stripped.is_empty() {
                s = stripped.trim_end().to_string();
                break;
            }
        }
    }

    s
}

/// Computes a fast partial BLAKE3 digest using file length + first 16 KB + last 16 KB.
/// For small files (<= 32 KB), hashes the entire file directly and sets `is_full = true`.
fn compute_partial_hash(path: &Path, size: u64) -> Result<(String, bool), String> {
    let mut file = File::open(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    let mut hasher = blake3::Hasher::new();

    if size <= (PARTIAL_CHUNK_BYTES * 2) as u64 {
        let mut buf = Vec::with_capacity(size as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("{}: {}", path.display(), e))?;
        hasher.update(&buf);
        return Ok((hasher.finalize().to_hex().to_string(), true));
    }

    hasher.update(&size.to_le_bytes());

    let mut head = vec![0u8; PARTIAL_CHUNK_BYTES];
    file.read_exact(&mut head)
        .map_err(|e| format!("{}: {}", path.display(), e))?;
    hasher.update(&head);

    file.seek(SeekFrom::End(-(PARTIAL_CHUNK_BYTES as i64)))
        .map_err(|e| format!("{}: {}", path.display(), e))?;
    let mut tail = vec![0u8; PARTIAL_CHUNK_BYTES];
    file.read_exact(&mut tail)
        .map_err(|e| format!("{}: {}", path.display(), e))?;
    hasher.update(&tail);

    Ok((hasher.finalize().to_hex().to_string(), false))
}

fn compute_full_hash(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = [0u8; FULL_BUFFER_BYTES];

    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|e| format!("{}: {}", path.display(), e))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }

    Ok(hasher.finalize().to_hex().to_string())
}

fn normalize_relative(root: &Path, path: &Path) -> (String, String, String, String) {
    let rel = path.strip_prefix(root).unwrap_or(path);
    let components: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();

    let relative_path = components.join("/");
    let file_name = components.last().cloned().unwrap_or_default();

    let (top_folder, parent_folder) = if components.len() <= 1 {
        ("(Raíz)".to_string(), "(Raíz)".to_string())
    } else {
        let top = components[0].clone();
        let parent = components[..components.len() - 1].join("/");
        (top, parent)
    };

    (relative_path, file_name, top_folder, parent_folder)
}

fn build_folder_summaries(groups: &[DuplicateGroup], use_top_folder: bool) -> Vec<FolderSummary> {
    let mut stats: HashMap<String, (usize, HashSet<usize>, u64)> = HashMap::new();

    for (group_idx, group) in groups.iter().enumerate() {
        for file in &group.files {
            let key = if use_top_folder {
                file.top_folder.clone()
            } else {
                file.parent_folder.clone()
            };
            let entry = stats.entry(key).or_insert_with(|| (0, HashSet::new(), 0));
            entry.0 += 1;
            entry.1.insert(group_idx);
            entry.2 += file.size;
        }
    }

    let mut summaries: Vec<FolderSummary> = stats
        .into_iter()
        .map(|(folder, (duplicate_files, groups_set, total_bytes))| FolderSummary {
            folder,
            duplicate_files,
            groups_involved: groups_set.len(),
            total_bytes,
        })
        .collect();

    summaries.sort_by(|a, b| {
        b.duplicate_files
            .cmp(&a.duplicate_files)
            .then_with(|| a.folder.cmp(&b.folder))
    });
    summaries
}

fn build_photo_file(root: &Path, c: &FileCandidate, read_dims_if_missing: bool) -> PhotoFile {
    let (relative_path, file_name, top_folder, parent_folder) = normalize_relative(root, &c.path);
    let (width, height) = if c.width.is_some() && c.height.is_some() {
        (c.width, c.height)
    } else if read_dims_if_missing {
        let d = imagesize::size(&c.path).ok();
        (d.map(|v| v.width as u32), d.map(|v| v.height as u32))
    } else {
        (None, None)
    };

    PhotoFile {
        id: relative_path.clone(),
        path: c.path_str.clone(),
        relative_path,
        file_name,
        parent_folder,
        top_folder,
        size: c.size,
        modified_ms: c.modified_ms,
        extension: c.extension.clone(),
        width,
        height,
    }
}

fn finalize_group(
    root: &Path,
    hash: String,
    match_kind: &str,
    similarity_pct: Option<u8>,
    candidates: Vec<FileCandidate>,
    shared_dims: bool,
) -> DuplicateGroup {
    let shared_dim = if shared_dims {
        candidates.first().and_then(|c| {
            if let (Some(w), Some(h)) = (c.width, c.height) {
                Some((w, h))
            } else {
                imagesize::size(&c.path)
                    .ok()
                    .map(|d| (d.width as u32, d.height as u32))
            }
        })
    } else {
        None
    };

    let mut top_folder_set = BTreeSet::new();
    let mut files: Vec<PhotoFile> = candidates
        .iter()
        .map(|c| {
            let mut pf = build_photo_file(root, c, !shared_dims);
            if shared_dims {
                pf.width = shared_dim.map(|(w, _)| w);
                pf.height = shared_dim.map(|(_, h)| h);
            }
            top_folder_set.insert(pf.top_folder.clone());
            pf
        })
        .collect();

    files.sort_by(|a, b| {
        b.size
            .cmp(&a.size)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });

    let max_size = files.iter().map(|f| f.size).max().unwrap_or(0);
    let total_sum: u64 = files.iter().map(|f| f.size).sum();
    let reclaimable_bytes = total_sum.saturating_sub(max_size);
    let short_hash = hash.chars().take(12).collect();

    DuplicateGroup {
        hash,
        short_hash,
        match_kind: match_kind.to_string(),
        similarity_pct,
        size: max_size,
        reclaimable_bytes,
        files,
        top_folders: top_folder_set.into_iter().collect(),
    }
}

fn dims_compatible(
    a: (Option<u32>, Option<u32>),
    b: (Option<u32>, Option<u32>),
) -> bool {
    let (Some(aw), Some(ah), Some(bw), Some(bh)) = (a.0, a.1, b.0, b.1) else {
        return true;
    };
    if aw == 0 || ah == 0 || bw == 0 || bh == 0 {
        return true;
    }
    let ra = (aw as f64) / (ah as f64);
    let rb = (bw as f64) / (bh as f64);
    // Account for raw EXIF dimensions (stored unrotated on some cameras)
    let diff_same = (ra - rb).abs() / ra.max(rb);
    let diff_swap = (ra - (1.0 / rb)).abs() / ra.max(1.0 / rb);
    diff_same <= 0.16 || diff_swap <= 0.16
}

/// Thread-safe batch writer that periodically flushes computed hashes into SQLite so progress
/// survives cancellations and makes re-scans instantaneous.
struct CacheWriter {
    db: Option<Mutex<ScanCache>>,
    pending: Mutex<Vec<CachedFileRecord>>,
}

impl CacheWriter {
    fn new(cache: Option<ScanCache>) -> Self {
        Self {
            db: cache.map(Mutex::new),
            pending: Mutex::new(Vec::with_capacity(CACHE_FLUSH_BATCH_SIZE)),
        }
    }

    fn push(&self, rec: CachedFileRecord) {
        if self.db.is_none() {
            return;
        }
        let batch_to_flush = {
            let Ok(mut pending) = self.pending.lock() else {
                return;
            };
            pending.push(rec);
            if pending.len() >= CACHE_FLUSH_BATCH_SIZE {
                Some(std::mem::take(&mut *pending))
            } else {
                None
            }
        };
        if let Some(batch) = batch_to_flush {
            self.write_batch(&batch);
        }
    }

    fn flush(&self) {
        if self.db.is_none() {
            return;
        }
        let batch = {
            let Ok(mut pending) = self.pending.lock() else {
                return;
            };
            std::mem::take(&mut *pending)
        };
        if !batch.is_empty() {
            self.write_batch(&batch);
        }
    }

    fn write_batch(&self, batch: &[CachedFileRecord]) {
        if let Some(db_mutex) = &self.db {
            if let Ok(mut db) = db_mutex.lock() {
                let _ = db.upsert_batch(batch);
            }
        }
    }
}

pub fn scan_directory<F>(
    root: &Path,
    mode: ScanMode,
    cache_db_path: Option<&Path>,
    cancel: Arc<AtomicBool>,
    on_progress: F,
) -> Result<ScanResult, String>
where
    F: Fn(ScanProgress) + Send + Sync,
{
    if !root.exists() || !root.is_dir() {
        return Err(format!(
            "La carpeta seleccionada no existe o no es accesible: {}",
            root.display()
        ));
    }

    let start = Instant::now();
    let mut all_files: Vec<FileCandidate> = Vec::new();
    let mut diagnostics = ScanDiagnostics::default();

    // Load persistent SQLite cache into memory once (fast single query)
    let cache = cache_db_path.and_then(|p| ScanCache::open(p).ok());
    let cached_map: HashMap<String, CachedFileRecord> = cache
        .as_ref()
        .map(|c| c.load_for_root(root))
        .unwrap_or_default();
    let cache_writer = CacheWriter::new(cache);

    // Stage 1: Parallel recursive walk with jwalk (hides SMB readdir/stat latency!)
    let walker = WalkDir::new(root)
        .follow_links(false)
        .skip_hidden(false)
        .parallelism(Parallelism::RayonNewPool(WALK_THREADS))
        .process_read_dir(|_depth, _path, _read_dir_state, children| {
            children.retain(|entry_res| match entry_res {
                Ok(entry) => {
                    if entry.file_type.is_dir() {
                        let name = entry.file_name.to_string_lossy();
                        !is_ignored_dir_name(&name)
                    } else {
                        true
                    }
                }
                Err(_) => true,
            });
        });

    for entry_res in walker {
        if cancel.load(Ordering::Relaxed) {
            return Ok(empty_cancelled_result(
                root,
                mode,
                all_files.len(),
                diagnostics,
                start.elapsed().as_millis() as u64,
            ));
        }

        let entry = match entry_res {
            Ok(e) => e,
            Err(err) => {
                diagnostics.walk_errors += 1;
                if diagnostics.sample_errors.len() < MAX_SAMPLE_ERRORS {
                    diagnostics.sample_errors.push(err.to_string());
                }
                continue;
            }
        };

        if entry.depth == 0 {
            continue;
        }

        if entry.file_type.is_symlink() {
            diagnostics.skipped_symlinks += 1;
            continue;
        }

        if !entry.file_type.is_file() {
            continue;
        }

        let path = entry.path();
        let Some(extension) = is_supported_photo(&path) else {
            continue;
        };

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(err) => {
                diagnostics.read_errors += 1;
                if diagnostics.sample_errors.len() < MAX_SAMPLE_ERRORS {
                    diagnostics
                        .sample_errors
                        .push(format!("{}: {}", path.display(), err));
                }
                continue;
            }
        };

        let size = meta.len();
        if size == 0 {
            continue;
        }

        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let path_str = path.to_string_lossy().to_string();
        let (cached_w, cached_h) = cached_map
            .get(&path_str)
            .filter(|rec| rec.size == size && rec.modified_ms == modified_ms)
            .map(|rec| (rec.width, rec.height))
            .unwrap_or((None, None));

        all_files.push(FileCandidate {
            path,
            path_str: path_str.clone(),
            size,
            modified_ms,
            extension,
            width: cached_w,
            height: cached_h,
        });

        let count = all_files.len();
        if count % 100 == 0 {
            on_progress(ScanProgress {
                phase: "walking".to_string(),
                files_found: count,
                processed: count,
                total: 0,
                current_path: path_str,
            });
        }
    }

    let total_photos_scanned = all_files.len();

    // Always compute lightweight filename-stem diagnostic hints (zero I/O!)
    let mut name_buckets: HashMap<String, Vec<usize>> = HashMap::new();
    for (idx, c) in all_files.iter().enumerate() {
        let stem = normalized_stem(&c.path);
        if !stem.is_empty() {
            name_buckets.entry(stem).or_default().push(idx);
        }
    }
    for indices in name_buckets.values() {
        if indices.len() >= 2 {
            diagnostics.same_name_groups_hint += 1;
            diagnostics.same_name_files_hint += indices.len();
        }
    }

    // -------------------------------------------------------------------------
    // MODE: FILENAME (Instant — catches HEIC vs JPG, EXIF changes, re-saves)
    // -------------------------------------------------------------------------
    if mode == ScanMode::Filename {
        on_progress(ScanProgress {
            phase: "finalizing".to_string(),
            files_found: total_photos_scanned,
            processed: diagnostics.same_name_groups_hint,
            total: diagnostics.same_name_groups_hint,
            current_path: String::new(),
        });

        let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
        for (stem, indices) in name_buckets {
            if indices.len() < 2 {
                continue;
            }
            let candidates: Vec<FileCandidate> =
                indices.into_iter().map(|i| all_files[i].clone()).collect();
            let key_hash = blake3::hash(format!("name:{}", stem).as_bytes())
                .to_hex()
                .to_string();
            duplicate_groups.push(finalize_group(
                root,
                key_hash,
                "filename",
                None,
                candidates,
                false,
            ));
        }

        return Ok(build_final_result(
            root,
            mode,
            total_photos_scanned,
            0,
            0,
            0,
            duplicate_groups,
            diagnostics,
            start.elapsed().as_millis() as u64,
        ));
    }

    // Bounded thread pool keeps SMB/NAS I/O fast while hiding network latency
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(NAS_IO_THREADS)
        .build()
        .map_err(|e| format!("Error creando pool de hilos: {}", e))?;

    // -------------------------------------------------------------------------
    // MODE: VISUAL (96 KB EXIF thumb dHash + SQLite cache + 8-band LSH)
    // -------------------------------------------------------------------------
    if mode == ScanMode::Visual {
        let total = all_files.len();
        on_progress(ScanProgress {
            phase: "visual_hash".to_string(),
            files_found: total_photos_scanned,
            processed: 0,
            total,
            current_path: String::new(),
        });

        let done_counter = AtomicUsize::new(0);
        let cache_hits = AtomicUsize::new(0);
        let exif_hits = AtomicUsize::new(0);
        let undecodable = AtomicUsize::new(0);
        let read_err_count = AtomicUsize::new(0);
        let sample_errs = Mutex::new(Vec::<String>::new());

        let visual_hashes: Vec<(usize, Option<u64>, Option<u32>, Option<u32>, Option<Vec<u8>>)> =
            pool.install(|| {
                all_files
                    .par_iter()
                    .enumerate()
                    .filter_map(|(idx, candidate)| {
                        if cancel.load(Ordering::Relaxed) {
                            return None;
                        }

                        // 1. Check SQLite cache first (zero network I/O!)
                        if let Some(rec) = cached_map.get(&candidate.path_str) {
                            if rec.size == candidate.size
                                && rec.modified_ms == candidate.modified_ms
                            {
                                if let Some(cached_dhash) = rec.dhash {
                                    cache_hits.fetch_add(1, Ordering::Relaxed);
                                    let done = done_counter.fetch_add(1, Ordering::Relaxed) + 1;
                                    if done % 50 == 0 || done == total {
                                        on_progress(ScanProgress {
                                            phase: "visual_hash".to_string(),
                                            files_found: total_photos_scanned,
                                            processed: done,
                                            total,
                                            current_path: candidate.path_str.clone(),
                                        });
                                    }
                                    return Some((
                                        idx,
                                        Some(cached_dhash),
                                        rec.width,
                                        rec.height,
                                        rec.rgb_sig.clone(),
                                    ));
                                }
                            }
                        }

                        // 2. Compute via 96 KB EXIF thumbnail fast-path (fallback full image)
                        let res = compute_visual_dhash_fast(&candidate.path);
                        let done = done_counter.fetch_add(1, Ordering::Relaxed) + 1;
                        if done % 20 == 0 || done == total {
                            on_progress(ScanProgress {
                                phase: "visual_hash".to_string(),
                                files_found: total_photos_scanned,
                                processed: done,
                                total,
                                current_path: candidate.path_str.clone(),
                            });
                        }

                        match res {
                            Ok(Some(outcome)) => {
                                if outcome.used_exif_thumb {
                                    exif_hits.fetch_add(1, Ordering::Relaxed);
                                }
                                cache_writer.push(CachedFileRecord {
                                    path: candidate.path_str.clone(),
                                    size: candidate.size,
                                    modified_ms: candidate.modified_ms,
                                    partial_hash: None,
                                    full_hash: None,
                                    dhash: Some(outcome.dhash),
                                    width: outcome.width,
                                    height: outcome.height,
                                    rgb_sig: Some(outcome.rgb_sig.clone()),
                                });
                                Some((
                                    idx,
                                    Some(outcome.dhash),
                                    outcome.width,
                                    outcome.height,
                                    Some(outcome.rgb_sig),
                                ))
                            }
                            Ok(None) => {
                                undecodable.fetch_add(1, Ordering::Relaxed);
                                Some((idx, None, None, None, None))
                            }
                            Err(e) => {
                                read_err_count.fetch_add(1, Ordering::Relaxed);
                                if let Ok(mut guard) = sample_errs.lock() {
                                    if guard.len() < MAX_SAMPLE_ERRORS {
                                        guard.push(e);
                                    }
                                }
                                None
                            }
                        }
                    })
                    .collect()
            });

        // Always flush cache even if cancelled so partial progress is saved!
        cache_writer.flush();

        if cancel.load(Ordering::Relaxed) {
            return Ok(empty_cancelled_result(
                root,
                mode,
                total_photos_scanned,
                diagnostics,
                start.elapsed().as_millis() as u64,
            ));
        }

        diagnostics.cache_hits = cache_hits.load(Ordering::Relaxed);
        diagnostics.exif_thumb_hits = exif_hits.load(Ordering::Relaxed);
        diagnostics.undecodable_visual = undecodable.load(Ordering::Relaxed);
        diagnostics.read_errors += read_err_count.load(Ordering::Relaxed);
        if let Ok(errs) = sample_errs.into_inner() {
            for e in errs {
                if diagnostics.sample_errors.len() < MAX_SAMPLE_ERRORS {
                    diagnostics.sample_errors.push(e);
                }
            }
        }

        // Attach discovered dimensions so finalize_group skips re-opening files over SMB
        for (idx, _h, w, h, _rgb) in &visual_hashes {
            if w.is_some() && h.is_some() {
                all_files[*idx].width = *w;
                all_files[*idx].height = *h;
            }
        }

        // Filter out degenerate low-entropy hashes (e.g. nearly solid dark/white frames)
        let mut decoded: Vec<(usize, u64, Option<Vec<u8>>)> = visual_hashes
            .into_iter()
            .filter_map(|(i, h, _, _, rgb)| {
                let hash = h?;
                let ones = hash.count_ones();
                if !(4..=60).contains(&ones) {
                    return None;
                }
                Some((i, hash, rgb))
            })
            .collect();

        // 8-band 8-bit LSH index guarantees finding every pair with Hamming distance <= 4
        let mut bands: [HashMap<u8, Vec<usize>>; 8] = Default::default();
        for (pos, &(_file_idx, hash, _)) in decoded.iter().enumerate() {
            for b in 0..8 {
                let key = ((hash >> (b * 8)) & 0xFF) as u8;
                bands[b].entry(key).or_default().push(pos);
            }
        }

        // Pre-pass: gather candidate neighbors from dHash + aspect ratio
        let mut candidate_neighbors: Vec<Vec<(usize, u32)>> = vec![Vec::new(); decoded.len()];
        let mut need_rgb_positions: HashSet<usize> = HashSet::new();

        for pos in 0..decoded.len() {
            let (seed_file_idx, seed_hash, _) = decoded[pos];
            let seed_dims = (
                all_files[seed_file_idx].width,
                all_files[seed_file_idx].height,
            );
            let mut checked = HashSet::new();

            for b in 0..8 {
                let key = ((seed_hash >> (b * 8)) & 0xFF) as u8;
                if let Some(bucket) = bands[b].get(&key) {
                    if bucket.len() > 250 {
                        continue;
                    }
                    for &other_pos in bucket {
                        if other_pos <= pos || !checked.insert(other_pos) {
                            continue;
                        }
                        let (other_file_idx, other_hash, _) = decoded[other_pos];
                        let dist = (seed_hash ^ other_hash).count_ones();
                        if dist > VISUAL_MAX_HAMMING {
                            continue;
                        }
                        let other_dims = (
                            all_files[other_file_idx].width,
                            all_files[other_file_idx].height,
                        );
                        if !dims_compatible(seed_dims, other_dims) {
                            continue;
                        }
                        candidate_neighbors[pos].push((other_pos, dist));
                        if decoded[pos].2.is_none() {
                            need_rgb_positions.insert(pos);
                        }
                        if decoded[other_pos].2.is_none() {
                            need_rgb_positions.insert(other_pos);
                        }
                    }
                }
            }
        }

        // Stage B: Compute 16×16 RGB signatures ONLY for candidate photos missing rgb_sig in cache
        if !need_rgb_positions.is_empty() {
            let to_verify: Vec<usize> = need_rgb_positions.into_iter().collect();
            let verify_total = to_verify.len();
            let verify_done = AtomicUsize::new(0);
            on_progress(ScanProgress {
                phase: "visual_verify".to_string(),
                files_found: total_photos_scanned,
                processed: 0,
                total: verify_total,
                current_path: String::new(),
            });

            let computed_rgbs: Vec<(usize, Vec<u8>)> = pool.install(|| {
                to_verify
                    .into_par_iter()
                    .filter_map(|pos| {
                        if cancel.load(Ordering::Relaxed) {
                            return None;
                        }
                        let file_idx = decoded[pos].0;
                        let candidate = &all_files[file_idx];
                        let done = verify_done.fetch_add(1, Ordering::Relaxed) + 1;
                        if done % 20 == 0 || done == verify_total {
                            on_progress(ScanProgress {
                                phase: "visual_verify".to_string(),
                                files_found: total_photos_scanned,
                                processed: done,
                                total: verify_total,
                                current_path: candidate.path_str.clone(),
                            });
                        }
                        match compute_visual_dhash_fast(&candidate.path) {
                            Ok(Some(outcome)) => {
                                cache_writer.push(CachedFileRecord {
                                    path: candidate.path_str.clone(),
                                    size: candidate.size,
                                    modified_ms: candidate.modified_ms,
                                    partial_hash: None,
                                    full_hash: None,
                                    dhash: Some(outcome.dhash),
                                    width: outcome.width,
                                    height: outcome.height,
                                    rgb_sig: Some(outcome.rgb_sig.clone()),
                                });
                                Some((pos, outcome.rgb_sig))
                            }
                            _ => None,
                        }
                    })
                    .collect()
            });

            cache_writer.flush();

            if cancel.load(Ordering::Relaxed) {
                return Ok(empty_cancelled_result(
                    root,
                    mode,
                    total_photos_scanned,
                    diagnostics,
                    start.elapsed().as_millis() as u64,
                ));
            }

            for (pos, sig) in computed_rgbs {
                decoded[pos].2 = Some(sig);
            }
        }

        // Strict non-chaining seed clustering verified by BOTH dHash AND 16×16 RGB color MAE!
        let mut assigned = vec![false; decoded.len()];
        let mut clusters: Vec<(u64, u8, Vec<usize>)> = Vec::new();

        for pos in 0..decoded.len() {
            if assigned[pos] || candidate_neighbors[pos].is_empty() {
                continue;
            }
            let Some(seed_rgb) = decoded[pos].2.as_deref() else {
                continue;
            };
            let seed_hash = decoded[pos].1;

            let mut members = vec![pos];
            let mut max_dist_in_group: u32 = 0;
            let mut max_mae_in_group: f32 = 0.0;

            for &(other_pos, dist) in &candidate_neighbors[pos] {
                if assigned[other_pos] {
                    continue;
                }
                let Some(other_rgb) = decoded[other_pos].2.as_deref() else {
                    continue;
                };
                let mae = rgb_signature_mae(seed_rgb, other_rgb);
                if mae > RGB_MAX_MAE {
                    continue;
                }
                members.push(other_pos);
                if dist > max_dist_in_group {
                    max_dist_in_group = dist;
                }
                if mae > max_mae_in_group {
                    max_mae_in_group = mae;
                }
            }

            if members.len() >= 2 {
                for &m in &members {
                    assigned[m] = true;
                }
                let similarity = if max_mae_in_group <= 2.5 && max_dist_in_group == 0 {
                    100u8
                } else {
                    (100.0 - max_mae_in_group * 0.72)
                        .round()
                        .clamp(85.0, 99.0) as u8
                };
                clusters.push((seed_hash, similarity, members));
            }
        }

        on_progress(ScanProgress {
            phase: "finalizing".to_string(),
            files_found: total_photos_scanned,
            processed: clusters.len(),
            total: clusters.len(),
            current_path: String::new(),
        });

        let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
        for (seed_hash, similarity, members) in clusters {
            let key_hash = blake3::hash(format!("vis:{:016x}:{}", seed_hash, members[0]).as_bytes())
                .to_hex()
                .to_string();
            let candidates: Vec<FileCandidate> = members
                .into_iter()
                .map(|p| all_files[decoded[p].0].clone())
                .collect();

            duplicate_groups.push(finalize_group(
                root,
                key_hash,
                "visual",
                Some(similarity),
                candidates,
                false,
            ));
        }

        return Ok(build_final_result(
            root,
            mode,
            total_photos_scanned,
            0,
            0,
            decoded.len(),
            duplicate_groups,
            diagnostics,
            start.elapsed().as_millis() as u64,
        ));
    }

    // -------------------------------------------------------------------------
    // MODE: EXACT (Size -> Partial 32 KB -> Full BLAKE3 with SQLite cache)
    // -------------------------------------------------------------------------
    let mut size_buckets: HashMap<u64, Vec<FileCandidate>> = HashMap::new();
    for c in all_files {
        size_buckets.entry(c.size).or_default().push(c);
    }

    let mut skipped_unique_size = 0usize;
    let mut size_candidates: Vec<FileCandidate> = Vec::new();
    for (_size, bucket) in size_buckets {
        if bucket.len() < 2 {
            skipped_unique_size += bucket.len();
        } else {
            size_candidates.extend(bucket);
        }
    }
    diagnostics.same_size_candidates = size_candidates.len();

    on_progress(ScanProgress {
        phase: "partial_hash".to_string(),
        files_found: total_photos_scanned,
        processed: 0,
        total: size_candidates.len(),
        current_path: String::new(),
    });

    let partial_total = size_candidates.len();
    let partial_done = AtomicUsize::new(0);
    let cache_hits = AtomicUsize::new(0);
    let read_errs = AtomicUsize::new(0);
    let sample_errs = Mutex::new(Vec::<String>::new());

    let partial_results: Vec<(FileCandidate, String, bool)> = pool.install(|| {
        size_candidates
            .into_par_iter()
            .filter_map(|candidate| {
                if cancel.load(Ordering::Relaxed) {
                    return None;
                }

                // Check SQLite cache for partial_hash or full_hash
                if let Some(rec) = cached_map.get(&candidate.path_str) {
                    if rec.size == candidate.size && rec.modified_ms == candidate.modified_ms {
                        if let Some(full) = &rec.full_hash {
                            cache_hits.fetch_add(1, Ordering::Relaxed);
                            let done = partial_done.fetch_add(1, Ordering::Relaxed) + 1;
                            if done % 25 == 0 || done == partial_total {
                                on_progress(ScanProgress {
                                    phase: "partial_hash".to_string(),
                                    files_found: total_photos_scanned,
                                    processed: done,
                                    total: partial_total,
                                    current_path: candidate.path_str.clone(),
                                });
                            }
                            return Some((candidate, full.clone(), true));
                        }
                        if let Some(partial) = &rec.partial_hash {
                            cache_hits.fetch_add(1, Ordering::Relaxed);
                            let done = partial_done.fetch_add(1, Ordering::Relaxed) + 1;
                            if done % 25 == 0 || done == partial_total {
                                on_progress(ScanProgress {
                                    phase: "partial_hash".to_string(),
                                    files_found: total_photos_scanned,
                                    processed: done,
                                    total: partial_total,
                                    current_path: candidate.path_str.clone(),
                                });
                            }
                            let is_full = candidate.size <= (PARTIAL_CHUNK_BYTES * 2) as u64;
                            return Some((candidate, partial.clone(), is_full));
                        }
                    }
                }

                let hash_res = compute_partial_hash(&candidate.path, candidate.size);
                let done = partial_done.fetch_add(1, Ordering::Relaxed) + 1;
                if done % 25 == 0 || done == partial_total {
                    on_progress(ScanProgress {
                        phase: "partial_hash".to_string(),
                        files_found: total_photos_scanned,
                        processed: done,
                        total: partial_total,
                        current_path: candidate.path_str.clone(),
                    });
                }
                match hash_res {
                    Ok((h, is_full)) => {
                        cache_writer.push(CachedFileRecord {
                            path: candidate.path_str.clone(),
                            size: candidate.size,
                            modified_ms: candidate.modified_ms,
                            partial_hash: Some(h.clone()),
                            full_hash: if is_full { Some(h.clone()) } else { None },
                            dhash: None,
                            width: None,
                            height: None,
                            rgb_sig: None,
                        });
                        Some((candidate, h, is_full))
                    }
                    Err(e) => {
                        read_errs.fetch_add(1, Ordering::Relaxed);
                        if let Ok(mut guard) = sample_errs.lock() {
                            if guard.len() < MAX_SAMPLE_ERRORS {
                                guard.push(e);
                            }
                        }
                        None
                    }
                }
            })
            .collect()
    });

    cache_writer.flush();

    if cancel.load(Ordering::Relaxed) {
        return Ok(empty_cancelled_result(
            root,
            mode,
            total_photos_scanned,
            diagnostics,
            start.elapsed().as_millis() as u64,
        ));
    }

    let partial_hashed = partial_results.len();
    let mut partial_buckets: HashMap<(u64, String), Vec<(FileCandidate, bool)>> = HashMap::new();
    for (candidate, partial_hash, is_full) in partial_results {
        partial_buckets
            .entry((candidate.size, partial_hash))
            .or_default()
            .push((candidate, is_full));
    }

    let mut full_hash_buckets: HashMap<String, Vec<FileCandidate>> = HashMap::new();
    let mut to_full_hash: Vec<FileCandidate> = Vec::new();

    for ((_size, hash_key), bucket) in partial_buckets {
        if bucket.len() < 2 {
            continue;
        }
        let all_already_full = bucket.iter().all(|(_, is_full)| *is_full);
        if all_already_full {
            full_hash_buckets.insert(hash_key, bucket.into_iter().map(|(c, _)| c).collect());
        } else {
            to_full_hash.extend(bucket.into_iter().map(|(c, _)| c));
        }
    }

    // Stage 3: Full BLAKE3 streaming verification
    let full_total = to_full_hash.len();
    on_progress(ScanProgress {
        phase: "full_hash".to_string(),
        files_found: total_photos_scanned,
        processed: 0,
        total: full_total,
        current_path: String::new(),
    });

    let full_done = AtomicUsize::new(0);
    let full_results: Vec<(FileCandidate, String)> = pool.install(|| {
        to_full_hash
            .into_par_iter()
            .filter_map(|candidate| {
                if cancel.load(Ordering::Relaxed) {
                    return None;
                }

                if let Some(rec) = cached_map.get(&candidate.path_str) {
                    if rec.size == candidate.size && rec.modified_ms == candidate.modified_ms {
                        if let Some(full) = &rec.full_hash {
                            cache_hits.fetch_add(1, Ordering::Relaxed);
                            let done = full_done.fetch_add(1, Ordering::Relaxed) + 1;
                            if done % 10 == 0 || done == full_total {
                                on_progress(ScanProgress {
                                    phase: "full_hash".to_string(),
                                    files_found: total_photos_scanned,
                                    processed: done,
                                    total: full_total,
                                    current_path: candidate.path_str.clone(),
                                });
                            }
                            return Some((candidate, full.clone()));
                        }
                    }
                }

                let hash_res = compute_full_hash(&candidate.path);
                let done = full_done.fetch_add(1, Ordering::Relaxed) + 1;
                if done % 10 == 0 || done == full_total {
                    on_progress(ScanProgress {
                        phase: "full_hash".to_string(),
                        files_found: total_photos_scanned,
                        processed: done,
                        total: full_total,
                        current_path: candidate.path_str.clone(),
                    });
                }
                match hash_res {
                    Ok(h) => {
                        cache_writer.push(CachedFileRecord {
                            path: candidate.path_str.clone(),
                            size: candidate.size,
                            modified_ms: candidate.modified_ms,
                            partial_hash: None,
                            full_hash: Some(h.clone()),
                            dhash: None,
                            width: None,
                            height: None,
                            rgb_sig: None,
                        });
                        Some((candidate, h))
                    }
                    Err(e) => {
                        read_errs.fetch_add(1, Ordering::Relaxed);
                        if let Ok(mut guard) = sample_errs.lock() {
                            if guard.len() < MAX_SAMPLE_ERRORS {
                                guard.push(e);
                            }
                        }
                        None
                    }
                }
            })
            .collect()
    });

    cache_writer.flush();

    if cancel.load(Ordering::Relaxed) {
        return Ok(empty_cancelled_result(
            root,
            mode,
            total_photos_scanned,
            diagnostics,
            start.elapsed().as_millis() as u64,
        ));
    }

    diagnostics.cache_hits = cache_hits.load(Ordering::Relaxed);
    diagnostics.read_errors += read_errs.load(Ordering::Relaxed);
    if let Ok(errs) = sample_errs.into_inner() {
        for e in errs {
            if diagnostics.sample_errors.len() < MAX_SAMPLE_ERRORS {
                diagnostics.sample_errors.push(e);
            }
        }
    }

    let full_hashed = full_results.len();
    for (candidate, full_hash) in full_results {
        full_hash_buckets
            .entry(full_hash)
            .or_default()
            .push(candidate);
    }

    on_progress(ScanProgress {
        phase: "finalizing".to_string(),
        files_found: total_photos_scanned,
        processed: full_hash_buckets.len(),
        total: full_hash_buckets.len(),
        current_path: String::new(),
    });

    let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
    for (hash, candidates) in full_hash_buckets {
        if candidates.len() < 2 {
            continue;
        }
        duplicate_groups.push(finalize_group(
            root,
            hash,
            "exact",
            Some(100),
            candidates,
            true,
        ));
    }

    Ok(build_final_result(
        root,
        mode,
        total_photos_scanned,
        skipped_unique_size,
        partial_hashed,
        full_hashed,
        duplicate_groups,
        diagnostics,
        start.elapsed().as_millis() as u64,
    ))
}

#[allow(clippy::too_many_arguments)]
fn build_final_result(
    root: &Path,
    scan_mode: ScanMode,
    total_photos_scanned: usize,
    skipped_unique_size: usize,
    partial_hashed: usize,
    full_hashed: usize,
    mut duplicate_groups: Vec<DuplicateGroup>,
    diagnostics: ScanDiagnostics,
    duration_ms: u64,
) -> ScanResult {
    duplicate_groups.sort_by(|a, b| {
        b.reclaimable_bytes
            .cmp(&a.reclaimable_bytes)
            .then_with(|| b.files.len().cmp(&a.files.len()))
            .then_with(|| a.short_hash.cmp(&b.short_hash))
    });

    let total_duplicate_files: usize = duplicate_groups.iter().map(|g| g.files.len()).sum();
    let total_reclaimable_bytes: u64 = duplicate_groups.iter().map(|g| g.reclaimable_bytes).sum();
    let top_folders = build_folder_summaries(&duplicate_groups, true);
    let parent_folders = build_folder_summaries(&duplicate_groups, false);

    ScanResult {
        root_dir: root.to_string_lossy().to_string(),
        scan_mode,
        total_photos_scanned,
        skipped_unique_size,
        partial_hashed,
        full_hashed,
        duplicate_groups,
        total_duplicate_files,
        total_reclaimable_bytes,
        top_folders,
        parent_folders,
        diagnostics,
        duration_ms,
        cancelled: false,
    }
}

fn empty_cancelled_result(
    root: &Path,
    scan_mode: ScanMode,
    total_photos_scanned: usize,
    diagnostics: ScanDiagnostics,
    duration_ms: u64,
) -> ScanResult {
    ScanResult {
        root_dir: root.to_string_lossy().to_string(),
        scan_mode,
        total_photos_scanned,
        skipped_unique_size: 0,
        partial_hashed: 0,
        full_hashed: 0,
        duplicate_groups: Vec::new(),
        total_duplicate_files: 0,
        total_reclaimable_bytes: 0,
        top_folders: Vec::new(),
        parent_folders: Vec::new(),
        diagnostics,
        duration_ms,
        cancelled: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::imageops::FilterType;
    use std::fs;
    use tempfile::TempDir;

    fn write_bytes(path: &Path, data: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, data).unwrap();
    }

    #[test]
    fn detects_exact_duplicates_across_devices_and_skips_nas_junk() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();

        let mut photo_a = vec![0xABu8; 40_000];
        photo_a[20_000] = 0x11;

        let mut fake_dup = photo_a.clone();
        fake_dup[20_000] = 0x99;

        let unique_photo = vec![0xCDu8; 12_345];
        let small_photo = vec![0xEFu8; 1_024];

        write_bytes(&root.join("PC_Fotos/2024/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("Movil_A/DCIM/IMG_001_copia.JPG"), &photo_a);
        write_bytes(&root.join("Movil_B/Backup/foto.jpg"), &fake_dup);
        write_bytes(&root.join("PC_Fotos/unica.png"), &unique_photo);
        write_bytes(&root.join("Movil_A/mini.webp"), &small_photo);
        write_bytes(&root.join("Movil_B/mini_copy.webp"), &small_photo);

        write_bytes(&root.join("PC_Fotos/2024/._IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("@eaDir/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("#recycle/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("_photodedup_quarantine/batch1/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("PC_Fotos/documento.pdf"), &photo_a);

        let cancel = Arc::new(AtomicBool::new(false));
        let res = scan_directory(root, ScanMode::Exact, None, cancel, |_| {}).unwrap();

        assert!(!res.cancelled);
        assert_eq!(res.total_photos_scanned, 6);
        assert_eq!(res.skipped_unique_size, 1);
        assert_eq!(res.duplicate_groups.len(), 2);
        assert_eq!(res.diagnostics.same_name_groups_hint, 2);

        let g0 = &res.duplicate_groups[0];
        assert_eq!(g0.size, 40_000);
        assert_eq!(g0.files.len(), 2);
        assert_eq!(g0.reclaimable_bytes, 40_000);
        assert_eq!(
            g0.top_folders,
            vec!["Movil_A".to_string(), "PC_Fotos".to_string()]
        );
    }

    #[test]
    fn detects_filename_duplicates_across_formats_and_exif_diffs() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();

        write_bytes(&root.join("iPhone/IMG_4821.HEIC"), &vec![1u8; 5_000]);
        write_bytes(&root.join("PC/IMG_4821.jpg"), &vec![2u8; 7_500]);
        write_bytes(&root.join("Backup/IMG_4821 (1).jpg"), &vec![3u8; 7_200]);

        let cancel = Arc::new(AtomicBool::new(false));
        let exact =
            scan_directory(root, ScanMode::Exact, None, Arc::clone(&cancel), |_| {}).unwrap();
        assert_eq!(exact.duplicate_groups.len(), 0);
        assert_eq!(exact.diagnostics.same_name_groups_hint, 1);
        assert_eq!(exact.diagnostics.same_name_files_hint, 3);

        let by_name = scan_directory(root, ScanMode::Filename, None, cancel, |_| {}).unwrap();
        assert_eq!(by_name.duplicate_groups.len(), 1);
        assert_eq!(by_name.duplicate_groups[0].files.len(), 3);
    }

    #[test]
    fn visual_scan_uses_sqlite_cache_on_second_run() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("photos");
        let db = dir.path().join("cache.db");

        let mut img = image::RgbImage::new(120, 90);
        for y in 0..90 {
            for x in 0..120 {
                let r = ((x * 2) % 256) as u8;
                let g = ((y * 3) % 256) as u8;
                let b = (((x + y) * 2) % 256) as u8;
                img.put_pixel(x, y, image::Rgb([r, g, b]));
            }
        }
        let dyn_img = image::DynamicImage::ImageRgb8(img);

        let p1 = root.join("PC/original.png");
        let p2 = root.join("WhatsApp/IMG-WA001.jpg");
        fs::create_dir_all(p1.parent().unwrap()).unwrap();
        fs::create_dir_all(p2.parent().unwrap()).unwrap();
        dyn_img.save(&p1).unwrap();
        dyn_img.resize(60, 45, FilterType::Triangle).save(&p2).unwrap();

        let cancel = Arc::new(AtomicBool::new(false));
        let run1 =
            scan_directory(&root, ScanMode::Visual, Some(&db), Arc::clone(&cancel), |_| {}).unwrap();
        assert_eq!(run1.duplicate_groups.len(), 1);
        assert_eq!(run1.diagnostics.cache_hits, 0);

        let run2 = scan_directory(&root, ScanMode::Visual, Some(&db), cancel, |_| {}).unwrap();
        assert_eq!(run2.duplicate_groups.len(), 1);
        assert_eq!(run2.diagnostics.cache_hits, 2);
    }
}
