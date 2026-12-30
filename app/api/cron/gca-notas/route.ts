// Traz as notas fiscais do MÊS ATUAL de uma conta do Tiny (v3) para o banco, sozinho. Chamado por um agendador (?conta=best para a Best Fit; sem nada, GCA).
// Só relê o mês corrente (para pegar cancelamentos de notas do mês); meses anteriores ficam como estão.
import { NextResponse } from "next/server";
import { comRegistro } from "../../../../lib/saudeRegistro";
import { autorizarCron } from "../../../../lib/concorrentes/servidor";
import { contaDe, mesAtual } from "../../../../lib/contasTiny";
import { refletirNotasNosFaturados, sincronizarPaginaNotas } from "../../../../lib/tinyGcaNotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function tratar(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  const conta = contaDe(new URL(req.url).searchParams.get("conta"));
  const inicio = Date.now(); const periodo = mesAtual();
  // nos 3 primeiros dias do mês, relê também o mês anterior (notas do fim do mês que foram canceladas ou emitidas depois da última leitura)
  const hoje = new Date(Date.now() - 3 * 36e5).getUTCDate();
  const periodos = [periodo, ...(hoje <= 3 ? [periodo.mes === 1 ? { ano: periodo.ano - 1, mes: 12 } : { ano: periodo.ano, mes: periodo.mes - 1 }] : [])];
  try {
    let lidos = 0, completo = true;
    for (const per of periodos) {
      let offset: number | null = 0;
      while (offset !== null && Date.now() - inicio < 45000) {
        const r = await sincronizarPaginaNotas(offset, conta, per);
        if (!r.ok) return NextResponse.json({ ok: false, motivo: r.motivo, lidos }, { status: r.motivo === "limite" ? 429 : 502 });
        lidos += r.lidos; offset = r.proximo;
        if (offset !== null) await new Promise((ok) => setTimeout(ok, 2000));
      }
      if (offset !== null) completo = false;
    }
    // mesmo que a leitura tenha parado no meio, o que já está guardado vira faturado (GCA e Best Fit: as notas do Tiny são os faturados)
    const faturados = await refletirNotasNosFaturados(conta);
    return NextResponse.json({ ok: true, conta, lidos, completo, mes: `${periodo.ano}-${String(periodo.mes).padStart(2, "0")}`, faturados });
  } catch {
    return NextResponse.json({ ok: false, motivo: "falha" }, { status: 500 });
  }
}

export const GET = comRegistro((req) => (new URL(req.url).searchParams.get("conta") === "best" ? "gca-notas-best" : "gca-notas"), tratar);
