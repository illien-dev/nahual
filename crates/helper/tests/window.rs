//! Uses the installer as a person would, on a desktop nobody sees.
#![cfg(windows)]
mod common;

use std::mem::zeroed;
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use common::*;
use windows_sys::Win32::Foundation::{HWND, RECT};
use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Storage::Xps::PrintWindow;
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::w;

struct Installer {
  child: std::process::Child,
  window: HWND,
}

impl Drop for Installer {
  fn drop(&mut self) {
    let _ = self.child.kill();
    let _ = self.child.wait();
  }
}

impl Installer {
  fn open(app: &Installed, args: &[&str]) -> Self {
    let child = app.0.command(args).spawn().unwrap();
    let mut window = null_mut();
    wait(|| {
      window = unsafe { FindWindowW(w!("NahualInstaller"), null()) };
      !window.is_null() && is_shown(window)
    });
    Self { child, window }
  }

  /// The visible texts, from top to bottom and from right to left.
  fn texts(&self) -> Vec<String> {
    let mut texts = Vec::new();
    let mut child = unsafe { GetWindow(self.window, GW_CHILD) };
    while !child.is_null() {
      let mut text = [0u16; 200];
      let length = unsafe { GetWindowTextW(child, text.as_mut_ptr(), 200) } as usize;
      if length > 0 && is_shown(child) {
        texts.push(String::from_utf16_lossy(&text[..length]));
      }
      child = unsafe { GetWindow(child, GW_HWNDNEXT) };
    }
    texts
  }

  fn expect(&self, spanish: &str, english: &str) {
    let expected = if unsafe { GetUserDefaultUILanguage() } & 0x3ff == 0x0a { spanish } else { english };
    let mut seen = Vec::new();
    let found = try_wait(|| {
      seen = self.texts();
      seen.iter().any(|text| text == expected)
    });
    assert!(found, "{expected} in {seen:?}");
  }

  fn focus(&self) -> HWND {
    unsafe {
      let mut info: GUITHREADINFO = zeroed();
      info.cbSize = size_of::<GUITHREADINFO>() as u32;
      GetGUIThreadInfo(GetWindowThreadProcessId(self.window, null_mut()), &mut info);
      assert!(!info.hwndFocus.is_null(), "something has the focus");
      info.hwndFocus
    }
  }

  /// Keys go to the control with the focus, as Windows does.
  fn press(&self, key: u16) {
    let focus = self.focus();
    unsafe {
      PostMessageW(focus, WM_KEYDOWN, key as usize, 0);
      PostMessageW(focus, WM_KEYUP, key as usize, 0xc000_0000);
    }
    if key == VK_TAB {
      wait(|| self.focus() != focus);
    }
  }

  /// Presses one of the two small buttons of the corner.
  fn click(&self, id: i32) {
    let button = unsafe { GetDlgItem(self.window, id) };
    assert!(!button.is_null() && is_shown(button));
    unsafe { PostMessageW(button, BM_CLICK, 0, 0) };
  }

  /// The color of one point, as `0xRRGGBB`. The point is the one of a screen at 100 %, whatever the density of this one.
  fn color(&self, x: i32, y: i32) -> u32 {
    unsafe {
      // Otherwise Windows gives this program the size the window would have at 100 %.
      SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
      let dpi = GetDpiForWindow(self.window) as i32;
      let [x, y] = [x, y].map(|v| (2 * v + 1) * dpi / 192);
      let mut area: RECT = zeroed();
      GetWindowRect(self.window, &mut area);
      let screen = GetDC(null_mut());
      let dc = CreateCompatibleDC(screen);
      let picture = CreateCompatibleBitmap(screen, area.right - area.left, area.bottom - area.top);
      let old = SelectObject(dc, picture);
      const EVERYTHING: u32 = 2;
      PrintWindow(self.window, dc, EVERYTHING);
      let color = GetPixel(dc, x, y);
      SelectObject(dc, old);
      DeleteObject(picture);
      DeleteDC(dc);
      ReleaseDC(null_mut(), screen);
      color.swap_bytes() >> 8
    }
  }

  fn closed(mut self) {
    assert!(try_wait(|| self.child.try_wait().unwrap().is_some()), "the window closes");
  }
}

/// `IsWindowVisible` is always false on a desktop that is not on a screen.
fn is_shown(window: HWND) -> bool {
  unsafe { GetWindowLongW(window, GWL_STYLE) as u32 & WS_VISIBLE != 0 }
}

fn try_wait(mut done: impl FnMut() -> bool) -> bool {
  let start = Instant::now();
  while start.elapsed() < Duration::from_secs(5) {
    if done() {
      return true;
    }
    std::thread::sleep(Duration::from_millis(10));
  }
  false
}

fn wait(done: impl FnMut() -> bool) {
  assert!(try_wait(done), "it took too long");
}

