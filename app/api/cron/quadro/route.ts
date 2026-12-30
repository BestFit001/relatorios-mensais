// Agendador: refaz o Quadro de Informações gerenciais todo dia (13:10 UTC = 10:10 em Brasília), para o robô e a tela já encontrarem o dia pronto.
import { NextResponse } from "next/server";
import { comRegistro } from "../../../../lib/saudeRegistro";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { obterQuadro } from "../../../../lib/quadroServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tratar(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  try {
    const r = await obterQuadro({ forcar: true });
    return NextResponse.json({ ok: true, dia: r.quadro.dia, produtos: r.quadro.resumo.produtos, guardado: r.guardado });
  } catch (e: any) {
    console.error("Erro no cron do Quadro:", String(e?.message || e).slice(0, 200));
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export const GET = comRegistro("quadro", tratar);
