//! The installer: one window with one decision. Everything that can be seen is drawn here, also the title bar. The texts
//! and buttons are still controls of Windows underneath, so the keyboard and screen readers work as in any other program.

use std::cell::{Cell, OnceCell, RefCell};
use std::mem::zeroed;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Dwm::*;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::SystemInformation::GetTickCount64;
use windows_sys::Win32::UI::Controls::*;
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::w;

use crate::draw::{Canvas, GdiPlus, Icon, Pose};
use crate::install;
use crate::name::{NAME, VERSION};
use crate::registry::Key;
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

const WIDTH: i32 = 420;
const HEIGHT: i32 = 328;
const MARGIN: i32 = 32;
const TILE: i32 = 64;
const TILE_TOP: i32 = 52;
const BUTTON_TOP: i32 = 230;
const BUTTON_HEIGHT: i32 = 48;
/// The two small buttons of the corner.
const CORNER: [i32; 2] = [36, 32];

/// The colors of `extension/src/shared/palette.css`, as `0xRRGGBB`.
struct Palette {
  back: u32,
  ink: u32,
  mute: u32,
  edge: u32,
  hover: u32,
  accent: u32,
  accent_hover: u32,
  /// On top of the accent.
  on: u32,
  tint: u32,
  /// Lines: the accent cannot be seen on white.
  strong: u32,
  error: u32,
  error_tint: u32,
}

const LIGHT: Palette = Palette {
  back: 0xffffff,
  ink: 0x17131f,
  mute: 0x645c6e,
  edge: 0xd9cdbc,
  hover: 0xefe6d9,
  accent: 0xff9e1b,
  accent_hover: 0xffb347,
  on: 0x17131f,
  tint: 0xffecd1,
  strong: 0x8f4a00,
  error: 0xb3261e,
  error_tint: 0xfbe4e1,
};

const DARK: Palette = Palette {
  back: 0x221d2c,
  ink: 0xfbf6ef,
  mute: 0xb9b0c4,
  edge: 0x51485f,
  hover: 0x3a3348,
  accent: 0xff9e1b,
  accent_hover: 0xffb347,
  on: 0x17131f,
  tint: 0x40301f,
  strong: 0xff9e1b,
  error: 0xf2a29b,
  error_tint: 0x4a2623,
};

/// The colors the person chose for the programs of Windows.
fn palette() -> &'static Palette {
  let theme = Key::open(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
  if theme.and_then(|key| key.number("AppsUseLightTheme")) == Some(0) { &DARK } else { &LIGHT }
}

/// The person can turn off the animations of Windows.
fn moves() -> bool {
  let mut on = 1;
  unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut on).cast(), 0) };
  on != 0
}

/// Shows `&` as it is.
const SS_NOPREFIX: u32 = 0x80;
const SS_CENTER: u32 = 1;

const PRIMARY: i32 = IDOK;
const SECONDARY: i32 = 100;
/// Escape also sends this one.
const CLOSE: i32 = IDCANCEL;
const MINIMIZE: i32 = 101;
/// Moves what is drawn in the tile.
const MOVE: usize = 1;
/// How long the window takes to appear and the logo to change, in milliseconds.
const RISE: f32 = 450.0;
const CHANGE: f32 = 700.0;
/// Installing in less than this shows no sign of waiting.
const WAIT: f32 = 300.0;
/// Sent by the thread that installs when it ends.
const FINISHED: u32 = WM_APP;

