//! The bench workload in Rust, line by line the same as common/workload.c: the checksums must match.
#![no_std]

use core::ffi::c_void;

const W: i32 = 240;
const H: i32 = 240;

#[repr(C)]
pub struct Api {
    fill: extern "C" fn(fb: *mut u16, x: i32, y: i32, w: i32, h: i32, c: u16),
}

#[repr(C)]
pub struct Io {
    api: *const Api,
    frame: Option<extern "C" fn(*const Api, *mut u16, u32) -> u32>,
    compute: Option<extern "C" fn(u32) -> u32>,
    hang: Option<extern "C" fn()>,
}

static FONT: [[u8; 7]; 16] = [
    [14, 17, 19, 21, 25, 17, 14], [4, 12, 4, 4, 4, 4, 14], [14, 17, 1, 2, 4, 8, 31], [31, 2, 4, 2, 1, 17, 14],
    [2, 6, 10, 18, 31, 2, 2], [31, 16, 30, 1, 1, 17, 14], [6, 8, 16, 30, 17, 17, 14], [31, 1, 2, 4, 8, 8, 8],
    [14, 17, 17, 14, 17, 17, 14], [14, 17, 17, 15, 1, 2, 12], [14, 17, 17, 31, 17, 17, 17], [30, 17, 17, 30, 17, 17, 30],
    [14, 17, 16, 16, 16, 17, 14], [30, 17, 17, 17, 17, 17, 30], [31, 16, 16, 30, 16, 16, 31], [31, 16, 16, 30, 16, 16, 16],
];
static FONT_WEIGHT: [u32; 16] = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8, 9, 7, 9, 3];

fn glyph(fb: &mut [u16], x: i32, y: i32, k: i32, c: u16) {
    for r in 0..7 {
        for b in 0..5 {
            if FONT[(k & 15) as usize][r] & (16 >> b) != 0 {
                let px = x + b * 2;
                let py = y + r as i32 * 2;
                if px >= 0 && py >= 0 && px + 1 < W && py + 1 < H {
                    let i = (py * W + px) as usize;
                    fb[i] = c;
                    fb[i + 1] = c;
                    fb[i + W as usize] = c;
                    fb[i + W as usize + 1] = c;
                }
            }
        }
    }
}

fn circle(fb: &mut [u16], cx: i32, cy: i32, r: i32, c: u16) {
    for y in -r..=r {
        for x in -r..=r {
            if x * x + y * y <= r * r {
                let px = cx + x;
                let py = cy + y;
                if px >= 0 && py >= 0 && px < W && py < H {
                    fb[(py * W + px) as usize] = c;
                }
            }
        }
    }
}

extern "C" fn frame(api: *const Api, fb: *mut u16, n: u32) -> u32 {
    // SAFETY: the core passes a 240x240 frame and its function table, valid during the call.
    let (api, fb) = unsafe { (&*api, core::slice::from_raw_parts_mut(fb, (W * H) as usize)) };
    for y in 0..H {
        let c = ((((y as u32).wrapping_add(n)) & 31) << 11 | (((y / 4) & 63) as u32) << 5 | 8) as u16;
        fb[(y * W) as usize..((y + 1) * W) as usize].fill(c);
    }
    let blink = (n % 3) as i32;
    circle(fb, 120, 100, 50, 0xFFE0);
    circle(fb, 100, 90, 8 + blink, 0x0000);
    circle(fb, 140, 90, 8 + blink, 0x0000);
    let mouth = 125 + (n % 5) as i32;
    for x in 95..145 {
        fb[(mouth * W + x) as usize] = 0xF800;
    }
    for i in 0..8 {
        (api.fill)(fb.as_mut_ptr(), 20 + i * 4, 170, 90, 44, 0x07E0 + i as u16);
    }
    for i in 0..8 {
        (api.fill)(fb.as_mut_ptr(), 130 + i, 170, 90, 44, 0x001F + i as u16);
    }
    for l in 0..3 {
        for k in 0..18 {
            glyph(fb, 6 + k * 13, 4 + l * 16, (k + l).wrapping_add(n as i32), 0xFFFF);
        }
    }
    let mut s: u32 = 0;
    let mut i = 0;
    while i < (W * H) as usize {
        s = s.wrapping_mul(31).wrapping_add(fb[i] as u32);
        i += 97;
    }
    s
}

static mut CRC_TABLE: [u32; 256] = [0; 256];
static mut TABLE_READY: bool = false;

extern "C" fn compute(n: u32) -> u32 {
    // SAFETY: the plugin runs on a single task; the table is filled once and only read afterwards.
    let table = unsafe { &mut *core::ptr::addr_of_mut!(CRC_TABLE) };
    unsafe {
        if !TABLE_READY {
            for i in 0..256u32 {
                let mut c = i;
                for _ in 0..8 {
                    c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
                }
                table[i as usize] = c;
            }
            TABLE_READY = true;
        }
    }
    let mut crc: u32 = 0xFFFF_FFFF;
    let mut x: u32 = n.wrapping_mul(2_654_435_761);
    for _ in 0..20000 {
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        crc = table[((crc ^ x) & 0xFF) as usize] ^ (crc >> 8);
        crc = crc.wrapping_add(FONT_WEIGHT[((x >> 8) & 15) as usize]);
    }
    !crc
}

extern "C" fn hang() {
    loop {
        core::hint::spin_loop();
    }
}

/// The entry point the loader calls: hands the plugin's functions to the core.
#[unsafe(no_mangle)]
pub extern "C" fn app_main(argc: i32, argv: *mut *mut c_void) -> i32 {
    if argc < 1 {
        return -1;
    }
    // SAFETY: the core passes in argv[0] the address of the Io struct, which lives as long as the plugin is loaded.
    let io = unsafe { &mut *(*argv as *mut Io) };
    io.frame = Some(frame);
    io.compute = Some(compute);
    io.hang = Some(hang);
    0
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}
