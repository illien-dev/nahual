/// One PNG entry. A size of 0 in the directory means 256.
pub fn encode(rgba: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let png = crate::png::encode(rgba, w, h, 0)?;
    let mut out = vec![0, 0, 1, 0, 1, 0, w as u8, h as u8, 0, 0, 1, 0, 32, 0];
    out.extend_from_slice(&(png.len() as u32).to_le_bytes());
    out.extend_from_slice(&22u32.to_le_bytes());
    out.extend_from_slice(&png);
    Some(out)
}
