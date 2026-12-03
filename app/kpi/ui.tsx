"use client";
// Peças de tela compartilhadas pelas sub-abas de KPI (analistas, antigo, gestor).
import React from "react";
import Avatar from "../components/Avatar";
import { nomeDeExibicao } from "../../lib/nomes";
import { rotuloMes } from "../../lib/ranking";
import { type KpiConfig, type LinhaKpi, type ResultadoKpi, type SkuExcluido, type VariavelDoMes, type somarMeses } from "../../lib/kpi";
import { margemDoMes } from "../../lib/kpiCalculo";

export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
export const fmt = (f: LinhaKpi["formato"], v: number) => (f === "moeda" ? brl(v) : f === "pct" ? pct1(v) : v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "x");
export const ACUM = "acum";
export const dataBR = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : iso);
export const campo = "bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-indigo-500";
export const cartao = "bg-slate-900/90 border border-slate-800 rounded-2xl";

export function Selo({ l }: { l: LinhaKpi }) {
  if (l.semMeta) return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-950/40 text-amber-300 border border-amber-800/40">Defina a meta</span>;
  if (l.semDados) return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-800 text-slate-300">Sem dados</span>;
  if (l.fator >= 1) return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-950/40 text-emerald-300 border border-emerald-800/40">Meta batida</span>;
  if (l.fator > 0) return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-950/40 text-amber-300 border border-amber-800/40">Faixa {Math.round(l.fator * 100)}%</span>;
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-950/40 text-rose-300 border border-rose-800/40">Abaixo da faixa</span>;
}

