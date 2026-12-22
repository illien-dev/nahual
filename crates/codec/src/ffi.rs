//! Plain C functions over linear memory, called from `codec.ts`. A worker runs one call at a time.

use std::cell::RefCell;

thread_local! {
    static OUT: RefCell<(Vec<u8>, bool)> = const { RefCell::new((Vec::new(), false)) };
}

#[unsafe(no_mangle)]
extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Runs an operation over the input made by `alloc`, which it frees. Returns 0 on failure.
///
/// # Safety
/// `ptr` and `len` must come from one `alloc` call.
#[unsafe(no_mangle)]
unsafe extern "C" fn run(op: u32, ptr: *mut u8, len: usize, w: u32, h: u32, level: u8) -> i32 {
    let input = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) };
    let mut flag = false;
    let out = match op {
        1 => crate::png::optimize(&input),
        2 => crate::png::encode(&input, w, h, level),
        3 => Some(crate::png::stored(&input, w, h)),
        4 => crate::gif::encode(&input, w, h),
        5 => Some(crate::tiff::encode(&input, w, h)),
        6 => Some(crate::bmp::encode(&input, w, h)),
        7 => crate::ico::encode(&input, w, h),
        8 => {
            let (planes, translucent) = crate::yuv::planes(&input, w as usize, h as usize);
            flag = translucent;
            Some(planes)
        }
        _ => None,
    };
    let done = out.is_some();
    OUT.set((out.unwrap_or_default(), flag));
    done as i32
}

#[unsafe(no_mangle)]
extern "C" fn out_ptr() -> *const u8 {
    OUT.with_borrow(|out| out.0.as_ptr())
}

#[unsafe(no_mangle)]
extern "C" fn out_len() -> usize {
    OUT.with_borrow(|out| out.0.len())
}

#[unsafe(no_mangle)]
extern "C" fn out_flag() -> i32 {
    OUT.with_borrow(|out| out.1 as i32)
}

#[unsafe(no_mangle)]
extern "C" fn release() {
    OUT.set((Vec::new(), false));
}
