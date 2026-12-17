use std::io::Cursor;
use std::path::Path;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use image::imageops::FilterType;
use image::ImageFormat;

use crate::exif_thumb::{apply_exif_orientation, read_jpeg_orientation};

/// Generates a lightweight, EXIF-orientation-corrected JPEG data URL thumbnail.
/// Returns `Ok(None)` gracefully for formats not decoded by the pure-Rust image crate (e.g., HEIC/RAW).
pub fn generate_thumbnail_data_url(path: &Path, max_dim: u32) -> Result<Option<String>, String> {
    let reader = match image::ImageReader::open(path) {
        Ok(r) => r,
        Err(_) => return Ok(None),
    };

    let reader = match reader.with_guessed_format() {
        Ok(r) => r,
        Err(_) => return Ok(None),
    };

    let img = match reader.decode() {
        Ok(i) => i,
        Err(_) => return Ok(None),
    };

    let orientation = read_jpeg_orientation(path);
    let clamped = max_dim.clamp(96, 1280);
    let resized = if img.width() > clamped || img.height() > clamped {
        img.resize(clamped, clamped, FilterType::Triangle)
    } else {
        img
    };
    let oriented = apply_exif_orientation(resized, orientation);

    let rgb = oriented.to_rgb8();
    let mut bytes = Cursor::new(Vec::new());
    rgb.write_to(&mut bytes, ImageFormat::Jpeg)
        .map_err(|e| format!("Error codificando miniatura: {}", e))?;

    let encoded = STANDARD.encode(bytes.into_inner());
    Ok(Some(format!("data:image/jpeg;base64,{}", encoded)))
}
