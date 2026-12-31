// What the screens show, kept above them (TanStack Query): a screen opens with what is already here, and what is old is
// asked for again behind it. One place for every address the dashboard reads; a screen only says which it uses.
import { infiniteQueryOptions, QueryCache, QueryClient, queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Choice, State as Ai } from "@/components/ai-parts";
import type { Gadget } from "@/components/gadget-picker";
import type { Key } from "@/components/keys";
import type { State as Plugins } from "@/components/plugins";
import type { SpeakersState } from "@/components/speakers";
import type { Webhook, WebhookFull } from "@/components/webhooks";
import { accountLanguage } from "./i18n";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import type { Brain, List, Listed, Memory, Note, Older, Reminder, Score, Service, Skill, Turn, Work } from "@/lib/brain";
import type { Connection } from "@/pages/agents";
import type { Answer, Shown } from "@/pages/calls";
import type { Device } from "@/pages/devices";
import type { FileFull, Files } from "@/pages/files";
import type { Recording, Recordings } from "@/pages/recordings";

export type User = { name: string; email: string };
export type Session = { kind: "login"; firstRun: boolean; needsCode: boolean } | { kind: "in"; user: User };

// An agent sent the person here (docs/mcp.md): to log in first, whoever is already in.
export const agentAsks = () => window.location.pathname === "/entrar" && new URLSearchParams(window.location.search).has("sig");

export const session = queryOptions({
  queryKey: ["session"],
  queryFn: async (): Promise<Session> => {
    const { data } = await authClient.getSession();
    if (data?.user && !agentAsks()) {
      const language = accountLanguage(data.user.language);
      if (language) await authClient.updateUser({ language });
      return { kind: "in", user: { name: data.user.name, email: data.user.email } };
    }
    const s = await api<{ hasOwner: boolean; needsSetupCode: boolean }>("/api/state");
    return { kind: "login", firstRun: !s.hasOwner, needsCode: s.needsSetupCode };
  },
  staleTime: Infinity, // it changes when the person logs in or out here, and then the router asks again
});

// The gadgets send their status every minute: the list follows, every 2 seconds while one rings or updates.
const moving = (list?: Device[]) =>
  list?.some((d) => d.find?.ringing || d.updating?.state === "requested" || d.updating?.state === "downloading");
export const devices = queryOptions({
  queryKey: ["devices"],
  queryFn: async () => (await api<{ devices: Device[] }>("/api/devices")).devices,
  refetchInterval: (q) => (moving(q.state.data) ? 2_000 : 20_000),
  throwOnError: false, // the screen says it in its own words, and keeps trying
  meta: { quiet: true },
});

// While something is on its way to a gadget, its answer shows as it comes.
export const plugins = queryOptions({
  queryKey: ["plugins"],
  queryFn: () => api<Plugins>("/api/plugins"),
  refetchInterval: (q) => (q.state.data?.gadgets.some((g) => g.jobs.some((j) => j.state === "asked")) ? 2_000 : 20_000),
  meta: { quiet: true },
});

// The agent connects in another tab or in the terminal: the list is up to date when the person comes back.
export const connections = queryOptions({
  queryKey: ["connections"],
  queryFn: () => api<{ connections: Connection[]; gadgets: Gadget[] }>("/api/connections"),
  refetchOnWindowFocus: "always",
});

export const keys = queryOptions({
  queryKey: ["keys"],
  queryFn: async () => (await api<{ keys: Key[] }>("/api/keys")).keys,
});

export const webhooks = queryOptions({ queryKey: ["webhooks"], queryFn: async () => (await api<{ webhooks: Webhook[] }>("/api/webhooks")).webhooks, refetchInterval: 20_000, meta: { quiet: true } });
// The first request may come at any moment while the person looks: it shows as it comes.
export const webhook = (id: string) =>
  queryOptions({
    queryKey: ["webhooks", id],
    queryFn: () => api<WebhookFull>(`/api/webhooks/${id}`),
    refetchInterval: (q) => (q.state.data?.fields.length ? 20_000 : 3_000),
    retry: false,
    throwOnError: false, // the screen says it in the service's words
    meta: { quiet: true },
  });

export const ai = queryOptions({ queryKey: ["ai"], queryFn: () => api<Ai>("/api/ai") });

// What an account has to pick from, asked of the provider through the service.
const list = (what: "models" | "voices" | "deciders" | "hearers", provider: string) =>
  queryOptions({
    queryKey: ["ai-list", what, provider],
    queryFn: async () => (await api<Record<typeof what, Choice[]>>(`/api/ai/${what}/${provider}`))[what],
    staleTime: Infinity,
    retry: false,
    throwOnError: false, // the name can be typed instead
    meta: { quiet: true },
  });
export const models = (provider: string) => list("models", provider);
export const voices = (provider: string) => list("voices", provider);
export const hearers = (provider: string) => list("hearers", provider);
export const deciders = (provider: string) => list("deciders", provider);

// Who speaks in a plugin, asked of its platform through the service.
export const speakers = (plugin: string) =>
  queryOptions({
    queryKey: ["speakers", plugin],
    queryFn: () => api<SpeakersState>(`/api/plugins/voices/${plugin}`),
    retry: false,
    throwOnError: false, // the section says it, and the rest of the settings still works
    meta: { quiet: true },
  });

// ---------------------------------------------------------------- the brain (docs/brain.md)

