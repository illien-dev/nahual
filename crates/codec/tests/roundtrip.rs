use image::ImageFormat;
use nahual_codec::{bmp, gif, ico, png, quantize, tiff, yuv};
use std::collections::HashSet;

type Image = (Vec<u8>, u32, u32);

fn gradient(w: u32, h: u32, alpha: impl Fn(u32, u32) -> u8) -> Image {
    let mut px = Vec::new();
    for y in 0..h {
        for x in 0..w {
            px.extend([
                (x * 7 % 256) as u8,
                (y * 11 % 256) as u8,
                ((x ^ y) * 3 % 256) as u8,
                alpha(x, y),
            ]);
        }
    }
    (px, w, h)
}

fn samples() -> Vec<Image> {
    vec![
        gradient(97, 61, |_, _| 255),
        gradient(97, 61, |x, y| (x * 2 + y) as u8),
        gradient(1, 1, |_, _| 128),
        gradient(17, 3, |_, _| 255),
        (vec![40; 64 * 64 * 4], 64, 64),
    ]
}

fn decode(bytes: &[u8], format: ImageFormat) -> Image {
    let image = image::load_from_memory_with_format(bytes, format)
        .unwrap()
        .to_rgba8();
    let (w, h) = image.dimensions();
    (image.into_raw(), w, h)
}

/// Fully transparent pixels have no visible color, so encoders may change it.
fn visible(image: Image) -> Image {
    let mut px = image.0;
    for p in px.as_chunks_mut::<4>().0.iter_mut().filter(|p| p[3] == 0) {
        p.fill(0);
    }
    (px, image.1, image.2)
}

fn colors(png: &[u8]) -> usize {
    decode(png, ImageFormat::Png)
        .0
        .as_chunks::<4>()
        .0
        .iter()
        .collect::<HashSet<_>>()
        .len()
}

fn mean_error(a: &[u8], b: &[u8]) -> f64 {
    a.iter()
        .zip(b)
        .map(|(a, b)| a.abs_diff(*b) as f64)
        .sum::<f64>()
        / a.len() as f64
}

#[test]
fn lossless_png_keeps_every_visible_pixel() {
    for (px, w, h) in samples() {
        let out = png::encode(&px, w, h, 0).unwrap();
        assert_eq!(visible(decode(&out, ImageFormat::Png)), visible((px, w, h)));
    }
}

#[test]
fn stored_png_is_exact() {
    for (px, w, h) in samples() {
        assert_eq!(
            decode(&png::stored(&px, w, h), ImageFormat::Png),
            (px, w, h)
        );
    }
    let (px, w, h) = gradient(300, 200, |_, _| 255);
    assert_eq!(
        decode(&png::stored(&px, w, h), ImageFormat::Png),
        (px, w, h)
    );
}

#[test]
fn optimizing_keeps_pixels_depth_and_color_profile() {
    let icc = vec![7u8; 200];
    let samples: Vec<u8> = (0..32 * 32 * 3u32)
        .flat_map(|i| ((i * 977 % 65536) as u16).to_be_bytes())
        .collect();
    let mut input = Vec::new();
    let mut info = ::png::Info::with_size(32, 32);
    info.color_type = ::png::ColorType::Rgb;
    info.bit_depth = ::png::BitDepth::Sixteen;
    info.icc_profile = Some(icc.clone().into());
    ::png::Encoder::with_info(&mut input, info)
        .unwrap()
        .write_header()
        .unwrap()
        .write_image_data(&samples)
        .unwrap();

    let out = png::optimize(&input).unwrap();
    let mut reader = ::png::Decoder::new(std::io::Cursor::new(&out))
        .read_info()
        .unwrap();
    assert_eq!(reader.info().bit_depth, ::png::BitDepth::Sixteen);
    assert_eq!(reader.info().icc_profile.as_deref(), Some(&icc[..]));
    let mut pixels = vec![0; samples.len()];
    reader.next_frame(&mut pixels).unwrap();
    assert_eq!(pixels, samples);
    assert!(out.len() <= input.len());
}

#[test]
fn optimizing_garbage_is_an_error() {
    assert!(png::optimize(b"<html>not a png</html>").is_none());
    assert!(png::optimize(&[]).is_none());
}

