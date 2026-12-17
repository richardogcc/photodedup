use serde::{Deserialize, Serialize};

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
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub short_hash: String,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root_dir: String,
    pub total_photos_scanned: usize,
    pub skipped_unique_size: usize,
    pub partial_hashed: usize,
    pub full_hashed: usize,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub total_duplicate_files: usize,
    pub total_reclaimable_bytes: u64,
    pub top_folders: Vec<FolderSummary>,
    pub parent_folders: Vec<FolderSummary>,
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
