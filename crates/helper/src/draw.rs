//! Smooth shapes with GDI+, which every Windows has. Text is drawn by the controls themselves.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Graphics::Gdi::HDC;
use windows_sys::Win32::Graphics::GdiPlus::*;

pub struct GdiPlus(usize);

impl GdiPlus {
  pub fn start() -> Self {
    let input =
      GdiplusStartupInput { GdiplusVersion: 1, DebugEventCallback: 0, SuppressBackgroundThread: 0, SuppressExternalCodecs: 0 };
    let mut token = 0;
    unsafe { GdiplusStartup(&mut token, &input, null_mut()) };
    Self(token)
  }
}

impl Drop for GdiPlus {
  fn drop(&mut self) {
    unsafe { GdiplusShutdown(self.0) };
  }
}

/// Coordinates and sizes for a screen with a certain density. Colors are `0xRRGGBB`.
pub struct Canvas {
  graphics: *mut GpGraphics,
  scale: f32,
}

pub enum Icon {
  Warning,
  /// Turned by some degrees.
  Busy(f32),
  Minimize,
  Close,
}

/// How far each part of the logo has gone, from 0 to 1. The first drawing is a full moon with round eyes.
pub struct Pose {
  pub risen: f32,
  pub split: f32,
  pub shut: f32,
  pub ear: f32,
  pub slit: f32,
}

impl Canvas {
  pub fn new(dc: HDC, dpi: u32) -> Self {
    let mut graphics = null_mut();
    unsafe {
      GdipCreateFromHDC(dc, &mut graphics);
      GdipSetSmoothingMode(graphics, SmoothingModeAntiAlias);
      GdipSetPixelOffsetMode(graphics, PixelOffsetModeHalf);
    }
    Self { graphics, scale: dpi as f32 / 96.0 }
  }

  pub fn fill(&self, [x, y, w, h]: [f32; 4], radius: f32, color: u32) {
    self.paint(&Path::round([x, y, w, h].map(|v| v * self.scale), radius * self.scale), 0xff00_0000 | color);
  }

  fn paint(&self, path: &Path, color: u32) {
    unsafe {
      let mut brush = null_mut();
      GdipCreateSolidFill(color, &mut brush);
      GdipFillPath(self.graphics, brush.cast(), path.0);
      GdipDeleteBrush(brush.cast());
    }
  }

