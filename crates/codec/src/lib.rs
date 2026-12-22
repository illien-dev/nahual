//! Image encoders for the browser extension. Pixels are RGBA8, row by row, without padding.

pub mod bmp;
#[cfg(target_arch = "wasm32")]
mod ffi;
pub mod gif;
pub mod ico;
pub mod png;
pub mod quantize;
pub mod tiff;
pub mod yuv;

fn opaque(rgba: &[u8]) -> bool {
    rgba.as_chunks::<4>().0.iter().all(|p| p[3] == 255)
}

fn rgb(rgba: &[u8]) -> Vec<u8> {
    let mut out = vec![0; rgba.len() / 4 * 3];
    for (o, p) in out
        .as_chunks_mut::<3>()
        .0
        .iter_mut()
        .zip(rgba.as_chunks::<4>().0.iter())
    {
        o.copy_from_slice(&p[..3]);
    }
    out
}
