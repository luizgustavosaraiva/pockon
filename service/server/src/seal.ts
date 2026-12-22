// What is kept encrypted in the database: the owner's keys and logins of other services. AES-256-GCM with a key made
// from BETTER_AUTH_SECRET, which is not in the database: a copy of the database alone opens nothing. `bound` (the owner
// and what it is for) goes with it, so a row copied over another does not open either.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "./env";

/** One for each kind of secret: `label` separates their keys, and never changes. */
export function sealer(label: string) {
  const secret = Buffer.from(hkdfSync("sha256", env.authSecret, "", label, 32));
  return {
    seal(text: string, bound: string): string {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", secret, iv).setAAD(Buffer.from(bound));
      return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
    },
    /** Null when it does not open: BETTER_AUTH_SECRET changed, and the owner gives it again. */
    open(sealed: string, bound: string): string | null {
      const b = Buffer.from(sealed, "base64");
      try {
        const d = createDecipheriv("aes-256-gcm", secret, b.subarray(0, 12)).setAAD(Buffer.from(bound)).setAuthTag(b.subarray(-16));
        return d.update(b.subarray(12, -16), undefined, "utf8") + d.final("utf8");
      } catch {
        return null;
      }
    },
  };
}