  /// The logo on its tile. The numbers are the ones of `brand/logo/nahual-symbol-color.svg`, 256 units wide.
  pub fn logo(&self, [x, y]: [f32; 2], size: f32, pose: &Pose, tile: u32, ink: u32) {
    self.fill([x, y, size, size], size * 58.0 / 256.0, tile);
    let unit = size / 256.0 * self.scale;
    let grown = 0.8 * (0.8 + 0.2 * pose.risen);
    // From the middle of the moon, which is a little below the middle of the tile.
    let up = 17.0 * (1.0 - pose.split);
    let at = |px: f32, py: f32| {
      [x * self.scale + (128.0 + (px - 128.0) * grown) * unit, y * self.scale + (141.6 + (py - up - 145.0) * grown) * unit]
    };
    let oval = |path: &Path, cx: f32, cy: f32, rx: f32, ry: f32, start, sweep| {
      let [left, top] = at(cx - rx, cy - ry);
      path.arc([left, top, 2.0 * rx * grown * unit, 2.0 * ry * grown * unit], start, sweep);
    };
    let curve = |path: &Path, points: [[f32; 2]; 4]| path.curve(points.map(|[px, py]| at(px, py)));
    let apart = 7.0 * (1.0 - pose.split);
    let ink = ((255.0 * pose.risen) as u32) << 24 | ink;
    let tile = 0xff00_0000 | tile;

    let left = Path::new();
    oval(&left, 121.0 + apart, 145.0, 98.0, 98.0, 90.0, 180.0);
    self.paint(&left, ink);
    let right = Path::new();
    oval(&right, 135.0 - apart, 145.0, 98.0, 98.0, 270.0, 180.0);
    self.paint(&right, ink);
    if pose.ear > 0.0 {
      // From the center of the moon, which hides it whole at first: it comes out of the face.
      let out = 0.64 + 0.36 * pose.ear;
      let grow = |[px, py]: [f32; 2]| [135.0 - apart + (px - 135.0) * out, 145.0 + (py - 145.0) * out];
      let ear = Path::new();
      curve(&ear, [[160.9, 50.5], [174.4, 54.2], [181.6, 55.9], [194.8, 44.9]].map(grow));
      let [cx, cy] = grow([224.0, 32.2]);
      oval(&ear, cx, cy, 9.0 * out, 9.0 * out, 230.0, 130.0);
      let [[x1, y1], [x2, y2]] = [[233.0, 145.0], [215.0, 145.0]].map(grow).map(|[px, py]| at(px, py));
      ear.line([x1, y1, x2, y2]);
      self.paint(&ear, ink);
    }
    for (cx, open) in [(75.0 + apart, 1.0), (181.0 - apart, 1.0 - pose.shut)] {
      if open > 0.0 {
        let eye = Path::new();
        oval(&eye, cx, 140.0, 16.0, 16.0 * open, 0.0, 360.0);
        self.paint(&eye, tile);
      }
    }
    if pose.slit > 0.0 {
      let slit = Path::new();
      for side in [1.0, -1.0] {
        let point = |across: f32, down: f32| [181.0 - apart + across * side, 140.0 + down * side * pose.slit];
        curve(&slit, [point(0.0, -25.0), point(13.3, -11.0), point(13.3, 11.0), point(0.0, 25.0)]);
      }
      self.paint(&slit, tile);
    }
  }

  pub fn outline(&self, [x, y, w, h]: [f32; 4], radius: f32, width: f32, color: u32) {
    let inset = width / 2.0;
    let area = [x + inset, y + inset, w - width, h - width].map(|v| v * self.scale);
    self.stroke(&Path::round(area, (radius - inset) * self.scale), width, color);
  }

  /// A drawing of 20 × 20 units, the same ones the extension uses.
  pub fn icon(&self, icon: Icon, [x, y]: [f32; 2], size: f32, color: u32) {
    let unit = size / 20.0 * self.scale;
    let at = |v: f32, start: f32| start * self.scale + v * unit;
    let line = |points: &[[f32; 2]]| {
      let path = Path::new();
      for pair in points.windows(2) {
        path.line([at(pair[0][0], x), at(pair[0][1], y), at(pair[1][0], x), at(pair[1][1], y)]);
      }
      path
    };
    match icon {
      Icon::Busy(angle) => {
        let arc = Path::new();
        arc.arc([at(3.0, x), at(3.0, y), 14.0 * unit, 14.0 * unit], angle, 100.0);
        self.stroke(&arc, 2.0 * size / 20.0, color);
      }
      Icon::Minimize => self.stroke(&line(&[[4.0, 10.0], [16.0, 10.0]]), 1.6 * size / 20.0, color),
      Icon::Close => {
        for path in [line(&[[5.0, 5.0], [15.0, 15.0]]), line(&[[15.0, 5.0], [5.0, 15.0]])] {
          self.stroke(&path, 1.6 * size / 20.0, color);
        }
      }
      Icon::Warning => {
        let circle = Path::new();
        circle.arc([at(3.0, x), at(3.0, y), 14.0 * unit, 14.0 * unit], 0.0, 360.0);
        for path in [circle, line(&[[10.0, 6.4], [10.0, 10.6]]), line(&[[10.0, 13.6], [10.0, 13.65]])] {
          self.stroke(&path, 1.8 * size / 20.0, color);
        }
      }
    }
  }

