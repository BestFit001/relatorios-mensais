"use client";
// Peças visuais da "Análise dos anúncios", iguais no Mercado Livre e nos demais canais.
import React from "react";
import { ORDEM_ACOES, ROTULO_ACAO } from "./fmtML";
import type { Acao } from "../../lib/adsMl";

export const Selo = ({ acao }: { acao: Acao }) => (
  <span title={ROTULO_ACAO[acao].dica} className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${ROTULO_ACAO[acao].cor}`}>{ROTULO_ACAO[acao].rotulo}</span>
);
export const cor = (v: number) => (v >= 0 ? "text-emerald-400" : "text-rose-400");
export const card = (titulo: string, valor: string, sub?: string, c = "text-white") => (
  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{titulo}</div>
    <div className={`text-lg font-black mt-1 ${c}`}>{valor}</div>
    {sub && <div className="text-[10px] text-slate-500 mt-0.5">{sub}</div>}
  </div>
);

export function PaginacaoAnalise({ total, pag, porPagina, setPag, setPorPagina, rotulo }: { total: number; pag: number; porPagina: number; setPag: (n: number) => void; setPorPagina: (n: number) => void; rotulo: string }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mt-4" data-paginacao-ml>
      <span className="text-[11px] text-slate-500">{total === 0 ? `0 ${rotulo}` : `${(pag - 1) * porPagina + 1}–${Math.min(pag * porPagina, total)} de ${total} ${rotulo}`}</span>
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <select value={porPagina} onChange={(e) => { setPorPagina(Number(e.target.value)); setPag(1); }} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none cursor-pointer">{[10, 25, 50, 100, 500].map((n) => <option key={n} value={n}>{n} por página</option>)}</select>
        <button type="button" disabled={pag <= 1} onClick={() => setPag(pag - 1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 disabled:opacity-30 cursor-pointer">‹ Anterior</button>
        <span>{pag}/{paginas}</span>
        <button type="button" disabled={pag >= paginas} onClick={() => setPag(pag + 1)} className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-700 bg-slate-950 text-slate-300 disabled:opacity-30 cursor-pointer">Próxima ›</button>
      </div>
    </div>
  );
}

/** Botões "Todos" + uma por ação (Escalar, Manter…), com a quantidade e a liquidez de cada. */
export function FiltroAcoes({ acao, setAcao, porAcao, total, R }: { acao: Acao | "todas"; setAcao: (a: Acao | "todas") => void; porAcao: Record<Acao, { n: number; liquidez: number }>; total: number; R: (v: number) => string }) {
  return (
    <div className="flex flex-wrap gap-2 mt-5" data-acoes-ml>
      <button type="button" onClick={() => setAcao("todas")} className={`px-3 py-2 rounded-xl text-[11px] font-bold border cursor-pointer ${acao === "todas" ? "bg-purple-600 border-purple-400 text-white" : "bg-slate-950 border-slate-700 text-slate-400"}`}>Todos ({total})</button>
      {ORDEM_ACOES.filter((a) => porAcao[a].n > 0).map((a) => (
        <button key={a} type="button" data-filtro-acao={a} onClick={() => setAcao(a)} title={ROTULO_ACAO[a].dica} className={`px-3 py-2 rounded-xl text-[11px] font-bold border cursor-pointer ${acao === a ? "bg-purple-600 border-purple-400 text-white" : ROTULO_ACAO[a].cor}`}>
          {ROTULO_ACAO[a].rotulo} ({porAcao[a].n}) · {R(porAcao[a].liquidez)}
        </button>
      ))}
    </div>
  );
}
