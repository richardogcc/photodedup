use std::fs;
use std::path::{Component, Path, PathBuf};

use chrono::Local;

use crate::models::{
    QuarantineBatch, QuarantineItem, QuarantineRequestItem, QuarantineResult, RestoreResult,
};

pub const QUARANTINE_DIR_NAME: &str = "_photodedup_quarantine";
const MANIFEST_FILE_NAME: &str = "manifest.json";

fn sanitize_relative_path(rel: &str) -> PathBuf {
    let mut clean = PathBuf::new();
    for comp in Path::new(rel).components() {
        if let Component::Normal(part) = comp {
            clean.push(part);
        }
    }
    if clean.as_os_str().is_empty() {
        clean.push("archivo_sin_nombre");
    }
    clean
}

fn move_file_safe(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear carpeta destino {}: {}", parent.display(), e))?;
    }

    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(_) => {
            // Fallback for cross-device / SMB quirks: copy, verify size, then remove source
            let expected_len = fs::metadata(src)
                .map_err(|e| format!("No se pudo leer {}: {}", src.display(), e))?
                .len();
            let copied = fs::copy(src, dst)
                .map_err(|e| format!("No se pudo copiar {} a {}: {}", src.display(), dst.display(), e))?;
            if copied != expected_len {
                let _ = fs::remove_file(dst);
                return Err(format!(
                    "Copia incompleta para {} ({} != {} bytes)",
                    src.display(),
                    copied,
                    expected_len
                ));
            }
            fs::remove_file(src)
                .map_err(|e| format!("Copiado, pero no se pudo eliminar origen {}: {}", src.display(), e))?;
            Ok(())
        }
    }
}

fn unique_dest_path(base: &Path) -> PathBuf {
    if !base.exists() {
        return base.to_path_buf();
    }
    let stem = base
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ext = base
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let parent = base.parent().unwrap_or_else(|| Path::new("."));

    for idx in 1..10_000 {
        let candidate = parent.join(format!("{}_{}{}", stem, idx, ext));
        if !candidate.exists() {
            return candidate;
        }
    }
    base.to_path_buf()
}

