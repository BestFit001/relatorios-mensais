"use client";

import React, { useEffect, useMemo, useState } from "react";
import { agruparPeriodos, calcularAnaliseAnual, NOMES_DIA, NOMES_MES, type Granularidade, type ModalidadeAnual } from "@/lib/analiseAnual";

const brl = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const brlCurto = (v: number) => (Math.abs(v) >= 1_000_000 ? `R$ ${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} mi` : Math.abs(v) >= 10_000 ? `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : brl(v));
const num = (v: number) => v.toLocaleString("pt-BR");
const mesNome = (n: number) => NOMES_MES[n - 1].charAt(0).toUpperCase() + NOMES_MES[n - 1].slice(1);
const mesAbrev = (n: number) => mesNome(n).slice(0, 3);
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const CHAVE_OCULTAR = "dashboard_anual_ocultar_detalhes";

function Variacao({ pct, rotulo }: { pct: number | null; rotulo: string }) {
  if (pct === null) return <span className="text-[11px] text-slate-500" data-anual-variacao="sem-base">Sem {rotulo} para comparar</span>;
  const sobe = pct >= 0;
  return (
    <span data-anual-variacao={sobe ? "alta" : "queda"} className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${sobe ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
      {sobe ? "▲" : "▼"} {Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% {rotulo}
    </span>
  );
}

const GRANULARIDADES: { valor: Granularidade; rotulo: string }[] = [
  { valor: "MES", rotulo: "Mês a mês" },
  { valor: "TRIMESTRE", rotulo: "Trimestre a trimestre" },
  { valor: "SEMESTRE", rotulo: "Semestre a semestre" },
];

/** Crescimento (verde) ou queda (vermelho) contra o período anterior; período ainda em andamento não é comparável e fica em cinza. */
function Delta({ pct, parcial }: { pct: number | null; parcial?: boolean }) {
  if (pct === null) return <span className="text-slate-600">—</span>;
  const sobe = pct >= 0;
  const cor = parcial ? "text-slate-400" : sobe ? "text-emerald-400" : "text-rose-400";
  return <span className={`font-bold ${cor}`} data-delta={sobe ? "alta" : "queda"} title={parcial ? "Período em andamento: ainda não dá para comparar com o anterior fechado" : undefined}>{sobe ? "▲" : "▼"} {Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>;
}

function Secao({ titulo, subtitulo, children, dado }: { titulo: string; subtitulo?: string; children: React.ReactNode; dado: string }) {
  return (
    <section data-anual-secao={dado} className="bg-slate-900 rounded-2xl border border-slate-800 p-5 shadow-lg">
      <h3 className="text-sm font-black text-white">{titulo}</h3>
      {subtitulo && <p className="text-[11px] text-slate-500 mt-0.5">{subtitulo}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const ESCOPOS: { valor: ModalidadeAnual; rotulo: string }[] = [
  { valor: "DIGITAL", rotulo: "Somente e-commerce" },
  { valor: "TODAS", rotulo: "E-commerce + lojas (clubes)" },
  { valor: "FISICO", rotulo: "Somente lojas (clubes)" },
];

export default function AnaliseAnual({ database, ano, canal }: { database: Record<string, any[]>; ano: number; canal: string }) {
  // Sempre abre só com e-commerce; o usuário escolhe incluir as lojas (não é gravado: ao voltar para a análise, recomeça em e-commerce)
  const [escopo, setEscopo] = useState<ModalidadeAnual>("DIGITAL");
  const filtros = useMemo(() => ({ canal, modalidade: escopo }), [canal, escopo]);
  const [ocultar, setOcultar] = useState(false);
  const [mostrarTodosProdutos, setMostrarTodosProdutos] = useState(false);
  const [gran, setGran] = useState<Granularidade>("MES");
  const [mesObsEscolhido, setMesObsEscolhido] = useState<number | null>(null);
  const [skuX, setSkuX] = useState("");
  const [skuY, setSkuY] = useState("");

  // Lembra a escolha de "ocultar informações detalhadas" neste navegador (leve conveniência por usuário)
  useEffect(() => { try { setOcultar(localStorage.getItem(CHAVE_OCULTAR) === "1"); } catch { /* sem storage: segue com padrão */ } }, []);
  const alternar = (v: boolean) => { setOcultar(v); try { localStorage.setItem(CHAVE_OCULTAR, v ? "1" : "0"); } catch { /* ignora */ } };

  const a = useMemo(() => calcularAnaliseAnual(database, ano, filtros), [database, ano, filtros.canal, filtros.modalidade]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Produtos escolhidos para comparar: começam nos dois mais vendidos
  useEffect(() => {
    setSkuX((x) => (a.produtos.some((p) => p.sku === x) ? x : a.produtos[0]?.sku || ""));
    setSkuY((y) => (a.produtos.some((p) => p.sku === y) ? y : a.produtos[1]?.sku || ""));
  }, [a.produtos]);

  const prodX = a.produtos.find((p) => p.sku === skuX) || null;
  const prodY = a.produtos.find((p) => p.sku === skuY) || null;
  const periodos = useMemo(() => agruparPeriodos(a, gran), [a, gran]);
  // Obsoletos: o mês aberto na lista de produtos começa no último mês com venda de obsoleto (o mais recente costuma ser o que mais interessa)
  const mesesObs = a.meses.filter((m) => m.contado && m.vendasLiquidas > 0);   // meses sem venda não entram na lista
  const mesObs = mesObsEscolhido && mesesObs.some((m) => m.numero === mesObsEscolhido) ? mesObsEscolhido : ([...mesesObs].reverse().find((m) => m.obsoleto > 0)?.numero ?? mesesObs[mesesObs.length - 1]?.numero ?? null);
  const dadosMesObs = mesObs ? a.meses[mesObs - 1] : null;
  const produtosObsMes = useMemo(() => (mesObs ? a.produtos.filter((p) => p.obsoleto && p.faturamentoPorMes[mesObs - 1] > 0).sort((x, y) => y.faturamentoPorMes[mesObs - 1] - x.faturamentoPorMes[mesObs - 1]) : []), [a.produtos, mesObs]);
  const maxPctObs = Math.max(1, ...mesesObs.map((m) => m.obsoletoPct ?? 0));
  const maxMes = Math.max(1, ...a.meses.map((m) => m.faturado));
  const maxDia = Math.max(1, ...a.picos.diaSemana.map((d) => d.valor));
  const maxComp = Math.max(1, ...(prodX?.qtdPorMes || []), ...(prodY?.qtdPorMes || []));
  const semDados = a.acumulado <= 0 && a.pedidos === 0;
  const periodoTxt = a.ateMes === 0 ? "" : a.ateMes === 12 && !a.anoEmAndamento ? "ano fechado" : `de janeiro a ${NOMES_MES[a.ateMes - 1]}${a.anoEmAndamento ? " (mês atual em andamento)" : ""}`;
  const produtosVisiveis = mostrarTodosProdutos ? a.produtos : a.produtos.slice(0, 10);
  const maxProd = Math.max(1, a.produtos[0]?.qtd || 1);

  return (
    <div className="space-y-4" data-analise-anual data-ocultar={ocultar ? "sim" : "nao"}>
      {/* FATURAMENTO ACUMULADO (sempre visível) */}
      <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-900 rounded-2xl border border-indigo-500/30 p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold text-indigo-300">Faturamento acumulado de {ano}</span>
            <div className="text-4xl md:text-5xl font-black text-white mt-1 tracking-tight" data-anual-acumulado={a.acumulado.toFixed(2)}>{brl(a.acumulado)}</div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {periodoTxt && <span className="text-[11px] text-slate-400">{periodoTxt} · {ESCOPOS.find((o) => o.valor === escopo)?.rotulo.toLowerCase()}</span>}
              {a.ateMes > 0 && <Variacao pct={a.variacaoPct} rotulo={`vs mesmo período de ${ano - 1}`} />}
            </div>
            <p className="text-[10px] text-slate-500 mt-2">Faturamento efetivo: já desconta cancelamentos e devoluções, como no Dashboard mensal.</p>

            {/* FATURAMENTO ACUMULADO x META ACUMULADA */}
            {a.ateMes > 0 && (a.metaAcumulada > 0 ? (
              <div className="mt-5 max-w-2xl" data-anual-meta={a.metaAcumulada.toFixed(2)} data-anual-meta-pct={(a.progressoMetaPct ?? 0).toFixed(2)}>
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 block">Meta acumulada{a.anoEmAndamento ? ` (jan a ${NOMES_MES[a.ateMes - 1].slice(0, 3)})` : ""}</span>
                    <strong className="text-lg font-black text-slate-100">{brl(a.metaAcumulada)}</strong>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold text-slate-400 block">Progressão em relação à meta</span>
                    <strong data-anual-meta-pct-texto className={`text-2xl font-black ${(a.progressoMetaPct ?? 0) >= 100 ? "text-emerald-300" : (a.progressoMetaPct ?? 0) >= 70 ? "text-amber-300" : "text-rose-300"}`}>{(a.progressoMetaPct ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</strong>
                  </div>
                </div>
                <div className="relative h-3 rounded-full bg-slate-800 mt-2 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(a.progressoMetaPct ?? 0))} aria-label="Faturamento acumulado em relação à meta acumulada">
                  <div className={`h-full rounded-full ${(a.progressoMetaPct ?? 0) >= 100 ? "bg-emerald-500" : (a.progressoMetaPct ?? 0) >= 70 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${Math.min(100, a.progressoMetaPct ?? 0)}%` }} />
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5" data-anual-meta-saldo>
                  {a.acumulado >= a.metaAcumulada ? <>Meta superada em <strong className="text-emerald-300">{brl(a.acumulado - a.metaAcumulada)}</strong></> : <>Faltam <strong className="text-slate-200">{brl(a.metaAcumulada - a.acumulado)}</strong> para a meta acumulada</>}
                  {a.anoEmAndamento && a.metaAno > a.metaAcumulada && a.progressoMetaAnoPct !== null && <> · meta do ano inteiro: {brlCurto(a.metaAno)} ({a.progressoMetaAnoPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% atingido)</>}
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 mt-4" data-anual-sem-meta>Nenhuma meta cadastrada para {ano} neste filtro, por isso não há comparação com a meta.</p>
            ))}
          </div>
          <div className="flex flex-col gap-2 self-start items-stretch">
            <label className="flex items-center gap-2 text-xs font-bold text-slate-200 bg-slate-950/70 border border-slate-700 rounded-xl px-3 py-2">
              <span>Contabilizar</span>
              <select data-anual-escopo value={escopo} onChange={(e) => setEscopo(e.target.value as ModalidadeAnual)} className="bg-transparent text-emerald-300 font-bold text-xs focus:outline-none cursor-pointer">
                {ESCOPOS.map((o) => <option key={o.valor} value={o.valor} className="bg-slate-900 text-white">{o.rotulo}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-200 select-none bg-slate-950/70 border border-slate-700 rounded-xl px-3 py-2">
              <input data-anual-ocultar type="checkbox" checked={ocultar} onChange={(e) => alternar(e.target.checked)} className="w-4 h-4 rounded bg-slate-950 border-slate-700 text-purple-600 cursor-pointer" />
              <span>Ocultar informações detalhadas</span>
            </label>
          </div>
        </div>
      </div>

      {!ocultar && (semDados ? (
        <div data-anual-vazio className="bg-slate-900 rounded-2xl border border-slate-800 p-8 text-center text-sm text-slate-400">
          Nenhum faturamento encontrado em {ano} para {ESCOPOS.find((o) => o.valor === escopo)?.rotulo.toLowerCase()}{canal !== "TODOS" ? ` no canal ${canal}` : ""}. Escolha outro ano, inclua as lojas ou ajuste o canal.
        </div>
      ) : (
        <>
          {/* NÚMEROS DO ANO */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-anual-secao="numeros">
            {[
              { t: "Pedidos no ano", v: num(a.pedidos), s: `${num(a.unidades)} unidades vendidas` },
              { t: "Ticket médio", v: brl(a.ticketMedio), s: "faturamento bruto ÷ pedidos" },
              { t: "Média mensal", v: brlCurto(a.mediaMensal), s: a.anoEmAndamento ? "dos meses já fechados" : "dos meses com venda" },
              a.projecaoAnual !== null
                ? { t: `Projeção para fechar ${ano}`, v: brlCurto(a.projecaoAnual), s: "faturado + ritmo médio dos meses que faltam" }
                : { t: "Melhor mês", v: a.melhorMes ? mesNome(a.melhorMes.numero) : "—", s: a.melhorMes ? brlCurto(a.melhorMes.valor) : "" },
            ].map((k) => (
              <div key={k.t} className="bg-slate-900 p-4 rounded-2xl border border-slate-800">
                <span className="text-[10px] font-bold text-slate-400">{k.t}</span>
                <div className="text-xl font-black text-white mt-1">{k.v}</div>
                <p className="text-[10px] text-slate-500 mt-0.5">{k.s}</p>
              </div>
            ))}
          </div>

          {/* DO BRUTO AO EFETIVO */}
          <Secao dado="composicao" titulo="Do faturamento bruto ao efetivo" subtitulo="O que entrou, o que saiu e o que ficou no ano">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-center">
              <div><span className="text-[10px] text-slate-400 font-bold block">Bruto</span><strong className="text-sm text-white">{brl(a.bruto)}</strong></div>
              <div><span className="text-[10px] text-rose-400 font-bold block">Cancelamentos</span><strong className="text-sm text-rose-300">− {brl(a.cancelados)}</strong></div>
              <div><span className="text-[10px] text-rose-400 font-bold block">Devoluções</span><strong className="text-sm text-rose-300">− {brl(a.devolucoes)}</strong></div>
              <div><span className="text-[10px] text-emerald-400 font-bold block">Efetivo</span><strong className="text-sm text-emerald-300">{brl(a.acumulado)}</strong></div>
            </div>
            {a.acumulado > 0 && escopo === "TODAS" && (
              <div className="mt-4 flex h-3 rounded-full overflow-hidden bg-slate-800" title="E-commerce e lojas físicas">
                <div style={{ width: `${(a.digital / a.acumulado) * 100}%` }} className="bg-indigo-500" />
                <div style={{ width: `${(a.fisico / a.acumulado) * 100}%` }} className="bg-emerald-500" />
              </div>
            )}
            {a.acumulado > 0 && escopo === "TODAS" && (
              <div className="flex justify-between text-[11px] mt-1.5">
                <span className="text-indigo-300">E-commerce / Marketplaces: {brlCurto(a.digital)} ({((a.digital / a.acumulado) * 100).toFixed(1)}%)</span>
                <span className="text-emerald-300">Lojas físicas: {brlCurto(a.fisico)} ({((a.fisico / a.acumulado) * 100).toFixed(1)}%)</span>
              </div>
            )}
          </Secao>

          {/* MÊS A MÊS */}
          <Secao dado="meses" titulo="Mês a mês" subtitulo={a.melhorMes ? `Melhor mês: ${mesNome(a.melhorMes.numero)} (${brlCurto(a.melhorMes.valor)})${a.piorMes && a.piorMes.numero !== a.melhorMes.numero ? ` · menor: ${mesNome(a.piorMes.numero)} (${brlCurto(a.piorMes.valor)})` : ""}` : undefined}>
            <div className="grid grid-cols-12 gap-1.5 items-end h-44">
              {a.meses.map((m) => (
                <div key={m.mes} className="flex flex-col items-center justify-end h-full gap-1" data-anual-mes={m.numero} data-valor={m.faturado.toFixed(2)} title={`${mesNome(m.numero)}: ${brl(m.faturado)}${m.parcial ? " (em andamento)" : ""}`}>
                  <span className="text-[9px] text-slate-400 leading-none">{m.contado && m.faturado > 0 ? brlCurto(m.faturado).replace("R$ ", "") : ""}</span>
                  <div
                    className={`w-full rounded-t-md ${!m.contado ? "bg-slate-800/40" : m.numero === a.melhorMes?.numero ? "bg-emerald-500" : m.parcial ? "bg-indigo-400/60 border border-dashed border-indigo-300" : "bg-indigo-500"}`}
                    style={{ height: `${m.contado ? Math.max(m.faturado > 0 ? 3 : 0, (m.faturado / maxMes) * 100) : 2}%` }}
                  />
                  <span className="text-[10px] text-slate-400 font-bold">{mesAbrev(m.numero)}</span>
                </div>
              ))}
            </div>
          </Secao>

          {/* OBSOLETOS NO FATURAMENTO */}
          {a.obsoletos.disponivel && (
            <Secao dado="obsoletos" titulo="Produtos obsoletos no faturamento" subtitulo={`Quanto os produtos com status Obsoleto no catálogo representam das vendas de cada mês${a.obsoletos.pct !== null ? ` · no ano: ${a.obsoletos.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% (${brlCurto(a.obsoletos.valor)} de ${brlCurto(a.obsoletos.vendasLiquidas)})` : ""}`}>
              <div className="space-y-1.5" data-anual-obsoletos>
                <div className="hidden sm:grid grid-cols-12 gap-2 text-[10px] font-bold text-slate-500 px-2">
                  <span className="col-span-2">Mês</span><span className="col-span-3 text-right">Vendas do mês</span><span className="col-span-3 text-right">Obsoletos</span><span className="col-span-1 text-right">SKUs</span><span className="col-span-3">% do faturamento</span>
                </div>
                {mesesObs.map((m) => (
                  <button key={m.numero} type="button" data-obsoleto-mes={m.numero} data-obsoleto-pct={m.obsoletoPct === null ? "" : m.obsoletoPct.toFixed(2)} onClick={() => setMesObsEscolhido(m.numero)} aria-pressed={mesObs === m.numero}
                    className={`w-full grid grid-cols-12 gap-2 items-center text-left px-2 py-2 rounded-lg border text-xs cursor-pointer ${mesObs === m.numero ? "bg-indigo-950/50 border-indigo-500/60" : "bg-slate-950/40 border-slate-800 hover:border-slate-600"}`}>
                    <span className="col-span-4 sm:col-span-2 font-bold text-slate-100">{mesNome(m.numero)}{m.parcial ? <em className="not-italic text-[9px] text-indigo-300 ml-1">em andamento</em> : null}</span>
                    <span className="col-span-4 sm:col-span-3 text-right text-slate-300">{brl(m.vendasLiquidas)}</span>
                    <span className="col-span-4 sm:col-span-3 text-right font-bold text-amber-300">{brl(m.obsoleto)}</span>
                    <span className="hidden sm:block col-span-1 text-right text-slate-400">{m.obsoletoSkus}</span>
                    <span className="col-span-12 sm:col-span-3 flex items-center gap-2">
                      <span className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${m.obsoletoPct === null ? 0 : Math.min(100, (m.obsoletoPct / maxPctObs) * 100)}%` }} /></span>
                      <strong className="w-14 text-right text-slate-100">{m.obsoletoPct === null ? "—" : `${m.obsoletoPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</strong>
                    </span>
                  </button>
                ))}
              </div>
              {dadosMesObs && (
                <div className="mt-5" data-obsoletos-produtos={mesObs}>
                  <h4 className="text-xs font-black text-white">Obsoletos que mais venderam em {mesNome(dadosMesObs.numero)}</h4>
                  {produtosObsMes.length === 0 ? (
                    <p className="text-[11px] text-slate-500 mt-2">Nenhum produto obsoleto vendeu neste mês (neste filtro).</p>
                  ) : (
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead><tr className="text-[10px] text-slate-500 text-left"><th className="py-1 pr-2">SKU</th><th className="py-1 pr-2">Produto</th><th className="py-1 pr-2 text-right">Unid.</th><th className="py-1 pr-2 text-right">Vendas</th><th className="py-1 text-right">% do mês</th></tr></thead>
                        <tbody>
                          {produtosObsMes.slice(0, 10).map((p) => (
                            <tr key={p.sku} className="border-t border-slate-800">
                              <td className="py-1.5 pr-2 font-mono text-slate-300">{p.sku}</td>
                              <td className="py-1.5 pr-2 text-slate-200 max-w-[22rem] truncate" title={p.produto}>{p.produto || "—"}</td>
                              <td className="py-1.5 pr-2 text-right text-slate-300">{num(p.qtdPorMes[dadosMesObs.numero - 1])}</td>
                              <td className="py-1.5 pr-2 text-right text-amber-300 font-bold">{brl(p.faturamentoPorMes[dadosMesObs.numero - 1])}</td>
                              <td className="py-1.5 text-right text-slate-100">{dadosMesObs.vendasLiquidas > 0 ? `${((p.faturamentoPorMes[dadosMesObs.numero - 1] / dadosMesObs.vendasLiquidas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {produtosObsMes.length > 10 && <p className="text-[10px] text-slate-500 mt-1.5">Mostrando 10 de {produtosObsMes.length} produtos obsoletos vendidos no mês.</p>}
                    </div>
                  )}
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-3">Obsoleto = status “Obsoleto” no catálogo (Mapa de cadastros). As vendas já descontam cancelamentos e devoluções, como no faturamento efetivo. Clique em um mês para ver os produtos.</p>
            </Secao>
          )}

          {/* EVOLUÇÃO POR PERÍODO */}
          <Secao dado="evolucao" titulo="Evolução por período" subtitulo="Quanto faturou em cada período, se cresceu ou diminuiu em relação ao anterior e o que mais vendeu">
            <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Agrupar por">
              {GRANULARIDADES.map((g) => (
                <button key={g.valor} type="button" data-anual-gran={g.valor} aria-pressed={gran === g.valor} onClick={() => setGran(g.valor)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${gran === g.valor ? "bg-indigo-600 border-indigo-400 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"}`}>{g.rotulo}</button>
              ))}
            </div>
            {periodos.length === 0 ? <p className="text-xs text-slate-500">Nenhum período iniciado em {ano}.</p> : (
              <div className="space-y-6">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left" data-anual-periodos>
                    <thead className="text-[10px] text-slate-500 border-b border-slate-800">
                      <tr><th className="py-2 pr-3">Período</th><th className="py-2 pr-3 text-right">Faturamento</th><th className="py-2 pr-3 text-right">Contra o anterior</th><th className="py-2 pr-3">Canal que mais faturou</th><th className="py-2">Produtos que mais venderam <span className="font-normal normal-case text-slate-600">(R$ · % das vendas do período · unidades)</span></th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 align-top">
                      {periodos.map((p) => (
                        <tr key={p.chave} data-anual-periodo={p.chave} data-valor={p.faturado.toFixed(2)} data-parcial={p.parcial ? "sim" : "nao"}>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <div className="font-bold text-slate-100">{p.rotulo}</div>
                            {p.descricao && <div className="text-[10px] text-slate-500">{p.descricao}</div>}
                            {p.parcial && <span className="inline-block mt-0.5 text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-bold">em andamento</span>}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono text-white whitespace-nowrap">{p.faturado > 0 ? brl(p.faturado) : "—"}</td>
                          <td className="py-2.5 pr-3 text-right whitespace-nowrap"><Delta pct={p.variacaoPct} parcial={p.parcial} /></td>
                          <td className="py-2.5 pr-3 min-w-[140px]">{p.canalLider ? <><div className="font-bold text-slate-100">{p.canalLider.canal}</div><div className="text-[10px] text-slate-500">{brlCurto(p.canalLider.valor)} · {p.canalLider.participacao.toFixed(0)}% do período</div></> : <span className="text-slate-600">—</span>}</td>
                          <td className="py-2.5 min-w-[380px]">
                            {p.produtos.length === 0 ? <span className="text-slate-600">—</span> : (
                              <ol className="space-y-0.5">
                                {p.produtos.map((pr, i) => <li key={pr.sku} data-anual-periodo-produto={pr.sku} data-faturamento={pr.faturamento.toFixed(2)} className="flex items-baseline justify-between gap-3"><span className="truncate max-w-[260px] text-slate-200"><span className="text-slate-500">{i + 1}º</span> {pr.produto || pr.sku}</span><span className="flex items-baseline gap-3 shrink-0 font-mono"><span className="text-emerald-300" data-anual-periodo-produto-valor>{brl(pr.faturamento)}</span><span className="text-slate-500 w-12 text-right" title="Parte das vendas líquidas do período" data-anual-periodo-produto-pct>{pr.participacao.toFixed(1).replace(".", ",")}%</span><span className="text-slate-400 w-14 text-right">{num(pr.qtd)} un.</span></span></li>)}
                              </ol>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h4 className="text-xs font-black text-slate-200 mb-2">Cada canal ao longo do tempo</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs" data-anual-canais-tempo>
                      <thead className="text-[10px] text-slate-500 border-b border-slate-800">
                        <tr><th className="py-2 pr-3 text-left sticky left-0 bg-slate-900">Canal</th>{periodos.map((p) => <th key={p.chave} className="py-2 px-2 text-right whitespace-nowrap">{gran === "MES" ? p.rotulo.slice(0, 3) : p.rotulo}{p.parcial ? "*" : ""}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {a.canais.map((c) => (
                          <tr key={c.canal} data-anual-canal-tempo={c.canal}>
                            <td className="py-2 pr-3 font-bold text-slate-100 whitespace-nowrap sticky left-0 bg-slate-900">{c.canal}</td>
                            {periodos.map((p) => {
                              const pc = p.canais.find((x) => x.canal === c.canal);
                              return (
                                <td key={p.chave} className="py-2 px-2 text-right whitespace-nowrap align-top" data-valor={(pc?.valor || 0).toFixed(2)}>
                                  <div className={pc && pc.valor > 0 ? "text-slate-100 font-mono" : "text-slate-600"}>{pc && pc.valor > 0 ? brlCurto(pc.valor).replace("R$ ", "") : "—"}</div>
                                  {pc && pc.variacaoPct !== null && <div className="text-[10px]"><Delta pct={pc.variacaoPct} parcial={p.parcial} /></div>}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-2">Valores em R$. A seta compara cada período com o anterior. {periodos.some((p) => p.parcial) ? "* Período em andamento: ainda sem comparação confiável." : ""}</p>
                </div>
              </div>
            )}
          </Secao>

          {/* CANAIS DE DESTAQUE */}
          <Secao dado="canais" titulo="Canais de destaque" subtitulo="Quanto cada canal representa do faturamento do ano">
            <div className="space-y-3">
              {a.canais.slice(0, 8).map((c, i) => (
                <div key={c.canal} data-anual-canal={c.canal} data-valor={c.faturado.toFixed(2)}>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-bold text-slate-100 flex items-center gap-2 min-w-0">
                      <span className="text-slate-500 w-4 text-right">{i + 1}º</span>
                      {c.logoUrl ? <img src={c.logoUrl} alt="" className="w-4 h-4 rounded-sm object-contain" /> : null}
                      <span className="truncate">{c.canal}</span>
                      {c.isFisico && <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">loja física</span>}
                    </span>
                    <span className="flex items-center gap-3 shrink-0">
                      {c.variacaoPct !== null && <span className={`text-[10px] font-bold ${c.variacaoPct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{c.variacaoPct >= 0 ? "▲" : "▼"} {Math.abs(c.variacaoPct).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%</span>}
                      <strong className="text-white">{brl(c.faturado)}</strong>
                      <span className="text-slate-400 w-12 text-right">{c.participacao.toFixed(1)}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
                    <div className={`h-full rounded-full ${c.isFisico ? "bg-emerald-500" : "bg-indigo-500"}`} style={{ width: `${c.participacao}%` }} />
                  </div>
                  {c.progressoMetaPct !== null && <p className="text-[10px] mt-1" data-anual-canal-meta={c.progressoMetaPct.toFixed(1)}><span className={c.progressoMetaPct >= 100 ? "text-emerald-400" : "text-slate-400"}>{c.progressoMetaPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da meta acumulada ({brlCurto(c.meta)})</span></p>}
                  {c.melhorMes && <p className="text-[10px] text-slate-500 mt-1">Melhor mês: {mesNome(c.melhorMes.numero)} ({brlCurto(c.melhorMes.valor)}) · {num(c.pedidos)} {c.pedidos === 1 ? "pedido" : "pedidos"}</p>}
                </div>
              ))}
              {a.canais.length > 8 && <p className="text-[10px] text-slate-500">+ {a.canais.length - 8} canais menores (veja o Ranking para a lista completa).</p>}
            </div>
          </Secao>

          {/* PRODUTOS MAIS VENDIDOS */}
          <Secao dado="produtos" titulo="Produtos mais vendidos" subtitulo="Por unidades vendidas no ano, já sem cancelamentos e devoluções">
            {a.produtos.length === 0 ? <p className="text-xs text-slate-500">Nenhum produto com SKU identificado nas vendas do período.</p> : (
              <>
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 mb-4" data-anual-produto-destaque={a.produtos[0].sku}>
                  <span className="text-[10px] font-bold text-amber-300">Produto mais vendido</span>
                  <div className="text-sm font-black text-white mt-0.5">{a.produtos[0].produto || a.produtos[0].sku}</div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {num(a.produtos[0].qtd)} unidades · {brl(a.produtos[0].faturamento)}
                    {a.produtos[0].picoMes && <> · vendeu mais em <strong className="text-slate-200">{NOMES_MES[a.produtos[0].picoMes.numero - 1]}</strong> ({num(a.produtos[0].picoMes.qtd)} un.)</>}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-[10px] text-slate-500 border-b border-slate-800">
                      <tr><th className="py-2 pr-2">#</th><th className="py-2 pr-2">Produto</th><th className="py-2 pr-2 text-right">Unidades</th><th className="py-2 pr-2 text-right">Faturamento</th><th className="py-2 pr-2 text-right">Pico</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {produtosVisiveis.map((p, i) => (
                        <tr key={p.sku} data-anual-produto={p.sku}>
                          <td className="py-2 pr-2 text-slate-500">{i + 1}</td>
                          <td className="py-2 pr-2 min-w-[180px]">
                            <div className="text-slate-100 font-bold truncate max-w-[320px]">{p.produto || p.sku}</div>
                            <div className="h-1.5 rounded-full bg-slate-800 mt-1 overflow-hidden"><div className="h-full bg-amber-400/80 rounded-full" style={{ width: `${(p.qtd / maxProd) * 100}%` }} /></div>
                            <span className="text-[10px] text-slate-500">{p.sku}</span>
                          </td>
                          <td className="py-2 pr-2 text-right font-mono text-white">{num(p.qtd)}</td>
                          <td className="py-2 pr-2 text-right text-slate-300">{brlCurto(p.faturamento)}</td>
                          <td className="py-2 pr-2 text-right text-slate-300">{p.picoMes ? `${mesAbrev(p.picoMes.numero)} (${num(p.picoMes.qtd)})` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {a.produtos.length > 10 && (
                  <button type="button" data-anual-ver-todos onClick={() => setMostrarTodosProdutos((v) => !v)} className="mt-3 text-[11px] font-bold text-indigo-300 hover:text-indigo-200 cursor-pointer">
                    {mostrarTodosProdutos ? "Mostrar só os 10 primeiros" : `Ver todos os ${a.produtos.length} produtos`}
                  </button>
                )}
              </>
            )}
          </Secao>

          {/* QUANDO CADA ITEM MAIS VENDEU */}
          {a.produtos.length > 1 && (
            <Secao dado="comparar" titulo="Quando cada item mais vendeu" subtitulo="Escolha dois produtos e veja em que mês cada um teve mais saída">
              <div className="flex flex-wrap gap-3 mb-4">
                {[{ rot: "Item X", val: skuX, set: setSkuX, cor: "text-indigo-300", dado: "x" }, { rot: "Item Y", val: skuY, set: setSkuY, cor: "text-amber-300", dado: "y" }].map((s) => (
                  <label key={s.dado} className="flex items-center gap-2 text-[11px] font-bold text-slate-300">
                    <span className={s.cor}>{s.rot}</span>
                    <select data-anual-comparar={s.dado} value={s.val} onChange={(e) => s.set(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100 max-w-[260px] cursor-pointer">
                      {a.produtos.slice(0, 200).map((p) => <option key={p.sku} value={p.sku}>{(p.produto || p.sku).slice(0, 50)} ({num(p.qtd)} un.)</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-12 gap-1.5 items-end h-36">
                {a.meses.map((m, i) => (
                  <div key={m.mes} className="flex flex-col items-center justify-end h-full gap-1" data-anual-comp-mes={m.numero} data-x={prodX?.qtdPorMes[i] || 0} data-y={prodY?.qtdPorMes[i] || 0}>
                    <div className="flex items-end gap-0.5 w-full h-full">
                      <div className="flex-1 bg-indigo-500 rounded-t-sm" title={`${prodX?.produto || ""}: ${prodX?.qtdPorMes[i] || 0} un.`} style={{ height: `${((prodX?.qtdPorMes[i] || 0) / maxComp) * 100}%` }} />
                      <div className="flex-1 bg-amber-400 rounded-t-sm" title={`${prodY?.produto || ""}: ${prodY?.qtdPorMes[i] || 0} un.`} style={{ height: `${((prodY?.qtdPorMes[i] || 0) / maxComp) * 100}%` }} />
                    </div>
                    <span className="text-[10px] text-slate-400 font-bold">{mesAbrev(m.numero)}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 text-xs">
                {[{ p: prodX, cor: "border-indigo-500/40", rot: "X", dado: "x" }, { p: prodY, cor: "border-amber-400/40", rot: "Y", dado: "y" }].map((r) => (
                  <div key={r.dado} data-anual-pico-item={r.dado} className={`border ${r.cor} rounded-xl p-3 bg-slate-950/50`}>
                    <span className="text-[10px] font-bold text-slate-400">Item {r.rot}</span>
                    <div className="font-bold text-slate-100 truncate">{r.p?.produto || r.p?.sku || "—"}</div>
                    <p className="text-slate-400 mt-0.5">{r.p?.picoMes ? <>Vendeu mais em <strong className="text-white">{NOMES_MES[r.p.picoMes.numero - 1]}</strong>: {num(r.p.picoMes.qtd)} un. (de {num(r.p.qtd)} no ano)</> : "Sem vendas no ano"}</p>
                  </div>
                ))}
              </div>
            </Secao>
          )}

          {/* PICOS DE VENDA */}
          <Secao dado="picos" titulo="Quando o faturamento acontece" subtitulo="E-commerce, pela data da NF-e. As lojas físicas são lançadas por mês e não entram aqui.">
            {!a.picos.disponivel ? <p className="text-xs text-slate-500" data-anual-picos-vazio>Sem vendas de e-commerce com data de NF-e neste filtro.</p> : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 text-xs">
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3" data-anual-melhor-dia><span className="text-[10px] font-bold text-slate-400 block">Melhor dia</span><strong className="text-white">{a.picos.melhorDia ? dataBR(a.picos.melhorDia.data) : "—"}</strong><span className="text-slate-400 block">{a.picos.melhorDia ? brl(a.picos.melhorDia.valor) : ""}</span></div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3" data-anual-melhor-semana><span className="text-[10px] font-bold text-slate-400 block">Melhor semana</span><strong className="text-white">{a.picos.melhorSemana ? `a partir de ${dataBR(a.picos.melhorSemana.inicio)}` : "—"}</strong><span className="text-slate-400 block">{a.picos.melhorSemana ? brl(a.picos.melhorSemana.valor) : ""}</span></div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3" data-anual-melhor-dia-semana><span className="text-[10px] font-bold text-slate-400 block">Dia da semana mais forte</span><strong className="text-white">{a.picos.melhorDiaSemana ? NOMES_DIA[a.picos.melhorDiaSemana.indice] : "—"}</strong><span className="text-slate-400 block">{a.picos.melhorDiaSemana ? brlCurto(a.picos.melhorDiaSemana.valor) : ""}</span></div>
                </div>
                <div className="grid grid-cols-7 gap-1.5 items-end h-28">
                  {[1, 2, 3, 4, 5, 6, 0].map((idx) => {
                    const d = a.picos.diaSemana[idx];
                    return (
                      <div key={idx} className="flex flex-col items-center justify-end h-full gap-1" title={`${NOMES_DIA[idx]}: ${brl(d.valor)} · ${num(d.pedidos)} pedidos`}>
                        <div className={`w-full rounded-t-md ${idx === a.picos.melhorDiaSemana?.indice ? "bg-emerald-500" : "bg-indigo-500/70"}`} style={{ height: `${Math.max(d.valor > 0 ? 3 : 0, (d.valor / maxDia) * 100)}%` }} />
                        <span className="text-[10px] text-slate-400 font-bold">{NOMES_DIA[idx].slice(0, 3)}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Secao>
        </>
      ))}
    </div>
  );
}
