// The fields of what a webhook got, and a text with some of them inside, as {{path}} (docs/webhooks.md). The service fills
// the text for the gadget (server/src/webhooks.ts); here it is only shown before that.
export type Field = { path: string; value: string };

/** A template in pieces: plain text, or the path of a field. */
export function pieces(template: string): (string | { path: string })[] {
  return template
    .split(/(\{\{[^{}]+\}\})/g)
    .filter(Boolean)
    .map((p) => (/^\{\{[^{}]+\}\}$/.test(p) ? { path: p.slice(2, -2).trim() } : p));
}

export const uses = (template: string, path: string) => pieces(template).some((p) => typeof p === "object" && p.path === path);

/** Out of the text, with the space that it would leave doubled. */
export const without = (template: string, path: string) =>
  pieces(template)
    .filter((p) => typeof p === "string" || p.path !== path)
    .map((p) => (typeof p === "string" ? p : `{{${p.path}}}`))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();

export function fill(template: string, fields: Field[], max: number): string {
  const by = new Map(fields.map((f) => [f.path, f.value] as const));
  const text = pieces(template)
    .map((p) => (typeof p === "string" ? p : (by.get(p.path) ?? "")))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