struct Window {
  state: Cell<State>,
  /// When it came to that state.
  since: Cell<u64>,
  /// The person wants to see things move.
  moves: bool,
  dpi: Cell<u32>,
  colors: &'static Palette,
  background: HBRUSH,
  /// Windows 10 leaves the window without corners or edge, so it draws its own edge.
  square: bool,
  /// The title, the text, the note, the buttons and the name of the program.
  fonts: RefCell<[HFONT; 5]>,
  hover: Cell<HWND>,
  title: HWND,
  text: HWND,
  note: HWND,
  primary: HWND,
  secondary: HWND,
  minimize: HWND,
  close: HWND,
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
    let colors = palette();
    let background = CreateSolidBrush(bgr(colors.back));
    let class = WNDCLASSW {
      style: 0,
      lpfnWndProc: Some(on_message),
      cbClsExtra: 0,
      cbWndExtra: 0,
      hInstance: instance,
      hIcon: LoadIconW(instance, std::ptr::without_provenance(1)),
      hCursor: LoadCursorW(null_mut(), IDC_ARROW),
      hbrBackground: background,
      lpszMenuName: null(),
      lpszClassName: w!("NahualInstaller"),
    };
    RegisterClassW(&class);
    // It says it has a title bar to keep the shadow, the taskbar and the keys of any window, and then takes its place.
    let style = WS_POPUP | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
    let window = CreateWindowExW(
      WS_EX_CONTROLPARENT,
      class.lpszClassName,
      wide(strings().product).as_ptr(),
      style,
      0,
      0,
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
    let button = |id, style| {
      let button = child(WC_BUTTONW, style | BS_OWNERDRAW as u32, id);
      SetWindowSubclass(button, Some(on_button_message), 0, 0);
      button
    };
    let parts = Window {
      state: Cell::new(state),
      since: Cell::new(0),
      moves: moves(),
      dpi: Cell::new(GetDpiForWindow(window)),
      colors,
      background,
      square: !round(window, colors),
      fonts: RefCell::new([null_mut(); 5]),
      hover: Cell::new(null_mut()),
      title: child(WC_STATICW, SS_NOPREFIX | SS_CENTER, 0),
      text: child(WC_STATICW, SS_NOPREFIX | SS_CENTER, 0),
      note: child(WC_STATICW, SS_NOPREFIX | SS_CENTER, 0),
      secondary: button(SECONDARY, WS_TABSTOP),
      primary: button(PRIMARY, WS_TABSTOP),
      minimize: button(MINIMIZE, WS_VISIBLE),
      close: button(CLOSE, WS_VISIBLE),
    };
    if window.is_null() {
      return;
    }
    for (button, name) in [(parts.minimize, strings().minimize), (parts.close, strings().close)] {
      SetWindowTextW(button, wide(name).as_ptr());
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
      let new = [font(22, FW_SEMIBOLD), font(14, FW_NORMAL), font(12, FW_NORMAL), font(14, FW_SEMIBOLD), font(12, FW_SEMIBOLD)];
      for (control, font) in [(self.title, 0), (self.text, 1), (self.note, 2), (self.primary, 3), (self.secondary, 3)] {
        SendMessageW(control, WM_SETFONT, new[font] as usize, 1);
      }
      for old in self.fonts.replace(new) {
        DeleteObject(old);
      }
      let flags = SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED;
      SetWindowPos(window, null_mut(), 0, 0, self.px(WIDTH), self.px(HEIGHT), flags);
    }
  }

  fn show(&self, window: HWND, state: State) {
    self.state.set(state);
    self.since.set(unsafe { GetTickCount64() });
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
    unsafe {
      self.arrange();
      SetTimer(window, MOVE, 15, None);
      if state != State::Working {
        SetFocus(self.primary);
      }
      InvalidateRect(window, null(), 1);
    }
  }

  fn arrange(&self) {
    let place = |control, x, y, w, h| unsafe {
      SetWindowPos(control, null_mut(), self.px(x), self.px(y), self.px(w), self.px(h), SWP_NOZORDER | SWP_NOACTIVATE);
    };
    let width = WIDTH - 2 * MARGIN;
    place(self.title, MARGIN, 132, width, 32);
    place(self.text, MARGIN, 168, width, 42);
    place(self.note, MARGIN, BUTTON_TOP + BUTTON_HEIGHT + 12, width, 18);
    let both = self.state.get() == State::Installed;
    let half = (width - 10) / 2;
    place(self.secondary, MARGIN, BUTTON_TOP, half, BUTTON_HEIGHT);
    let (left, width) = if both { (MARGIN + half + 10, half) } else { (MARGIN, width) };
    place(self.primary, left, BUTTON_TOP, width, BUTTON_HEIGHT);
    let [width, height] = CORNER;
    place(self.close, WIDTH - 8 - width, 8, width, height);
    place(self.minimize, WIDTH - 10 - 2 * width, 8, width, height);
  }

