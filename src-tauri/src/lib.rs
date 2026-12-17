use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use photodedup_core::cache::ScanCache;
use photodedup_core::models::{
    MediaFilter, QuarantineBatch, QuarantineRequestItem, QuarantineResult, RestoreResult, ScanMode,
    ScanResult,
};
use photodedup_core::{quarantine, scanner, thumbnails};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

struct ScanControl {
    cancel_flag: Arc<AtomicBool>,
}

fn resolve_cache_db_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_cache_dir()
        .ok()
        .map(|dir| dir.join("photodedup_cache.db"))
}

#[tauri::command]
async fn scan_directory(
    app: AppHandle,
    control: State<'_, ScanControl>,
    root_dir: String,
    scan_mode: Option<ScanMode>,
    media_filter: Option<MediaFilter>,
) -> Result<ScanResult, String> {
    control.cancel_flag.store(false, Ordering::Relaxed);
    let cancel = Arc::clone(&control.cancel_flag);
    let root_path = PathBuf::from(root_dir);
    let mode = scan_mode.unwrap_or(ScanMode::Exact);
    let filter = media_filter.unwrap_or_default();
    let cache_path = resolve_cache_db_path(&app);

    tauri::async_runtime::spawn_blocking(move || {
        scanner::scan_directory(
            &root_path,
            mode,
            filter,
            cache_path.as_deref(),
            cancel,
            |progress| {
                let _ = app.emit("scan-progress", progress);
            },
        )
    })
    .await
    .map_err(|e| format!("Error ejecutando el escaneo: {}", e))?
}

#[tauri::command]
fn cancel_scan(control: State<'_, ScanControl>) {
    control.cancel_flag.store(true, Ordering::Relaxed);
}

#[tauri::command]
async fn clear_scan_cache(app: AppHandle) -> Result<usize, String> {
    let Some(cache_path) = resolve_cache_db_path(&app) else {
        return Ok(0);
    };
    tauri::async_runtime::spawn_blocking(move || ScanCache::clear_all(&cache_path))
        .await
        .map_err(|e| format!("Error limpiando caché: {}", e))?
}

#[tauri::command]
async fn get_thumbnail(path: String, max_dim: Option<u32>) -> Result<Option<String>, String> {
    let target = PathBuf::from(path);
    let size = max_dim.unwrap_or(360);
    tauri::async_runtime::spawn_blocking(move || {
        thumbnails::generate_thumbnail_data_url(&target, size)
    })
    .await
    .map_err(|e| format!("Error generando miniatura: {}", e))?
}

#[tauri::command]
async fn quarantine_files(
    root_dir: String,
    items: Vec<QuarantineRequestItem>,
) -> Result<QuarantineResult, String> {
    let root = PathBuf::from(root_dir);
    tauri::async_runtime::spawn_blocking(move || quarantine::move_to_quarantine(&root, items))
        .await
        .map_err(|e| format!("Error moviendo archivos a cuarentena: {}", e))?
}

#[tauri::command]
async fn list_quarantine_batches(root_dir: String) -> Result<Vec<QuarantineBatch>, String> {
    let root = PathBuf::from(root_dir);
    tauri::async_runtime::spawn_blocking(move || quarantine::list_quarantine_batches(&root))
        .await
        .map_err(|e| format!("Error listando cuarentena: {}", e))?
}

#[tauri::command]
async fn restore_quarantine_batch(batch_dir: String) -> Result<RestoreResult, String> {
    let path = PathBuf::from(batch_dir);
    tauri::async_runtime::spawn_blocking(move || quarantine::restore_quarantine_batch(&path))
        .await
        .map_err(|e| format!("Error restaurando lote: {}", e))?
}

#[tauri::command]
async fn delete_quarantine_batch(batch_dir: String) -> Result<(), String> {
    let path = PathBuf::from(batch_dir);
    tauri::async_runtime::spawn_blocking(move || quarantine::delete_quarantine_batch(&path))
        .await
        .map_err(|e| format!("Error eliminando lote: {}", e))?
}

#[tauri::command]
fn reveal_in_folder(app: AppHandle, path: String) -> Result<(), String> {
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| format!("No se pudo abrir en el explorador: {}", e))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ScanControl {
            cancel_flag: Arc::new(AtomicBool::new(false)),
        })
        .invoke_handler(tauri::generate_handler![
            scan_directory,
            cancel_scan,
            clear_scan_cache,
            get_thumbnail,
            quarantine_files,
            list_quarantine_batches,
            restore_quarantine_batch,
            delete_quarantine_batch,
            reveal_in_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PhotoDedup");
}
