// Calls to the service. An error comes back as the sentence the service wrote, ready to show.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? body.message ?? `O servidor respondeu ${res.status}.`), { code: body.code as string | undefined });
  return body as T;
}
