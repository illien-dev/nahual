//! The registry keys of the current user.

use std::io;
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::System::Registry::*;

pub struct Key(HKEY);

impl Key {
  pub fn create(path: &str) -> io::Result<Self> {
    let mut key = null_mut();
    check(unsafe {
      RegCreateKeyExW(
        HKEY_CURRENT_USER,
        place(path).as_ptr(),
        0,
        null(),
        REG_OPTION_NON_VOLATILE,
        KEY_SET_VALUE,
        null(),
        &mut key,
        null_mut(),
      )
    })?;
    Ok(Self(key))
  }

  pub fn open(path: &str) -> Option<Self> {
    let mut key = null_mut();
    check(unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, place(path).as_ptr(), 0, KEY_QUERY_VALUE, &mut key) }).ok()?;
    Some(Self(key))
  }

  /// Deletes one key and what is inside. The keys of other programs beside it are not touched.
  pub fn delete(path: &str) {
    unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, place(path).as_ptr()) };
  }

  pub fn text(&self, value: &str) -> Option<String> {
    let mut text = [0u16; 512];
    let mut size = size_of_val(&text) as u32;
    let read = unsafe {
      RegGetValueW(self.0, null(), wide(value).as_ptr(), RRF_RT_REG_SZ, null_mut(), text.as_mut_ptr().cast(), &mut size)
    };
    check(read).ok()?;
    Some(String::from_utf16_lossy(&text[..(size as usize / 2).saturating_sub(1)]))
  }

  pub fn number(&self, value: &str) -> Option<u32> {
    let (mut number, mut size) = (0u32, 4);
    let read = unsafe {
      RegGetValueW(self.0, null(), wide(value).as_ptr(), RRF_RT_REG_DWORD, null_mut(), (&raw mut number).cast(), &mut size)
    };
    check(read).ok()?;
    Some(number)
  }

  pub fn set_text(&self, value: &str, text: &str) -> io::Result<()> {
    let text = wide(text);
    check(unsafe { RegSetValueExW(self.0, wide(value).as_ptr(), 0, REG_SZ, text.as_ptr().cast(), size_of_val(&text[..]) as u32) })
  }

  pub fn set_number(&self, value: &str, number: u32) -> io::Result<()> {
    check(unsafe { RegSetValueExW(self.0, wide(value).as_ptr(), 0, REG_DWORD, (&raw const number).cast(), 4) })
  }
}

impl Drop for Key {
  fn drop(&mut self) {
    unsafe { RegCloseKey(self.0) };
  }
}

fn check(status: u32) -> io::Result<()> {
  if status == ERROR_SUCCESS { Ok(()) } else { Err(io::Error::from_raw_os_error(status as i32)) }
}

fn wide(text: &str) -> Vec<u16> {
  text.encode_utf16().chain([0]).collect()
}

/// Tests keep their keys somewhere else, so they never touch the ones of the person. The released program cannot.
fn place(path: &str) -> Vec<u16> {
  #[cfg(debug_assertions)]
  if let Ok(root) = std::env::var("NAHUAL_TEST_KEYS") {
    return wide(&format!(r"{root}\{path}"));
  }
  wide(path)
}
