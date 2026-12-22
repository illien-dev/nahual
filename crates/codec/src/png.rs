use crate::quantize::quantize;
use libdeflater::{Crc, adler32};
use oxipng::{BitDepth, ColorType, Options, RawImage, StripChunks};

fn options() -> Options {
    Options {
        strip: StripChunks::Safe,
        ..Options::from_preset(1)
    }
}

/// Smaller file, same pixels, depth and color profile.
pub fn optimize(png: &[u8]) -> Option<Vec<u8>> {
    oxipng::optimize_from_memory(png, &options()).ok()
}

/// Level 0 is lossless, 1 keeps 256 colors and 2 keeps 64.
pub fn encode(rgba: &[u8], w: u32, h: u32, level: u8) -> Option<Vec<u8>> {
    let (color, data) = match level {
        0 if crate::opaque(rgba) => (
            ColorType::RGB {
                transparent_color: None,
            },
            crate::rgb(rgba),
        ),
        0 => (ColorType::RGBA, rgba.to_vec()),
        _ => {
            let (palette, index) = quantize(
                rgba,
                w as usize,
                h as usize,
                if level == 1 { 256 } else { 64 },
            );
            let palette = palette
                .into_iter()
                .map(|[r, g, b, a]| (r, g, b, a).into())
                .collect();
            (ColorType::Indexed { palette }, index)
        }
    };
    RawImage::new(w, h, color, BitDepth::Eight, data)
        .ok()?
        .create_optimized_png(&options())
        .ok()
}

/// Uncompressed PNG. The browser decodes it at once to write the clipboard, so compressing is wasted time.
pub fn stored(rgba: &[u8], w: u32, h: u32) -> Vec<u8> {
    let opaque = crate::opaque(rgba);
    let channels = if opaque { 3 } else { 4 };
    let mut raw = Vec::with_capacity((w as usize * channels + 1) * h as usize);
    for row in rgba.chunks_exact(w as usize * 4) {
        raw.push(0);
        if opaque {
            raw.extend(
                row.as_chunks::<4>()
                    .0
                    .iter()
                    .flat_map(|p| [p[0], p[1], p[2]]),
            );
        } else {
            raw.extend_from_slice(row);
        }
    }
    let mut out = Vec::with_capacity(raw.len() + raw.len() / 65535 * 5 + 80);
    out.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut header = [0; 13];
    header[..4].copy_from_slice(&w.to_be_bytes());
    header[4..8].copy_from_slice(&h.to_be_bytes());
    header[8..10].copy_from_slice(&[8, if opaque { 2 } else { 6 }]);
    chunk(&mut out, b"IHDR", |out| out.extend_from_slice(&header));
    chunk(&mut out, b"IDAT", |out| {
        out.extend_from_slice(&[0x78, 0x01]);
        let mut blocks = raw.chunks(65535).peekable();
        while let Some(block) = blocks.next() {
            let len = block.len() as u16;
            out.push(blocks.peek().is_none() as u8);
            out.extend_from_slice(&len.to_le_bytes());
            out.extend_from_slice(&(!len).to_le_bytes());
            out.extend_from_slice(block);
        }
        out.extend_from_slice(&adler32(&raw).to_be_bytes());
    });
    chunk(&mut out, b"IEND", |_| {});
    out
}

fn chunk(out: &mut Vec<u8>, name: &[u8; 4], body: impl FnOnce(&mut Vec<u8>)) {
    let start = out.len();
    out.extend_from_slice(&[0; 4]);
    out.extend_from_slice(name);
    body(out);
    let len = (out.len() - start - 8) as u32;
    out[start..start + 4].copy_from_slice(&len.to_be_bytes());
    let mut crc = Crc::new();
    crc.update(&out[start + 4..]);
    out.extend_from_slice(&crc.sum().to_be_bytes());
}
