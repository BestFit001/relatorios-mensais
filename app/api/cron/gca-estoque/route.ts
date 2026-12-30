// Atualiza o estoque dos produtos de uma conta do Tiny (?conta=best para a Best Fit; sem nada, GCA). Cada chamada lê ~2.000 produtos pela lista paginada do Tiny (limite: 30 leituras/min); o que a lista não trouxer é lido um por vez; o agendador chama em sequência (minutos seguidos, de hora em hora)
// e, como só entram produtos ainda não lidos NESTA hora, as chamadas que sobram não fazem nada.
import { NextResponse } from "next/server";
import { comRegistro } from "../../../../lib/saudeRegistro";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { contaDe } from "../../../../lib/contasTiny";
import { atualizarEstoques } from "../../../../lib/tinyGcaEstoque";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tratar(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  try {
    const inicioDaHora = new Date(Math.floor(Date.now() / 3600e3) * 3600e3).toISOString();
    const r = await atualizarEstoques(35000, inicioDaHora, contaDe(new URL(req.url).searchParams.get("conta")));
    return NextResponse.json(r.ok ? { ok: true, feitos: r.feitos } : { ok: false, motivo: r.motivo, feitos: r.feitos }, { status: r.ok ? 200 : r.motivo === "limite" ? 429 : 502 });
  } catch {
    return NextResponse.json({ ok: false, motivo: "falha" }, { status: 500 });
  }
}

export const GET = comRegistro((req) => (new URL(req.url).searchParams.get("conta") === "best" ? "gca-estoque-best" : "gca-estoque"), tratar);
