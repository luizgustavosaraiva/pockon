// Reads a plugin's package (docs/plugin-package.md), as the gadget does in gadget/src/plugins.c: only its head, its texts
// its icon and its translator. The gadget's code never runs here; the translator runs sealed (src/translator).
import { createPublicKey, verify } from "node:crypto";
import { crc32 } from "node:zlib";
import { z } from "zod";
import { readShop, type Shop, SHOP_MAX } from "./shop";

// Where the plugin's platform is, from the manifest (schemas/manifest.schema.json); tools/plugin.py checks the same.
const Path = z.string().regex(/^\/[\w\-./]*$/).max(200);
// A login by a code that the platform shows and the person types: the code goes in `send`, at "{code}", and the key that
// comes back, in the field `key`, goes with every request in `header`, at "{key}".
const CodeLogin = z.strictObject({
  path: Path,
  send: z.record(z.string().max(40), z.string().max(100)).refine((s) => Object.keys(s).length <= 8 && Object.values(s).includes("{code}")),
  key: z.string().regex(/^\w{1,40}$/),
  header: z.enum(["authorization", "cookie", "x-api-key"]),
  value: z.string().regex(/^[\x20-\x7e]*\{key\}[\x20-\x7e]*$/).max(100),
});
// A pairing by a code that carries keys: the translator makes it (docs/translators.md). `hosts`: the platform's other addresses.
const Pairing = z.strictObject({ hosts: z.array(z.string().regex(/^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/).max(100)).max(4).default([]) });
const Connect = z.strictObject({
  server: z.string().regex(/^https?:\/\/[^\s/?#@]+$/).max(200),
  path: Path.default("/"),
  code: CodeLogin.optional(),
  pair: Pairing.optional(),
  scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]+$/).max(64)).max(16).default([]),
  own_server: z.boolean().default(false),
  hosted: z.string().regex(/^https:\/\/\{name\}\.[a-z0-9.-]+$/).max(100).optional(), // where the platform keeps a server for each person
});
export type Connect = z.infer<typeof Connect>;

const PICTURE_MAX = 64 * 1024, PNG = "\x89PNG\r\n\x1a\n"; // tools/plugin.py makes them of 128 x 128
export const TRANSLATOR_MAX = 128 * 1024;
export const PART = 44;
const HEAD = 128, SIGN = 80, STEP = 4096;
export const PACKAGE_MAX = 0x6e0000; // the gadget's whole area for plugins
export const FILE_MAX = PACKAGE_MAX + SHOP_MAX + SIGN; // with what only the store shows

// The public half of the project's key: gadget/include/pockon/signing_key.h (a test compares the two).
export const SIGNING_KEY =
  "c4ae5387f07b54b0bfe124422cc9d623ade5b94271c75e85f55d0f75bd17454b" +
  "3da0d7ffac881cda98c5fb73200cc0529eab630c094b9c0efb27e871d21e9290";

export type Package = {
  id: string;
  version: string;
  author: string;
  names: Record<string, string>; // by language; "en" is always there
  help?: Record<string, string>; // by language: where the platform shows the code to connect (the text "connect_help")
  icon: string; // 16 rows of 16 letters, or a picture as a data: address
  permissions: string[];
  connect?: Connect;
  translates?: boolean; // it brings a translator: translatorOf() reads it
  chip: number;
  api: [number, number];
  size: number; // of the gadget's part, as its SHA-256
  sha256: string;
  signed: boolean;
  shop?: Shop; // what the store shows of it
  whole?: string; // the SHA-256 of the whole file, when it has more than the gadget's part
};

export class NotAPackage extends Error {}

export const text = (b: Buffer) => {
  const end = b.indexOf(0);
  if (end < 0) throw new NotAPackage();
  return b.subarray(0, end).toString("utf8");
};

export function isSigned(file: Buffer, size: number): boolean {
  const s = file.subarray(size);
  const key = Buffer.from(SIGNING_KEY, "hex");
  if (s.length !== SIGN || s.toString("latin1", 0, 4) !== "PKSG" || !s.subarray(8, 16).equals(key.subarray(0, 8))) return false;
  const jwk = { kty: "EC", crv: "P-256", x: key.toString("base64url", 0, 32), y: key.toString("base64url", 32) };
  const pub = createPublicKey({ key: jwk, format: "jwk" });
  return verify("sha256", file.subarray(0, size), { key: pub, dsaEncoding: "ieee-p1363" }, s.subarray(16));
}

const buffer = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength);
const sha256 = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b);

/** Where the gadget's part of a file ends. What comes after it is for the store (shop.ts). */
function gadgetEnd(all: Buffer): number {
  if (all.length < HEAD || all.toString("latin1", 0, 4) !== "PKON" || all.readUInt16LE(4) !== 2) throw new NotAPackage();
  return all.readUInt32LE(8) + all.readUInt32LE(124);
}
/** What a gadget gets of a file that readPackage took. */
export const gadgetPart = (file: Uint8Array): Uint8Array => file.subarray(0, gadgetEnd(buffer(file)));
/** The pictures that the store shows, of a file that readPackage took. */
export const picturesOf = (file: Uint8Array): Map<string, Uint8Array> => shopIn(buffer(file))?.pictures ?? new Map();

