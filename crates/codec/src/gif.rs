use crate::quantize::quantize;
use gif::{Encoder, Frame};
use std::borrow::Cow;

/// One frame, 256 colors. GIF pixels are either visible or not, so half transparent ones pick a side.
pub fn encode(rgba: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let (w, h) = (u16::try_from(w).ok()?, u16::try_from(h).ok()?);
    let mut pixels = rgba.to_vec();
    for p in pixels.as_chunks_mut::<4>().0 {
        if p[3] < 128 {
            p.fill(0);
        } else {
            p[3] = 255;
        }
    }
    let (palette, index) = quantize(&pixels, w as usize, h as usize, 256);
    let colors: Vec<u8> = palette.iter().flat_map(|c| [c[0], c[1], c[2]]).collect();
    let mut out = Vec::new();
    let mut encoder = Encoder::new(&mut out, w, h, &colors).ok()?;
    let transparent = palette.iter().position(|c| c[3] == 0).map(|i| i as u8);
    encoder
        .write_frame(&Frame {
            width: w,
            height: h,
            buffer: Cow::Owned(index),
            transparent,
            ..Frame::default()
        })
        .ok()?;
    drop(encoder);
    Some(out)
}