export function PainelAnalista({ email, r, v, notaBase, periodo, chaves, config, rotulo, temSkus, margens, visao }: {
  email: string; r: ResultadoKpi; v?: VariavelDoMes; /** texto entre parênteses sobre a origem do variável do mês (sobrepõe o do salário ÷ 12) */ notaBase?: string; periodo: { canais: import("../../lib/kpi").DadosCanalMes[] }; chaves: string[]; config: KpiConfig; rotulo: string; temSkus: boolean; margens: Record<string, number>; visao: string;
}) {
  const meus = periodo.canais.filter((c) => chaves.includes(c.chave));
  const p = r.maximo > 0 ? (r.total / r.maximo) * 100 : 0;
  const canc = r.cancelamento;
  const metaMargem = visao && visao !== ACUM ? margemDoMes(margens, visao, config.margemPadrao) : null;
  return (
    <div className="space-y-6" data-painel-analista={email}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className={`${cartao} p-5 md:col-span-1`}>
          <div className="flex items-center gap-3"><Avatar email={email} tamanho={44} /><div><p className="text-base font-bold text-white">{nomeDeExibicao(email)}</p><p className="text-xs text-slate-400">{meus.map((c) => c.canal).join(", ") || "sem canais"}</p></div></div>
          <p className="mt-5 text-xs text-slate-400">Variável a receber · {rotulo}</p>
          <p className="text-3xl font-black text-white" data-total-receber>{brl(r.total)}</p>
          <div className="h-2 rounded bg-slate-800 mt-3"><div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.min(100, Math.max(1, p))}%` }} /></div>
          <p className="mt-2 text-xs text-slate-400">{pct1(p)} do máximo de {brl(r.maximo)} ({notaBase ?? <>variável do mês{v?.bruto ? `: salário ${brl(v.bruto)} ÷ 12` : ""}</>}{v && v.fracaoDoMes < 1 ? `, proporcional a ${Math.round(v.fracaoDoMes * 100)}% do mês` : ""})</p>
        </div>
        <div className={`${cartao} p-5`}>
          <p className="text-sm font-semibold text-slate-200">Redutor por cancelamento</p>
          <p className="mt-3 text-3xl font-black text-white" data-taxa-cancelamento>{pct1(canc.taxa)}</p>
          <p className="text-xs text-slate-400 mt-1">{canc.cancelados.toLocaleString("pt-BR")} cancelados em {canc.total.toLocaleString("pt-BR")} pedidos</p>
          <p className={`mt-3 text-sm font-semibold ${canc.reducao > 0 ? "text-rose-300" : "text-emerald-300"}`} data-faixa-redutor>{canc.faixa}{canc.reducao > 0 ? ` (−${brl(r.reducaoValor)})` : ""}</p>
          <p className="text-[11px] text-slate-500 mt-2">Canais fora da taxa: {config.canaisForaCancelamento.length ? config.canaisForaCancelamento.join(", ") : "nenhum"}. Cancelamentos por arrependimento ou não entrega não têm marcação própria no app, então entram na taxa.</p>
        </div>
        <div className={`${cartao} p-5`}>
          <p className="text-sm font-semibold text-slate-200">Faixas do redutor</p>
          <table className="w-full text-xs mt-3">
            <tbody>
              {[...config.redutor].sort((a, b) => (a.ate ?? Infinity) - (b.ate ?? Infinity)).map((f, i, arr) => {
                const antes = i === 0 ? null : arr[i - 1].ate;
                const ativa = canc.reducao === f.reducao && (f.ate === null ? canc.taxa > (antes ?? 0) : canc.taxa <= f.ate && (antes === null || canc.taxa > antes));
                return (
                  <tr key={i} className={`border-b border-slate-800/70 ${ativa ? "bg-indigo-950/30" : ""}`}>
                    <td className="py-2 pr-2 text-slate-300">{f.ate === null ? `Acima de ${pct1(antes ?? 0)}` : i === 0 ? `Até ${pct1(f.ate)}` : `${pct1(antes!)} a ${pct1(f.ate)}`}</td>
                    <td className={`py-2 text-right font-semibold ${f.reducao > 0 ? "text-rose-300" : "text-emerald-300"}`}>{f.reducao > 0 ? `−${Math.round(f.reducao * 100)}% no total` : "Sem redutor"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className={`${cartao} p-5 overflow-x-auto`} data-tabela-kpi>
        <h2 className="text-base font-bold text-white">Indicadores · {rotulo}</h2>
        {metaMargem && <p className="text-xs text-slate-400 mt-1">Meta de margem líquida do mês: {pct1(metaMargem.valor)}{metaMargem.definida ? "" : " (herdada de um mês anterior; defina em Metas e regras)"}.</p>}
        <table className="w-full text-sm mt-4 min-w-[860px]">
          <thead>
            <tr className="text-left text-xs text-slate-400 border-b border-slate-800">
              <th className="py-2 pr-3 font-semibold">Indicador</th><th className="py-2 px-2 text-right font-semibold">Peso</th><th className="py-2 px-2 text-right font-semibold">Meta</th>
              <th className="py-2 px-2 text-right font-semibold">Atingido</th><th className="py-2 px-2 text-right font-semibold">% da meta</th><th className="py-2 px-2 font-semibold">Resultado</th>
              <th className="py-2 px-2 text-right font-semibold">Máximo</th><th className="py-2 pl-2 text-right font-semibold">A receber</th>
            </tr>
          </thead>
          <tbody>
            {r.linhas.map((l) => (
              <tr key={l.id} data-linha-kpi={l.id} className="border-b border-slate-800/60">
                <td className="py-3 pr-3"><p className="font-semibold text-slate-100">{l.rotulo}</p>{l.detalhe && <p className="text-[11px] text-slate-500">{l.detalhe}</p>}</td>
                <td className="py-3 px-2 text-right text-slate-300">{pct1(l.peso * 100)}</td>
                <td className="py-3 px-2 text-right text-slate-300" data-meta>{l.semMeta ? "—" : fmt(l.formato, l.meta)}</td>
                <td className="py-3 px-2 text-right font-semibold text-white" data-atingido>
                  {fmt(l.formato, l.atingido)}
                  {l.tipo === "margem" && temSkus && l.atingidoSemAjuste !== undefined && Math.abs(l.atingidoSemAjuste - l.atingido) > 0.05 && <span className="block text-[11px] font-normal text-slate-500" title="Margem se os SKUs fora do cálculo contassem">sem ajuste: {pct1(l.atingidoSemAjuste)}</span>}
                </td>
                <td className="py-3 px-2 text-right text-slate-300">{l.semMeta ? "—" : pct1(l.pct * 100)}</td>
                <td className="py-3 px-2"><Selo l={l} /></td>
                <td className="py-3 px-2 text-right text-slate-400">{brl(l.maximo)}</td>
                <td className="py-3 pl-2 text-right font-bold text-white" data-a-receber-linha>{brl(l.aReceber)}</td>
              </tr>
            ))}
            <tr className="border-b border-slate-800/60"><td className="py-3 pr-3 text-slate-300" colSpan={6}>Soma dos indicadores</td><td className="py-3 px-2 text-right text-slate-400">{brl(r.maximo)}</td><td className="py-3 pl-2 text-right font-semibold text-slate-100">{brl(r.subtotal)}</td></tr>
            <tr className="border-b border-slate-800/60"><td className="py-3 pr-3 text-slate-300" colSpan={7}>Redutor por cancelamento ({canc.faixa.toLowerCase()})</td><td className="py-3 pl-2 text-right font-semibold text-rose-300">{r.reducaoValor > 0 ? `−${brl(r.reducaoValor)}` : brl(0)}</td></tr>
            <tr><td className="py-3 pr-3 font-bold text-white" colSpan={7}>Variável a receber</td><td className="py-3 pl-2 text-right text-lg font-black text-white">{brl(r.total)}</td></tr>
          </tbody>
        </table>
        <p className="text-[11px] text-slate-500 mt-3">Como lê: bateu a meta, o indicador paga o máximo; ficando na faixa de 95% ou 90% da meta (na margem, 98% ou 95%), paga o mesmo percentual do máximo; abaixo disso, zero.</p>
      </div>

      <div className={`${cartao} p-5 overflow-x-auto`} data-tabela-canais-kpi>
        <h2 className="text-base font-bold text-white">Seus canais · {rotulo}</h2>
        <table className="w-full text-sm mt-4 min-w-[860px]">
          <thead>
            <tr className="text-left text-xs text-slate-400 border-b border-slate-800">
              <th className="py-2 pr-3 font-semibold">Canal</th><th className="py-2 px-2 text-right font-semibold">Meta de receita</th><th className="py-2 px-2 text-right font-semibold">Faturado</th>
              <th className="py-2 px-2 text-right font-semibold">% da meta</th><th className="py-2 px-2 text-right font-semibold">Margem líquida</th><th className="py-2 px-2 text-right font-semibold">ROAS</th><th className="py-2 pl-2 text-right font-semibold">Cancelamento</th>
            </tr>
          </thead>
          <tbody>
            {meus.map((c) => {
              const m = c.brutoMargem > 0 ? (c.lucroMargem / c.brutoMargem) * 100 : 0;
              return (
                <tr key={c.chave} data-linha-canal-kpi={c.chave} className="border-b border-slate-800/60">
                  <td className="py-3 pr-3 font-semibold text-slate-100">{c.canal}</td>
                  <td className="py-3 px-2 text-right text-slate-300">{c.metaReceita > 0 ? brl(c.metaReceita) : "—"}</td>
                  <td className="py-3 px-2 text-right font-semibold text-white">{brl(c.faturado)}</td>
                  <td className="py-3 px-2 text-right text-slate-300">{c.metaReceita > 0 ? pct1((c.faturado / c.metaReceita) * 100) : "—"}</td>
                  <td className="py-3 px-2 text-right text-slate-200">{c.brutoMargem > 0 ? pct1(m) : "—"}</td>
                  <td className="py-3 px-2 text-right text-slate-200">{c.adsInvest > 0 ? (c.adsRetorno / c.adsInvest).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "x" : "—"}</td>
                  <td className="py-3 pl-2 text-right text-slate-200">{c.pedidosTotais > 0 ? pct1((c.pedidosCancelados / c.pedidosTotais) * 100) : "—"}{config.canaisForaCancelamento.includes(c.chave) && <span className="block text-[11px] text-slate-500">fora da taxa</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Acumulado: soma dos meses em que a meta já valia, com a conta de cada mês. */
export function PainelAcumulado({ email, ac, rotulo, abrirMes, textoInicio = "meta começou em" }: { email: string; ac: { linhas: { mes: string; v: VariavelDoMes; r: Pick<ResultadoKpi, "base" | "total" | "maximo"> | null }[]; total: number; maximo: number }; rotulo: string; abrirMes: (m: string) => void; textoInicio?: string }) {
  const p = ac.maximo > 0 ? (ac.total / ac.maximo) * 100 : 0;
  return (
    <div className={`${cartao} p-5 space-y-4`} data-painel-acumulado={email}>
      <div className="flex items-center gap-3"><Avatar email={email} tamanho={40} /><div><p className="text-lg font-bold text-white">{nomeDeExibicao(email)}</p><p className="text-xs text-slate-400">{rotulo}</p></div></div>
      <div>
        <p className="text-xs text-slate-400">Total a receber (soma dos meses)</p>
        <p className="text-3xl font-black text-white" data-acumulado-total>{brl(ac.total)}</p>
        <p className="text-xs text-slate-400 mt-1">{pct1(p)} do máximo de {brl(ac.maximo)}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]" data-acumulado-meses>
          <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-800"><th className="py-2 pr-3 font-semibold">Mês</th><th className="py-2 px-2 font-semibold text-right">Variável do mês</th><th className="py-2 px-2 font-semibold text-right">A receber</th><th className="py-2 pl-2 font-semibold text-right">% do máximo</th></tr></thead>
          <tbody>
            {ac.linhas.map((l) => (
              <tr key={l.mes} className="border-b border-slate-800/60" data-linha-mes={l.mes}>
                <td className="py-2 pr-3"><button type="button" onClick={() => abrirMes(l.mes)} className="text-indigo-300 hover:text-white cursor-pointer underline-offset-2 hover:underline">{rotuloMes(l.mes)}</button></td>
                {l.r ? (
                  <>
                    <td className="py-2 px-2 text-right text-slate-300">{brl(l.r.base)}{l.v.fracaoDoMes < 1 ? <span className="text-xs text-slate-500"> ({Math.round(l.v.fracaoDoMes * 100)}% do mês)</span> : null}</td>
                    <td className="py-2 px-2 text-right font-semibold text-white">{brl(l.r.total)}</td>
                    <td className="py-2 pl-2 text-right text-slate-300">{pct1(l.r.maximo > 0 ? (l.r.total / l.r.maximo) * 100 : 0)}</td>
                  </>
                ) : <td colSpan={3} className="py-2 px-2 text-right text-xs text-slate-500">{l.v.inicio ? `${textoInicio} ${dataBR(l.v.inicio)}` : "sem meta configurada"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