function shopIn(all: Buffer) {
  const end = gadgetEnd(all);
  return all.length > end ? readShop(all.subarray(end), sha256(all.subarray(0, all.readUInt32LE(8))).digest()) : undefined;
}

export function readPackage(bytes: Uint8Array): Package {
  const all = buffer(bytes), f = all.subarray(0, gadgetEnd(all));
  if (f.length > PACKAGE_MAX) throw new NotAPackage();
  if (f.length < HEAD || f.toString("latin1", 0, 4) !== "PKON" || f.readUInt16LE(4) !== 2) throw new NotAPackage();
  const entries = f.readUInt16LE(6), size = f.readUInt32LE(8), tail = f.readUInt32LE(124);
  if (entries > 64 || HEAD + entries * PART > size || size + tail !== f.length || (tail && tail !== SIGN)) throw new NotAPackage();
  const head = Buffer.from(f.subarray(0, HEAD + entries * PART));
  head.writeUInt32LE(0, 12);
  if (crc32(head) !== f.readUInt32LE(12)) throw new NotAPackage();
  for (let at = STEP; at < f.length; at += STEP) if (f.toString("latin1", at, at + 4) === "PKON") throw new NotAPackage();

  const names: Record<string, string> = {}, help: Record<string, string> = {}, permissions: string[] = [];
  let icon = "", connect: Connect | undefined, translates = false;
  for (let i = 0; i < entries; i++) {
    const p = f.subarray(HEAD + i * PART, HEAD + (i + 1) * PART);
    const kind = p.readUInt32LE(0), name = text(p.subarray(4, 32)), at = p.readUInt32LE(32), len = p.readUInt32LE(36);
    if (at + len > size || crc32(f.subarray(at, at + len)) !== p.readUInt32LE(40)) throw new NotAPackage();
    const body = f.subarray(at, at + len);
    if (kind === 2) {
      const words = body.toString("utf8").split("\0");
      const k = words.findIndex((w, n) => n % 2 === 0 && w === "name");
      if (k >= 0 && words[k + 1]) names[name] = words[k + 1]!;
      const h = words.findIndex((w, n) => n % 2 === 0 && w === "connect_help");
      if (h >= 0 && words[h + 1]) help[name] = words[h + 1]!.slice(0, 300);
    } else if (kind === 3 && len === 256) icon = body.toString("latin1").replace(/[^.#dsyorkg]/g, ".");
    else if (kind === 7 && name === "png") {
      if (len > PICTURE_MAX || body.toString("latin1", 0, 8) !== PNG) throw new NotAPackage();
      icon = `data:image/png;base64,${body.toString("base64")}`;
    } else if (kind === 8) {
      if (name !== "js" || !len || len > TRANSLATOR_MAX) throw new NotAPackage();
      translates = true;
    } else if (kind === 5) permissions.push(name);
    else if (kind === 6) {
      try {
        connect = Connect.parse(JSON.parse(body.toString("utf8")));
      } catch {
        throw new NotAPackage();
      }
    }
  }
  // Each needs the other: a translator without a platform has nobody to speak with, and a code is only for one.
  if ((translates && !connect) || ((connect?.code || connect?.pair) && !translates) || (connect?.code && connect.pair)) throw new NotAPackage();
  const id = text(f.subarray(24, 48)), version = text(f.subarray(48, 64));
  if (!/^[a-z][a-z0-9-]{1,22}$/.test(id) || !/^\d+\.\d+\.\d+$/.test(version)) throw new NotAPackage();
  const more = shopIn(all);
  names.en ??= text(f.subarray(64, 96)) || id;
  return {
    id, version, names, icon, permissions,
    ...(connect ? { connect } : {}),
    ...(translates ? { translates } : {}),
    ...((connect?.code || connect?.pair) && Object.keys(help).length ? { help } : {}),
    author: text(f.subarray(96, 124)),
    chip: f.readUInt16LE(20),
    api: [f.readUInt16LE(16), f.readUInt16LE(18)],
    size: f.length,
    sha256: sha256(f).digest("hex"),
    signed: isSigned(f, size) && (!more || more.signed), // nobody puts other words on a reviewed one
    ...(more ? { shop: more.shop, whole: sha256(all).digest("hex") } : {}),
  };
}

/** The translator's code, of a file that readPackage took. */
export function translatorOf(bytes: Uint8Array): string | null {
  const f = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < f.readUInt16LE(6); i++) {
    const p = f.subarray(HEAD + i * PART, HEAD + (i + 1) * PART), at = p.readUInt32LE(32);
    if (p.readUInt32LE(0) === 8) return f.toString("utf8", at, at + p.readUInt32LE(36));
  }
  return null;
}
