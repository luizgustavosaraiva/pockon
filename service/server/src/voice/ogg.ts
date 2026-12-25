// Opus packets as an Ogg file, which browsers play (RFC 3533 and 7845). Nothing is encoded again.

/** How long an Opus packet plays, in ms, by its first bytes (RFC 6716, section 3.1). */
export function packetMs(p: Uint8Array): number {
  const config = p[0]! >> 3, code = p[0]! & 3;
  const frame = config < 12 ? [10, 20, 40, 60][config & 3]! : config < 16 ? [10, 20][config & 1]! : [2.5, 5, 10, 20][config & 3]!;
  return frame * (code === 0 ? 1 : code < 3 ? 2 : (p[1] ?? 0) & 63);
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});

function page(serial: number, n: number, granule: number, flags: number, packets: Uint8Array[]): Uint8Array {
  const lacing = packets.flatMap((p) => [...Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]);
  const out = new Uint8Array(27 + lacing.length + packets.reduce((s, p) => s + p.length, 0)), v = new DataView(out.buffer);
  out.set(new TextEncoder().encode("OggS")), (out[5] = flags);
  v.setBigUint64(6, BigInt(granule), true), v.setUint32(14, serial, true), v.setUint32(18, n, true);
  (out[26] = lacing.length), out.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const p of packets) out.set(p, at), (at += p.length);
  let crc = 0;
  for (const b of out) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ b) & 255]!) >>> 0;
  v.setUint32(22, crc, true);
  return out;
}

const PRE_SKIP = 312; // samples at 48 kHz that the encoder puts before the sound
const PER_PAGE = 25; // a second of the gadget's packets

export function ogg(packets: Uint8Array[], rate: number): Uint8Array<ArrayBuffer> {
  const text = (s: string) => new TextEncoder().encode(s);
  const head = new Uint8Array(19), v = new DataView(head.buffer);
  head.set(text("OpusHead")), (head[8] = 1), (head[9] = 1), v.setUint16(10, PRE_SKIP, true), v.setUint32(12, rate, true);
  const by = text("Pockon"), tags = new Uint8Array(16 + by.length);
  tags.set(text("OpusTags")), new DataView(tags.buffer).setUint32(8, by.length, true), tags.set(by, 12);
  const pages = [page(1, 0, 0, 2, [head]), page(1, 1, 0, 0, [tags])];
  let samples = 0;
  for (let i = 0; i < packets.length; i += PER_PAGE) {
    const some = packets.slice(i, i + PER_PAGE);
    samples += some.reduce((s, p) => s + packetMs(p) * 48, 0);
    pages.push(page(1, pages.length, samples, i + PER_PAGE >= packets.length ? 4 : 0, some));
  }
  const out = new Uint8Array(pages.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of pages) out.set(p, at), (at += p.length);
  return out;
}
