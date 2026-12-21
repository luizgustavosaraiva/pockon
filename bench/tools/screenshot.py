#!/usr/bin/env python3
"""Takes a screenshot of a gadget running bench/ui, over its USB cable.

Sends "shot" on the serial port and reads back "SHOT <w> <h>", the RGB565 pixels in base64 lines and "SHOT END".
Writes a PNG (with ImageMagick) or, without it, a PPM. Each pixel stays one pixel; --scale doubles them, unsmoothed.

Usage: python3 screenshot.py [--port /dev/ttyACM0] [--scale 2] [--open wifi] out.png
Needs pyserial (the ESP-IDF Python has it)."""
import argparse, base64, pathlib, shutil, subprocess, sys, time


def rgb565_to_ppm(raw, w, h):
    out = bytearray(b"P6\n%d %d\n255\n" % (w, h))
    for i in range(0, len(raw), 2):
        c = raw[i] | raw[i + 1] << 8
        out += bytes(((c >> 11) * 255 // 31, ((c >> 5) & 63) * 255 // 63, (c & 31) * 255 // 31))
    return bytes(out)


def read_shot(port, screen=None, timeout=20):
    import serial
    # The ESP32-S3's USB port resets the chip when RTS is high while DTR is low. Opening a port raises both, so
    # RTS goes down first: the gadget never sees the reset combination.
    s = serial.Serial(port, 115200, timeout=0.5)
    s.rts = False
    s.dtr = False
    s.reset_input_buffer()
    if screen:
        s.write(f"open {screen}\n".encode())
        time.sleep(0.4)
    s.write(b"shot\n")
    end, size, lines = time.time() + timeout, None, []
    while time.time() < end:
        line = s.readline().decode(errors="replace").strip()
        if line.startswith("SHOT END"):
            break
        if line.startswith("SHOT "):
            w, h = map(int, line.split()[1:3])
            size, lines = (w, h), []
        elif size and line:
            lines.append(line)
    s.close()
    if not size:
        sys.exit("No answer: is bench/ui running on the gadget, and the port right?")
    raw = base64.b64decode("".join(lines))
    if len(raw) != size[0] * size[1] * 2:
        sys.exit(f"Incomplete picture: {len(raw)} of {size[0] * size[1] * 2} bytes. Try again.")
    return raw, size


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out", type=pathlib.Path)
    ap.add_argument("--port", default="/dev/ttyACM0")
    ap.add_argument("--scale", type=int, default=1)
    ap.add_argument("--open", help="open this screen first (home, apps1, settings, wifi, ...)")
    a = ap.parse_args()
    raw, (w, h) = read_shot(a.port, a.open)
    ppm = rgb565_to_ppm(raw, w, h)
    if a.out.suffix.lower() == ".ppm" or not shutil.which("magick"):
        out = a.out.with_suffix(".ppm")
        out.write_bytes(ppm)
    else:
        out = a.out
        subprocess.run(["magick", "ppm:-", "-filter", "point", "-resize", f"{a.scale * 100}%", str(out)],
                       input=ppm, check=True)
    print(out)


if __name__ == "__main__":
    main()
