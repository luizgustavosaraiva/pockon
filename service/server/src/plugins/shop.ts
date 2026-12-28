// What the store shows of a plugin (docs/plugin-package.md, The store's part): it comes in the package, after the part that
// goes to the gadget, and never goes there. Its texts are plain text and its pictures PNG files; nothing of it runs.
import { crc32 } from "node:zlib";
import { z } from "zod";
import { NotAPackage, PART, isSigned, text } from "./package";

export const SHOP_MAX = 1024 * 1024;
const HEAD = 64, SIGN = 80, PNG = "\x89PNG\r\n\x1a\n";

export const CATEGORIES = ["agents", "games", "tools", "home", "media", "health", "other"] as const; // tools/plugin.py has the same
const About = z.strictObject({ category: z.enum(CATEGORIES) });
const lines = (most: number) => z.array(z.string().min(1).max(100)).min(1).max(most).optional();
const Words = z.strictObject({
  tagline: z.string().min(1).max(48),
  about: z.string().min(1).max(1000),
  does: lines(8),
  needs: lines(6),
  headline: z.string().min(1).max(60).optional(),
  pitch: z.string().min(1).max(140).optional(),
  steps: z.array(z.strictObject({ do: z.string().min(1).max(80), more: z.string().min(1).max(140).optional() })).min(1).max(5).optional(),
});
export type ShopWords = z.infer<typeof Words>;
export type Shop = { category: (typeof CATEGORIES)[number]; words: Record<string, ShopWords>; pictures: string[] };
type Read = { shop: Shop; pictures: Map<string, Uint8Array>; signed: boolean };

/** How a picture has to be: a banner or a hero of one size, or the gadget's screen, a square. */
function fits(name: string, png: Buffer): boolean {
  if (png.length < 24 || png.toString("latin1", 0, 8) !== PNG || png.toString("latin1", 12, 16) !== "IHDR") return false;
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  if (name === "banner") return w === 1200 && h === 500;
  if (name === "hero") return w === 960 && h === 640;
  return /^(round|square)-[1-9]$/.test(name) && w === h && w >= 240 && w <= 800;
}

/** `file`: what comes after the gadget's part. `gadget`: the SHA-256 of that part, without its signature. */
export function readShop(file: Buffer, gadget: Buffer): Read {
  if (file.length < HEAD || file.length > SHOP_MAX + SIGN || file.toString("latin1", 0, 4) !== "PKSH" || file.readUInt16LE(4) !== 1) throw new NotAPackage();
  const entries = file.readUInt16LE(6), size = file.readUInt32LE(8), tail = file.readUInt32LE(48);
  if (entries > 16 || HEAD + entries * PART > size || size + tail !== file.length || (tail && tail !== SIGN)) throw new NotAPackage();
  const head = Buffer.from(file.subarray(0, HEAD + entries * PART));
  head.writeUInt32LE(0, 12);
  if (crc32(head) !== file.readUInt32LE(12) || !file.subarray(16, 48).equals(gadget)) throw new NotAPackage();
  let about: z.infer<typeof About> | undefined;
  const words: Shop["words"] = {}, pictures = new Map<string, Uint8Array>();
  for (let i = 0; i < entries; i++) {
    const p = file.subarray(HEAD + i * PART, HEAD + (i + 1) * PART);
    const kind = p.readUInt32LE(0), name = text(p.subarray(4, 32)), at = p.readUInt32LE(32), len = p.readUInt32LE(36);
    if (at + len > size || crc32(file.subarray(at, at + len)) !== p.readUInt32LE(40)) throw new NotAPackage();
    const body = file.subarray(at, at + len);
    try {
      if (kind === 1) about = About.parse(JSON.parse(body.toString("utf8")));
      else if (kind === 2 && /^[a-z]{2}(-[A-Z]{2})?$/.test(name)) words[name] = Words.parse(JSON.parse(body.toString("utf8")));
    } catch {
      throw new NotAPackage();
    }
    if (kind !== 3) continue;
    if (!fits(name, body)) throw new NotAPackage();
    pictures.set(name, body);
  }
  if (!about || !words.en) throw new NotAPackage();
  return { shop: { ...about, words, pictures: [...pictures.keys()] }, pictures, signed: isSigned(file, size) };
}
