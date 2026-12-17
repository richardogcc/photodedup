use std::env;
use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use photodedup_core::cache::ScanCache;
use photodedup_core::models::{
    QuarantineBatch, QuarantineRequestItem, QuarantineResult, RestoreResult, ScanMode,
    ScanProgress, ScanResult,
};
use photodedup_core::{quarantine, scanner, thumbnails};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

#[derive(Clone)]
struct AppState {
    photos_root: PathBuf,
    cache_db_path: PathBuf,
    cancel_flag: Arc<AtomicBool>,
    scan_state: Arc<Mutex<ActiveScanState>>,
}

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActiveScanState {
    running: bool,
    progress: Option<ScanProgress>,
    result: Option<ScanResult>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    ok: bool,
    mode: &'static str,
    default_root: String,
    root_exists: bool,
}

#[derive(Deserialize)]
struct DirQuery {
    path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirEntryInfo {
    name: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BrowseResponse {
    root: String,
    current: String,
    parent: Option<String>,
    dirs: Vec<DirEntryInfo>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanRequest {
    root_dir: Option<String>,
    scan_mode: Option<ScanMode>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThumbQuery {
    path: String,
    max_dim: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ThumbResponse {
    data_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuarantineReq {
    root_dir: String,
    items: Vec<QuarantineRequestItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RootQuery {
    root_dir: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchReq {
    batch_dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClearCacheResponse {
    removed: usize,
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

type ApiResult<T> = Result<Json<T>, (StatusCode, Json<ErrorBody>)>;

fn api_err(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<ErrorBody>) {
    (status, Json(ErrorBody { error: msg.into() }))
}

/// Ensures any user-supplied path stays strictly inside `photos_root` (prevents path traversal).
fn resolve_confined_path(root: &Path, requested: &str) -> Result<PathBuf, (StatusCode, Json<ErrorBody>)> {
    let canonical_root = fs::canonicalize(root).map_err(|e| {
        api_err(
            StatusCode::BAD_REQUEST,
            format!(
                "La carpeta raíz montada ({}) no existe o no es accesible: {}",
                root.display(),
                e
            ),
        )
    })?;

    let target = if requested.trim().is_empty() {
        canonical_root.clone()
    } else {
        PathBuf::from(requested)
    };

    let canonical_target = fs::canonicalize(&target).map_err(|e| {
        api_err(
            StatusCode::BAD_REQUEST,
            format!("Ruta no encontrada ({}): {}", target.display(), e),
        )
    })?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err(api_err(
            StatusCode::FORBIDDEN,
            format!(
                "Por seguridad, solo se permite acceder a rutas dentro de {}",
                canonical_root.display()
            ),
        ));
    }

    Ok(canonical_target)
}

async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    let canonical = fs::canonicalize(&state.photos_root)
        .unwrap_or_else(|_| state.photos_root.clone());
    Json(HealthResponse {
        ok: true,
        mode: "docker",
        default_root: canonical.to_string_lossy().to_string(),
        root_exists: state.photos_root.exists() && state.photos_root.is_dir(),
    })
}

async fn browse_dirs(
    State(state): State<AppState>,
    Query(query): Query<DirQuery>,
) -> ApiResult<BrowseResponse> {
    let root_canon = fs::canonicalize(&state.photos_root).map_err(|e| {
        api_err(
            StatusCode::BAD_REQUEST,
            format!("Carpeta raíz no accesible: {}", e),
        )
    })?;
    let current = resolve_confined_path(
        &state.photos_root,
        query.path.as_deref().unwrap_or(""),
    )?;

    let parent = if current == root_canon {
        None
    } else {
        current
            .parent()
            .filter(|p| p.starts_with(&root_canon))
            .map(|p| p.to_string_lossy().to_string())
    };

    let mut dirs = Vec::new();
    let entries = fs::read_dir(&current)
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error leyendo carpeta: {}", e)))?;

    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || name == quarantine::QUARANTINE_DIR_NAME
            || name.eq_ignore_ascii_case("@eaDir")
            || name.eq_ignore_ascii_case("#recycle")
        {
            continue;
        }
        dirs.push(DirEntryInfo {
            name,
            path: entry.path().to_string_lossy().to_string(),
        });
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Ok(Json(BrowseResponse {
        root: root_canon.to_string_lossy().to_string(),
        current: current.to_string_lossy().to_string(),
        parent,
        dirs,
    }))
}

async fn start_scan_handler(
    State(state): State<AppState>,
    Json(req): Json<ScanRequest>,
) -> ApiResult<ActiveScanState> {
    let target = resolve_confined_path(
        &state.photos_root,
        req.root_dir.as_deref().unwrap_or(""),
    )?;
    let mode = req.scan_mode.unwrap_or(ScanMode::Exact);

    {
        let mut guard = state.scan_state.lock().unwrap();
        if guard.running {
            return Err(api_err(
                StatusCode::CONFLICT,
                "Ya hay un escaneo en curso. Detenlo antes de iniciar otro.",
            ));
        }
        guard.running = true;
        guard.progress = None;
        guard.result = None;
        guard.error = None;
    }

    state.cancel_flag.store(false, Ordering::Relaxed);
    let cancel = Arc::clone(&state.cancel_flag);
    let scan_state = Arc::clone(&state.scan_state);
    let cache_db_path = state.cache_db_path.clone();

    tokio::task::spawn_blocking(move || {
        let progress_state = Arc::clone(&scan_state);
        let outcome = scanner::scan_directory(
            &target,
            mode,
            Some(&cache_db_path),
            cancel,
            move |progress| {
                if let Ok(mut guard) = progress_state.lock() {
                    guard.progress = Some(progress);
                }
            },
        );

        if let Ok(mut guard) = scan_state.lock() {
            guard.running = false;
            match outcome {
                Ok(res) => {
                    guard.result = Some(res);
                    guard.error = None;
                }
                Err(err) => {
                    guard.result = None;
                    guard.error = Some(err);
                }
            }
        }
    });

    let snapshot = state.scan_state.lock().unwrap().clone();
    Ok(Json(snapshot))
}

async fn scan_status_handler(State(state): State<AppState>) -> Json<ActiveScanState> {
    let snapshot = state.scan_state.lock().unwrap().clone();
    Json(snapshot)
}

async fn cancel_scan_handler(State(state): State<AppState>) -> Json<serde_json::Value> {
    state.cancel_flag.store(true, Ordering::Relaxed);
    Json(serde_json::json!({ "ok": true }))
}

async fn thumbnail_handler(
    State(state): State<AppState>,
    Query(query): Query<ThumbQuery>,
) -> ApiResult<ThumbResponse> {
    let target = resolve_confined_path(&state.photos_root, &query.path)?;
    let max_dim = query.max_dim.unwrap_or(360);

    let data_url = tokio::task::spawn_blocking(move || {
        thumbnails::generate_thumbnail_data_url(&target, max_dim)
    })
    .await
    .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
    .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    Ok(Json(ThumbResponse { data_url }))
}

#[derive(Deserialize)]
struct FileQuery {
    path: String,
}

fn guess_image_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg" | "jpe" | "jfif") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        Some("avif") => "image/avif",
        Some("tif" | "tiff") => "image/tiff",
        Some("heic") => "image/heic",
        Some("heif") => "image/heif",
        _ => "application/octet-stream",
    }
}

async fn serve_file_handler(
    State(state): State<AppState>,
    Query(query): Query<FileQuery>,
) -> Result<Response, (StatusCode, Json<ErrorBody>)> {
    let target = resolve_confined_path(&state.photos_root, &query.path)?;
    if !target.is_file() {
        return Err(api_err(StatusCode::BAD_REQUEST, "La ruta no es un archivo válido."));
    }

    let mime = guess_image_mime(&target);
    let file_name = target
        .file_name()
        .map(|n| n.to_string_lossy().replace('"', ""))
        .unwrap_or_else(|| "photo".to_string());

    let bytes = tokio::task::spawn_blocking(move || fs::read(&target))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error leyendo archivo: {}", e)))?;

    let disposition = format!("inline; filename=\"{}\"", file_name);
    Ok((
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, disposition),
            (header::CACHE_CONTROL, "private, max-age=3600".to_string()),
        ],
        bytes,
    )
        .into_response())
}

async fn quarantine_handler(
    State(state): State<AppState>,
    Json(req): Json<QuarantineReq>,
) -> ApiResult<QuarantineResult> {
    let root = resolve_confined_path(&state.photos_root, &req.root_dir)?;
    // Verify every requested item also stays strictly inside photos_root
    for item in &req.items {
        let _ = resolve_confined_path(&state.photos_root, &item.path)?;
    }

    let res = tokio::task::spawn_blocking(move || quarantine::move_to_quarantine(&root, req.items))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::BAD_REQUEST, e))?;

    Ok(Json(res))
}

async fn list_batches_handler(
    State(state): State<AppState>,
    Query(query): Query<RootQuery>,
) -> ApiResult<Vec<QuarantineBatch>> {
    let root = resolve_confined_path(&state.photos_root, &query.root_dir)?;
    let batches = tokio::task::spawn_blocking(move || quarantine::list_quarantine_batches(&root))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::BAD_REQUEST, e))?;

