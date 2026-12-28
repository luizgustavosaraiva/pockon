// The dashboard's address as the gadget takes it (pk_cloud_set_server in gadget/src/cloud.c): only the address, and
// plain http only at home, since the gadget's token goes with every request.
export type Address = { ok: true; url: string; home: boolean } | { ok: false; why: "empty" | "address" | "https" };

function atHome(host: string) {
  if (host === "localhost" || host.endsWith(".local")) return true;
  const n = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)?.slice(1).map(Number);
  if (!n) return false;
  const [a, b] = n as [number, number];
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32);
}

export function address(typed: string): Address {
  const text = typed.trim();
  if (!text) return { ok: false, why: "empty" };
  const m = /^(https?:\/\/)?([^/?#\s]+)/i.exec(text);
  const host = m?.[2]?.toLowerCase() ?? "";
  // What comes after the name, as in a page copied from the browser, is left out.
  if (host.length > 63 || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return { ok: false, why: "address" };
  const name = host.split(":")[0]!, home = atHome(name);
  if (!name || (!home && !name.includes("."))) return { ok: false, why: "address" };
  const scheme = m?.[1]?.toLowerCase();
  if (scheme === "http://" && !home) return { ok: false, why: "https" };
  return { ok: true, url: `${scheme === "https://" || !home ? "https" : "http"}://${host}`, home };
}