  fn elapsed(&self) -> f32 {
    (unsafe { GetTickCount64() } - self.since.get()) as f32
  }

  /// The logo is asleep until the helper is there.
  fn pose(&self) -> Pose {
    let time = if self.moves { self.elapsed() } else { f32::MAX };
    let (risen, time) = match self.state.get() {
      State::Installed => (time / RISE, time - RISE),
      State::Done => (1.0, time),
      State::Removed => (1.0, CHANGE - 2.0 * time),
      State::Ready => (time / RISE, 0.0),
      _ => (1.0, 0.0),
    };
    let part = |start: f32, end: f32| ((time - start) / (end - start)).clamp(0.0, 1.0);
    let slow = |t: f32| 1.0 - (1.0 - t).powi(3);
    // Goes a little too far and comes back.
    let jump = |t: f32| 1.0 + 2.7 * (t - 1.0).powi(3) + 1.7 * (t - 1.0).powi(2);
    Pose {
      risen: slow(risen.min(1.0)),
      shut: part(0.0, 140.0),
      split: jump(part(180.0, 560.0)),
      ear: slow(part(260.0, CHANGE)),
      slit: slow(part(260.0, 600.0)),
    }
  }

  /// Draws out of sight first, so what moves does not blink.
  fn paint(&self, window: HWND) {
    let c = self.colors;
    unsafe {
      let mut paint = zeroed();
      let screen = BeginPaint(window, &mut paint);
      let mut all = zeroed();
      GetClientRect(window, &mut all);
      let dc = CreateCompatibleDC(screen);
      let picture = CreateCompatibleBitmap(screen, all.right, all.bottom);
      let old_picture = SelectObject(dc, picture);
      FillRect(dc, &all, self.background);

      let canvas = Canvas::new(dc, self.dpi.get());
      let (x, y, size) = ((WIDTH - TILE) as f32 / 2.0, TILE_TOP as f32, TILE as f32);
      let sign = |icon, background, color| {
        canvas.fill([x, y, size, size], 14.5, background);
        canvas.icon(icon, [x + 16.0, y + 16.0], 32.0, color);
      };
      match self.state.get() {
        State::Working if self.elapsed() > WAIT => {
          sign(Icon::Busy((GetTickCount64() * 2 / 5 % 360) as f32), c.tint, c.strong);
        }
        State::Failed | State::NotRemoved => sign(Icon::Warning, c.error_tint, c.error),
        State::Removed => canvas.logo([x, y], size, &self.pose(), c.tint, c.ink),
        _ => canvas.logo([x, y], size, &self.pose(), c.accent, c.on),
      }
      drop(canvas);

      let old_font = SelectObject(dc, self.fonts.borrow()[4]);
      SetBkMode(dc, TRANSPARENT as i32);
      SetTextColor(dc, bgr(c.mute));
      let (at, side) = (self.px(8) + (self.px(CORNER[1]) - self.px(16)) / 2, self.px(16));
      let logo = LoadImageW(GetModuleHandleW(null()), std::ptr::without_provenance(1), IMAGE_ICON, side, side, LR_SHARED);
      DrawIconEx(dc, self.px(20), at, logo, side, side, 0, null_mut(), DI_NORMAL);
      let mut bar = RECT { left: self.px(44), top: self.px(8), right: self.px(WIDTH / 2), bottom: self.px(8 + CORNER[1]) };
      DrawTextW(dc, wide(NAME).as_ptr(), -1, &mut bar, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(dc, old_font);
      if self.square {
        let edge = CreateSolidBrush(bgr(c.edge));
        FrameRect(dc, &all, edge);
        DeleteObject(edge);
      }

      BitBlt(screen, 0, 0, all.right, all.bottom, dc, 0, 0, SRCCOPY);
      SelectObject(dc, old_picture);
      DeleteObject(picture);
      DeleteDC(dc);
      EndPaint(window, &paint);
    }
  }

  fn paint_button(&self, item: &DRAWITEMSTRUCT) {
    let c = self.colors;
    let dpi = self.dpi.get();
    let primary = item.hwndItem == self.primary;
    let hover = self.hover.get() == item.hwndItem || item.itemState & ODS_SELECTED != 0;
    let to_units = |v: i32| v as f32 * 96.0 / dpi as f32;
    let area = [0.0, 0.0, to_units(item.rcItem.right), to_units(item.rcItem.bottom)];
    unsafe {
      FillRect(item.hDC, &item.rcItem, self.background);
      let canvas = Canvas::new(item.hDC, dpi);
      let color = match (primary, hover) {
        (true, false) => c.accent,
        (true, true) => c.accent_hover,
        (false, false) => c.back,
        (false, true) => c.hover,
      };
      if item.hwndItem == self.close || item.hwndItem == self.minimize {
        canvas.fill(area, 8.0, color);
        let icon = if item.hwndItem == self.close { Icon::Close } else { Icon::Minimize };
        return canvas.icon(icon, [(area[2] - 16.0) / 2.0, (area[3] - 16.0) / 2.0], 16.0, if hover { c.ink } else { c.mute });
      }
      canvas.fill(area, 10.0, color);
      if !primary {
        canvas.outline(area, 10.0, 1.0, c.edge);
      }
      if item.itemState & (ODS_FOCUS | ODS_NOFOCUSRECT) == ODS_FOCUS {
        let [x, y, w, h] = area;
        canvas.outline([x + 3.0, y + 3.0, w - 6.0, h - 6.0], 7.0, 2.0, if primary { c.on } else { c.strong });
      }
      drop(canvas);
      let old = SelectObject(item.hDC, self.fonts.borrow()[3]);
      SetBkMode(item.hDC, TRANSPARENT as i32);
      SetTextColor(item.hDC, bgr(if primary { c.on } else { c.ink }));
      let (text, length) = text_of(item.hwndItem);
      let mut area = item.rcItem;
      DrawTextW(item.hDC, text.as_ptr(), length, &mut area, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(item.hDC, old);
    }
  }

  fn click(&self, window: HWND, button: i32) {
    match (self.state.get(), button) {
      (_, MINIMIZE) => unsafe {
        // The keyboard finds the main button when the window comes back.
        SetFocus(self.primary);
        ShowWindow(window, SW_MINIMIZE);
      },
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
  match message {
    // The whole window is ours, also where Windows would draw its title bar.
    WM_NCCALCSIZE | WM_NCPAINT => return 0,
    WM_NCACTIVATE => return unsafe { DefWindowProcW(window, message, wide, -1) },
    _ => {}
  }
  let handled = with(|w| unsafe {
    match message {
      // It can be moved from anywhere without buttons.
      WM_NCHITTEST => return Some(HTCAPTION as LRESULT),
      WM_ERASEBKGND => return Some(1),
      WM_TIMER => {
        let (left, top) = (w.px((WIDTH - TILE) / 2), w.px(TILE_TOP));
        InvalidateRect(window, &RECT { left, top, right: left + w.px(TILE), bottom: top + w.px(TILE) }, 0);
        if w.state.get() != State::Working && (!w.moves || w.elapsed() > RISE + CHANGE) {
          KillTimer(window, MOVE);
        }
      }
      WM_PAINT => w.paint(window),
      WM_DRAWITEM => w.paint_button(&*(long as *const DRAWITEMSTRUCT)),
      WM_CTLCOLORSTATIC => {
        let control = long as HWND;
        SetTextColor(wide as HDC, bgr(if control == w.title { w.colors.ink } else { w.colors.mute }));
        SetBkColor(wide as HDC, bgr(w.colors.back));
        return Some(w.background as LRESULT);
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

/// Asks for round corners, an edge and a shadow. Windows 10 only gives the shadow, and only to windows with some frame.
fn round(window: HWND, colors: &Palette) -> bool {
  unsafe {
    let set = |attribute: i32, value: u32| DwmSetWindowAttribute(window, attribute as u32, (&raw const value).cast(), 4) >= 0;
    if set(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND as u32) {
      return set(DWMWA_BORDER_COLOR, bgr(colors.edge));
    }
    DwmExtendFrameIntoClientArea(window, &MARGINS { cxLeftWidth: 0, cxRightWidth: 0, cyTopHeight: 1, cyBottomHeight: 0 });
    false
  }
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