#[test]
fn installs_with_one_key_and_removes_with_another() {
  let Some(_desktop) = unseen_desktop() else { return };
  let app = Installed::new();

  let window = Installer::open(&app, &[]);
  window.expect("Instalar el asistente", "Install the helper");
  window.expect(
    "Solo para tu usuario. No pide permisos de administrador.",
    "Just for your user. No administrator permission needed.",
  );
  window.press(VK_RETURN);
  window.expect("Listo", "All set");
  assert!(app.folder().join("nahual-helper.exe").exists());
  window.press(VK_RETURN);
  window.closed();

  let window = Installer::open(&app, &[]);
  window.expect("El asistente ya está instalado", "The helper is already installed");
  window.press(VK_ESCAPE);
  window.closed();
  assert!(app.folder().exists(), "closing changes nothing");

  let window = Installer::open(&app, &["--uninstall"]);
  window.expect("El asistente ya está instalado", "The helper is already installed");
  window.press(VK_TAB);
  window.press(VK_SPACE);
  window.expect("El asistente se ha quitado", "The helper was removed");
  assert!(!app.folder().exists());
  assert_eq!(app.registry(CHROME, None), None);
  window.press(VK_SPACE);
  window.closed();
}

#[test]
fn a_failure_can_be_tried_again() {
  let Some(_desktop) = unseen_desktop() else { return };
  let app = Installed::new();
  // A file where the folder should be.
  std::fs::write(app.0.0.join("Programs"), "").unwrap();
  let window = Installer::open(&app, &[]);
  window.press(VK_RETURN);
  window.expect("No se pudo instalar", "Couldn’t install");
  std::fs::remove_file(app.0.0.join("Programs")).unwrap();
  window.press(VK_RETURN);
  window.expect("Listo", "All set");
  window.press(VK_ESCAPE);
  window.closed();
}

#[test]
fn removing_can_also_be_tried_again() {
  use std::os::windows::fs::OpenOptionsExt;
  let Some(_desktop) = unseen_desktop() else { return };
  let app = Installed::new();
  app.silent(&["--silent"]);
  // Nobody else can delete a file opened like this.
  let busy = std::fs::OpenOptions::new().read(true).share_mode(1).open(app.folder().join("nahual.helper.json")).unwrap();
  let window = Installer::open(&app, &["--uninstall"]);
  window.press(VK_TAB);
  window.press(VK_SPACE);
  window.expect("No se pudo quitar", "Couldn’t remove");
  assert!(app.registry(UNINSTALL, Some("UninstallString")).is_some(), "Windows still lists it");
  drop(busy);
  window.press(VK_RETURN);
  window.expect("El asistente se ha quitado", "The helper was removed");
  assert!(!app.folder().exists());
  assert_eq!(app.registry(UNINSTALL, None), None);
  window.press(VK_ESCAPE);
  window.closed();
}

#[test]
fn nothing_of_the_window_is_the_one_of_windows() {
  let Some(_desktop) = unseen_desktop() else { return };
  let app = Installed::new();
  let window = Installer::open(&app, &[]);
  unsafe {
    let (mut outside, mut inside): (RECT, RECT) = zeroed();
    GetWindowRect(window.window, &mut outside);
    GetClientRect(window.window, &mut inside);
    assert_eq!(
      (outside.right - outside.left, outside.bottom - outside.top),
      (inside.right, inside.bottom),
      "no frame or title bar"
    );
    let point = (outside.left + 30) as u16 as isize | ((outside.top + 12) as isize) << 16;
    assert_eq!(SendMessageW(window.window, WM_NCHITTEST, 0, point), HTCAPTION as isize, "it can be moved");
  }
  window.click(101);
  wait(|| unsafe { IsIconic(window.window) } != 0);
  unsafe { PostMessageW(window.window, WM_SYSCOMMAND, SC_RESTORE as usize, 0) };
  wait(|| unsafe { IsIconic(window.window) } == 0);
  // The main button still has the focus.
  window.press(VK_RETURN);
  window.expect("Listo", "All set");
  window.click(IDCANCEL);
  window.closed();
}

#[test]
fn it_is_dark_when_windows_is() {
  let Some(_desktop) = unseen_desktop() else { return };
  for (light, color) in [(1, 0xffffff), (0, 0x221d2c)] {
    let app = Installed::new();
    app.set_number(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", light);
    let window = Installer::open(&app, &[]);
    let found = try_wait(|| window.color(150, 14) == color);
    assert!(found, "{:x}", window.color(150, 14));
  }
}

#[test]
fn the_logo_takes_its_shape_and_loses_it_when_removed() {
  let Some(_desktop) = unseen_desktop() else { return };
  let app = Installed::new();
  app.set_number(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
  app.silent(&["--silent"]);
  let window = Installer::open(&app, &[]);
  // Inside the ear, and well inside the left half, also when the logo is at rest: near its edge it only passed in motion.
  let points = || (window.color(229, 68), window.color(200, 95));
  assert!(try_wait(|| points() == (0x17131f, 0x17131f)), "{:x?}", points());
  assert!(try_wait(|| window.color(182, 84) == 0xff9e1b), "{:x}", window.color(182, 84));
  window.press(VK_TAB);
  window.press(VK_RETURN);
  window.expect("El asistente se ha quitado", "The helper was removed");
  assert!(try_wait(|| points() == (0xffecd1, 0x17131f)), "{:x?}", points());
}
