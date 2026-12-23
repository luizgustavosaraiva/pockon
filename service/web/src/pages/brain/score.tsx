// Placar: whether it is getting better, from what is already recorded. No model is asked for any of it.
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as q from "@/lib/queries";

const LEAST = 10; // with fewer answers a percentage says nothing
const part = (n: number, all: number) => (all ? `${Math.round((n / all) * 100)}%` : "–");
const count = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

export function ScoreTab() {
  const { data: s } = useQuery(q.score);
  if (!s) return null;
  const facts = [
    { name: "Precisaram de correção", value: part(s.all.wrong, s.all.answers), text: `${s.all.wrong} de ${count(s.all.answers, "resposta", "respostas")}` },
    { name: "Você marcou como boas", value: String(s.all.good), text: "com o polegar, na Conversa" },
    { name: "Tempo de uma resposta", value: s.usualMs ? `${(s.usualMs / 1000).toFixed(1).replace(".", ",")} s` : "–", text: "até terminar de responder; metade leva menos" },
    { name: "Memórias usadas", value: part(s.memories.used, s.memories.all), text: `${s.memories.used} de ${s.memories.all}` },
    { name: "Habilidades usadas", value: part(s.skills.used, s.skills.all), text: `${s.skills.used} de ${s.skills.all}` },
    { name: "Ações que falharam", value: part(s.tools.failed, s.tools.all), text: `${s.tools.failed} de ${s.tools.all}` },
    { name: "Trabalhos prontos", value: String(s.works.done), text: s.works.failed ? `${s.works.failed} não deram certo` : "nenhum falhou" },
  ];
  const weeks = s.weeks.filter((w) => w.answers);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-silver">Últimas 8 semanas. Uma correção é quando você diz que ele errou, na conversa ou no polegar para baixo.</p>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {facts.map((f) => (
          <div key={f.name} className="notch-sm grid content-start gap-1 bg-card p-4">
            <dt className="text-sm text-silver">{f.name}</dt>
            <dd className="text-2xl font-semibold">{f.value}</dd>
            <dd className="text-xs text-silver">{f.text}</dd>
          </div>
        ))}
      </dl>
      <section className="notch grid gap-2 bg-card p-5">
        <h2 className="font-semibold">A memória está ajudando?</h2>
        <p className="text-sm">
          {s.withMemory.answers < LEAST || s.without.answers < LEAST ? (
            `Ainda não dá para dizer: são precisas ${LEAST} respostas de cada tipo. Há ${s.withMemory.answers} com memória e ${s.without.answers} sem.`
          ) : (
            <>
              Com memória, <b>{part(s.withMemory.wrong, s.withMemory.answers)}</b> das respostas precisaram de correção. Sem, <b>{part(s.without.wrong, s.without.answers)}</b>.
            </>
          )}
        </p>
      </section>
      {weeks.length > 0 && (
        <section className="notch bg-card px-3 py-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Semana de</TableHead>
                <TableHead className="text-right">Respostas</TableHead>
                <TableHead className="text-right">Corrigidas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {weeks.map((w) => (
                <TableRow key={w.from}>
                  <TableCell>{w.from.split("-").reverse().slice(0, 2).join("/")}</TableCell>
                  <TableCell className="text-right">{w.answers}</TableCell>
                  <TableCell className="text-right">
                    {w.wrong} <span className="text-silver">({part(w.wrong, w.answers)})</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  );
}
