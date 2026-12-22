//! The installer: one window with one decision. The texts and buttons are controls of Windows, so the keyboard and
//! screen readers work as in any other program; only their looks are ours.

use std::cell::{Cell, OnceCell, RefCell};
use std::mem::zeroed;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Controls::*;
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::w;

use crate::draw::{Canvas, GdiPlus, Icon};
use crate::install;
use crate::name::VERSION;
use crate::strings::strings;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum State {
  Ready,
  Working,
  Done,
  Failed,
  Installed,
  Removed,
  NotRemoved,
}

const WIDTH: i32 = 440;
const HEIGHT: i32 = 190;
const MARGIN: i32 = 24;
const TILE: i32 = 52;
const TEXT_LEFT: i32 = MARGIN + TILE + 18;
const BUTTON_TOP: i32 = HEIGHT - MARGIN - BUTTON_HEIGHT;
const BUTTON_HEIGHT: i32 = 44;

const WHITE: u32 = 0xffffff;
const INK: u32 = 0x16191d;
const TEXT: u32 = 0x4a525a;
const MUTE: u32 = 0x59626a;
const EDGE: u32 = 0xcdd4d8;
const HOVER: u32 = 0xeef1f2;
const ACCENT: u32 = 0x0b6e4f;
const ACCENT_HOVER: u32 = 0x085a40;
const TINT: u32 = 0xdcebe5;
const ERROR: u32 = 0xb3261e;
const ERROR_TINT: u32 = 0xfbe4e1;

/// Shows `&` as it is.
const SS_NOPREFIX: u32 = 0x80;

const PRIMARY: i32 = IDOK;
const SECONDARY: i32 = 100;
/// Sent by the thread that installs when it ends.
const FINISHED: u32 = WM_APP;

struct Window {
  state: Cell<State>,
  dpi: Cell<u32>,
  /// Texts of 20, 14 and 12 pixels, and the one of the buttons.
  fonts: RefCell<[HFONT; 4]>,
  hover: Cell<HWND>,
  title: HWND,
  text: HWND,
  note: HWND,
  progress: HWND,
  primary: HWND,
  secondary: HWND,
}

thread_local! {
  static WINDOW: OnceCell<Window> = const { OnceCell::new() };
}

fn with<T>(run: impl FnOnce(&Window) -> T) -> Option<T> {
  WINDOW.with(|window| window.get().map(run))
}

pub fn run(state: State) {
  let _drawing = GdiPlus::start();
  unsafe {
    let instance = GetModuleHandleW(null());
    let class = WNDCLASSW {
      style: 0,
      lpfnWndProc: Some(on_message),
      cbClsExtra: 0,
      cbWndExtra: 0,
      hInstance: instance,
      hIcon: LoadIconW(instance, std::ptr::without_provenance(1)),
      hCursor: LoadCursorW(null_mut(), IDC_ARROW),
      hbrBackground: GetStockObject(WHITE_BRUSH),
      lpszMenuName: null(),
      lpszClassName: w!("NahualInstaller"),
    };
    RegisterClassW(&class);
    let controls = INITCOMMONCONTROLSEX { dwSize: size_of::<INITCOMMONCONTROLSEX>() as u32, dwICC: ICC_PROGRESS_CLASS };
    InitCommonControlsEx(&controls);
    let style = WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
    let window = CreateWindowExW(
      WS_EX_CONTROLPARENT,
      class.lpszClassName,
      wide(strings().product).as_ptr(),
      style,
      CW_USEDEFAULT,
      CW_USEDEFAULT,
      WIDTH,
      HEIGHT,
      null_mut(),
      null_mut(),
      instance,
      null(),
    );
    let child = |class, style, id: i32| {
      let id = std::ptr::without_provenance_mut(id as usize);
      CreateWindowExW(0, class, null(), WS_CHILD | style, 0, 0, 0, 0, window, id, instance, null())
    };
    let button = |id| {
      let button = child(WC_BUTTONW, WS_TABSTOP | BS_OWNERDRAW as u32, id);
      SetWindowSubclass(button, Some(on_button_message), 0, 0);
      button
    };
    let parts = Window {
      state: Cell::new(state),
      dpi: Cell::new(GetDpiForWindow(window)),
      fonts: RefCell::new([null_mut(); 4]),
      hover: Cell::new(null_mut()),
      title: child(WC_STATICW, SS_NOPREFIX, 0),
      text: child(WC_STATICW, SS_NOPREFIX, 0),
      progress: child(PROGRESS_CLASSW, PBS_MARQUEE, 0),
      note: child(WC_STATICW, SS_NOPREFIX, 0),
      secondary: button(SECONDARY),
      primary: button(PRIMARY),
    };
    if window.is_null() {
      return;
    }
    WINDOW.with(|cell| _ = cell.set(parts));
    with(|w| w.scale(window));
    center(window);
    with(|w| w.show(window, state));
    ShowWindow(window, SW_SHOWNORMAL);
    SetForegroundWindow(window);

    let mut message = zeroed();
    while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
      if IsDialogMessageW(window, &message) == 0 {
        TranslateMessage(&message);
        DispatchMessageW(&message);
      }
    }
  }
}

