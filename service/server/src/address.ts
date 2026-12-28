// The addresses that a person or a platform may give as a server.

// Only at home may it be plain http, as in the gadget (gadget/src/cloud.c): the person's token goes with every request.
function atHome(host: string) {
  return /^(localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
}

/** The server's address as it is kept: only the origin. Null when it can't be one. */
export function serverOf(text: string): string | null {
  const typed = text.trim();
  try {
    const u = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (u.username || u.password || (u.protocol === "http:" && !atHome(u.hostname))) return null;
    return u.hostname.includes(".") || u.hostname === "localhost" ? u.origin : null;
  } catch {
    return null;
  }
}
