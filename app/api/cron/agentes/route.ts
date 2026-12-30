// Agendador dos agentes do robozinho: todo dia 10:30 UTC (07:30 em Brasília) roda cada agente ligado que ainda não tem relatório de hoje.
// Cada agente roda numa chamada própria (/api/agentes, limite de 60 s por agente) e estas chamadas saem em paralelo.
import { NextResponse } from "next/server";
import { comRegistro } from "../../../../lib/saudeRegistro";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { hojeIso } from "../../../../lib/agentes";
import { todosAgentes } from "../../../../lib/agentesServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_POR_VEZ = 25;

async function tratar(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  try {
    const hoje = hojeIso();
    const devidos = (await todosAgentes()).filter((x) => x.ativo && x.ultimoDia !== hoje).slice(0, MAX_POR_VEZ);
    const segredo = process.env.CRON_SECRET || "";
    const origem = new URL(req.url).origin;
    const rodadas = await Promise.allSettled(devidos.map((ag) => fetch(`${origem}/api/agentes`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-cron-secret": segredo }, body: JSON.stringify({ acao: "executar", id: ag.id, dono: ag.dono }),
      signal: AbortSignal.timeout(58000),
    }).then((r) => r.ok)));
    const ok = rodadas.filter((r) => r.status === "fulfilled" && r.value).length;
    return NextResponse.json({ ok: true, agentes: devidos.length, concluidos: ok });
  } catch (e: any) {
    console.error("Erro no cron dos agentes:", String(e?.message || e).slice(0, 200));
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export const GET = comRegistro("agentes", tratar);
