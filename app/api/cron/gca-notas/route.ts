// Traz as notas fiscais da GCA (Tiny v3) para o banco, sozinho. Chamado por um agendador (a cada 2 h).
// Relê os últimos 60 dias (para pegar notas que foram canceladas depois); se a tabela ainda está vazia, lê tudo.
import { NextResponse } from "next/server";
import { autorizarCron, supabaseServidor } from "../../../../lib/concorrentes/servidor";
import { diasAtras, refletirNotasNosFaturados, sincronizarPaginaNotas } from "../../../../lib/tinyGcaNotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const a = autorizarCron(req);
  if (a === "sem_segredo") return NextResponse.json({ erro: "CRON_SECRET não configurado." }, { status: 503 });
  if (a !== "ok") return NextResponse.json({ erro: "Negado." }, { status: 401 });
  const inicio = Date.now();
  try {
    const { count } = await supabaseServidor().from("gca_notas").select("id", { count: "exact", head: true });
    const desde = count && count > 0 ? diasAtras(60) : undefined;
    let offset: number | null = 0, lidos = 0;
    while (offset !== null && Date.now() - inicio < 45000) {
      const r = await sincronizarPaginaNotas(offset, desde);
      if (!r.ok) return NextResponse.json({ ok: false, motivo: r.motivo, lidos }, { status: r.motivo === "limite" ? 429 : 502 });
      lidos += r.lidos; offset = r.proximo;
      if (offset !== null) await new Promise((ok) => setTimeout(ok, 2000));
    }
    // mesmo que a leitura tenha parado no meio, o que já está guardado vira faturado
    const faturados = await refletirNotasNosFaturados();
    return NextResponse.json({ ok: true, lidos, completo: offset === null, desde: desde ?? "tudo", faturados });
  } catch {
    return NextResponse.json({ ok: false, motivo: "falha" }, { status: 500 });
  }
}
