#!/usr/bin/env python3
"""Packs a client plugin's ELF for the "plugin" partition (common/package.h): header + ELF.
Usage: pack.py <plugin.app.elf> <client name> <output.bin>
Flash: python -m esptool --chip esp32s3 -p /dev/ttyACM0 write-flash 0xF00000 <output.bin>"""
import struct, sys, zlib

MAGIC, VERSION, ABI, PARTITION = 0x4C504B50, 1, 1, 0x100000  # ABI = CLIENT_ABI from common/client.h
HEADER = "<IHHII32s"  # magic, version, ABI, ELF size, ELF crc32, client name (NUL-padded)


class PackError(Exception):
    pass


def pack(data: bytes, name: str, partition: int = PARTITION) -> bytes:
    """Returns header + ELF, or raises PackError when the input can't be a plugin package."""
    if data[:4] != b"\x7fELF":
        raise PackError("is not an ELF")
    name_b = name.encode()
    if len(name_b) > 31:
        raise PackError("the client name is longer than 31 bytes")
    header = struct.pack(HEADER, MAGIC, VERSION, ABI, len(data), zlib.crc32(data), name_b)
    if len(header) + len(data) > partition:
        raise PackError(f"the package ({len(header) + len(data)} bytes) does not fit in the {partition}-byte partition")
    return header + data


def main(argv: list[str]) -> None:
    if len(argv) != 3:
        sys.exit(__doc__)
    elf, name, output = argv
    data = open(elf, "rb").read()
    try:
        package = pack(data, name)
    except PackError as e:
        sys.exit(f"{elf} {e}" if str(e) == "is not an ELF" else str(e))
    open(output, "wb").write(package)
    print(f"{output}: {name}, {len(data)} bytes of ELF, crc32 {zlib.crc32(data):08x}")


if __name__ == "__main__":
    main(sys.argv[1:])
