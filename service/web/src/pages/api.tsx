// API: the keys, and what the API answers (docs/api.md). The calls come from lib/api-docs.ts, which a test keeps true.
import { useNavigate, useParams } from "react-router";
import { Code } from "@/components/code";
import { Keys } from "@/components/keys";
import { Page } from "@/components/page";
import { Webhooks } from "@/components/webhooks";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CALLS, type Call, curl, ERRORS } from "@/lib/api-docs";

const TABS = { chaves: "Chaves", webhooks: "Webhooks", documentacao: "Documentação" };

export function ApiPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const now = tab && tab in TABS ? tab : "chaves";
  const base = window.location.origin;
  return (
    <Page title="API" text="Para ligar um sistema seu, como um ERP, uma loja ou um script: ele avisa e pede aprovações nos seus gadgets.">
      <Tabs value={now} onValueChange={(t) => void navigate(t === "chaves" ? "/desenvolvedor/api" : `/desenvolvedor/api/${t}`, { replace: true, preventScrollReset: true })}>
        <TabsList>
          {Object.entries(TABS).map(([id, name]) => (
            <TabsTrigger key={id} value={id}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="chaves" className="mt-4">
          <Keys />
        </TabsContent>
        <TabsContent value="webhooks" className="mt-4">
          <Webhooks />
        </TabsContent>
        <TabsContent value="documentacao" className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4">
          <section className="notch grid grid-cols-[minmax(0,1fr)] gap-3 bg-card p-5 text-sm">
            <p>Todas as chamadas começam com este endereço e levam a sua chave no cabeçalho:</p>
            <Code>{`${base}/api/v1`}</Code>
            <Code>{"Authorization: Bearer pk_…"}</Code>
          </section>
          {CALLS.map((c) => (
            <CallCard key={c.method + c.path} c={c} base={base} />
          ))}
          <section className="notch bg-card p-5">
            <h2 className="font-semibold">Quando algo dá errado</h2>
            <p className="mt-1 text-sm text-silver">A resposta traz uma frase em “error” dizendo o que corrigir.</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
              {ERRORS.map(([code, what]) => (
                <div key={code} className="contents">
                  <dt className="font-mono text-orange">{code}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        </TabsContent>
      </Tabs>
    </Page>
  );
}

function CallCard({ c, base }: { c: Call; base: string }) {
  return (
    <section className="notch grid grid-cols-[minmax(0,1fr)] gap-4 bg-card p-5 lg:grid-cols-[repeat(2,minmax(0,1fr))] lg:gap-6">
      <div className="min-w-0">
        <h2 className="font-semibold">{c.title}</h2>
        <p className="mt-1 font-mono text-sm">
          <span className={c.method === "DELETE" ? "text-orange" : "text-yellow"}>{c.method}</span> {c.path}
        </p>
        <p className="mt-2 text-sm text-silver">{c.what}</p>
        {c.fields.length > 0 && (
          <dl className="mt-4 grid gap-3 text-sm">
            {c.fields.map((f) => (
              <div key={f.name}>
                <dt className="flex flex-wrap items-baseline gap-x-2">
                  <code className="font-semibold">{f.name}</code>
                  <span className="text-xs text-silver">{f.type}</span>
                  {f.needed && <span className="text-xs text-yellow">obrigatório</span>}
                </dt>
                <dd className="text-silver">{f.what}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
        <Code>{curl(c, base)}</Code>
        <div className="mt-1 text-xs text-silver">Resposta</div>
        <Code copy={false}>{JSON.stringify(c.answers, null, 2)}</Code>
      </div>
    </section>
  );
}
