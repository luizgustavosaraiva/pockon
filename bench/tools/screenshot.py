#!/usr/bin/env python3
"""Takes a screenshot of a gadget running a debug build of bench/ui, over its USB cable.

bench/tools/pockon.py does taps, drags and the buttons too.

Sends "shot" on the serial port and reads back "SHOT <w> <h>", the RGB565 pixels in base64 lines and "SHOT END".
Writes a PNG (with ImageMagick) or, without it, a PPM. Each pixel stays one pixel; --scale doubles them, unsmoothed.

Usage: python3 screenshot.py [--port /dev/ttyACM0] [--scale 2] [--open wifi] out.png
Needs pyserial (the ESP-IDF Python has it)."""
import argparse, base64, pathlib, re, shutil, subprocess, sys, time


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
    if screen:  # answered "OK open" once the screen is on the panel
        s.write(f"open {screen}\n".encode())
        end = time.time() + 5
        while time.time() < end:
            got = s.readline().decode(errors="replace").strip()
            if got.startswith("ERR"):
                sys.exit(got[4:])
            if got.startswith("OK"):
                break
    try:
        return shot_on(s, timeout)
    finally:
        s.close()


def unpacked(data):
    """The pixels of a picture that came over the Wi-Fi (b64_pack in bench/ui/main/main.c)."""
    out, i = bytearray(), 0
    while i < len(data):
        n, i = data[i], i + 1
        if n < 128:
            out += data[i:i + 2 * (n + 1)]
            i += 2 * (n + 1)
        else:
            out += data[i:i + 2] * (n - 126)
            i += 2
    return bytes(out)


def shot_on(s, timeout=20):
    """Asks an open port for a screenshot; returns the RGB565 bytes and (width, height)."""
    s.write(b"shot\n")
    end, size, lines, buf, packed = time.time() + timeout, None, [], b"", False
    while time.time() < end:
        while b"\n" not in buf and time.time() < end:  # in big pieces: line by line pyserial is slower than the USB
            buf += s.read(max(1, s.in_waiting))
        line, _, buf = buf.partition(b"\n")
        line = line.decode(errors="replace").strip()
        if line.startswith("SHOT END"):
            break
        if line.startswith("SHOT "):
            w, h = map(int, line.split()[1:3])
            size, lines, packed = (w, h), [], line.endswith(" packed")
        elif packed and (whole := re.search(r"[A-Za-z0-9+/]{96}$", line)):  # a piece of log may be stuck before it
            lines.append(whole[0])
        elif size and re.fullmatch(r"(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?", line):
            total = -(-size[0] * size[1] * 2 // 3) * 4  # the picture's characters: 96 a line, then the rest
            if packed or len(line) == min(96, total - 96 * len(lines)):  # else a log line that came in between
                lines.append(line)
    if not size:
        sys.exit("No answer: is a debug build of bench/ui running on the gadget, and the port right?")
    raw = base64.b64decode("".join(lines))
    if packed:
        raw = unpacked(raw)
    if len(raw) != size[0] * size[1] * 2:
        sys.exit(f"Incomplete picture: {len(raw)} of {size[0] * size[1] * 2} bytes. Try again.")
    return raw, size


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out", type=pathlib.Path)
    ap.add_argument("--port", default="/dev/ttyACM0")
    ap.add_argument("--scale", type=int, default=1)
    ap.add_argument("--open", help="open this screen first (home, apps, settings, wifi, ...)")
    a = ap.parse_args()
    raw, (w, h) = read_shot(a.port, a.open)
    print(write_image(rgb565_to_ppm(raw, w, h), a.out, a.scale))


def write_image(ppm, out, scale=1):
    """Writes the picture as a PNG with ImageMagick, or as a PPM without it; returns the path written."""
    if out.suffix.lower() == ".ppm" or not shutil.which("magick"):
        out = out.with_suffix(".ppm")
        out.write_bytes(ppm)
    else:
        subprocess.run(["magick", "ppm:-", "-filter", "point", "-resize", f"{scale * 100}%", str(out)],
                       input=ppm, check=True)
    return out


if __name__ == "__main__":
    main()
