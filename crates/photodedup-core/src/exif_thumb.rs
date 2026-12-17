use std::fs::File;
use std::io::Read;
use std::path::Path;

use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat};

/// First 96 KB covers virtually all JPEG/EXIF APP1 headers + embedded 160x120 / 320x240 thumbnails
/// in 1-2 SMB read requests instead of transferring 4-10 MB per photo.
const EXIF_HEADER_READ_BYTES: usize = 96 * 1024;

pub const RGB_SIG_DIM: u32 = 16;
pub const RGB_SIG_LEN: usize = (RGB_SIG_DIM * RGB_SIG_DIM * 3) as usize;

#[derive(Debug, Clone)]
pub struct VisualHashOutcome {
    pub dhash: u64,
    pub rgb_sig: Vec<u8>,
    pub used_exif_thumb: bool,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

pub(crate) fn compute_dhash_from_image(img: &DynamicImage) -> u64 {
    let gray = img.resize_exact(9, 8, FilterType::Triangle).to_luma8();
    let mut hash: u64 = 0;
    let mut bit: u32 = 0;
    for y in 0..8 {
        for x in 0..8 {
            let left = gray.get_pixel(x, y)[0];
            let right = gray.get_pixel(x + 1, y)[0];
            if left > right {
                hash |= 1u64 << bit;
            }
            bit += 1;
        }
    }
    hash
}

pub(crate) fn compute_rgb_sig_from_image(img: &DynamicImage) -> Vec<u8> {
    img.resize_exact(RGB_SIG_DIM, RGB_SIG_DIM, FilterType::Triangle)
        .to_rgb8()
        .into_raw()
}

/// Computes Mean Absolute Error (0.0 .. 255.0) across all 16×16×3 RGB channels.
/// Identical / recompressed photos score ~0–9; burst shots or different scenes score >14.
pub fn rgb_signature_mae(a: &[u8], b: &[u8]) -> f32 {
    if a.len() != RGB_SIG_LEN || b.len() != RGB_SIG_LEN {
        return 255.0;
    }
    let total: u32 = a
        .iter()
        .zip(b.iter())
        .map(|(&x, &y)| x.abs_diff(y) as u32)
        .sum();
    (total as f32) / (RGB_SIG_LEN as f32)
}

pub(crate) fn apply_exif_orientation(img: DynamicImage, orientation: u16) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

pub(crate) fn read_jpeg_orientation(path: &Path) -> u16 {
    let Ok(mut file) = File::open(path) else {
        return 1;
    };
    let mut buf = vec![0u8; 64 * 1024];
    let Ok(n) = file.read(&mut buf) else {
        return 1;
    };
    buf.truncate(n);
    extract_jpeg_exif_info(&buf).0
}

fn read_u16(buf: &[u8], offset: usize, little_endian: bool) -> Option<u16> {
    let slice = buf.get(offset..offset + 2)?;
    Some(if little_endian {
        u16::from_le_bytes([slice[0], slice[1]])
    } else {
        u16::from_be_bytes([slice[0], slice[1]])
    })
}

fn read_u32(buf: &[u8], offset: usize, little_endian: bool) -> Option<u32> {
    let slice = buf.get(offset..offset + 4)?;
    Some(if little_endian {
        u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]])
    } else {
        u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]])
    })
}

/// Parses TIFF IFD0 inside an EXIF payload to read the Orientation tag (0x0112).
fn parse_tiff_orientation(tiff: &[u8]) -> u16 {
    if tiff.len() < 8 {
        return 1;
    }
    let little_endian = match &tiff[0..2] {
        b"II" => true,
        b"MM" => false,
        _ => return 1,
    };
    if read_u16(tiff, 2, little_endian) != Some(42) {
        return 1;
    }
    let Some(ifd0_offset) = read_u32(tiff, 4, little_endian).map(|v| v as usize) else {
        return 1;
    };
    let Some(entry_count) = read_u16(tiff, ifd0_offset, little_endian).map(|v| v as usize) else {
        return 1;
    };

    for i in 0..entry_count.min(128) {
        let entry_off = ifd0_offset + 2 + i * 12;
        let Some(tag) = read_u16(tiff, entry_off, little_endian) else {
            break;
        };
        if tag == 0x0112 {
            // Orientation is a SHORT (u16) stored in the value offset field (bytes 8..10)
            if let Some(val) = read_u16(tiff, entry_off + 8, little_endian) {
                if (1..=8).contains(&val) {
                    return val;
                }
            }
            break;
        }
    }
    1
}

