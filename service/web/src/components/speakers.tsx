import { tr, useI18n } from "@/lib/i18n";
// A plugin where more than one speaks (docs/plugins.md): a voice for each, among those of the owner's voice account.
// Nothing here knows who they are: the plugin's platform tells their names.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Play } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Text } from "@/components/ai-parts";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

type Speaker = { id: string; name: string; voice: string | null };
export type SpeakersState = { usual: { provider: string; voice: string } | null; speakers: Speaker[] };
const USUAL = "usual";
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function Speakers({ plugin }: { plugin: string }) {
  useI18n();
  const { data, error } = useQuery(q.speakers(plugin));
  if (!data?.speakers.length && !error) return null;
  return (
    <section aria-labelledby="voices" className="notch mt-4 bg-card p-5">
      <h3 id="voices" className="font-semibold">
        {tr("speakers.voices")}
      </h3>
      {error ? (
        <p className="mt-1 text-sm text-orange">{error.message}</p>
      ) : data?.usual ? (
        <>
          <p className="mt-1 text-sm text-silver">{tr("speakers.who_speaks_on_the_gadget")}</p>
          <List plugin={plugin} speakers={data.speakers} usual={data.usual} />
        </>
      ) : (
        <p className="mt-1 text-sm text-silver">
          {tr("speakers.choose_who_speaks_first")}{" "}
          <Link to="/ia" className="text-yellow underline-offset-4 hover:underline">
            {tr("speakers.open_ai_voice")}
          </Link>
        </p>
      )}
    </section>
  );
}

function List({ plugin, speakers, usual }: { plugin: string; speakers: Speaker[]; usual: NonNullable<SpeakersState["usual"]> }) {
  useI18n();
  const client = useQueryClient();
  const { data: voices = [], isPending } = useQuery(q.voices(usual.provider));
  const sound = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => sound.current?.pause(), []);
  const { queryKey } = q.speakers(plugin);
  const say = (e: Error) => void toast.error(e.message);

  const pick = useMutation({
    mutationFn: ({ id, voice }: { id: string; voice: string | null }) => api(`/api/plugins/voices/${plugin}`, send("PUT", { speaker: id, voice })),
    onMutate: async ({ id, voice }) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, (s) => s && { ...s, speakers: s.speakers.map((x) => (x.id === id ? { ...x, voice } : x)) });
    },
    onError: say,
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  const listen = useMutation({
    mutationFn: (s: Speaker) => api<{ audio: string }>(`/api/plugins/voices/${plugin}/try`, send("POST", { speaker: s.id, name: s.name })),
    onSuccess: async ({ audio }) => {
      sound.current?.pause();
      sound.current = new Audio(`data:audio/wav;base64,${audio}`);
      await sound.current.play().catch(() => toast.error(tr("speakers.your_browser_blocked_playback_press")));
    },
    onError: say,
  });

  const nameOf = (id: string) => voices.find((v) => v.id === id)?.name ?? id;
  return (
    <ul className="mt-4 grid gap-3">
      {speakers.map((s) => (
        <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
          <span className="col-span-2 truncate sm:col-span-1">{s.name}</span>
          {!isPending && !voices.length ? (
            // Who speaks does not tell its voices: the name is typed, and none is the usual one.
            <Text key={s.voice} label={tr("speakers.voice_for", { value: s.name })} hint={tr("speakers.default", { value: usual.voice })} value={s.voice ?? ""} onDone={(v) => pick.mutate({ id: s.id, voice: v || null })} />
          ) : (
            <Select value={s.voice ?? USUAL} onValueChange={(v) => pick.mutate({ id: s.id, voice: v === USUAL ? null : v })}>
              <SelectTrigger aria-label={tr("speakers.voice_for", { value: s.name })}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-72">
                <SelectItem value={USUAL}>{tr("speakers.default_2")}{nameOf(usual.voice)})</SelectItem>
                <SelectSeparator />
                {s.voice && !voices.some((v) => v.id === s.voice) && <SelectItem value={s.voice}>{s.voice}</SelectItem>}
                {voices.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button variant="secondary" size="icon" aria-label={tr("speakers.play", { value: s.name })} disabled={listen.isPending || pick.isPending} onClick={() => listen.mutate(s)}>
            {listen.isPending && listen.variables.id === s.id ? <Loader2 className="animate-spin" /> : <Play />}
          </Button>
        </li>
      ))}
    </ul>
  );
}
