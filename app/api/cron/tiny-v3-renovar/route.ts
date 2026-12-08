// Mantém as conexões com o Tiny v3 vivas: renova o token de cada conta (GCA e Best Fit) uma vez por dia (a renovação vale 1 dia; cada renovação emite uma nova).
import { NextResponse } from "next/server";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { LISTA_CONTAS } from "../../../../lib/contasTiny";
import { repositorioDa, tokenDeAcesso } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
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
  return NextResponse.json({ contas, renovado: contas.gca?.renovado ?? false });
}