pub fn move_to_quarantine(
    root_dir: &Path,
    items: Vec<QuarantineRequestItem>,
) -> Result<QuarantineResult, String> {
    if items.is_empty() {
        return Err("No hay archivos seleccionados para mover a cuarentena.".to_string());
    }
    if !root_dir.exists() || !root_dir.is_dir() {
        return Err(format!(
            "La carpeta raíz no es accesible: {}",
            root_dir.display()
        ));
    }

    let now = Local::now();
    let batch_id = now.format("lote_%Y%m%d_%H%M%S_%3f").to_string();
    let created_at = now.to_rfc3339();
    let batch_dir = root_dir.join(QUARANTINE_DIR_NAME).join(&batch_id);
    fs::create_dir_all(&batch_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de cuarentena: {}", e))?;

    let mut moved_items: Vec<QuarantineItem> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut total_bytes: u64 = 0;

    for req in items {
        let src = PathBuf::from(&req.path);
        if !src.exists() {
            errors.push(format!("Archivo no encontrado: {}", req.relative_path));
            continue;
        }

        let safe_rel = sanitize_relative_path(&req.relative_path);
        let target = unique_dest_path(&batch_dir.join(&safe_rel));

        match move_file_safe(&src, &target) {
            Ok(()) => {
                total_bytes += req.size;
                moved_items.push(QuarantineItem {
                    original_path: req.path,
                    quarantine_path: target.to_string_lossy().to_string(),
                    relative_path: req.relative_path,
                    size: req.size,
                    hash: req.hash,
                });
            }
            Err(err) => errors.push(err),
        }
    }

    if moved_items.is_empty() {
        let _ = fs::remove_dir_all(&batch_dir);
        return Err(format!(
            "No se pudo mover ningún archivo: {}",
            errors.join("; ")
        ));
    }

    let batch = QuarantineBatch {
        batch_id,
        created_at,
        root_dir: root_dir.to_string_lossy().to_string(),
        quarantine_dir: batch_dir.to_string_lossy().to_string(),
        file_count: moved_items.len(),
        total_bytes,
        items: moved_items,
    };

    let manifest_path = batch_dir.join(MANIFEST_FILE_NAME);
    let json = serde_json::to_string_pretty(&batch)
        .map_err(|e| format!("Error serializando manifiesto: {}", e))?;
    fs::write(&manifest_path, json)
        .map_err(|e| format!("Error guardando manifiesto de cuarentena: {}", e))?;

    Ok(QuarantineResult { batch, errors })
}

pub fn list_quarantine_batches(root_dir: &Path) -> Result<Vec<QuarantineBatch>, String> {
    let q_root = root_dir.join(QUARANTINE_DIR_NAME);
    if !q_root.exists() {
        return Ok(Vec::new());
    }

    let mut batches = Vec::new();
    let entries = fs::read_dir(&q_root)
        .map_err(|e| format!("Error leyendo carpeta de cuarentena: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join(MANIFEST_FILE_NAME);
        if !manifest_path.exists() {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&manifest_path) {
            if let Ok(batch) = serde_json::from_str::<QuarantineBatch>(&raw) {
                batches.push(batch);
            }
        }
    }

    batches.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(batches)
}

pub fn restore_quarantine_batch(batch_dir: &Path) -> Result<RestoreResult, String> {
    let manifest_path = batch_dir.join(MANIFEST_FILE_NAME);
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("No se encontró el manifiesto del lote: {}", e))?;
    let batch: QuarantineBatch =
        serde_json::from_str(&raw).map_err(|e| format!("Manifiesto inválido: {}", e))?;

    let mut restored_count = 0usize;
    let mut errors = Vec::new();
    let mut remaining_items = Vec::new();

    for item in batch.items {
        let q_path = PathBuf::from(&item.quarantine_path);
        let orig_path = PathBuf::from(&item.original_path);

        if !q_path.exists() {
            errors.push(format!(
                "No existe en cuarentena: {}",
                item.relative_path
            ));
            continue;
        }
        if orig_path.exists() {
            errors.push(format!(
                "Ya existe un archivo en destino original: {}",
                item.relative_path
            ));
            remaining_items.push(item);
            continue;
        }

        match move_file_safe(&q_path, &orig_path) {
            Ok(()) => restored_count += 1,
            Err(e) => {
                errors.push(e);
                remaining_items.push(item);
            }
        }
    }

    if remaining_items.is_empty() && errors.is_empty() {
        let _ = fs::remove_dir_all(batch_dir);
    } else if !remaining_items.is_empty() {
        let updated = QuarantineBatch {
            file_count: remaining_items.len(),
            total_bytes: remaining_items.iter().map(|i| i.size).sum(),
            items: remaining_items,
            ..batch
        };
        if let Ok(json) = serde_json::to_string_pretty(&updated) {
            let _ = fs::write(&manifest_path, json);
        }
    }

    Ok(RestoreResult {
        restored_count,
        errors,
    })
}

pub fn delete_quarantine_batch(batch_dir: &Path) -> Result<(), String> {
    // Safety guard: ensure target is strictly a direct child inside _photodedup_quarantine
    let parent_name = batch_dir
        .parent()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();

    if parent_name != QUARANTINE_DIR_NAME {
        return Err(
            "Por seguridad, solo se pueden eliminar lotes dentro de _photodedup_quarantine."
                .to_string(),
        );
    }

    if !batch_dir.exists() {
        return Ok(());
    }

    fs::remove_dir_all(batch_dir)
        .map_err(|e| format!("No se pudo eliminar el lote de cuarentena: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn quarantine_and_restore_roundtrip() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();

        let photo = root.join("Movil_Antiguo/2023/vacaciones.jpg");
        fs::create_dir_all(photo.parent().unwrap()).unwrap();
        fs::write(&photo, b"contenido-imagen-demo").unwrap();

        let q_res = move_to_quarantine(
            root,
            vec![QuarantineRequestItem {
                path: photo.to_string_lossy().to_string(),
                relative_path: "Movil_Antiguo/2023/vacaciones.jpg".to_string(),
                size: 21,
                hash: "abc123".to_string(),
            }],
        )
        .unwrap();

        assert!(q_res.errors.is_empty());
        assert_eq!(q_res.batch.file_count, 1);
        assert!(!photo.exists());

        let batches = list_quarantine_batches(root).unwrap();
        assert_eq!(batches.len(), 1);

        let batch_dir = PathBuf::from(&batches[0].quarantine_dir);
        let r_res = restore_quarantine_batch(&batch_dir).unwrap();
        assert_eq!(r_res.restored_count, 1);
        assert!(r_res.errors.is_empty());
        assert!(photo.exists());
        assert_eq!(fs::read(&photo).unwrap(), b"contenido-imagen-demo");
        assert!(list_quarantine_batches(root).unwrap().is_empty());
    }

    #[test]
    fn refuses_deleting_outside_quarantine() {
        let dir = TempDir::new().unwrap();
        let err = delete_quarantine_batch(dir.path()).unwrap_err();
        assert!(err.contains("_photodedup_quarantine"));
    }
}