impl Window {
  fn px(&self, value: i32) -> i32 {
    (value * self.dpi.get() as i32 + 48) / 96
  }

  /// Makes the fonts for the density of the screen.
  fn scale(&self, window: HWND) {
    unsafe {
      let mut metrics: NONCLIENTMETRICSW = zeroed();
      metrics.cbSize = size_of::<NONCLIENTMETRICSW>() as u32;
      SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, metrics.cbSize, (&raw mut metrics).cast(), 0, self.dpi.get());
      let font = |size: i32, weight: u32| {
        CreateFontIndirectW(&LOGFONTW { lfHeight: -self.px(size), lfWeight: weight as i32, ..metrics.lfMessageFont })
      };
      let new = [font(20, FW_SEMIBOLD), font(14, FW_NORMAL), font(12, FW_NORMAL), font(14, FW_SEMIBOLD)];
      for (control, font) in [(self.title, 0), (self.text, 1), (self.note, 2), (self.primary, 3), (self.secondary, 3)] {
        SendMessageW(control, WM_SETFONT, new[font] as usize, 1);
      }
      for old in self.fonts.replace(new) {
        DeleteObject(old);
      }
      let mut area = RECT { left: 0, top: 0, right: self.px(WIDTH), bottom: self.px(HEIGHT) };
      let style = GetWindowLongW(window, GWL_STYLE) as u32;
      AdjustWindowRectExForDpi(&mut area, style, 0, WS_EX_CONTROLPARENT, self.dpi.get());
      let (width, height) = (area.right - area.left, area.bottom - area.top);
      SetWindowPos(window, null_mut(), 0, 0, width, height, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
  }

  fn show(&self, window: HWND, state: State) {
    self.state.set(state);
    let t = strings();
    let version = format!("{} {}", t.version, install::installed_version().as_deref().unwrap_or(VERSION));
    let (title, text, note, primary, secondary) = match state {
      State::Ready => (t.ready, t.ready_text, t.ready_note, t.install, ""),
      State::Working => (t.working, "", "", "", ""),
      State::Done => (t.done, t.done_text, "", t.close, ""),
      State::Failed => (t.error, t.error_text, "", t.retry, ""),
      State::NotRemoved => (t.not_removed, t.error_text, "", t.retry, ""),
      State::Installed => (t.installed, &*version, "", t.close, t.remove),
      State::Removed => (t.removed, t.removed_text, "", t.close, ""),
    };
    for (control, text) in
      [(self.title, title), (self.text, text), (self.note, note), (self.primary, primary), (self.secondary, secondary)]
    {
      unsafe {
        SetWindowTextW(control, wide(text).as_ptr());
        ShowWindow(control, if text.is_empty() { SW_HIDE } else { SW_SHOW });
      }
    }
    let working = state == State::Working;
    unsafe {
      ShowWindow(self.progress, if working { SW_SHOW } else { SW_HIDE });
      SendMessageW(self.progress, PBM_SETMARQUEE, usize::from(working), 20);
      self.arrange();
      if !working {
        SetFocus(self.primary);
      }
      InvalidateRect(window, null(), 1);
    }
  }

  fn arrange(&self) {
    let place = |control, x, y, w, h| unsafe {
      SetWindowPos(control, null_mut(), self.px(x), self.px(y), self.px(w), self.px(h), SWP_NOZORDER | SWP_NOACTIVATE);
    };
    let text_width = WIDTH - TEXT_LEFT - MARGIN;
    place(self.title, TEXT_LEFT, 18, text_width, 28);
    place(self.text, TEXT_LEFT, 52, text_width, 42);
    place(self.progress, TEXT_LEFT, 62, text_width, 6);
    let mut right = WIDTH - MARGIN;
    for button in [self.primary, self.secondary] {
      let width = self.text_width(button) + 44;
      place(button, right - width, BUTTON_TOP, width, BUTTON_HEIGHT);
      right -= width + 10;
    }
    let right = if self.state.get() == State::Ready { right } else { MARGIN };
    place(self.note, MARGIN, BUTTON_TOP + 5, (right - MARGIN - 10).max(0), 36);
  }

  fn text_width(&self, button: HWND) -> i32 {
    unsafe {
      let dc = GetDC(button);
      let old = SelectObject(dc, self.fonts.borrow()[3]);
      let (text, length) = text_of(button);
      let mut size = SIZE { cx: 0, cy: 0 };
      GetTextExtentPoint32W(dc, text.as_ptr(), length, &mut size);
      SelectObject(dc, old);
      ReleaseDC(button, dc);
      (size.cx as u32 * 96).div_ceil(self.dpi.get()) as i32
    }
  }

  fn paint(&self, window: HWND) {
    unsafe {
      let mut paint = zeroed();
      let canvas = Canvas::new(BeginPaint(window, &mut paint), self.dpi.get());
      let (background, color, icon) = match self.state.get() {
        State::Done => (ACCENT, WHITE, Icon::Check),
        State::Failed | State::NotRemoved => (ERROR_TINT, ERROR, Icon::Warning),
        _ => (TINT, ACCENT, Icon::Copy),
      };
      let (x, y) = (MARGIN as f32, 20.0);
      canvas.fill([x, y, TILE as f32, TILE as f32], 14.0, background);
      canvas.icon(icon, [x + 13.0, y + 13.0], 26.0, color);
      drop(canvas);
      EndPaint(window, &paint);
    }
  }

  fn paint_button(&self, item: &DRAWITEMSTRUCT) {
    let dpi = self.dpi.get();
    let primary = item.hwndItem == self.primary;
    let hover = self.hover.get() == item.hwndItem || item.itemState & ODS_SELECTED != 0;
    let to_units = |v: i32| v as f32 * 96.0 / dpi as f32;
    let area = [0.0, 0.0, to_units(item.rcItem.right), to_units(item.rcItem.bottom)];
    unsafe {
      FillRect(item.hDC, &item.rcItem, GetStockObject(WHITE_BRUSH));
      let canvas = Canvas::new(item.hDC, dpi);
      let color = match (primary, hover) {
        (true, false) => ACCENT,
        (true, true) => ACCENT_HOVER,
        (false, false) => WHITE,
        (false, true) => HOVER,
      };
      canvas.fill(area, 8.0, color);
      if !primary {
        canvas.outline(area, 8.0, 1.0, EDGE);
      }
      if item.itemState & (ODS_FOCUS | ODS_NOFOCUSRECT) == ODS_FOCUS {
        let [x, y, w, h] = area;
        canvas.outline([x + 3.0, y + 3.0, w - 6.0, h - 6.0], 5.0, 2.0, if primary { WHITE } else { ACCENT });
      }
      drop(canvas);
      let old = SelectObject(item.hDC, self.fonts.borrow()[3]);
      SetBkMode(item.hDC, TRANSPARENT as i32);
      SetTextColor(item.hDC, bgr(if primary { WHITE } else { INK }));
      let (text, length) = text_of(item.hwndItem);
      let mut area = item.rcItem;
      DrawTextW(item.hDC, text.as_ptr(), length, &mut area, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(item.hDC, old);
    }
  }

  fn click(&self, window: HWND, button: i32) {
    match (self.state.get(), button) {
      (State::Working, _) => {}
      (State::Ready | State::Failed, PRIMARY) => {
        self.show(window, State::Working);
        let window = window as usize;
        std::thread::spawn(move || {
          let state = if install::install().is_ok() { State::Done } else { State::Failed };
          unsafe { PostMessageW(window as HWND, FINISHED, state as usize, 0) };
        });
      }
      (State::Installed, SECONDARY) | (State::NotRemoved, PRIMARY) => {
        self.show(window, if install::uninstall().is_ok() { State::Removed } else { State::NotRemoved });
      }
      _ => unsafe { _ = DestroyWindow(window) },
    }
  }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wide: WPARAM, long: LPARAM) -> LRESULT {
  let handled = with(|w| unsafe {
    match message {
      WM_PAINT => w.paint(window),
      WM_DRAWITEM => w.paint_button(&*(long as *const DRAWITEMSTRUCT)),
      WM_CTLCOLORSTATIC => {
        let control = long as HWND;
        let color = if control == w.title {
          INK
        } else if control == w.note {
          MUTE
        } else {
          TEXT
        };
        SetTextColor(wide as HDC, bgr(color));
        SetBkColor(wide as HDC, bgr(WHITE));
        return Some(GetStockObject(WHITE_BRUSH) as LRESULT);
      }
      // Enter presses the button that has the focus.
      DM_GETDEFID => {
        let id = GetDlgCtrlID(GetFocus());
        let id = if id == SECONDARY { SECONDARY } else { PRIMARY };
        return Some((DC_HASDEFID << 16 | id as u32) as LRESULT);
      }
      WM_COMMAND => w.click(window, (wide & 0xffff) as i32),
      FINISHED => w.show(window, if wide == State::Done as usize { State::Done } else { State::Failed }),
      WM_DPICHANGED => {
        w.dpi.set((wide & 0xffff) as u32);
        w.scale(window);
        let area = &*(long as *const RECT);
        SetWindowPos(window, null_mut(), area.left, area.top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        w.arrange();
        InvalidateRect(window, null(), 1);
      }
      WM_DESTROY => PostQuitMessage(0),
      _ => return None,
    }
    Some(0)
  });
  handled.flatten().unwrap_or_else(|| unsafe { DefWindowProcW(window, message, wide, long) })
}

/// Follows the pointer: buttons drawn by the program do not know when it is over them.
unsafe extern "system" fn on_button_message(
  button: HWND,
  message: u32,
  wide: WPARAM,
  long: LPARAM,
  _: usize,
  _: usize,
) -> LRESULT {
  with(|w| unsafe {
    let hover = match message {
      WM_MOUSEMOVE if w.hover.get() != button => {
        let mut track =
          TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: button, dwHoverTime: 0 };
        TrackMouseEvent(&mut track);
        button
      }
      WM_MOUSELEAVE => null_mut(),
      _ => return,
    };
    w.hover.set(hover);
    InvalidateRect(button, null(), 0);
  });
  unsafe { DefSubclassProc(button, message, wide, long) }
}

/// Puts the window in the middle of the screen where it is.
fn center(window: HWND) {
  unsafe {
    let mut monitor = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..zeroed() };
    GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &mut monitor);
    let mut area = zeroed();
    GetWindowRect(window, &mut area);
    let work = monitor.rcWork;
    let x = (work.left + work.right - (area.right - area.left)) / 2;
    let y = (work.top + work.bottom - (area.bottom - area.top)) / 2;
    SetWindowPos(window, null_mut(), x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER);
  }
}

/// The text of a control and its length. GDI reads the text even when the length is 0, so it always points to something.
fn text_of(window: HWND) -> ([u16; 128], i32) {
  let mut text = [0; 128];
  let length = unsafe { GetWindowTextW(window, text.as_mut_ptr(), text.len() as i32) };
  (text, length)
}

const fn bgr(rgb: u32) -> COLORREF {
  rgb.swap_bytes() >> 8
}

fn wide(text: &str) -> Vec<u16> {
  text.encode_utf16().chain([0]).collect()
}
