import { tr, locale } from "@/lib/i18n";
// Calls to the service. An error comes back as the sentence the service wrote, ready to show.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept-Language", locale());
  const res = await fetch(path, { credentials: "include", ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? body.message ?? tr("api.the_server_returned", { value: res.status })), { code: body.code as string | undefined });
  return body as T;
}
