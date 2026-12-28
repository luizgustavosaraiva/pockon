// What the gadget knows when it first starts: its Wi-Fi, its dashboard's address and its language, written as the
// firmware reads them (bench/ui/main/net.c, port.c and main.c), in ESP-IDF's NVS format. The test compares each byte with
// Espressif's own generator. It is made here, in the person's browser: the password goes nowhere but to the board.
// https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/api-reference/storage/nvs_flash.html

export const NVS_AT = 0x9000, NVS_SIZE = 0x6000; // bench/ui/partitions.csv
const PAGE = 4096, ENTRY = 32, FIRST = 64; // a page: its header, the map of its entries, and 126 of them
const enum T { U8 = 0x01, I32 = 0x14, STR = 0x21, BLOB = 0x42, BLOB_INDEX = 0x48 }

export type Settings = { ssid: string; password: string; server: string; language: "pt-BR" | "en" };

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
/** The CRC-32 of the chip's ROM: the usual one, started from all ones. */
function crc(...parts: Uint8Array[]) {
  let c = 0;
  for (const p of parts) for (const b of p) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const utf8 = new TextEncoder();

/** What the firmware's pk_network_t is: a name of up to 32 bytes and a password of up to 64, each ended by a zero. */
function network(ssid: string, password: string) {
  const out = new Uint8Array(33 + 65), name = utf8.encode(ssid), pass = utf8.encode(password);
  if (!name.length || name.length > 32 || pass.length > 64) throw new Error("not a network");
  out.set(name), out.set(pass, 33);
  return out;
}

export function settingsImage(s: Settings): Uint8Array {
  const image = new Uint8Array(NVS_SIZE).fill(0xff), view = new DataView(image.buffer);
  let used = 0;
  const entry = (space: number, type: T, key: string, span: number, chunk: number, fill: (v: DataView) => void) => {
    const at = FIRST + ENTRY * used, e = image.subarray(at, at + ENTRY);
    e[0] = space, e[1] = type, e[2] = span, e[3] = chunk;
    e.fill(0, 8, 24), e.set(utf8.encode(key), 8);
    fill(new DataView(image.buffer, at + 24, 8));
    view.setUint32(at + 4, crc(e.subarray(0, 4), e.subarray(8)), true);
    return at + ENTRY;
  };
  const taken = (n: number) => {
    for (; n; n--, used++) image[32 + (used >> 2)]! &= ~(1 << ((used & 3) * 2)); // 10: written
  };
  const long = (type: T, key: string, chunk: number, data: Uint8Array) => {
    const span = 1 + Math.ceil(data.length / ENTRY);
    const at = entry(1, type, key, span, chunk, (v) => (v.setUint16(0, data.length, true), v.setUint32(4, crc(data), true)));
    image.set(data, at);
    taken(span);
  };

  view.setUint32(0, 0xfffffffe, true), view.setUint32(4, 0, true), (image[8] = 0xfe); // in use, the first, version 2
  view.setUint32(28, crc(image.subarray(4, 28)), true);
  entry(0, T.U8, "pockon", 1, 0xff, (v) => v.setUint8(0, 1)), taken(1);
  entry(1, T.I32, "lang", 1, 0xff, (v) => v.setInt32(0, s.language === "en" ? 1 : 0, true)), taken(1);
  if (s.server) long(T.STR, "server", 0xff, utf8.encode(`${s.server}\0`));
  if (s.ssid) {
    const data = network(s.ssid, s.password);
    long(T.BLOB, "wifi", 0, data);
    entry(1, T.BLOB_INDEX, "wifi", 1, 0xff, (v) => (v.setUint32(0, data.length, true), v.setUint8(4, 1), v.setUint8(5, 0))), taken(1);
  }
  return image;
}

/** The whole firmware for a new board with the person's settings in their place. */
export function withSettings(firmware: Uint8Array, s: Settings): Uint8Array {
  if (firmware[0] !== 0xe9 || firmware.length < 0x20000) throw new Error("not a whole firmware");
  const out = firmware.slice();
  out.set(settingsImage(s), NVS_AT);
  return out;
}
