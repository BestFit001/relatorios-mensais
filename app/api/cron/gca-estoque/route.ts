// Mantém o estoque dos produtos da GCA em dia: a cada chamada lê os ~20 produtos com leitura mais antiga (respeitando o limite de 30 leituras/min do Tiny).
import { NextResponse } from "next/server";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { atualizarEstoques } from "../../../../lib/tinyGcaEstoque";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  try {
    const r = await atualizarEstoques(42000);
    return NextResponse.json(r.ok ? { ok: true, feitos: r.feitos } : { ok: false, motivo: r.motivo, feitos: r.feitos }, { status: r.ok ? 200 : r.motivo === "limite" ? 429 : 502 });
  } catch {
    return NextResponse.json({ ok: false, motivo: "falha" }, { status: 500 });
  }
}
