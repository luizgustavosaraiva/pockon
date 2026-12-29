#!/usr/bin/env python3
"""The internal RAM a firmware takes before it starts, against its budget (docs/memory.md).

  python tools/memory_budget.py bench/ui/build-amoled/pockon_ui.elf [another.elf ...]

What it counts is what the linker put in the internal RAM: code that has to run with the flash cut off, and variables. What
is taken while running (the picture's strip, Wi-Fi, stacks) is measured on the board with bench/tools/memory.py.
"""
import pathlib
import struct
import sys

BUDGET = 107 * 1024  # 104.4 KiB when this was written: more needs a reason, and a line in docs/memory.md
DRAM, IRAM = (0x3FC88000, 0x3FD00000), (0x40370000, 0x403E0000)


def internal(elf):
    """Bytes of the sections that take internal RAM on the ESP32-S3."""
    data = pathlib.Path(elf).read_bytes()
    assert data[:5] == b"\x7fELF\x01", f"{elf} is not a 32-bit ELF"
    start, = struct.unpack_from("<I", data, 32)
    size, count = struct.unpack_from("<HH", data, 46)
    total = 0
    for i in range(count):
        _, kind, flags, at, _, length = struct.unpack_from("<6I", data, start + i * size)
        # What is not loaded only keeps an address free: the IRAM's shadow in the data's addresses.
        shadow = kind == 8 and DRAM[0] == at
        if flags & 2 and not shadow and any(a <= at < b for a, b in (DRAM, IRAM)):
            total += length
    return total


def main(files):
    if not files:
        sys.exit(__doc__)
    over = False
    for f in files:
        n = internal(f)
        over |= n > BUDGET
        print(f"{f}: {n / 1024:.1f} KiB of internal RAM before starting, of {BUDGET / 1024:.0f}" + (": OVER THE BUDGET" if n > BUDGET else ""))
    if over:
        sys.exit("Put what needs no speed in the PSRAM (PK_SLOW_RAM, EXT_RAM_BSS_ATTR): docs/memory.md says how.")


if __name__ == "__main__":
    main(sys.argv[1:])