/// Scans JPEG APP1 ("Exif\0\0") segment within `buf` and returns:
/// - EXIF Orientation (1..=8)
/// - Embedded JPEG thumbnail bytes if fully contained in `buf`
fn extract_jpeg_exif_info(buf: &[u8]) -> (u16, Option<&[u8]>) {
    // Must start with JPEG SOI (FF D8)
    if buf.len() < 16 || buf[0] != 0xFF || buf[1] != 0xD8 {
        return (1, None);
    }

    let mut pos = 2usize;
    while pos + 4 <= buf.len() {
        // Skip padding 0xFF bytes
        while pos < buf.len() && buf[pos] == 0xFF {
            pos += 1;
        }
        if pos >= buf.len() {
            break;
        }
        let marker = buf[pos];
        pos += 1;

        // Start of Scan (DA) or EOI (D9) -> no more metadata segments
        if marker == 0xDA || marker == 0xD9 {
            break;
        }
        // Standalone markers without length
        if (0xD0..=0xD7).contains(&marker) || marker == 0x01 {
            continue;
        }
        if pos + 2 > buf.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([buf[pos], buf[pos + 1]]) as usize;
        if seg_len < 2 {
            break;
        }
        let payload_start = pos + 2;
        let payload_end = (pos + seg_len).min(buf.len());

        // APP1 marker (0xE1) with "Exif\0\0" header
        if marker == 0xE1 && payload_start + 6 <= payload_end {
            let payload = &buf[payload_start..payload_end];
            if &payload[0..6] == b"Exif\0\0" {
                let tiff = &payload[6..];
                let orientation = parse_tiff_orientation(tiff);
                let thumb = find_embedded_jpeg(tiff);
                return (orientation, thumb);
            }
        }

        if pos + seg_len > buf.len() {
            break;
        }
        pos += seg_len;
    }

    (1, None)
}

/// Locates an embedded JPEG thumbnail (`FF D8 FF ... FF D9`) inside an EXIF TIFF payload.
fn find_embedded_jpeg(tiff: &[u8]) -> Option<&[u8]> {
    if tiff.len() < 128 {
        return None;
    }
    let mut i = 8usize;
    while i + 3 < tiff.len() {
        if tiff[i] == 0xFF && tiff[i + 1] == 0xD8 && tiff[i + 2] == 0xFF {
            // Find the matching EOI (FF D9) after at least 512 bytes
            let search_from = (i + 512).min(tiff.len());
            let mut j = search_from;
            while j + 1 < tiff.len() {
                if tiff[j] == 0xFF && tiff[j + 1] == 0xD9 {
                    let slice = &tiff[i..=j + 1];
                    if slice.len() >= 512 {
                        return Some(slice);
                    }
                    break;
                }
                j += 1;
            }
            return None;
        }
        i += 1;
    }
    None
}

fn aspect_ratios_compatible(w1: u32, h1: u32, w2: u32, h2: u32) -> bool {
    if w1 == 0 || h1 == 0 || w2 == 0 || h2 == 0 {
        return true;
    }
    let r1 = (w1 as f64) / (h1 as f64);
    let r2 = (w2 as f64) / (h2 as f64);
    // Account for thumbnails that are already rotated vs unrotated
    let diff_same = (r1 - r2).abs() / r1.max(r2);
    let diff_swap = (r1 - (1.0 / r2)).abs() / r1.max(1.0 / r2);
    diff_same <= 0.14 || diff_swap <= 0.14
}

