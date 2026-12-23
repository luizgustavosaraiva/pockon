// How hard a model thinks before answering: the levels each one has, asked for and never written here, since they change
// with each model. OpenCode, OpenRouter and Anthropic tell them in their own list of models (models.ts). The others do
// not, so they come from models.dev, the open catalogue OpenCode keeps: only its public list is read, and nothing about
// the owner goes with the request.
export const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const CATALOGUE = { url: "https://models.dev/api.json" }; // only the tests change it
const FRESH = 24 * 3600_000, AGAIN = 5 * 60_000;

/** Only the levels we know, from the lightest to the hardest. */
export const levels = (list: unknown): Effort[] => EFFORTS.filter((e) => Array.isArray(list) && list.includes(e));

// The provider's name in the catalogue, when it is not ours.
const CALLED: Record<string, string> = { gemini: "google", kimi: "moonshotai", opencodego: "opencode-go" };
// These turn the thinking off with a switch of their own, which models.ts knows.
const SWITCH = new Set(["deepseek", "zai", "kimi"]);
// Who to believe about a model its provider's own page does not have: who made it, then who resells it.
const MAKERS = ["anthropic", "openai", "google", "deepseek", "zai", "moonshotai", "xai", "mistral", "opencode", "opencode-go", "openrouter"];

type Known = Map<string, Effort[]>;
type Book = { of: Map<string, Known>; any: Known };
/** The same model is "z-ai/glm-5.3" in one place and "GLM-5.3:free" in another. */
const bare = (id: string) => id.toLowerCase().replace(/:.*$/, "").replace(/^.*\//, "").replace(/\./g, "-");

function read(all: any): Book {
  const book: Book = { of: new Map(), any: new Map() };
  const ours = [...new Set(["anthropic", "openai", "gemini", "deepseek", "opencode", "opencodego", "commandcode", "openrouter", "groq", "mistral", "xai", "kimi", "zai"].map((p) => CALLED[p] ?? p))];
  for (const p of new Set([...MAKERS, ...ours])) {
    const known: Known = new Map();
    for (const [id, m] of Object.entries<any>(all?.[p]?.models ?? {})) {
      if (m.reasoning && !Array.isArray(m.reasoning_options)) continue; // it thinks, and the catalogue does not say how
      const options: any[] = m.reasoning ? m.reasoning_options : [];
      const list = levels(options.find((o) => o.type === "effort")?.values);
      const off = options.some((o) => o.type === "toggle") && !list.includes("none");
      known.set(id, off && [...SWITCH].some((s) => (CALLED[s] ?? s) === p) ? ["none", ...list] : list);
      // Off is each provider's own affair: only the levels hold elsewhere.
      if (MAKERS.includes(p) && !book.any.has(bare(id))) book.any.set(bare(id), list);
    }
    book.of.set(p, known);
  }
  return book;
}

let kept: Book | null = null, next = 0, coming: Promise<void> | null = null;

async function load() {
  try {
    const res = await fetch(CATALOGUE.url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    kept = read(await res.json());
    next = Date.now() + FRESH;
  } catch (e) {
    next = Date.now() + AGAIN; // the last one still serves
    console.warn("models.dev:", (e as Error).message);
  }
}

/** The levels a model has. An empty list: it has none to choose. Undefined: nobody says. */
export async function catalogue(): Promise<(provider: string, model: string) => Effort[] | undefined> {
  if (Date.now() >= next) await (coming ??= load().finally(() => (coming = null)));
  const book = kept;
  return (provider, model) => book?.of.get(CALLED[provider] ?? provider)?.get(model) ?? book?.any.get(bare(model));
}
/** Forgets what it read: for the tests. */
export const forget = () => void ((kept = null), (next = 0));
