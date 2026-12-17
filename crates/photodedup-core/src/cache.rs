use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};

#[derive(Debug, Clone, Default)]
pub struct CachedFileRecord {
    pub path: String,
    pub size: u64,
    pub modified_ms: u64,
    pub partial_hash: Option<String>,
    pub full_hash: Option<String>,
    /// Stored as i64 in SQLite (`u64 as i64`)
    pub dhash: Option<u64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// Optional 16x16 RGB signature (768 bytes) for strict visual verification
    pub rgb_sig: Option<Vec<u8>>,
}

pub struct ScanCache {
    conn: Connection,
}

impl ScanCache {
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear directorio de caché: {}", e))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("No se pudo abrir caché SQLite: {}", e))?;

        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = MEMORY;
             CREATE TABLE IF NOT EXISTS file_cache (
                path TEXT PRIMARY KEY,
                size INTEGER NOT NULL,
                modified_ms INTEGER NOT NULL,
                partial_hash TEXT,
                full_hash TEXT,
                dhash INTEGER,
                width INTEGER,
                height INTEGER,
                rgb_sig BLOB,
                updated_at INTEGER NOT NULL
             );",
        )
        .map_err(|e| format!("Error inicializando esquema de caché: {}", e))?;

        // Non-destructive migration for existing caches created before rgb_sig existed
        let _ = conn.execute("ALTER TABLE file_cache ADD COLUMN rgb_sig BLOB", []);

        Ok(Self { conn })
    }

    /// Loads all cached entries under `root_prefix` into memory for zero-lock parallel lookups.
    pub fn load_for_root(&self, root_dir: &Path) -> HashMap<String, CachedFileRecord> {
        let mut map = HashMap::new();
        let prefix = root_dir.to_string_lossy();
        let escaped = prefix
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let pattern = format!("{}%", escaped);

        let Ok(mut stmt) = self.conn.prepare(
            "SELECT path, size, modified_ms, partial_hash, full_hash, dhash, width, height, rgb_sig
             FROM file_cache
             WHERE path LIKE ?1 ESCAPE '\\'",
        ) else {
            return map;
        };

        let Ok(rows) = stmt.query_map(params![pattern], |row| {
            let dhash_i64: Option<i64> = row.get(5)?;
            let width_i64: Option<i64> = row.get(6)?;
            let height_i64: Option<i64> = row.get(7)?;
            let rgb_sig: Option<Vec<u8>> = row.get(8)?;
            Ok(CachedFileRecord {
                path: row.get(0)?,
                size: row.get::<_, i64>(1)? as u64,
                modified_ms: row.get::<_, i64>(2)? as u64,
                partial_hash: row.get(3)?,
                full_hash: row.get(4)?,
                dhash: dhash_i64.map(|v| v as u64),
                width: width_i64.map(|v| v as u32),
                height: height_i64.map(|v| v as u32),
                rgb_sig,
            })
        }) else {
            return map;
        };

        for rec in rows.flatten() {
            map.insert(rec.path.clone(), rec);
        }
        map
    }

    /// Upserts a batch of computed records inside a single SQLite transaction.
    /// Preserves previously computed columns whenever `(size, modified_ms)` still match.
    pub fn upsert_batch(&mut self, records: &[CachedFileRecord]) -> Result<(), String> {
        if records.is_empty() {
            return Ok(());
        }

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let tx = self
            .conn
            .transaction()
            .map_err(|e| format!("Error iniciando transacción caché: {}", e))?;

        {
            let mut stmt = tx
                .prepare_cached(
                    "INSERT INTO file_cache (
                        path, size, modified_ms, partial_hash, full_hash, dhash, width, height, rgb_sig, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                    ON CONFLICT(path) DO UPDATE SET
                        size = excluded.size,
                        modified_ms = excluded.modified_ms,
                        partial_hash = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.partial_hash, file_cache.partial_hash)
                            ELSE excluded.partial_hash
                        END,
                        full_hash = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.full_hash, file_cache.full_hash)
                            ELSE excluded.full_hash
                        END,
                        dhash = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.dhash, file_cache.dhash)
                            ELSE excluded.dhash
                        END,
                        width = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.width, file_cache.width)
                            ELSE excluded.width
                        END,
                        height = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.height, file_cache.height)
                            ELSE excluded.height
                        END,
                        rgb_sig = CASE
                            WHEN file_cache.size = excluded.size AND file_cache.modified_ms = excluded.modified_ms
                            THEN COALESCE(excluded.rgb_sig, file_cache.rgb_sig)
                            ELSE excluded.rgb_sig
                        END,
                        updated_at = excluded.updated_at",
                )
                .map_err(|e| format!("Error preparando upsert caché: {}", e))?;

            for rec in records {
                let _ = stmt.execute(params![
                    rec.path,
                    rec.size as i64,
                    rec.modified_ms as i64,
                    rec.partial_hash,
                    rec.full_hash,
                    rec.dhash.map(|v| v as i64),
                    rec.width.map(|v| v as i64),
                    rec.height.map(|v| v as i64),
                    rec.rgb_sig.as_deref(),
                    now,
                ]);
            }
        }

        tx.commit()
            .map_err(|e| format!("Error confirmando transacción caché: {}", e))?;
        Ok(())
    }

    pub fn clear_all(db_path: &Path) -> Result<usize, String> {
        if !db_path.exists() {
            return Ok(0);
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("No se pudo abrir caché para limpiar: {}", e))?;
        let deleted = conn
            .execute("DELETE FROM file_cache", [])
            .map_err(|e| format!("Error limpiando caché: {}", e))?;
        let _ = conn.execute("VACUUM", []);
        Ok(deleted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn cache_roundtrip_preserves_and_merges_fields() {
        let dir = TempDir::new().unwrap();
        let db = dir.path().join("cache.db");
        let mut cache = ScanCache::open(&db).unwrap();

        let root = Path::new("/Volumes/NAS/Photos");
        let path = "/Volumes/NAS/Photos/PC/foto1.jpg".to_string();

        cache
            .upsert_batch(&[CachedFileRecord {
                path: path.clone(),
                size: 5000,
                modified_ms: 123456,
                partial_hash: Some("p1".to_string()),
                full_hash: Some("f1".to_string()),
                dhash: None,
                width: Some(4000),
                height: Some(3000),
                rgb_sig: None,
            }])
            .unwrap();

        cache
            .upsert_batch(&[CachedFileRecord {
                path: path.clone(),
                size: 5000,
                modified_ms: 123456,
                partial_hash: None,
                full_hash: None,
                dhash: Some(0xCAFE_BABE_1234_5678u64),
                width: None,
                height: None,
                rgb_sig: Some(vec![10, 20, 30]),
            }])
            .unwrap();

        let loaded = cache.load_for_root(root);
        let rec = loaded.get(&path).unwrap();
        assert_eq!(rec.full_hash.as_deref(), Some("f1"));
        assert_eq!(rec.dhash, Some(0xCAFE_BABE_1234_5678u64));
        assert_eq!(rec.width, Some(4000));
        assert_eq!(rec.rgb_sig.as_deref(), Some(&[10u8, 20, 30][..]));

        cache
            .upsert_batch(&[CachedFileRecord {
                path: path.clone(),
                size: 6000,
                modified_ms: 999999,
                partial_hash: None,
                full_hash: None,
                dhash: Some(42),
                width: None,
                height: None,
                rgb_sig: None,
            }])
            .unwrap();

        let reloaded = cache.load_for_root(root);
        let rec2 = reloaded.get(&path).unwrap();
        assert_eq!(rec2.full_hash, None);
        assert_eq!(rec2.rgb_sig, None);
        assert_eq!(rec2.dhash, Some(42));
    }
}
