/// Full range BT.709 4:4:4 as Y, U, V and A planes, plus whether any pixel is not opaque.
pub fn planes(rgba: &[u8], w: usize, h: usize) -> (Vec<u8>, bool) {
    let n = w * h;
    let mut out = vec![0; n * 4];
    let (y, rest) = out.split_at_mut(n);
    let (u, rest) = rest.split_at_mut(n);
    let (v, a) = rest.split_at_mut(n);
    const HALF: i32 = 1 << 15;
    const MIDDLE: i32 = (128 << 16) + HALF;
    for ((((p, y), u), v), a) in rgba
        .as_chunks::<4>()
        .0
        .iter()
        .zip(y)
        .zip(u)
        .zip(v)
        .zip(a.iter_mut())
    {
        let [r, g, b] = [p[0] as i32, p[1] as i32, p[2] as i32];
        *y = ((13933 * r + 46871 * g + 4732 * b + HALF) >> 16) as u8;
        *u = ((-7509 * r - 25259 * g + 32768 * b + MIDDLE) >> 16).min(255) as u8;
        *v = ((32768 * r - 29763 * g - 3005 * b + MIDDLE) >> 16).min(255) as u8;
        *a = p[3];
    }
    let translucent = a.iter().any(|&a| a != 255);
    (out, translucent)
}
