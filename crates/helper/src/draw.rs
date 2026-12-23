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
  Copy,
  Check,
  Warning,
  /// Turned by some degrees.
  Busy(f32),
  Minimize,
  Close,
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
    let path = Path::round([x, y, w, h].map(|v| v * self.scale), radius * self.scale);
    unsafe {
      let mut brush = null_mut();
      GdipCreateSolidFill(0xff00_0000 | color, &mut brush);
      GdipFillPath(self.graphics, brush.cast(), path.0);
      GdipDeleteBrush(brush.cast());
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
      Icon::Copy => {
        let front = Path::round([at(7.0, x), at(7.0, y), 10.0 * unit, 10.0 * unit], 2.5 * unit);
        let back = Path::new();
        let arc =
          |cx: f32, cy: f32, start, sweep| back.arc([at(cx - 2.0, x), at(cy - 2.0, y), 4.0 * unit, 4.0 * unit], start, sweep);
        arc(11.2, 5.5, -26.6, -63.4);
        arc(5.5, 5.5, -90.0, -90.0);
        arc(5.5, 11.2, 180.0, -63.4);
        self.stroke(&front, 1.6 * size / 20.0, color);
        self.stroke(&back, 1.6 * size / 20.0, color);
      }
      Icon::Check => self.stroke(&line(&[[4.5, 10.5], [8.1, 14.1], [15.5, 6.1]]), 2.0 * size / 20.0, color),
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

  fn line(&self, [x1, y1, x2, y2]: [f32; 4]) {
    unsafe { GdipAddPathLine(self.0, x1, y1, x2, y2) };
  }
}

impl Drop for Path {
  fn drop(&mut self) {
    unsafe { GdipDeletePath(self.0) };
  }
}
