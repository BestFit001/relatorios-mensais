// Traz as notas fiscais do MÊS ATUAL de uma conta do Tiny (v3) para o banco, sozinho. Chamado por um agendador (?conta=best para a Best Fit; sem nada, GCA).
// Só relê o mês corrente (para pegar cancelamentos de notas do mês); meses anteriores ficam como estão.
import { NextResponse } from "next/server";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { contaDe, mesAtual } from "../../../../lib/contasTiny";
import { refletirNotasNosFaturados, sincronizarPaginaNotas } from "../../../../lib/tinyGcaNotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  const conta = contaDe(new URL(req.url).searchParams.get("conta"));
  const inicio = Date.now(); const periodo = mesAtual();
  try {
    let offset: number | null = 0, lidos = 0;
    while (offset !== null && Date.now() - inicio < 45000) {
      const r = await sincronizarPaginaNotas(offset, conta, periodo);
      if (!r.ok) return NextResponse.json({ ok: false, motivo: r.motivo, lidos }, { status: r.motivo === "limite" ? 429 : 502 });
      lidos += r.lidos; offset = r.proximo;
      if (offset !== null) await new Promise((ok) => setTimeout(ok, 2000));
    }
    // mesmo que a leitura tenha parado no meio, o que já está guardado vira faturado (só a GCA usa as notas como faturados)
    const faturados = conta === "gca" ? await refletirNotasNosFaturados() : undefined;
    return NextResponse.json({ ok: true, conta, lidos, completo: offset === null, mes: `${periodo.ano}-${String(periodo.mes).padStart(2, "0")}`, faturados });
  } catch {
    return NextResponse.json({ ok: false, motivo: "falha" }, { status: 500 });
  }
}
