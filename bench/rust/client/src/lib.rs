//! The bench client plugin in Rust, same as plugin-client/main/client.c.
#![no_std]

use core::ffi::{c_char, c_void};

#[repr(C)]
pub struct Api {
    send_text: extern "C" fn(*const c_char),
    send_audio: extern "C" fn(*const u8, i32),
    now_us: extern "C" fn() -> i64,
    sleep_ms: extern "C" fn(i32),
    log: extern "C" fn(*const c_char),
}

#[repr(C)]
pub struct Plugin {
    magic: u32,
    on_event: extern "C" fn(i32, *const c_char, i32) -> i32,
    talk: extern "C" fn(),
}

const EV_REPLY_AUDIO: i32 = 3;
const EV_REPLY_END: i32 = 4;
const EV_NOTICE: i32 = 5;

static mut API: *const Api = core::ptr::null();
static mut FRAMES: i32 = 0;
static mut NOTICES: i32 = 0;

fn api() -> &'static Api {
    // SAFETY: app_main stores the pointer before the core calls any other plugin function.
    unsafe { &*API }
}

// The test voice frame, built at compile time: the plugin brings no memcpy or memset.
static OPUS: [u8; 120] = {
    let mut a = [0u8; 120];
    let mut i = 0;
    while i < 120 {
        a[i] = (i * 7) as u8;
        i += 1;
    }
    a
};

extern "C" fn talk() {
    unsafe { FRAMES = 0 };
    let a = api();
    (a.send_text)(c"{\"type\":\"talk.start\",\"format\":\"opus\"}".as_ptr());
    for _ in 0..25 {
        (a.send_audio)(OPUS.as_ptr(), OPUS.len() as i32);
        (a.sleep_ms)(40);
    }
    (a.send_text)(c"{\"type\":\"talk.end\"}".as_ptr());
}

extern "C" fn on_event(kind: i32, _text: *const c_char, _len: i32) -> i32 {
    match kind {
        EV_REPLY_AUDIO => unsafe { FRAMES += 1; 0 },
        EV_REPLY_END => 1,
        EV_NOTICE => unsafe { NOTICES += 1; 0 },
        _ => 0,
    }
}

// In .data (static mut), as in the C plugin: it holds function addresses, which the loader fixes at load time.
static mut PLUGIN: Plugin = Plugin { magic: 0x4C43_4B50, on_event, talk };

#[unsafe(no_mangle)]
pub extern "C" fn app_main(argc: i32, argv: *mut *mut c_void) -> i32 {
    if argc < 2 {
        return -1;
    }
    // SAFETY: argv[0] is the core's table and argv[1] the place where the core expects the plugin's address.
    unsafe {
        API = *argv as *const Api;
        *(*argv.add(1) as *mut *const Plugin) = core::ptr::addr_of!(PLUGIN);
    }
    0
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}
