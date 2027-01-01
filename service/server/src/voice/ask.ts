// What every provider shares: one way to ask with the owner's key, and to say why one refused. A refusal becomes a
// VoiceError with a reason the gadget and the dashboard put in words (words.ts), never the provider's raw answer.

import type { Effort } from "./efforts";

// The last five are the brain's (docs/brain.md): `small` and `work` also think, for what is quick and what takes long,
// and `spare` answers while a plan is at its limit.
export const PARTS = ["hear", "think", "speak", "small", "work", "spare", "decide", "search"] as const;
export type Part = (typeof PARTS)[number];

export type Access = { provider: string; key: string | null; baseUrl: string | null; account?: string | null; included?: boolean }; // `included`: the key is of who runs the server (included.ts)
/** `efforts`: how hard it can be asked to think (efforts.ts). Empty: it has no levels. Missing: nobody says. */
/** `gender` and `near` are of a voice: `near` when it is from where the person's language is. Missing: nobody says. */
export type Choice = { id: string; name: string; efforts?: Effort[]; gender?: "female" | "male"; near?: boolean };

/** An address without the slash at its end. */
export const trim = (url: string) => url.replace(/\/+$/, "");

export type Reason =
  | "key" // wrong or missing
  | "permission" // the key may not do this
  | "credit"
  | "voice" // it does not exist
  | "paidVoice"
  | "model"
  | "busy"
  | "limit" // the plan's: `detail` has when it is over
  | "signin" // the plan's ended
  | "program" // the plan's is not on this server
  | "effort" // the model does not have the chosen level
  | "blocked"
  | "silent" // no answer
  | "spent" // this month's voice, of the one that comes with the server
  | "refused" // it chose not to answer this
  | "odd"; // an answer nobody expected: `detail` has the status

export class VoiceError extends Error {
  constructor(
    readonly part: Part,
    readonly provider: string,
    readonly reason: Reason,
    readonly detail = "",
    readonly included = false, // the person has no key to change
  ) {
    super(`${part}: ${provider}: ${reason} ${detail}`);
  }
}

const ELEVEN: Record<string, Reason> = {
  invalid_api_key: "key",
  missing_api_key: "key",
  insufficient_permissions: "permission",
  missing_permissions: "permission",
  insufficient_credits: "credit",
  quota_exceeded: "credit",
  voice_access_denied: "paidVoice",
  subscription_required: "paidVoice",
  paid_plan_required: "paidVoice",
  voice_not_found: "voice",
  invalid_voice_id: "voice",
  model_not_found: "model",
  rate_limit_exceeded: "busy",
  concurrent_limit_exceeded: "busy",
  too_many_concurrent_requests: "busy",
  system_busy: "busy",
  detected_unusual_activity: "blocked",
};

const SONIOX: Record<string, Reason> = {
  unauthenticated: "key",
  permission_denied: "permission",
  organization_balance_exhausted: "credit",
  organization_monthly_budget_exhausted: "credit",
  project_monthly_budget_exhausted: "credit",
  model_not_available: "model",
  voice_not_found: "voice",
  max_concurrent_streams_reached: "busy",
  max_concurrent_connections_reached: "busy",
  limit_exceeded: "busy",
  service_unavailable: "busy",
};

export function reasonOf(provider: string, status: number, body: string): Reason {
  if (provider === "elevenlabs") {
    const said = Object.keys(ELEVEN).find((word) => body.includes(`"${word}"`));
    if (said) return ELEVEN[said]!;
  }
  if (provider === "soniox") {
    const said = Object.keys(SONIOX).find((word) => body.includes(`"${word}"`));
    if (said) return SONIOX[said]!;
    // Told as any other wrong request.
    if (/Invalid voice/i.test(body)) return "voice";
    if (/payload\.model"/.test(body)) return "model";
  }
  if (/API_KEY_INVALID|API key not valid|invalid_api_key|Incorrect API key/i.test(body)) return "key";
  if (/insufficient_quota|billing|credit balance/i.test(body)) return "credit";
  if (status === 401) return "key";
  if (status === 402) return "credit";
  if (status === 403) return "permission";
  if (status === 404) return "model";
  if ((status === 400 || status === 422) && /reasoning.{0,3}effort|thinking.?level|output_config|\beffort\b/i.test(body)) return "effort";
  if (status === 429 || status === 503 || status === 529) return "busy";
  return "odd";
}

export async function ask(a: Access, part: Part, url: string, init: RequestInit, signal: AbortSignal, seconds: number) {
  const headers = new Headers(init.headers);
  if (a.key) {
    if (a.provider === "gemini") headers.set("x-goog-api-key", a.key);
    else if (a.provider === "elevenlabs") headers.set("xi-api-key", a.key);
    else if (a.provider === "brave") headers.set("x-subscription-token", a.key);
    else if (a.provider === "exa") headers.set("x-api-key", a.key);
    else headers.set("authorization", `Bearer ${a.key}`);
  }
  let res: Response;
  try {
    // A redirect could carry the key to another address: none of these APIs needs one.
    res = await fetch(url, { ...init, headers, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)]) });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new VoiceError(part, a.provider, "silent", "", a.included);
  }
  if (res.ok) return res;
  const body = (await res.text().catch(() => "")).slice(0, 2000);
  const reason = reasonOf(a.provider, res.status, body);
  throw new VoiceError(part, a.provider, reason, String(res.status), a.included);
}

export const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function* events(res: Response): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of res.body ?? []) {
    text += decoder.decode(chunk, { stream: true });
    for (let end; (end = text.indexOf("\n")) >= 0; text = text.slice(end + 1)) {
      const line = text.slice(0, end).trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data && data !== "[DONE]") yield JSON.parse(data);
    }
  }
}

export const geminiParts = (j: any): any[] => j?.candidates?.[0]?.content?.parts ?? [];
