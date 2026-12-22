//! Runs a program with a clipboard of its own, so tests never touch the one of the person using the computer.
//!
//! A clipboard belongs to a window station. Setting it for this process is not enough: what it starts goes back to the
//! station of the person unless it is named when starting it. Everything started from there stays there.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::StationsAndDesktops::*;
use windows_sys::Win32::System::Threading::*;

const GENERIC_ALL: u32 = 0x1000_0000;

/// Whether this process is already away from the person's desktop.
pub fn inside() -> bool {
  let name = unsafe { name_of(GetProcessWindowStation()) };
  !name.is_empty() && !name.eq_ignore_ascii_case("WinSta0")
}

/// Runs a command line in a private window station and gives its exit code.
pub fn run(command: &str) -> u32 {
  unsafe {
    let before = GetProcessWindowStation();
    let station = CreateWindowStationW(null(), 0, GENERIC_ALL, null());
    assert!(!station.is_null() && SetProcessWindowStation(station) != 0, "no private window station");
    let desktop = CreateDesktopW(wide("tests").as_ptr(), null(), null(), 0, GENERIC_ALL, null());
    SetProcessWindowStation(before);
    assert!(!desktop.is_null(), "no private desktop");

    let mut place = wide(&format!("{}\\tests", name_of(station)));
    let startup = STARTUPINFOW { cb: size_of::<STARTUPINFOW>() as u32, lpDesktop: place.as_mut_ptr(), ..std::mem::zeroed() };
    let mut process = std::mem::zeroed::<PROCESS_INFORMATION>();
    let started =
      CreateProcessW(null(), wide(command).as_mut_ptr(), null(), null(), 1, 0, null(), null(), &startup, &mut process);
    assert!(started != 0, "could not start {command}");
    WaitForSingleObject(process.hProcess, INFINITE);
    let mut code = 1;
    GetExitCodeProcess(process.hProcess, &mut code);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    CloseDesktop(desktop);
    CloseWindowStation(station);
    code
  }
}

unsafe fn name_of(object: HANDLE) -> String {
  let mut name = [0u16; 256];
  unsafe { GetUserObjectInformationW(object, UOI_NAME, name.as_mut_ptr().cast(), size_of_val(&name) as u32, null_mut()) };
  String::from_utf16_lossy(&name[..name.iter().position(|&c| c == 0).unwrap_or(0)])
}

fn wide(text: &str) -> Vec<u16> {
  text.encode_utf16().chain([0]).collect()
}
