"use client";
// Calendário mensal das datas comerciais, no estilo de calendário de parede: números grandes, domingos e feriados em vermelho,
// e as datas comerciais dentro de cada dia. Clicar num dia filtra a lista do mês embaixo (também paginada).
import React, { useEffect, useMemo, useState } from "react";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { feriadosNacionais } from "../../lib/diasUteis";
import { DIAS_SEMANA_CAB, MESES, dataCurta, eventosDoDia, eventosDoMes, gradeDoMes, quandoTexto, rotuloCanais, somarMeses, type DataComercial } from "../../lib/datasComerciais";

const FONTE_NUMERO = 'Impact, Haettenschweiler, "Arial Narrow Bold", Oswald, "Arial Narrow", sans-serif';   // números grandes e estreitos, como no calendário de parede
const CHIP: Record<string, string> = {
  "Data dupla": "bg-fuchsia-600/80 text-white",
  "Data sazonal": "bg-sky-600/80 text-white",
  "Campanha de marketplace": "bg-amber-500/90 text-slate-950",
  "Feriado": "bg-slate-600 text-white",
  "Ação estratégica": "bg-emerald-600/80 text-white",
};
const MAX_POR_DIA = 3;

export default function CalendarioDatas({ lista, canaisValidos, hoje, foco, mexe, rotuloResp, onEditar, onNova }: {
  lista: DataComercial[]; canaisValidos: string[]; hoje: string; foco: { ym: string; n: number } | null; mexe: (d: DataComercial) => boolean; rotuloResp?: (d: DataComercial) => string | null; onEditar: (d: DataComercial) => void; onNova: (data: string) => void;
}) {
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [dia, setDia] = useState<string | null>(null);
  const pag = usePaginacao("inicio_datas_mes", 10);
  const [ano, m] = [+mes.slice(0, 4), +mes.slice(5, 7)];
  const grade = useMemo(() => gradeDoMes(ano, m), [ano, m]);
  const doMes = useMemo(() => eventosDoMes(lista, mes), [lista, mes]);
  const itensLista = useMemo(() => (dia ? eventosDoDia(lista, dia) : doMes), [dia, lista, doMes]);
  useEffect(() => { setDia(null); }, [mes]);
  useEffect(() => { if (foco) setMes(foco.ym); }, [foco]);   // depois de salvar à mão, mostra o mês da data
  useEffect(() => { pag.voltarAoInicio(); }, [mes, dia]);   // eslint-disable-line react-hooks/exhaustive-deps
  const p = paginar(itensLista.length, pag.pagina, pag.tamanho);
  const irPara = (ym: string) => setMes(ym);
  const anoHoje = +hoje.slice(0, 4);
  const anos = Array.from(new Set([anoHoje - 1, anoHoje, anoHoje + 1, anoHoje + 2, ano])).sort();

  return (
    <div className="space-y-4" data-calendario>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-mes-anterior onClick={() => irPara(somarMeses(mes, -1))} aria-label="Mês anterior" className="px-3 py-2 rounded-lg text-sm font-bold bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer">‹</button>
        <select data-sel-mes value={m} onChange={(e) => irPara(`${ano}-${String(+e.target.value).padStart(2, "0")}`)} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-bold text-white">
          {MESES.map((nome, i) => <option key={nome} value={i + 1}>{nome}</option>)}
        </select>
        <select data-sel-ano value={ano} onChange={(e) => irPara(`${e.target.value}-${String(m).padStart(2, "0")}`)} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-bold text-white">
          {anos.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <button type="button" data-mes-proximo onClick={() => irPara(somarMeses(mes, 1))} aria-label="Próximo mês" className="px-3 py-2 rounded-lg text-sm font-bold bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer">›</button>
        <button type="button" data-mes-hoje onClick={() => irPara(hoje.slice(0, 7))} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 cursor-pointer">Hoje</button>
        <span className="ml-auto flex flex-wrap gap-3 text-[10px] text-slate-400">
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-fuchsia-600/80 inline-block" />Data dupla</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-sky-600/80 inline-block" />Data sazonal</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-amber-500/90 inline-block" />Campanha de marketplace</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-emerald-600/80 inline-block" />Ação estratégica</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded border border-dashed border-slate-300 inline-block" />A confirmar</span>
        </span>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[860px] rounded-xl overflow-hidden border border-slate-700">
          <h3 className="sr-only">{MESES[m - 1]} de {ano}</h3>
          <div className="grid grid-cols-7">
            {DIAS_SEMANA_CAB.map((n, i) => (
              <div key={n} className={`text-center py-2 text-xs font-black tracking-wide uppercase ${i === 0 ? "bg-red-600 text-white" : "bg-slate-800 text-white"}`}>{n}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 bg-slate-700 gap-px" data-grade>
            {grade.map((c) => {
              const evs = eventosDoDia(lista, c.iso); const feriado = feriadosNacionais(+c.iso.slice(0, 4)).get(c.iso);
              const vermelho = c.domingo || !!feriado; const ehHoje = c.iso === hoje; const sel = dia === c.iso;
              const extras = evs.length - MAX_POR_DIA;
              return (
                <button key={c.iso} type="button" data-dia={c.iso} data-qtd={evs.length} data-fora={c.doMes ? undefined : "1"} onClick={() => setDia(sel ? null : c.iso)} aria-pressed={sel}
                  title={feriado ? `${feriado} (feriado)` : undefined}
                  className={`relative text-left min-h-[118px] p-2 flex flex-col gap-1 cursor-pointer transition-colors ${c.doMes ? "bg-slate-900 hover:bg-slate-800/80" : "bg-slate-950 hover:bg-slate-900"} ${sel ? "ring-2 ring-inset ring-indigo-400" : ""}`}>
                  <span className="flex items-start justify-between gap-1">
                    <span data-numero style={{ fontFamily: FONTE_NUMERO, fontSize: 44, lineHeight: 1 }} className={`${vermelho ? "text-red-500" : "text-slate-100"} ${c.doMes ? "" : "opacity-30"} ${ehHoje ? "underline decoration-4 decoration-indigo-400 underline-offset-4" : ""}`}>{c.dia}</span>
                    {ehHoje && <span className="text-[9px] font-black uppercase bg-indigo-500 text-white rounded px-1.5 py-0.5 mt-1">hoje</span>}
                  </span>
                  {feriado && c.doMes && <span className="text-[9px] font-bold uppercase text-red-400 leading-tight">{feriado}</span>}
                  <span className={`flex flex-col gap-0.5 ${c.doMes ? "" : "opacity-50"}`}>
                    {evs.slice(0, MAX_POR_DIA).map((d) => (
                      <span key={(d.id || "") + d.nome} data-evento={d.nome} title={rotuloResp?.(d) ? `${d.nome} · ${rotuloResp(d)}` : d.nome} className={`text-[10px] font-bold leading-tight rounded px-1.5 py-0.5 truncate ${CHIP[d.tipo] || CHIP["Feriado"]} ${d.status === "A confirmar" ? "outline outline-1 outline-dashed outline-slate-200/70" : ""}`}>{d.nome}</span>
                    ))}
                    {extras > 0 && <span className="text-[10px] font-bold text-indigo-300">+{extras} mais</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-black text-white" data-titulo-lista-mes>{dia ? `Dia ${dataCurta(dia)}` : `Datas de ${MESES[m - 1].toLowerCase()} de ${ano}`} <span className="text-slate-500 font-semibold">({itensLista.length})</span></h3>
          {dia && <button type="button" data-ver-mes onClick={() => setDia(null)} className="text-xs font-bold text-indigo-300 hover:text-indigo-200 cursor-pointer">Ver o mês todo</button>}
          {<button type="button" data-nova-no-dia onClick={() => onNova(dia || `${mes}-01`)} className="ml-auto px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer">➕ {dia ? `Novo em ${dataCurta(dia)}` : "Novo"}</button>}
        </div>
        <div className="rounded-xl border border-slate-800 divide-y divide-slate-800" data-lista-mes>
          {itensLista.slice(p.inicio, p.fim).map((d) => (
            <div key={(d.id || "") + d.data + d.nome} data-mes-item={d.nome} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
              <div className="w-28 shrink-0"><div className="text-sm font-bold text-white">{dataCurta(d.data)}{d.data_fim ? ` a ${dataCurta(d.data_fim)}` : ""}</div><div className="text-[10px] text-slate-500">{quandoTexto(d, hoje)}</div></div>
              <div className="flex-1 min-w-[220px]">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-100">{d.nome}</span>
                  {rotuloResp?.(d) && <span data-dono className="text-[10px] font-bold text-emerald-300">👤 {rotuloResp(d)}</span>}
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${CHIP[d.tipo] || CHIP["Feriado"]}`}>{d.tipo}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${d.status === "Confirmada" ? "text-emerald-300 border-emerald-800/60" : "text-amber-300 border-amber-800/60"}`}>{d.status}</span></div>
                <div className="text-xs text-slate-300 mt-1">{rotuloCanais(d.canais, canaisValidos) || "—"}</div>
                {d.observacao && <div className="text-xs text-slate-500 mt-0.5">{d.observacao}</div>}
              </div>
              {mexe(d) && <button type="button" data-editar-mes={d.nome} onClick={() => onEditar(d)} title="Editar esta data" className="text-xs text-slate-500 hover:text-indigo-300 cursor-pointer">✏️ Editar</button>}
            </div>
          ))}
          {!itensLista.length && <p className="px-4 py-6 text-center text-xs text-slate-500">{dia ? "Nenhuma data comercial neste dia." : "Nenhuma data comercial neste mês (com os filtros atuais)."}</p>}
        </div>
        <Paginacao total={itensLista.length} pagina={p.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="datas" />
      </div>
    </div>
  );
}
