use std::io::Cursor;
use std::path::Path;
use std::process::{Command, Stdio};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, RgbImage};

use crate::exif_thumb::{compute_dhash_from_image, compute_rgb_sig_from_image};

pub const VIDEO_EXTENSIONS: &[&str] = &[
    "mp4", "mov", "m4v", "mkv", "avi", "3gp", "webm", "mts", "m2ts", "mpeg", "mpg", "wmv", "flv",
];

pub fn is_video_extension(ext: &str) -> bool {
    VIDEO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
}

pub fn is_video_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(is_video_extension)
        .unwrap_or(false)
}

#[derive(Debug, Clone, Copy)]
pub struct VideoMetadata {
    pub duration_ms: Option<u64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct VideoVisualOutcome {
    pub dhash: u64,
    pub rgb_sig: Vec<u8>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
}

/// Probes duration and dimensions quickly using `ffprobe`. Returns `None` gracefully if ffprobe
/// is not installed or the file cannot be parsed.
pub fn probe_video_metadata(path: &Path) -> Option<VideoMetadata> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
        ])
        .arg(path)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout).ok()?;
    let duration_ms = json
        .pointer("/format/duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|&d| d.is_finite() && d > 0.0)
        .map(|d| (d * 1000.0).round() as u64);

    let stream = json.pointer("/streams/0");
    let width = stream
        .and_then(|s| s.get("width"))
        .and_then(|v| v.as_u64())
        .map(|v| v as u32);
    let height = stream
        .and_then(|s| s.get("height"))
        .and_then(|v| v.as_u64())
        .map(|v| v as u32);

    Some(VideoMetadata {
        duration_ms,
        width,
        height,
    })
}

/// Uses fast input keyframe seeking (`-ss` before `-i`) to extract a single JPEG frame via `ffmpeg`.
fn extract_frame_at(path: &Path, seek_secs: f64, max_dim: u32) -> Option<DynamicImage> {
    let ss = format!("{:.2}", seek_secs.max(0.0));
    let scale = format!(
        "scale='min({},iw)':'min({},ih)':force_original_aspect_ratio=decrease",
        max_dim, max_dim
    );

    let output = Command::new("ffmpeg")
        .args(["-v", "error", "-nostdin", "-ss", &ss, "-i"])
        .arg(path)
        .args([
            "-frames:v",
            "1",
            "-vf",
            &scale,
            "-q:v",
            "5",
            "-f",
            "image2pipe",
            "-vcodec",
            "mjpeg",
            "pipe:1",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;

    if !output.status.success() || output.stdout.is_empty() {
        return None;
    }

    image::load_from_memory_with_format(&output.stdout, ImageFormat::Jpeg).ok()
}

/// Computes a 3-keyframe composite visual fingerprint (15%, 50%, 85% of duration) so two videos
/// only match visually when their beginning, middle, AND end scenes all match in structure and color.
pub fn compute_video_visual_signature(path: &Path) -> Result<Option<VideoVisualOutcome>, String> {
    let meta = probe_video_metadata(path);
    let duration_secs = meta
        .and_then(|m| m.duration_ms)
        .map(|ms| (ms as f64) / 1000.0)
        .unwrap_or(0.0);

    let timestamps = if duration_secs >= 3.0 {
        vec![
            duration_secs * 0.15,
            duration_secs * 0.50,
            duration_secs * 0.85,
        ]
    } else if duration_secs >= 0.6 {
        vec![0.1, duration_secs * 0.5, (duration_secs - 0.1).max(0.1)]
    } else {
        vec![0.0]
    };

    let mut frames: Vec<DynamicImage> = Vec::with_capacity(timestamps.len());
    for ts in timestamps {
        if let Some(frame) = extract_frame_at(path, ts, 96) {
            frames.push(frame);
        }
    }

    // Fallback to frame 0 if seeking failed (e.g., broken container index)
    if frames.is_empty() {
        if let Some(frame) = extract_frame_at(path, 0.0, 96) {
            frames.push(frame);
        } else {
            return Ok(None);
        }
    }

    // Stitch extracted keyframes into a uniform 48×16 RGB strip (3 × 16×16 tiles)
    // so both dHash and 16×16 RGB signature capture all 3 timestamps cleanly.
    let tile = 32u32;
    let count = frames.len() as u32;
    let mut strip = RgbImage::new(tile * count, tile);
    for (idx, frame) in frames.iter().enumerate() {
        let resized = frame.resize_exact(tile, tile, FilterType::Triangle).to_rgb8();
        let x_off = (idx as u32) * tile;
        for y in 0..tile {
            for x in 0..tile {
                strip.put_pixel(x_off + x, y, *resized.get_pixel(x, y));
            }
        }
    }

    let composite = DynamicImage::ImageRgb8(strip);
    let dhash = compute_dhash_from_image(&composite);
    let rgb_sig = compute_rgb_sig_from_image(&composite);

    let (w, h) = match meta {
        Some(m) if m.width.is_some() && m.height.is_some() => (m.width, m.height),
        _ => {
            let (fw, fh) = frames[0].dimensions();
            (Some(fw), Some(fh))
        }
    };

    Ok(Some(VideoVisualOutcome {
        dhash,
        rgb_sig,
        width: w,
        height: h,
        duration_ms: meta.and_then(|m| m.duration_ms),
    }))
}

/// Generates a JPEG data-URL poster frame for a video file using fast keyframe seeking.
pub fn generate_video_thumbnail_data_url(
    path: &Path,
    max_dim: u32,
) -> Result<Option<String>, String> {
    let clamped = max_dim.clamp(96, 960);
    let seek = probe_video_metadata(path)
        .and_then(|m| m.duration_ms)
        .map(|ms| ((ms as f64) / 1000.0 * 0.15).clamp(0.0, 8.0))
        .unwrap_or(0.5);

    let frame = extract_frame_at(path, seek, clamped)
        .or_else(|| extract_frame_at(path, 0.0, clamped));

    let Some(img) = frame else {
        return Ok(None);
    };

    let rgb = img.to_rgb8();
    let mut bytes = Cursor::new(Vec::new());
    rgb.write_to(&mut bytes, ImageFormat::Jpeg)
        .map_err(|e| format!("Error codificando miniatura de vídeo: {}", e))?;

    let encoded = STANDARD.encode(bytes.into_inner());
    Ok(Some(format!("data:image/jpeg;base64,{}", encoded)))
}

/// Checks if two video durations are compatible (within 2.5 seconds OR 5% relative tolerance).
pub fn durations_compatible(a: Option<u64>, b: Option<u64>) -> bool {
    let (Some(da), Some(db)) = (a, b) else {
        return true;
    };
    let diff = da.abs_diff(db);
    let max_d = da.max(db);
    diff <= 2_500 || (max_d > 0 && (diff as f64) / (max_d as f64) <= 0.05)
}
