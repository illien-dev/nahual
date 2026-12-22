use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::{copy_nonoverlapping, null, null_mut};
use std::thread::sleep;
use std::time::Duration;

use windows_sys::Win32::Foundation::{GlobalFree, POINT};
use windows_sys::Win32::System::DataExchange::*;
use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
use windows_sys::Win32::System::Ole::{CF_HDROP, DROPEFFECT_COPY};
use windows_sys::Win32::UI::Shell::DROPFILES;
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE};
use windows_sys::w;

const ATTEMPTS: u32 = 10;
const PAUSE: Duration = Duration::from_millis(10);

/// Puts a file on the clipboard as if it had been copied in Explorer. An SVG is also offered as a drawing.
pub fn copy_file(path: &Path, svg: Option<&[u8]>) -> bool {
  let Some(clipboard) = Clipboard::open() else { return false };
  let copied = clipboard.set(u32::from(CF_HDROP), &[&drop_list(path)]);
  clipboard.set(unsafe { RegisterClipboardFormatW(w!("Preferred DropEffect")) }, &[&DROPEFFECT_COPY.to_le_bytes()]);
  if let Some(svg) = svg {
    clipboard.set(unsafe { RegisterClipboardFormatW(w!("image/svg+xml")) }, &[svg, b"\0"]);
  }
  copied
}

/// A header followed by the path and an empty one that ends the list.
fn drop_list(path: &Path) -> Vec<u8> {
  const HEADER: usize = size_of::<DROPFILES>();
  let header = DROPFILES { pFiles: HEADER as u32, pt: POINT { x: 0, y: 0 }, fNC: 0, fWide: 1 };
  let mut list = unsafe { std::mem::transmute::<DROPFILES, [u8; HEADER]>(header) }.to_vec();
  list.extend(path.as_os_str().encode_wide().chain([0, 0]).flat_map(u16::to_le_bytes));
  list
}

/// The open and empty clipboard. It needs a window of its own: without one, Windows refuses what is written after emptying it.
struct Clipboard(*mut c_void);

impl Clipboard {
  fn open() -> Option<Self> {
    unsafe {
      let window = CreateWindowExW(0, w!("STATIC"), null(), 0, 0, 0, 0, 0, HWND_MESSAGE, null_mut(), null_mut(), null());
      for attempt in 0..ATTEMPTS {
        // Another program may be using it for a moment.
        if attempt > 0 {
          sleep(PAUSE);
        }
        if OpenClipboard(window) != 0 {
          let clipboard = Self(window);
          return (EmptyClipboard() != 0).then_some(clipboard);
        }
      }
      DestroyWindow(window);
      None
    }
  }

  fn set(&self, format: u32, parts: &[&[u8]]) -> bool {
    unsafe {
      let memory = GlobalAlloc(GMEM_MOVEABLE, parts.iter().map(|p| p.len()).sum());
      let mut target = GlobalLock(memory).cast::<u8>();
      if target.is_null() {
        return false;
      }
      for part in parts {
        copy_nonoverlapping(part.as_ptr(), target, part.len());
        target = target.add(part.len());
      }
      GlobalUnlock(memory);
      let set = !SetClipboardData(format, memory).is_null();
      // Once accepted, the memory belongs to Windows.
      if !set {
        GlobalFree(memory);
      }
      set
    }
  }
}

impl Drop for Clipboard {
  fn drop(&mut self) {
    unsafe {
      CloseClipboard();
      DestroyWindow(self.0);
    }
  }
}
