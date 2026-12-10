"use client";
// Entregas no prazo x atrasos por analista e por tipo de tarefa. Regras em lib/prazosEntregas.ts.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { buscarTudo } from "../../lib/buscarTudo";
import { carregarFeriadosExtras } from "../../lib/diasUteisDb";
import { nomeDeExibicao } from "../../lib/nomes";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { ROTULO_TIPO, TIPOS_ENTREGA, ocorrenciasDeEntrega, pctNoPrazo, resumirEntregas, totalDe, type Ocorrencia, type TipoEntrega } from "../../lib/prazosEntregas";

const th = "px-3 py-2 text-right text-[10px] font-bold uppercase text-slate-500";
const td = "px-3 py-2 text-right text-sm tabular-nums";
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export default function PrazosEntregas({ inicio, fim, rotuloPeriodo }: { inicio: string; fim: string; rotuloPeriodo: string }) {
  const [dados, setDados] = useState<{ t: any[]; c: any[]; a: any[] } | null>(null);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [soAtrasos, setSoAtrasos] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        await carregarFeriadosExtras(supabase).catch(() => "");
        const [t, c, a] = await Promise.all([buscarTudo("home_tarefas", "*"), buscarTudo("home_tarefas_conclusoes", "*"), buscarTudo("home_tarefas_adiamentos", "*")]);
        if (vivo) setDados({ t: t as any[], c: c as any[], a: a as any[] });
      } catch (e: any) { if (vivo) setErro(e?.message || String(e)); }
    })();
    return () => { vivo = false; };
  }, []);

  const ocs = useMemo(() => (dados ? ocorrenciasDeEntrega(dados.t, dados.c, dados.a, { inicio, fim }) : []), [dados, inicio, fim]);
  const resumo = useMemo(() => resumirEntregas(ocs), [ocs]);
  const emails = useMemo(() => Array.from(resumo.keys()).sort((a, b) => nomeDeExibicao(a).localeCompare(nomeDeExibicao(b))), [resumo]);
  const geral = useMemo(() => {
    const g = TIPOS_ENTREGA.reduce((m, t) => ({ ...m, [t]: { noPrazo: 0, atrasos: 0 } }), {} as Record<TipoEntrega, { noPrazo: number; atrasos: number }>);
    resumo.forEach((r) => TIPOS_ENTREGA.forEach((t) => { g[t].noPrazo += r[t].noPrazo; g[t].atrasos += r[t].atrasos; }));
    return g;
  }, [resumo]);
  const detalhe: Ocorrencia[] = aberto ? ocs.filter((o) => o.email === aberto && (!soAtrasos || o.situacao === "atraso")) : [];
  const pagResumo = usePaginacao("gestor_prazos_resumo", 20);
  const pagDetalhe = usePaginacao("gestor_prazos_detalhe", 10);
  const pr = paginar(emails.length, pagResumo.pagina, pagResumo.tamanho); const emailsPag = emails.slice(pr.inicio, pr.fim);
  const pd = paginar(detalhe.length, pagDetalhe.pagina, pagDetalhe.tamanho); const detalhePag = detalhe.slice(pd.inicio, pd.fim);

  const celula = (c: { noPrazo: number; atrasos: number }, marca: string) => {
    const p = pctNoPrazo(c);
    return <td className={td} data-celula={marca}>
      <span className="text-emerald-300 font-semibold" data-no-prazo>{c.noPrazo}</span><span className="text-slate-600"> / </span><span className={c.atrasos ? "text-rose-400 font-semibold" : "text-slate-500"} data-atrasos>{c.atrasos}</span>
      {p !== null && <span className="block text-[10px] text-slate-500">{p.toFixed(0)}% no prazo</span>}
    </td>;
  };

  return (
    <section className="space-y-4" data-secao="prazos">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-indigo-300 mr-2">Entregas no prazo e atrasos</h2>
        <span className="text-[11px] text-slate-400">{rotuloPeriodo}</span>
      </div>
      {erro && <p className="text-sm text-rose-300">Erro ao carregar as tarefas: {erro}</p>}
      {!dados && !erro ? <p className="text-sm text-slate-400">Carregando as tarefas…</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full" data-tabela-prazos>
            <thead className="bg-slate-900"><tr>
              <th className={th + " !text-left"}>Analista</th>
              {TIPOS_ENTREGA.map((t) => <th key={t} className={th}>{ROTULO_TIPO[t]}<span className="block normal-case font-normal text-slate-600">no prazo / atrasos</span></th>)}
              <th className={th}>Total<span className="block normal-case font-normal text-slate-600">no prazo / atrasos</span></th>
              <th className={th}></th>
            </tr></thead>
            <tbody className="divide-y divide-slate-800">
              {emailsPag.map((e) => { const r = resumo.get(e)!; return (
                <tr key={e} data-prazo-analista={e}>
                  <td className="px-3 py-2 text-sm font-semibold text-white">{nomeDeExibicao(e)}</td>
                  {TIPOS_ENTREGA.map((t) => <React.Fragment key={t}>{celula(r[t], t)}</React.Fragment>)}
                  {celula(totalDe(r), "total")}
                  <td className="px-3 py-2 text-right"><button type="button" data-ver-detalhe={e} onClick={() => { setAberto(aberto === e ? null : e); pagDetalhe.voltarAoInicio(); }} className="px-3 py-1 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white cursor-pointer">{aberto === e ? "Fechar" : "Ver detalhes"}</button></td>
                </tr>
              ); })}
              {!emails.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-xs text-slate-500">Nenhuma entrega com prazo dentro deste período.</td></tr>}
            </tbody>
            {emails.length > 0 && <tfoot className="bg-slate-900"><tr data-prazo-total>
              <td className="px-3 py-2 text-sm font-bold text-white">Todos</td>
              {TIPOS_ENTREGA.map((t) => <React.Fragment key={t}>{celula(geral[t], t)}</React.Fragment>)}
              {celula(TIPOS_ENTREGA.reduce((a, t) => ({ noPrazo: a.noPrazo + geral[t].noPrazo, atrasos: a.atrasos + geral[t].atrasos }), { noPrazo: 0, atrasos: 0 }), "total")}
              <td />
            </tr></tfoot>}
          </table>
        </div>
      )}
      {!!dados && <Paginacao total={emails.length} pagina={pr.pagina} tamanho={pagResumo.tamanho} onPagina={pagResumo.setPagina} onTamanho={pagResumo.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="analistas" />}
      {aberto && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3" data-detalhe-prazos>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-bold text-white">{nomeDeExibicao(aberto)}: entregas do período</h3>
            <label className="text-xs text-slate-300 flex items-center gap-2 cursor-pointer"><input type="checkbox" data-so-atrasos checked={soAtrasos} onChange={(e) => { setSoAtrasos(e.target.checked); pagDetalhe.voltarAoInicio(); }} /> só atrasos</label>
          </div>
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr><th className={th + " !text-left"}>Data</th><th className={th + " !text-left"}>Tarefa</th><th className={th + " !text-left"}>Tipo</th><th className={th + " !text-left"}>Situação</th><th className={th + " !text-left"}>Detalhe</th><th className={th + " !text-left"}>Justificativa</th></tr></thead>
            <tbody className="divide-y divide-slate-800">
              {detalhePag.map((o, i) => (
                <tr key={i} data-linha-prazo={o.situacao}>
                  <td className="px-3 py-2 text-xs text-slate-300">{dataBR(o.data)}</td><td className="px-3 py-2 text-xs text-white">{o.titulo}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{ROTULO_TIPO[o.tipo]}</td>
                  <td className={"px-3 py-2 text-xs font-semibold " + (o.situacao === "atraso" ? "text-rose-400" : "text-emerald-300")}>{o.situacao === "atraso" ? "Atraso" : "No prazo"}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{o.detalhe}</td>
                  <td className="px-3 py-2 text-xs text-slate-200" data-motivo>{o.justificavel ? (o.motivo || <span className="text-slate-600">sem justificativa registrada</span>) : <span className="text-slate-600">—</span>}</td>
                </tr>
              ))}
              {!detalhe.length && <tr><td colSpan={6} className="px-3 py-4 text-center text-xs text-slate-500">Nada para mostrar.</td></tr>}
            </tbody>
          </table></div>
          <Paginacao total={detalhe.length} pagina={pd.pagina} tamanho={pagDetalhe.tamanho} onPagina={pagDetalhe.setPagina} onTamanho={pagDetalhe.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="entregas" />
        </div>
      )}
      <p className="text-[11px] text-slate-500">Cada troca de data feita no aviso de tarefa vencida conta como 1 atraso, mesmo na mesma tarefa; concluir depois do prazo ou deixar vencer conta mais 1. Nas cíclicas (diária, semanal, mensal) cada ciclo é uma entrega. Só entram tarefas com prazo ou ciclo; justificativas existem a partir de hoje.</p>
    </section>
  );
}