export const brain = queryOptions({ queryKey: ["brain", "settings"], queryFn: () => api<Brain>("/api/brain"), refetchInterval: 20_000, meta: { quiet: true } });
export const memories = queryOptions({ queryKey: ["brain", "memories"], queryFn: async () => (await api<{ memories: Memory[] }>("/api/brain/memories")).memories });
export const history = (id: number) =>
  queryOptions({ queryKey: ["brain", "history", id], queryFn: async () => (await api<{ history: Older[] }>(`/api/brain/memories/${id}/history`)).history });
export const skills = queryOptions({ queryKey: ["brain", "skills"], queryFn: async () => (await api<{ skills: Skill[] }>("/api/brain/skills")).skills });
export const reminders = queryOptions({ queryKey: ["brain", "reminders"], queryFn: async () => (await api<{ reminders: Reminder[] }>("/api/brain/reminders")).reminders });
export const notes = queryOptions({ queryKey: ["brain", "notes"], queryFn: async () => (await api<{ notes: Note[] }>("/api/brain/notes")).notes });
export const lists = queryOptions({ queryKey: ["brain", "lists"], queryFn: async () => (await api<{ lists: List[] }>("/api/brain/lists")).lists });
export const services = queryOptions({ queryKey: ["brain", "services"], queryFn: async () => (await api<{ services: Service[] }>("/api/brain/services")).services });
export const findServices = (name: string) =>
  queryOptions({
    queryKey: ["services-found", name],
    queryFn: async () => (await api<{ found: Listed[] }>(`/api/brain/services/find?q=${encodeURIComponent(name)}`)).found,
    enabled: name.length > 1,
    staleTime: 60 * 60_000,
    retry: false,
    throwOnError: false, // the address can be typed instead
    meta: { quiet: true },
  });
// While one is going on, what it is doing shows as it goes.
export const works = queryOptions({
  queryKey: ["brain", "works"],
  queryFn: async () => (await api<{ works: Work[] }>("/api/brain/works")).works,
  refetchInterval: (q) => (q.state.data?.some((w) => w.state === "waiting" || w.state === "working") ? 3_000 : 20_000),
  meta: { quiet: true },
});
export const score = queryOptions({ queryKey: ["brain", "score"], queryFn: () => api<Score>("/api/brain/score") });
export const turns = infiniteQueryOptions({
  queryKey: ["brain", "turns"],
  queryFn: ({ pageParam }) => api<{ turns: Turn[]; more: boolean }>(`/api/brain/turns${pageParam ? `?before=${pageParam}` : ""}`),
  initialPageParam: 0,
  getNextPageParam: (last) => (last.more ? last.turns.at(-1)?.id : undefined),
});

const filter = (s: Shown) => (s === "all" ? "" : s === "failed" ? "failed=1" : `via=${s}`);
export const calls = (shown: Shown) =>
  infiniteQueryOptions({
    queryKey: ["calls", shown],
    queryFn: ({ pageParam }) => api<Answer>(`/api/calls?${filter(shown)}${pageParam ? `&before=${pageParam}` : ""}`),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.more ? last.calls.at(-1)?.id : undefined),
  });

export const sessions = queryOptions({
  queryKey: ["sessions"],
  queryFn: async () => {
    const [all, now] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
    const here = now.data?.session.id;
    // Only what the screen shows: the list also carries each session's token.
    return (all.data ?? []).map((s) => ({ id: s.id, userAgent: s.userAgent ?? null, updatedAt: String(s.updatedAt), here: s.id === here }));
  },
});

export const makeClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        gcTime: Infinity, // small lists: they stay while the page is open, and go when the person logs out
        retry: 1,
        networkMode: "always", // a Pockon at home answers without the internet
        throwOnError: (_, q) => q.state.data === undefined, // nothing to show: the screen says that it failed
      },
      mutations: { networkMode: "always" },
    },
    // Asked again behind a screen that already shows something: one line, not a new one each time.
    queryCache: new QueryCache({
      onError: (e, q) => void (q.state.data !== undefined && !q.meta?.quiet && toast.error(e.message, { id: "refresh" })),
    }),
  });

// The list follows a recording that goes on or whose minutes are being made.
const going = (state?: string) => state === "live" || state === "writing";
export const files = queryOptions({ queryKey: ["files", "all"], queryFn: () => api<Files>("/api/files"), refetchOnWindowFocus: "always", retry: false, throwOnError: false, meta: { quiet: true } });
export const file = (id: string) => queryOptions({ queryKey: ["files", "one", id], queryFn: () => api<FileFull>(`/api/files/${id}`), retry: false, throwOnError: false, meta: { quiet: true } });
export const fileLink = (code: string) => queryOptions({ queryKey: ["files", "link", code], queryFn: () => api<{ id: string }>(`/api/files/link/${encodeURIComponent(code)}`), retry: false, throwOnError: false, meta: { quiet: true } });
export const trash = queryOptions({ queryKey: ["files", "trash"], queryFn: () => api<{ files: { id: number; name: string; size: number; at: string }[] }>("/api/files/trash") });

export const recordings = queryOptions({
  queryKey: ["recordings", "all"],
  queryFn: () => api<Recordings>("/api/recordings"),
  refetchInterval: (q) => (q.state.data?.recordings.some((r) => going(r.state)) ? 5_000 : 60_000),
  meta: { quiet: true },
});
export const recording = (id: string) =>
  queryOptions({
    queryKey: ["recordings", "one", id],
    queryFn: () => api<Recording>(`/api/recordings/${id}`),
    refetchInterval: (q) => (going(q.state.data?.state) ? 5_000 : false),
  });
