use libdeflater::{CompressionLvl, Compressor};

const ROWS_PER_STRIP: usize = 256;

/// Deflate compression with horizontal prediction, which Windows and image editors read.
pub fn encode(rgba: &[u8], w: u32, h: u32) -> Vec<u8> {
    let opaque = crate::opaque(rgba);
    let samples = if opaque { 3 } else { 4 };
    let pixels = if opaque {
        crate::rgb(rgba)
    } else {
        rgba.to_vec()
    };
    let stride = w as usize * samples;

    let mut out = b"II*\0\0\0\0\0".to_vec();
    let (mut offsets, mut counts) = (Vec::new(), Vec::new());
    let mut compressor = Compressor::new(CompressionLvl::new(6).unwrap());
    let mut strip = Vec::new();
    for rows in pixels.chunks(stride * ROWS_PER_STRIP) {
        strip.clear();
        strip.extend_from_slice(rows);
        for row in strip.chunks_exact_mut(stride) {
            for i in (samples..stride).rev() {
                row[i] = row[i].wrapping_sub(row[i - samples]);
            }
        }
        let start = out.len();
        out.resize(start + compressor.zlib_compress_bound(strip.len()), 0);
        let len = compressor
            .zlib_compress(&strip, &mut out[start..])
            .expect("the buffer holds the bound");
        out.truncate(start + len);
        offsets.push(start as u32);
        counts.push(len as u32);
    }
    out.resize(out.len().next_multiple_of(2), 0);

    let mut long = |values: &[u32]| {
        if let [one] = values {
            return *one;
        }
        let at = out.len() as u32;
        out.extend(values.iter().flat_map(|v| v.to_le_bytes()));
        at
    };
    let strips = offsets.len() as u32;
    let (offsets, counts) = (long(&offsets), long(&counts));
    let resolution = long(&[72, 1]);
    let bits = long(&[8 | 8 << 16, 8 | 8 << 16]);
    let ifd = out.len() as u32;
    out[4..8].copy_from_slice(&ifd.to_le_bytes());

    const SHORT: u16 = 3;
    const LONG: u16 = 4;
    const RATIONAL: u16 = 5;
    let mut tags = vec![
        (256, LONG, 1, w),
        (257, LONG, 1, h),
        (258, SHORT, samples as u32, bits),
        (259, SHORT, 1, 8),
        (262, SHORT, 1, 2),
        (273, LONG, strips, offsets),
        (277, SHORT, 1, samples as u32),
        (278, LONG, 1, ROWS_PER_STRIP as u32),
        (279, LONG, strips, counts),
        (282, RATIONAL, 1, resolution),
        (283, RATIONAL, 1, resolution),
        (284, SHORT, 1, 1),
        (296, SHORT, 1, 2),
        (317, SHORT, 1, 2),
    ];
    if !opaque {
        tags.push((338, SHORT, 1, 2));
    }
    out.extend_from_slice(&(tags.len() as u16).to_le_bytes());
    for (tag, kind, count, value) in tags {
        out.extend_from_slice(&u16::to_le_bytes(tag));
        out.extend_from_slice(&kind.to_le_bytes());
        out.extend_from_slice(&u32::to_le_bytes(count));
        out.extend_from_slice(&u32::to_le_bytes(value));
    }
    out.extend_from_slice(&[0; 4]);
    out
}
