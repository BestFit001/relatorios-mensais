// Busca automática das NF-e no Tiny (conta Best Fit) para uma lista de pedidos, pelo navegador, via /api/tiny-gca (acao "notas_dos_pedidos").
// Usada pelas abas de Checagem de Cancelados (Checagem, Impacto, Conferência e NF-e em cancelados): ninguém precisa mais subir planilha de notas.
// Só leitura: aqui nada é gravado; quem chama decide o que guardar.
import type { NotaTiny } from "./canceladosNfeLogica";

export type RespostaPedido = { notas?: NotaTiny[]; erro?: string };
export interface ErroGrave { mensagem: string; reconectar: boolean }
export interface SaidaConsulta { resultados: Record<string, RespostaPedido>; interrompido: boolean; erro: ErroGrave | null }
export interface OpcoesConsulta {
  /** devolve true para parar (o que já foi consultado fica nos resultados) */
  cancelado?: () => boolean;
  /** chamada a cada lote consultado: o que chegou agora e quantos já estão prontos de quantos */
  aoChegar?: (novos: Record<string, RespostaPedido>, prontos: number, total: number) => void;
  /** o Tiny pediu uma pausa de `segundos` */
  aoPausar?: (segundos: number) => void;
  porChamada?: number;
  simultaneas?: number;
}

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export const emailLogado = (): string => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };

/** Consulta as notas de cada pedido (id como vem da planilha). Duas filas em paralelo; o limite de chamadas do Tiny pausa as duas. */
export async function consultarNotasNoTiny(pedidos: string[], op: OpcoesConsulta = {}): Promise<SaidaConsulta> {
  const porChamada = op.porChamada ?? 6, simultaneas = op.simultaneas ?? 2;
  const fila = Array.from(new Set(pedidos.map((p) => String(p).trim()).filter(Boolean)));
  const total = fila.length;
  const resultados: Record<string, RespostaPedido> = {};
  let prontos = 0, pausaAte = 0, erro: ErroGrave | null = null, parou = false;

  async function chamar(lote: string[]) {
    const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "notas_dos_pedidos", conta: "best", email: emailLogado(), pedidos: lote }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j?.limite) { const e: any = new Error(j?.erro || `Erro ${r.status}`); e.reconectar = !!j?.reconectar; throw e; }
    return j;
  }
  async function trabalhador() {
    while (fila.length && !erro) {
      if (op.cancelado?.()) { parou = true; return; }
      const espera = pausaAte - Date.now();
      if (espera > 0) { await dormir(Math.min(espera, 1000)); continue; }
      const lote = fila.splice(0, porChamada);
      try {
        const j = await chamar(lote);
        const novos: Record<string, RespostaPedido> = {};
        for (const [id, v] of Object.entries<any>(j.resultados || {})) novos[id] = v?.erro ? { erro: String(v.erro) } : { notas: v?.notas || [] };
        Object.assign(resultados, novos); prontos += Object.keys(novos).length;
        const pend: string[] = j.pendentes || [];
        if (pend.length) fila.unshift(...lote.filter((p) => pend.includes(p) && !(p in resultados)));
        op.aoChegar?.(novos, prontos, total);
        if (j.limite) { const s = Number(j.esperarS) || 60; pausaAte = Date.now() + s * 1000; op.aoPausar?.(s); }
      } catch (e: any) { erro = { mensagem: String(e?.message || e), reconectar: !!e?.reconectar }; fila.unshift(...lote); }
    }
  }
  await Promise.all(Array.from({ length: simultaneas }, trabalhador));
  return { resultados, interrompido: parou && fila.length > 0, erro };
}