#[test]
fn palette_levels_limit_colors_and_stay_close() {
    let (px, w, h) = gradient(120, 90, |x, _| if x < 60 { 255 } else { 100 });
    for (level, max, error) in [(1, 256, 12.0), (2, 64, 20.0)] {
        let out = png::encode(&px, w, h, level).unwrap();
        assert!(
            colors(&out) <= max,
            "level {level}: {} colors",
            colors(&out)
        );
        let (back, ..) = decode(&out, ImageFormat::Png);
        assert!(
            mean_error(&px, &back) < error,
            "level {level}: {}",
            mean_error(&px, &back)
        );
    }
}

#[test]
fn few_colors_survive_quantization_exactly() {
    let mut px = Vec::new();
    for i in 0..4096 {
        px.extend(if i % 3 == 0 {
            [11, 110, 79, 255]
        } else {
            [255, 254, 1, 60]
        });
    }
    let (palette, index) = quantize::quantize(&px, 64, 64, 256);
    assert_eq!(palette.len(), 2);
    let back: Vec<u8> = index.iter().flat_map(|&i| palette[i as usize]).collect();
    assert_eq!(back, px);
}

#[test]
fn gif_keeps_transparency_and_few_colors() {
    let mut px = [200, 10, 10, 255].repeat(50 * 20);
    px[..4].copy_from_slice(&[9, 9, 9, 0]);
    let (back, w, h) = decode(&gif::encode(&px, 50, 20).unwrap(), ImageFormat::Gif);
    assert_eq!((w, h), (50, 20));
    assert_eq!(back[3], 0);
    assert_eq!(back[4..8], [200, 10, 10, 255]);
}

#[test]
fn gif_handles_photos_and_translucency() {
    for (px, w, h) in samples() {
        let (back, bw, bh) = decode(&gif::encode(&px, w, h).unwrap(), ImageFormat::Gif);
        assert_eq!((bw, bh), (w, h));
        assert!(
            back.as_chunks::<4>()
                .0
                .iter()
                .all(|p| p[3] == 0 || p[3] == 255)
        );
    }
}

#[test]
fn tiff_is_exact() {
    for (px, w, h) in samples() {
        assert_eq!(
            decode(&tiff::encode(&px, w, h), ImageFormat::Tiff),
            (px, w, h)
        );
    }
}

#[test]
fn bmp_puts_white_under_transparency() {
    for (px, w, h) in samples() {
        let (back, bw, bh) = decode(&bmp::encode(&px, w, h), ImageFormat::Bmp);
        assert_eq!((bw, bh), (w, h));
        for (p, b) in px
            .as_chunks::<4>()
            .0
            .iter()
            .zip(back.as_chunks::<4>().0.iter())
        {
            for c in 0..3 {
                let expected = (p[c] as f32 * p[3] as f32 + 255.0 * (255 - p[3]) as f32) / 255.0;
                assert!((expected - b[c] as f32).abs() <= 1.0);
            }
        }
    }
}

#[test]
fn ico_holds_one_256_png() {
    let (px, w, h) = gradient(256, 256, |x, _| x as u8);
    let out = ico::encode(&px, w, h).unwrap();
    assert_eq!(out[..8], [0, 0, 1, 0, 1, 0, 0, 0]);
    assert_eq!(out[22..26], *b"\x89PNG");
    assert_eq!(visible(decode(&out, ImageFormat::Ico)), visible((px, w, h)));
}

#[test]
fn planes_are_full_range_bt709() {
    let px = [
        255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 7,
    ];
    let (planes, alpha) = yuv::planes(&px, 4, 1);
    assert_eq!(planes[0..4], [255, 0, 54, 18]);
    assert_eq!(planes[4..8], [128, 128, 99, 255]);
    assert_eq!(planes[8..12], [128, 128, 255, 116]);
    assert_eq!(planes[12..16], [255, 255, 255, 7]);
    assert!(alpha);
    assert!(!yuv::planes(&px[..12], 3, 1).1);
}

#[test]
fn more_colors_are_never_worse_on_smooth_dark_images() {
    let (w, h) = (200u32, 200u32);
    let px: Vec<u8> = (0..w * h)
        .flat_map(|i| {
            let (x, y) = (i % w, i / w);
            [(x / 8) as u8, (y / 7) as u8, ((x + y) / 11) as u8, 255]
        })
        .collect();
    let error = |level| {
        mean_error(
            &px,
            &decode(&png::encode(&px, w, h, level).unwrap(), ImageFormat::Png).0,
        )
    };
    assert!(error(1) < error(2), "{} {}", error(1), error(2));
    assert!(error(1) < 1.0, "{}", error(1));
}
