//! Palette reduction with alpha: median cut, k-means and error diffusion.

use std::collections::HashMap;

type Vec4 = [f32; 4];

/// How much an error in red, green, blue or alpha is noticed.
const WEIGHT: Vec4 = [0.8, 1.1, 0.6, 1.0];
/// Full diffusion hides banding a little better but can outweigh the lossless file on smooth photos.
const DIFFUSION: f32 = 0.35;

/// Returns at most `max` colors and one index per pixel.
pub fn quantize(rgba: &[u8], w: usize, h: usize, max: usize) -> (Vec<[u8; 4]>, Vec<u8>) {
    debug_assert_eq!(rgba.len(), w * h * 4);
    if let Some(exact) = few_colors(rgba, max) {
        return exact;
    }
    let grid = Grid {
        opaque: crate::opaque(rgba),
    };
    let clear = rgba.chunks_exact(4).any(|p| p[3] == 0);
    let bins = histogram(rgba, grid);
    let mut centers = median_cut(&bins, max - clear as usize);
    for _ in 0..if bins.len() > 100_000 { 1 } else { 4 } {
        refine(&bins, &mut centers);
    }
    let mut palette: Vec<[u8; 4]> = centers.iter().map(to_color).collect();
    if clear {
        palette.insert(0, [0; 4]);
    }
    let index = dither(rgba, w, &palette, grid, clear);
    (palette, index)
}

fn few_colors(rgba: &[u8], max: usize) -> Option<(Vec<[u8; 4]>, Vec<u8>)> {
    let mut seen = HashMap::new();
    let mut palette = Vec::new();
    let mut index = Vec::with_capacity(rgba.len() / 4);
    let mut last = ([0; 4], None);
    for p in rgba.chunks_exact(4) {
        let mut color: [u8; 4] = p.try_into().unwrap();
        if color[3] == 0 {
            color = [0; 4];
        }
        if last.1.is_none() || last.0 != color {
            let next = palette.len();
            let i = *seen.entry(color).or_insert(next);
            if i == next {
                if next == max {
                    return None;
                }
                palette.push(color);
            }
            last = (color, Some(i as u8));
        }
        index.push(last.1.unwrap());
    }
    Some((palette, index))
}

/// Cells that group similar colors: 6 bits per channel when opaque, else 5 plus 4 of alpha.
#[derive(Clone, Copy)]
struct Grid {
    opaque: bool,
}

impl Grid {
    fn len(self) -> usize {
        if self.opaque { 1 << 18 } else { 1 << 19 }
    }

    fn cell(self, [r, g, b, a]: [u8; 4]) -> usize {
        let [r, g, b, a] = [r as usize, g as usize, b as usize, a as usize];
        if self.opaque {
            (r >> 2) << 12 | (g >> 2) << 6 | b >> 2
        } else {
            (r >> 3) << 14 | (g >> 3) << 9 | (b >> 3) << 4 | a >> 4
        }
    }
}

struct Bin {
    at: Vec4,
    weight: f32,
}

/// Premultiplied and weighted, so distance follows what is seen.
fn to_vec([r, g, b, a]: [f32; 4]) -> Vec4 {
    let k = a / 255.0;
    [
        r * k * WEIGHT[0],
        g * k * WEIGHT[1],
        b * k * WEIGHT[2],
        a * WEIGHT[3],
    ]
}

fn to_color(v: &Vec4) -> [u8; 4] {
    let a = v[3] / WEIGHT[3];
    let k = 255.0 / a.max(1.0);
    [
        v[0] / WEIGHT[0] * k,
        v[1] / WEIGHT[1] * k,
        v[2] / WEIGHT[2] * k,
        a.max(1.0),
    ]
    .map(|c| c.round() as u8)
}

fn histogram(rgba: &[u8], grid: Grid) -> Vec<Bin> {
    let mut sums = vec![[0u64; 5]; grid.len()];
    for p in rgba.chunks_exact(4).filter(|p| p[3] > 0) {
        let color: [u8; 4] = p.try_into().unwrap();
        let sum = &mut sums[grid.cell(color)];
        for (s, c) in sum.iter_mut().zip(color) {
            *s += c as u64;
        }
        sum[4] += 1;
    }
    let bin = |s: &[u64; 5]| {
        let n = s[4] as f32;
        Bin {
            at: to_vec([
                s[0] as f32 / n,
                s[1] as f32 / n,
                s[2] as f32 / n,
                s[3] as f32 / n,
            ]),
            weight: n,
        }
    };
    sums.iter().filter(|s| s[4] > 0).map(bin).collect()
}

struct Cut {
    range: std::ops::Range<usize>,
    mean: Vec4,
    axis: usize,
    error: f32,
}

