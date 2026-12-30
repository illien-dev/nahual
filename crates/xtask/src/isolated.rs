//! Runs a program with a clipboard of its own, so tests never touch the one of the person using the computer.
//!
//! A clipboard belongs to a window station. Setting it for this process is not enough: what it starts goes back to the
//! station of the person unless it is named when starting it. Everything started from there stays there.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::StationsAndDesktops::*;
use windows_sys::Win32::System::Threading::*;

const GENERIC_ALL: u32 = 0x1000_0000;

const DESKTOP: &str = "nahual-tests";

/// Whether this process has a clipboard of its own.
pub fn has_own_clipboard() -> bool {
  let name = unsafe { name_of(GetProcessWindowStation()) };
  !name.is_empty() && !name.eq_ignore_ascii_case("WinSta0")
}

/// Whether the windows of this process are out of sight.
#[allow(dead_code, reason = "the tests of the helper use it")]
pub fn is_unseen() -> bool {
  unsafe { name_of(GetThreadDesktop(GetCurrentThreadId())) == DESKTOP }
}

/// Runs a command line with a private clipboard and gives its exit code. Windows are not even drawn there.
pub fn run(command: &str) -> u32 {
  unsafe {
    let before = GetProcessWindowStation();
    let station = CreateWindowStationW(null(), 0, GENERIC_ALL, null());
    assert!(!station.is_null() && SetProcessWindowStation(station) != 0, "no private window station");
    let code = std::panic::catch_unwind(|| run_unseen(command));
    SetProcessWindowStation(before);
    CloseWindowStation(station);
    code.unwrap_or_else(|e| std::panic::resume_unwind(e))
  }
}

/// Runs a command line on a desktop nobody sees, with the clipboard of this process. Its windows are drawn as usual.
pub fn run_unseen(command: &str) -> u32 {
  unsafe {
    let desktop = CreateDesktopW(wide(DESKTOP).as_ptr(), null(), null(), 0, GENERIC_ALL, null());
    assert!(!desktop.is_null(), "no desktop for the tests");
    let mut place = wide(&format!("{}\\{DESKTOP}", name_of(GetProcessWindowStation())));
    let startup = STARTUPINFOW { cb: size_of::<STARTUPINFOW>() as u32, lpDesktop: place.as_mut_ptr(), ..std::mem::zeroed() };
    let mut process = std::mem::zeroed::<PROCESS_INFORMATION>();
    let mut command_line = wide(command);
    let started = CreateProcessW(null(), command_line.as_mut_ptr(), null(), null(), 1, 0, null(), null(), &startup, &mut process);
    assert!(started != 0, "could not start {command}");
    WaitForSingleObject(process.hProcess, INFINITE);
    let mut code = 1;
    GetExitCodeProcess(process.hProcess, &mut code);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    CloseDesktop(desktop);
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
