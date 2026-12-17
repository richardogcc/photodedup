use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScanMode {
    /// Exact bit-for-bit match via Size -> Partial 32KB -> Full BLAKE3
    Exact,
    /// Same normalized filename / stem across folders (catches HEIC vs JPG, EXIF edits, re-exports)
    Filename,
    /// Perceptual visual similarity (64-bit dHash) + exact BLAKE3 fallback
    Visual,
}

impl Default for ScanMode {
    fn default() -> Self {
        Self::Exact
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaFilter {
    Photos,
    Videos,
    All,
}

impl Default for MediaFilter {
    fn default() -> Self {
        Self::Photos
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoFile {
    pub id: String,
    pub path: String,
    pub relative_path: String,
    pub file_name: String,
    pub parent_folder: String,
    pub top_folder: String,
    pub size: u64,
    pub modified_ms: u64,
    pub extension: String,
    pub media_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub short_hash: String,
    /// Match classification: "exact", "filename", or "visual"
    pub match_kind: String,
    /// Similarity percentage (100 for exact, 85..100 for visual, None for filename-only)
    pub similarity_pct: Option<u8>,
    pub size: u64,
    pub reclaimable_bytes: u64,
    pub files: Vec<PhotoFile>,
    pub top_folders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub folder: String,
    pub duplicate_files: usize,
    pub groups_involved: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanDiagnostics {
    pub same_size_candidates: usize,
    pub same_name_groups_hint: usize,
    pub same_name_files_hint: usize,
    pub cache_hits: usize,
    pub exif_thumb_hits: usize,
    pub walk_errors: usize,
    pub read_errors: usize,
    pub skipped_symlinks: usize,
    pub undecodable_visual: usize,
    pub sample_errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root_dir: String,
    pub scan_mode: ScanMode,
    pub media_filter: MediaFilter,
    pub total_photos_scanned: usize,
    pub skipped_unique_size: usize,
    pub partial_hashed: usize,
    pub full_hashed: usize,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub total_duplicate_files: usize,
    pub total_reclaimable_bytes: u64,
    pub top_folders: Vec<FolderSummary>,
    pub parent_folders: Vec<FolderSummary>,
    pub diagnostics: ScanDiagnostics,
    pub duration_ms: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub phase: String,
    pub files_found: usize,
    pub processed: usize,
    pub total: usize,
    pub current_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineRequestItem {
    pub path: String,
    pub relative_path: String,
    pub size: u64,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineItem {
    pub original_path: String,
    pub quarantine_path: String,
    pub relative_path: String,
    pub size: u64,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineBatch {
    pub batch_id: String,
    pub created_at: String,
    pub root_dir: String,
    pub quarantine_dir: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub items: Vec<QuarantineItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineResult {
    pub batch: QuarantineBatch,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub restored_count: usize,
    pub errors: Vec<String>,
}
