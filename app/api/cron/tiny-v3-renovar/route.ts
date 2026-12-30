// Mantém as conexões com o Tiny v3 vivas: renova o token de cada conta (GCA e Best Fit) uma vez por dia (a renovação vale 1 dia; cada renovação emite uma nova).
import { NextResponse } from "next/server";
import { comRegistro } from "../../../../lib/saudeRegistro";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { LISTA_CONTAS } from "../../../../lib/contasTiny";
import { repositorioDa, tokenDeAcesso } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function tratar(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  const contas: Record<string, { renovado: boolean; motivo?: string }> = {};
  for (const conta of LISTA_CONTAS) {
    try {
      const r = await tokenDeAcesso(repositorioDa(conta), true);
      contas[conta] = "erro" in r ? { renovado: false, motivo: r.erro } : { renovado: true };
    } catch { contas[conta] = { renovado: false, motivo: "falha" }; }
  }
  // conta ainda não conectada não é falha da rotina; qualquer outra recusa do Tiny é
  const ok = Object.values(contas).every((c) => c.renovado || c.motivo === "nao_conectado");
  const quebradas = Object.entries(contas).filter(([, c]) => !c.renovado && c.motivo !== "nao_conectado").map(([k, c]) => `${k}: ${c.motivo}`).join("; ");
  return NextResponse.json({ ok, ...(quebradas ? { erro: quebradas } : {}), contas, renovado: contas.gca?.renovado ?? false });
}

export const GET = comRegistro("tiny-v3-renovar", tratar);
