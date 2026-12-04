// Mantém a conexão com o Tiny v3 viva: renova o token uma vez por dia (a renovação vale 1 dia; cada renovação emite uma nova).
import { NextResponse } from "next/server";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { tokenDeAcesso } from "../../../../lib/tinyV3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  try {
    const r = await tokenDeAcesso(undefined, true);
    return NextResponse.json("erro" in r ? { renovado: false, motivo: r.erro } : { renovado: true });
  } catch (e: any) {
    return NextResponse.json({ renovado: false, motivo: "falha" }, { status: 500 });
  }
}