/// Computes a 64-bit orientation-normalized visual dHash using a two-tier strategy:
/// 1. Fast path: reads only the first 96 KB, extracts the embedded EXIF JPEG thumbnail,
///    verifies aspect ratio (skipping letterboxed thumbs), applies EXIF orientation, and hashes.
/// 2. Fallback: decodes the full image file (for PNG, WebP, or stripped JPEGs without EXIF thumb).
pub fn compute_visual_dhash_fast(path: &Path) -> Result<Option<VisualHashOutcome>, String> {
    let mut file = File::open(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    let mut header = vec![0u8; EXIF_HEADER_READ_BYTES];
    let n = file
        .read(&mut header)
        .map_err(|e| format!("{}: {}", path.display(), e))?;
    header.truncate(n);

    if header.is_empty() {
        return Ok(None);
    }

    let full_dims = imagesize::blob_size(&header).ok();
    let full_w = full_dims.map(|d| d.width as u32);
    let full_h = full_dims.map(|d| d.height as u32);

    let (orientation, maybe_thumb) = extract_jpeg_exif_info(&header);

    // Fast path: decode embedded EXIF thumbnail directly from our 96 KB buffer!
    if let Some(thumb_bytes) = maybe_thumb {
        if let Ok(thumb_img) = image::load_from_memory_with_format(thumb_bytes, ImageFormat::Jpeg) {
            let tw = thumb_img.width();
            let th = thumb_img.height();
            let ratio_ok = match (full_w, full_h) {
                (Some(fw), Some(fh)) => aspect_ratios_compatible(fw, fh, tw, th),
                _ => true,
            };
            if tw >= 32 && th >= 32 && ratio_ok {
                let oriented = apply_exif_orientation(thumb_img, orientation);
                let dhash = compute_dhash_from_image(&oriented);
                let rgb_sig = compute_rgb_sig_from_image(&oriented);
                return Ok(Some(VisualHashOutcome {
                    dhash,
                    rgb_sig,
                    used_exif_thumb: true,
                    width: full_w,
                    height: full_h,
                }));
            }
        }
    }

    // Fallback: decode full image file (e.g., PNG, WebP, stripped WhatsApp JPG)
    let reader = match image::ImageReader::open(path) {
        Ok(r) => r,
        Err(e) => return Err(format!("{}: {}", path.display(), e)),
    };
    let reader = match reader.with_guessed_format() {
        Ok(r) => r,
        Err(_) => return Ok(None),
    };
    let img = match reader.decode() {
        Ok(i) => i,
        Err(_) => return Ok(None),
    };

    let w = full_w.or(Some(img.width()));
    let h = full_h.or(Some(img.height()));
    let oriented = apply_exif_orientation(img, orientation);
    let dhash = compute_dhash_from_image(&oriented);
    let rgb_sig = compute_rgb_sig_from_image(&oriented);

    Ok(Some(VisualHashOutcome {
        dhash,
        rgb_sig,
        used_exif_thumb: false,
        width: w,
        height: h,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Cursor;
    use tempfile::TempDir;

    fn encode_jpeg(img: &DynamicImage) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Jpeg).unwrap();
        out.into_inner()
    }

    #[test]
    fn extracts_exif_thumbnail_and_matches_full_image_dhash() {
        let dir = TempDir::new().unwrap();
        let mut raw = image::RgbImage::new(320, 240);
        for y in 0..240 {
            for x in 0..320 {
                // Smooth realistic gradient + dark sky / bright foreground shape
                let r = ((x * 255) / 320) as u8;
                let g = ((y * 255) / 240) as u8;
                let b = if x > 140 && y > 100 { 220 } else { 40 };
                raw.put_pixel(x, y, image::Rgb([r, g, b]));
            }
        }
        let full_img = DynamicImage::ImageRgb8(raw);
        let thumb_img = full_img.resize_exact(160, 120, FilterType::Triangle);

        let full_jpeg = encode_jpeg(&full_img);
        let thumb_jpeg = encode_jpeg(&thumb_img);

        // Construct a minimal JPEG with an APP1 Exif segment containing `thumb_jpeg`
        // Minimal TIFF header (little-endian "II", 42, IFD0 at 8, 0 entries) + embedded thumbnail
        let mut app1_payload = Vec::new();
        app1_payload.extend_from_slice(b"Exif\0\0");
        app1_payload.extend_from_slice(&[b'I', b'I', 42, 0, 8, 0, 0, 0, 0, 0]);
        app1_payload.extend_from_slice(&thumb_jpeg);

        let seg_len = (app1_payload.len() + 2) as u16;
        let mut jpeg_with_exif = Vec::new();
        jpeg_with_exif.extend_from_slice(&[0xFF, 0xD8, 0xFF, 0xE1]);
        jpeg_with_exif.extend_from_slice(&seg_len.to_be_bytes());
        jpeg_with_exif.extend_from_slice(&app1_payload);
        jpeg_with_exif.extend_from_slice(&full_jpeg[2..]);

        let p_exif = dir.path().join("with_exif.jpg");
        let p_plain = dir.path().join("plain.jpg");
        fs::write(&p_exif, &jpeg_with_exif).unwrap();
        fs::write(&p_plain, &full_jpeg).unwrap();

        let res_exif = compute_visual_dhash_fast(&p_exif).unwrap().unwrap();
        let res_plain = compute_visual_dhash_fast(&p_plain).unwrap().unwrap();

        assert!(res_exif.used_exif_thumb);
        assert!(!res_plain.used_exif_thumb);
        assert_eq!(res_exif.width, Some(320));
        assert_eq!(res_exif.height, Some(240));
        let dist = (res_exif.dhash ^ res_plain.dhash).count_ones();
        assert!(
            dist <= 2,
            "Expected EXIF thumb dHash to match full image, got Hamming {}",
            dist
        );
    }
}