fn measure(order: &[u32], bins: &[Bin], range: std::ops::Range<usize>) -> Cut {
    let (mut n, mut sum, mut square) = (0f64, [0f64; 4], [0f64; 4]);
    for &i in &order[range.clone()] {
        let bin = &bins[i as usize];
        let weight = bin.weight as f64;
        n += weight;
        for c in 0..4 {
            let v = bin.at[c] as f64;
            sum[c] += weight * v;
            square[c] += weight * v * v;
        }
    }
    let variance: Vec<f64> = (0..4).map(|c| square[c] - sum[c] * sum[c] / n).collect();
    let axis = (0..4)
        .max_by(|&a, &b| variance[a].total_cmp(&variance[b]))
        .unwrap();
    let error = if range.len() < 2 {
        0.0
    } else {
        variance.iter().sum::<f64>() as f32
    };
    Cut {
        range,
        mean: sum.map(|s| (s / n) as f32),
        axis,
        error,
    }
}

fn median_cut(bins: &[Bin], max: usize) -> Vec<Vec4> {
    let mut order: Vec<u32> = (0..bins.len() as u32).collect();
    let mut cuts = vec![measure(&order, bins, 0..bins.len())];
    while cuts.len() < max {
        let worst = (0..cuts.len())
            .max_by(|&a, &b| cuts[a].error.total_cmp(&cuts[b].error))
            .unwrap();
        if cuts[worst].error <= 0.0 {
            break;
        }
        let Cut {
            range, mean, axis, ..
        } = cuts.swap_remove(worst);
        let part = &mut order[range.clone()];
        let mut middle = 0;
        for i in 0..part.len() {
            if bins[part[i] as usize].at[axis] <= mean[axis] {
                part.swap(i, middle);
                middle += 1;
            }
        }
        let middle = range.start + middle.clamp(1, range.len() - 1);
        cuts.push(measure(&order, bins, range.start..middle));
        cuts.push(measure(&order, bins, middle..range.end));
    }
    cuts.into_iter().map(|c| c.mean).collect()
}

fn nearest(at: &Vec4, centers: &[Vec4]) -> usize {
    let mut best = (f32::MAX, 0);
    for (i, c) in centers.iter().enumerate() {
        let d: f32 = (0..4).map(|k| (at[k] - c[k]) * (at[k] - c[k])).sum();
        if d < best.0 {
            best = (d, i);
        }
    }
    best.1
}

fn refine(bins: &[Bin], centers: &mut [Vec4]) {
    let mut sums = vec![[0f64; 5]; centers.len()];
    for bin in bins {
        let sum = &mut sums[nearest(&bin.at, centers)];
        for c in 0..4 {
            sum[c] += (bin.at[c] * bin.weight) as f64;
        }
        sum[4] += bin.weight as f64;
    }
    for (center, sum) in centers.iter_mut().zip(sums).filter(|(_, s)| s[4] > 0.0) {
        *center = std::array::from_fn(|c| (sum[c] / sum[4]) as f32);
    }
}

/// Floyd–Steinberg, alternating the direction of each row.
fn dither(rgba: &[u8], w: usize, palette: &[[u8; 4]], grid: Grid, clear: bool) -> Vec<u8> {
    let centers: Vec<Vec4> = palette
        .iter()
        .skip(clear as usize)
        .map(|c| to_vec(c.map(f32::from)))
        .collect();
    let mut cache = vec![(0u32, 0u8); 1 << 16];
    let mut index = vec![0; rgba.len() / 4];
    let mut errors = [vec![[0f32; 4]; w + 2], vec![[0f32; 4]; w + 2]];
    for (y, row) in rgba.chunks_exact(w * 4).enumerate() {
        let [here, below] = &mut errors;
        below.fill([0.0; 4]);
        for step in 0..w {
            let (x, ahead, behind) = if y % 2 == 0 {
                (step, step + 2, step)
            } else {
                (w - 1 - step, w - 1 - step, w + 1 - step)
            };
            let color: [u8; 4] = row[x * 4..x * 4 + 4].try_into().unwrap();
            if color[3] == 0 {
                continue;
            }
            let carried = here[x + 1];
            let mut wanted: [f32; 4] =
                std::array::from_fn(|c| color[c] as f32 + carried[c] * DIFFUSION);
            wanted[3] = if grid.opaque { 255.0 } else { wanted[3] };
            let wanted = wanted.map(|v| v.clamp(0.0, 255.0));
            let wanted = [wanted[0], wanted[1], wanted[2], wanted[3].max(1.0)];
            let rounded = wanted.map(|v| (v + 0.5) as u8);
            let key = u32::from_le_bytes(rounded);
            let slot = &mut cache[(key.wrapping_mul(0x9E37_79B1) >> 16) as usize];
            // Alpha is never 0 here, so an empty slot matches no color.
            if slot.0 != key {
                *slot = (
                    key,
                    (nearest(&to_vec(rounded.map(f32::from)), &centers) + clear as usize) as u8,
                );
            }
            index[y * w + x] = slot.1;
            let chosen = palette[slot.1 as usize];
            for c in 0..4 {
                let error = wanted[c] - chosen[c] as f32;
                here[ahead][c] += error * (7.0 / 16.0);
                below[behind][c] += error * (3.0 / 16.0);
                below[x + 1][c] += error * (5.0 / 16.0);
                below[ahead][c] += error * (1.0 / 16.0);
            }
        }
        errors.swap(0, 1);
    }
    index
}