  fn stroke(&self, path: &Path, width: f32, color: u32) {
    unsafe {
      let mut pen = null_mut();
      GdipCreatePen1(0xff00_0000 | color, width * self.scale, UnitPixel, &mut pen);
      GdipSetPenLineCap197819(pen, LineCapRound, LineCapRound, DashCapRound);
      GdipSetPenLineJoin(pen, LineJoinRound);
      GdipDrawPath(self.graphics, pen, path.0);
      GdipDeletePen(pen);
    }
  }
}

impl Drop for Canvas {
  fn drop(&mut self) {
    unsafe { GdipDeleteGraphics(self.graphics) };
  }
}

struct Path(*mut GpPath);

impl Path {
  fn new() -> Self {
    let mut path = null_mut();
    unsafe { GdipCreatePath(FillModeWinding, &mut path) };
    debug_assert_ne!(path.cast_const(), null());
    Self(path)
  }

  fn round([x, y, w, h]: [f32; 4], radius: f32) -> Self {
    let path = Self::new();
    let d = radius * 2.0;
    path.arc([x, y, d, d], 180.0, 90.0);
    path.arc([x + w - d, y, d, d], 270.0, 90.0);
    path.arc([x + w - d, y + h - d, d, d], 0.0, 90.0);
    path.arc([x, y + h - d, d, d], 90.0, 90.0);
    unsafe { GdipClosePathFigure(path.0) };
    path
  }

  fn arc(&self, [x, y, w, h]: [f32; 4], start: f32, sweep: f32) {
    unsafe { GdipAddPathArc(self.0, x, y, w, h, start, sweep) };
  }

  fn curve(&self, [a, b, c, d]: [[f32; 2]; 4]) {
    unsafe { GdipAddPathBezier(self.0, a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]) };
  }

  fn line(&self, [x1, y1, x2, y2]: [f32; 4]) {
    unsafe { GdipAddPathLine(self.0, x1, y1, x2, y2) };
  }
}

impl Drop for Path {
  fn drop(&mut self) {
    unsafe { GdipDeletePath(self.0) };
  }
}

#[cfg(test)]
mod tests {
  use std::mem::zeroed;

  use windows_sys::Win32::Graphics::Gdi::*;

  use super::*;

  #[test]
  fn the_ear_grows_out_of_the_face() {
    const TILE: u32 = 0xff9e1b;
    const INK: u32 = 0x17131f;
    let _gdi = GdiPlus::start();
    unsafe {
      let dc = CreateCompatibleDC(null_mut());
      let mut info: BITMAPINFO = zeroed();
      info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
      (info.bmiHeader.biWidth, info.bmiHeader.biHeight) = (256, 256);
      (info.bmiHeader.biPlanes, info.bmiHeader.biBitCount) = (1, 32);
      let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut null_mut(), null_mut(), 0);
      let before = SelectObject(dc, bitmap);
      // In the units of the logo, once the halves are apart.
      let color = |ear: f32, x: f32, y: f32| {
        let pose = Pose { risen: 1.0, split: 1.0, shut: 1.0, ear, slit: 0.0 };
        Canvas::new(dc, 96).logo([0.0, 0.0], 256.0, &pose, TILE, INK);
        let [x, y] = [128.0 + (x - 128.0) * 0.8, 141.6 + (y - 145.0) * 0.8];
        GetPixel(dc, x as i32, y as i32).swap_bytes() >> 8
      };
      let (top, side) = ((202.0, 61.0), (231.0, 112.0));
      assert_eq!([top, side].map(|(x, y)| color(0.01, x, y)), [TILE; 2], "it starts hidden");
      assert_eq!([top, side].map(|(x, y)| color(0.3, x, y)), [INK, TILE], "it leaves by the top, not by the side");
      assert_eq!([top, side].map(|(x, y)| color(1.0, x, y)), [INK; 2], "it ends whole");
      SelectObject(dc, before);
      DeleteObject(bitmap);
      DeleteDC(dc);
    }
  }
}