    Ok(Json(batches))
}

async fn restore_batch_handler(
    State(state): State<AppState>,
    Json(req): Json<BatchReq>,
) -> ApiResult<RestoreResult> {
    let batch_dir = resolve_confined_path(&state.photos_root, &req.batch_dir)?;
    let res = tokio::task::spawn_blocking(move || quarantine::restore_quarantine_batch(&batch_dir))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::BAD_REQUEST, e))?;

    Ok(Json(res))
}

async fn delete_batch_handler(
    State(state): State<AppState>,
    Json(req): Json<BatchReq>,
) -> ApiResult<serde_json::Value> {
    let batch_dir = resolve_confined_path(&state.photos_root, &req.batch_dir)?;
    tokio::task::spawn_blocking(move || quarantine::delete_quarantine_batch(&batch_dir))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::BAD_REQUEST, e))?;

    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn clear_cache_handler(State(state): State<AppState>) -> ApiResult<ClearCacheResponse> {
    let db = state.cache_db_path.clone();
    let removed = tokio::task::spawn_blocking(move || ScanCache::clear_all(&db))
        .await
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Error interno: {}", e)))?
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    Ok(Json(ClearCacheResponse { removed }))
}

#[tokio::main]
async fn main() {
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8484);

    let photos_root = PathBuf::from(env::var("PHOTOS_ROOT").unwrap_or_else(|_| "/photos".into()));
    let cache_dir = PathBuf::from(env::var("CACHE_DIR").unwrap_or_else(|_| "/data".into()));
    let static_dir = PathBuf::from(env::var("STATIC_DIR").unwrap_or_else(|_| "/app/dist".into()));

    let state = AppState {
        photos_root: photos_root.clone(),
        cache_db_path: cache_dir.join("photodedup_cache.db"),
        cancel_flag: Arc::new(AtomicBool::new(false)),
        scan_state: Arc::new(Mutex::new(ActiveScanState::default())),
    };

    let api = Router::new()
        .route("/health", get(health))
        .route("/dirs", get(browse_dirs))
        .route("/scan", post(start_scan_handler))
        .route("/scan/status", get(scan_status_handler))
        .route("/scan/cancel", post(cancel_scan_handler))
        .route("/thumbnail", get(thumbnail_handler))
        .route("/file", get(serve_file_handler))
        .route("/quarantine", post(quarantine_handler))
        .route("/quarantine/batches", get(list_batches_handler))
        .route("/quarantine/restore", post(restore_batch_handler))
        .route("/quarantine/delete", post(delete_batch_handler))
        .route("/cache/clear", post(clear_cache_handler))
        .with_state(state);

    let index_html = static_dir.join("index.html");
    let static_service = ServeDir::new(&static_dir).fallback(ServeFile::new(index_html));

    let app = Router::new()
        .nest("/api", api)
        .fallback_service(static_service)
        .layer(CorsLayer::permissive());

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!(
        "PhotoDedup NAS server listening on http://0.0.0.0:{} (PHOTOS_ROOT={}, CACHE_DIR={})",
        port,
        photos_root.display(),
        cache_dir.display()
    );

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Server error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
