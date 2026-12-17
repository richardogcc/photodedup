use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};

use rayon::prelude::*;
use walkdir::{DirEntry, WalkDir};

use crate::models::{DuplicateGroup, FolderSummary, PhotoFile, ScanProgress, ScanResult};
use crate::quarantine::QUARANTINE_DIR_NAME;

const PARTIAL_CHUNK_BYTES: usize = 16 * 1024;
const FULL_BUFFER_BYTES: usize = 64 * 1024;
const NAS_IO_THREADS: usize = 4;

const PHOTO_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "bmp", "tif", "tiff", "avif", "dng",
    "cr2", "cr3", "nef", "arw", "orf", "rw2", "raf", "srw",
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
    size: u64,
    modified_ms: u64,
    extension: String,
}

fn is_ignored_dir(entry: &DirEntry) -> bool {
    if !entry.file_type().is_dir() {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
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

fn build_folder_summaries(
    groups: &[DuplicateGroup],
    use_top_folder: bool,
) -> Vec<FolderSummary> {
    let mut stats: HashMap<String, (usize, HashSet<usize>, u64)> = HashMap::new();

    for (group_idx, group) in groups.iter().enumerate() {
        for file in &group.files {
            let key = if use_top_folder {
                file.top_folder.clone()
            } else {
                file.parent_folder.clone()
            };
            let entry = stats
                .entry(key)
                .or_insert_with(|| (0, HashSet::new(), 0));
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

pub fn scan_directory<F>(
    root: &Path,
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
    let mut size_buckets: HashMap<u64, Vec<FileCandidate>> = HashMap::new();
    let mut total_photos_scanned: usize = 0;

    // Stage 1: Recursive walk & exact byte-size bucketing
    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !is_ignored_dir(e));

    for entry in walker.flatten() {
        if cancel.load(Ordering::Relaxed) {
            return Ok(empty_cancelled_result(
                root,
                total_photos_scanned,
                start.elapsed().as_millis() as u64,
            ));
        }

        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();
        let Some(extension) = is_supported_photo(path) else {
            continue;
        };

        let Ok(meta) = entry.metadata() else {
            continue;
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

        total_photos_scanned += 1;
        size_buckets.entry(size).or_default().push(FileCandidate {
            path: path.to_path_buf(),
            size,
            modified_ms,
            extension,
        });

        if total_photos_scanned % 100 == 0 {
            on_progress(ScanProgress {
                phase: "walking".to_string(),
                files_found: total_photos_scanned,
                processed: total_photos_scanned,
                total: 0,
                current_path: path.to_string_lossy().to_string(),
            });
        }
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

    on_progress(ScanProgress {
        phase: "partial_hash".to_string(),
        files_found: total_photos_scanned,
        processed: 0,
        total: size_candidates.len(),
        current_path: String::new(),
    });

    // Bounded thread pool keeps SMB/NAS I/O fast without saturating the network link
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(NAS_IO_THREADS)
        .build()
        .map_err(|e| format!("Error creando pool de hilos: {}", e))?;

    // Stage 2: Partial hash (head + tail 16 KB)
    let partial_total = size_candidates.len();
    let partial_done = AtomicUsize::new(0);
    let partial_results: Vec<(FileCandidate, String, bool)> = pool.install(|| {
        size_candidates
            .into_par_iter()
            .filter_map(|candidate| {
                if cancel.load(Ordering::Relaxed) {
                    return None;
                }
                let hash_res = compute_partial_hash(&candidate.path, candidate.size).ok();
                let done = partial_done.fetch_add(1, Ordering::Relaxed) + 1;
                if done % 25 == 0 || done == partial_total {
                    on_progress(ScanProgress {
                        phase: "partial_hash".to_string(),
                        files_found: total_photos_scanned,
                        processed: done,
                        total: partial_total,
                        current_path: candidate.path.to_string_lossy().to_string(),
                    });
                }
                hash_res.map(|(h, is_full)| (candidate, h, is_full))
            })
            .collect()
    });

    if cancel.load(Ordering::Relaxed) {
        return Ok(empty_cancelled_result(
            root,
            total_photos_scanned,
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
            full_hash_buckets.insert(
                hash_key,
                bucket.into_iter().map(|(c, _)| c).collect(),
            );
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
                let hash_res = compute_full_hash(&candidate.path).ok();
                let done = full_done.fetch_add(1, Ordering::Relaxed) + 1;
                if done % 10 == 0 || done == full_total {
                    on_progress(ScanProgress {
                        phase: "full_hash".to_string(),
                        files_found: total_photos_scanned,
                        processed: done,
                        total: full_total,
                        current_path: candidate.path.to_string_lossy().to_string(),
                    });
                }
                hash_res.map(|h| (candidate, h))
            })
            .collect()
    });

    if cancel.load(Ordering::Relaxed) {
        return Ok(empty_cancelled_result(
            root,
            total_photos_scanned,
            start.elapsed().as_millis() as u64,
        ));
    }

    let full_hashed = full_results.len();
    for (candidate, full_hash) in full_results {
        full_hash_buckets
            .entry(full_hash)
            .or_default()
            .push(candidate);
    }

    // Stage 4: Build groups with header-only image dimensions & folder metadata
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
        let size = candidates[0].size;
        let dimensions = imagesize::size(&candidates[0].path).ok();
        let width = dimensions.map(|d| d.width as u32);
        let height = dimensions.map(|d| d.height as u32);

        let mut top_folder_set = BTreeSet::new();
        let mut files: Vec<PhotoFile> = candidates
            .into_iter()
            .map(|c| {
                let (relative_path, file_name, top_folder, parent_folder) =
                    normalize_relative(root, &c.path);
                top_folder_set.insert(top_folder.clone());
                let path_str = c.path.to_string_lossy().to_string();
                PhotoFile {
                    id: relative_path.clone(),
                    path: path_str,
                    relative_path,
                    file_name,
                    parent_folder,
                    top_folder,
                    size: c.size,
                    modified_ms: c.modified_ms,
                    extension: c.extension,
                    width,
                    height,
                }
            })
            .collect();

        files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));

        let reclaimable_bytes = size.saturating_mul((files.len() as u64).saturating_sub(1));
        let short_hash = hash.chars().take(12).collect();

        duplicate_groups.push(DuplicateGroup {
            hash,
            short_hash,
            size,
            reclaimable_bytes,
            files,
            top_folders: top_folder_set.into_iter().collect(),
        });
    }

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

    Ok(ScanResult {
        root_dir: root.to_string_lossy().to_string(),
        total_photos_scanned,
        skipped_unique_size,
        partial_hashed,
        full_hashed,
        duplicate_groups,
        total_duplicate_files,
        total_reclaimable_bytes,
        top_folders,
        parent_folders,
        duration_ms: start.elapsed().as_millis() as u64,
        cancelled: false,
    })
}

fn empty_cancelled_result(root: &Path, total_photos_scanned: usize, duration_ms: u64) -> ScanResult {
    ScanResult {
        root_dir: root.to_string_lossy().to_string(),
        total_photos_scanned,
        skipped_unique_size: 0,
        partial_hashed: 0,
        full_hashed: 0,
        duplicate_groups: Vec::new(),
        total_duplicate_files: 0,
        total_reclaimable_bytes: 0,
        top_folders: Vec::new(),
        parent_folders: Vec::new(),
        duration_ms,
        cancelled: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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

        // Large exact duplicate (> 32 KB so it exercises size -> partial -> full cascade)
        let mut photo_a = vec![0xABu8; 40_000];
        photo_a[20_000] = 0x11;

        // Same size and same head/tail as photo_a, but different middle byte!
        let mut fake_dup = photo_a.clone();
        fake_dup[20_000] = 0x99;

        // Unique size photo
        let unique_photo = vec![0xCDu8; 12_345];

        // Small exact duplicate (<= 32 KB)
        let small_photo = vec![0xEFu8; 1_024];

        write_bytes(&root.join("PC_Fotos/2024/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("Movil_A/DCIM/IMG_001_copia.JPG"), &photo_a);
        write_bytes(&root.join("Movil_B/Backup/foto.jpg"), &fake_dup);
        write_bytes(&root.join("PC_Fotos/unica.png"), &unique_photo);
        write_bytes(&root.join("Movil_A/mini.webp"), &small_photo);
        write_bytes(&root.join("Movil_B/mini_copy.webp"), &small_photo);

        // macOS AppleDouble & NAS junk that MUST be ignored
        write_bytes(&root.join("PC_Fotos/2024/._IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("@eaDir/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("#recycle/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("_photodedup_quarantine/batch1/IMG_001.jpg"), &photo_a);
        write_bytes(&root.join("PC_Fotos/documento.pdf"), &photo_a);

        let cancel = Arc::new(AtomicBool::new(false));
        let res = scan_directory(root, cancel, |_| {}).unwrap();

        assert!(!res.cancelled);
        assert_eq!(res.total_photos_scanned, 6);
        assert_eq!(res.skipped_unique_size, 1);
        assert_eq!(res.duplicate_groups.len(), 2);

        // First group (largest reclaimable) should be photo_a (2 copies, NOT fake_dup)
        let g0 = &res.duplicate_groups[0];
        assert_eq!(g0.size, 40_000);
        assert_eq!(g0.files.len(), 2);
        assert_eq!(g0.reclaimable_bytes, 40_000);
        assert_eq!(g0.top_folders, vec!["Movil_A".to_string(), "PC_Fotos".to_string()]);

        // Second group should be small_photo
        let g1 = &res.duplicate_groups[1];
        assert_eq!(g1.size, 1_024);
        assert_eq!(g1.files.len(), 2);
    }
}
