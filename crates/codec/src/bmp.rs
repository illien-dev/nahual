/// 24 bits, bottom row first. BMP readers disagree about alpha, so transparency becomes white.
pub fn encode(rgba: &[u8], w: u32, h: u32) -> Vec<u8> {
    let stride = (w as usize * 3).next_multiple_of(4);
    let size = stride * h as usize;
    let mut out = Vec::with_capacity(54 + size);
    out.extend_from_slice(b"BM");
    for v in [
        54 + size as u32,
        0,
        54,
        40,
        w,
        h,
        1 | 24 << 16,
        0,
        size as u32,
        2835,
        2835,
        0,
        0,
    ] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for row in rgba.chunks_exact(w as usize * 4).rev() {
        let start = out.len();
        for p in row.as_chunks::<4>().0 {
            let a = p[3] as u32;
            let over = |c: u8| ((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8;
            out.extend_from_slice(&[over(p[2]), over(p[1]), over(p[0])]);
        }
        out.resize(start + stride, 0);
    }
    out
}
