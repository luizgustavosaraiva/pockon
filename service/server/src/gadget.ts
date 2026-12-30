// Which gadget is asking, by the token it got when it registered.
import { gadgetLanguage } from "./i18n";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { db } from "./db";
import { device } from "./db/schema";

export const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

export async function gadgetOf(c: Context) {
  const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const gadget = token ? (await db.select().from(device).where(eq(device.tokenHash, sha256(token))))[0] : undefined;
  gadgetLanguage(gadget?.language);
  return gadget;
}
