#!/usr/bin/env python3
"""Measures a gadget's memory and frames along the same path each time (docs/memory.md). About a minute.

  python bench/tools/memory.py --port /dev/ttyACM0 [--strips 240,80,60] [--log all.log]

It needs a debug build, better with sdkconfig.measure, which also tells the tasks' stacks and the real least of free
memory. Opening the port restarts the gadget, and the measure starts from there. With --strips it tries those sizes of the
picture's strip instead of the path.
"""
import argparse
import re
import sys
import time

import serial


class Gadget:
    def __init__(self, port, log):
        self.s = serial.Serial()
        self.s.port, self.s.baudrate, self.s.timeout, self.s.dtr, self.s.rts = port, 115200, 0.05, False, False
        self.s.open()
        self.log, self.buf, self.start, self.free, self.low, self.size = log, b"", time.time(), None, None, None

    def pump(self, seconds):
        end, ask = time.time() + seconds, time.time()
        while time.time() < end:
            self.buf += self.s.read(8192)
            *lines, self.buf = self.buf.split(b"\n")
            for line in lines:
                self.hear(line.decode("utf8", "replace").strip())
            if time.time() > ask:
                self.s.write(b"mem\n")
                ask = time.time() + 0.5

    def hear(self, line):
        if not line or line == "OK mem" or re.search("pass|psk|senha", line, re.I):
            return
        if self.log:
            print(f"{time.time() - self.start:.1f} {line}", file=self.log, flush=True)
        if m := re.match(r"MEM \d+ free (\d+)", line):
            self.free = int(m[1])
        elif m := re.match(r"MEM low (\d+)", line):
            self.low = int(m[1])
        elif m := re.match(r"STATE .* (\d+)x(\d+)$", line):
            self.size = int(m[1]), int(m[2])
        elif re.search(r"UI ready|UI perf|UI talk|MEM step|MEM task|panic|assert|abort|Backtrace|^ERR", line):
            print("  " + line[:170])

    def do(self, command, seconds=1.0):
        self.s.write(command.encode() + b"\n")
        self.pump(seconds)

    def moves(self, screen, down, times):
        w, h = self.size
        print(f"{screen}, {'up and down' if down else 'from side to side'}")
        self.do(f"open {screen}", 1.2)
        self.do("perf", 0.4)
        for i in range(times):
            a, b = (0.8, 0.2) if i % 2 == 0 else (0.2, 0.8)
            x0, y0, x1, y1 = (0.5, a, 0.5, b) if down else (a, 0.5, b, 0.5)
            self.do(f"drag {int(w * x0)} {int(h * y0)} {int(w * x1)} {int(h * y1)} 250", 0.9)
        self.do("perf", 0.5)

    def says(self, what):
        low = f", the least {self.low / 1024:.1f}" if self.low else ""
        print(f"{what}: {self.free / 1024:.1f} KiB free{low}" if self.free else f"{what}: no answer")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--port", default="/dev/ttyACM0")
    p.add_argument("--strips")
    p.add_argument("--log", type=argparse.FileType("w"))
    a = p.parse_args()
    g = Gadget(a.port, a.log)
    g.pump(9 if a.strips else 20)
    g.do("state", 0.5)
    if not g.size:
        sys.exit("No answer: is a debug build running on the gadget, and the port right?")
    g.says("At rest")
    if a.strips:
        for n in a.strips.split(","):
            print(f"== strip of {n} rows")
            g.do(f"strip {n}", 0.8)
            g.moves("home", False, 4)
            g.moves("apps", True, 2)
            g.says(f"{n} rows")
        return
    g.moves("home", False, 6)
    g.moves("settings", True, 4)
    g.moves("apps", True, 4)
    w, h = g.size
    print("the assistant, held for 3 s")
    g.do("open assistant", 1.5)
    g.do(f"drag {w // 2} {h // 2} {w // 2} {h // 2} 3000", 12)
    g.says("After a talk")
    g.do("open home", 4)
    g.do("mem all", 1.5)
    g.says("Back home")


if __name__ == "__main__":
    main()
