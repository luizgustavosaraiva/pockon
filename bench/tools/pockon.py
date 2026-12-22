#!/usr/bin/env python3
"""Drives a Pockon running a debug build over its USB cable: screenshots, screens, taps, drags and the buttons.

Each argument is one command, or several split by ";", run in order; each waits for the gadget's answer, which comes
after the frame it caused is on the panel.

  shot out.png [scale]        a screenshot (PNG with ImageMagick, else PPM); scale 2 doubles the pixels, unsmoothed
  open <screen>               home, apps, app-style, settings, wifi, brightness, screen-time, ...
  tap <x> <y>                 a short touch, in the panel's pixels (state says its size)
  drag <x1> <y1> <x2> <y2> [ms]   a finger moved (scrolls a list, swipes the Home pages)
  scroll up|down              a drag up or down the middle of the screen
  swipe left|right            a drag across the screen (the Home pages)
  press home|back             goes Home, or back (PWR's short press)
  press plus|boot [ms]        the buttons that move through the screens; 600 ms or more is a hold
  state                       prints the screen shown, whether it is lit (on, dim or off) and the panel's size
  wait <ms>                   a pause

Example: python3 pockon.py "open settings; scroll down; shot settings.png 2; tap 120 150; state"
Needs pyserial (the ESP-IDF Python has it). A release build has no console: it answers nothing (docs/debug.md)."""
import pathlib, sys, time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from screenshot import rgb565_to_ppm, shot_on, write_image  # noqa: E402

DRAGS = {  # in parts of the screen's width and height
    "scroll down": (.5, .8, .5, .25),  # the finger goes up: the list shows what is below
    "scroll up": (.5, .25, .5, .8),
    "edge down": (.5, .02, .5, .5),  # the quick access
    "edge up": (.5, .98, .5, .5),  # the apps
    "swipe left": (.83, .5, .17, .5),  # the next Home page
    "swipe right": (.17, .5, .83, .5),
}


def open_port(port):
    import serial
    # RTS down first: RTS high with DTR low resets the ESP32-S3 (see screenshot.py).
    s = serial.Serial(port, 115200, timeout=0.2)
    s.rts = False
    s.dtr = False
    s.reset_input_buffer()
    return s


def ask(s, line, timeout=8):
    """Sends a command and returns its answer: the first line starting with OK, ERR or STATE."""
    s.write((line + "\n").encode())
    end = time.time() + timeout
    while time.time() < end:
        got = s.readline().decode(errors="replace").strip()
        if got.startswith(("OK", "ERR", "STATE")):
            return got
    sys.exit(f"No answer to \"{line}\": is a debug build running on the gadget, and the port right?")


def run(port, commands):
    s, size = open_port(port), None
    try:
        for cmd in commands:
            words = cmd.split()
            if not words:
                continue
            if words[0] == "shot":
                if len(words) < 2:
                    sys.exit("shot needs a file: shot out.png [scale]")
                raw, size = shot_on(s)
                print(write_image(rgb565_to_ppm(raw, *size), pathlib.Path(words[1]),
                                  int(words[2]) if len(words) > 2 else 1))
                continue
            if words[0] == "wait":
                time.sleep(int(words[1]) / 1000)
                continue
            key = " ".join(words[:2])
            line = cmd
            if key in DRAGS:
                size = size or tuple(map(int, ask(s, "state").split()[-1].split("x")))
                line = "drag %d %d %d %d" % tuple(round(p * size[i % 2]) for i, p in enumerate(DRAGS[key]))
            answer = ask(s, line)
            if answer.startswith("ERR"):
                sys.exit(f"{cmd}: {answer[4:]}")
            if answer.startswith("STATE"):
                print(answer[6:])
    finally:
        s.close()


def main():
    args = sys.argv[1:]
    port = "/dev/ttyACM0"
    if len(args) >= 2 and args[0] == "--port":
        port, args = args[1], args[2:]
    if not args or args[0] in ("-h", "--help"):
        print(__doc__)
        return
    run(port, [c.strip() for a in args for c in a.split(";")])


if __name__ == "__main__":
    main()
