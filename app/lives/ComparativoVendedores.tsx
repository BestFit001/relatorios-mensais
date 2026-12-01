"use client";
// Aba oculta (só admins): comparativo de performance entre os vendedores das lives, no período filtrado.
import React, { useMemo } from "react";
import { compararVendedores, SEM_VENDEDOR_CMP, type DesempenhoVendedor, type ItemComparativo } from "@/lib/comparativoVendedores";
import type { EscalaLives } from "@/lib/escalaLives";

const moeda = (v: number) => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v: number, casas = 1) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const CORES = ["bg-indigo-500", "bg-emerald-500", "bg-amber-500", "bg-cyan-500", "bg-rose-500", "bg-violet-500"];

interface Metrica { id: string; nome: string; dica?: string; valor: (d: DesempenhoVendedor) => number | null; formato: (v: number) => string }
const METRICAS: Metrica[] = [
  { id: "valor", nome: "Valor vendido", valor: (d) => d.valor, formato: moeda },
  { id: "vendas", nome: "Vendas", valor: (d) => d.vendas, formato: (v) => String(v) },
  { id: "ticket", nome: "Ticket médio", valor: (d) => d.ticketMedio, formato: moeda },
  { id: "liquidez", nome: "Liquidez", dica: "Repasse - custo - imposto - comissão", valor: (d) => d.liquidez, formato: moeda },
  { id: "margem", nome: "Margem líquida", dica: "Liquidez sobre o valor vendido", valor: (d) => d.margem, formato: (v) => num(v, 2) + "%" },
  { id: "comissao", nome: "Comissão", valor: (d) => d.comissao, formato: moeda },
  { id: "diasEscalados", nome: "Dias com live (escalado)", dica: "Dias do mês, até hoje, em que estava na escala, mesmo só por um horário. Só aparece com um mês filtrado.", valor: (d) => d.diasEscalados, formato: (v) => String(v) },
  { id: "diasComVenda", nome: "Dias com venda", valor: (d) => d.diasComVenda, formato: (v) => String(v) },
  { id: "valorPorDia", nome: "Valor por dia escalado", valor: (d) => d.valorPorDia, formato: moeda },
  { id: "vendasPorDia", nome: "Vendas por dia escalado", valor: (d) => d.vendasPorDia, formato: (v) => num(v, 1) },
];
// "quem faz mais" só faz sentido como destaque nas métricas de resultado
const COM_DESTAQUE = new Set(["valor", "vendas", "ticket", "liquidez", "margem", "valorPorDia", "vendasPorDia"]);

export default function ComparativoVendedores({ itens, escala, mes, hoje, periodo, controles }: {
  itens: ItemComparativo[]; escala: EscalaLives; mes: string; hoje: string; periodo: string; controles: React.ReactNode;
}) {
  const dados = useMemo(() => compararVendedores(itens, escala, mes, hoje), [itens, escala, mes, hoje]);
  const pessoas = dados.filter((d) => d.vendedor !== SEM_VENDEDOR_CMP);
  const metricasVisiveis = METRICAS.filter((m) => dados.some((d) => m.valor(d) !== null));

  return (
    <div data-comparativo className="space-y-5">
      <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800/80 shadow-xl space-y-3">
        <div>
          <h2 className="text-lg font-bold text-white uppercase tracking-wider">🔒 Comparativo de vendedores</h2>
          <p className="text-xs text-slate-400 mt-1">Período: <b className="text-slate-200">{periodo}</b>. Cada venda é de quem estava escalado no dia e no horário dela (aba Escala das lives).</p>
        </div>
        <div className="flex flex-wrap gap-4 items-end">{controles}</div>
      </div>

      {dados.length === 0 ? (
        <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800/80 text-center text-sm text-slate-500">Sem vendas no período.</div>
      ) : (
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800/80 shadow-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left border-b border-slate-800">
                <th className="p-3 text-[10px] uppercase text-slate-400 w-[220px]">Métrica</th>
                {dados.map((d, i) => (
                  <th key={d.vendedor} data-cmp-coluna={d.vendedor} className="p-3 min-w-[170px]">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                      <span className={`w-2.5 h-2.5 rounded-sm ${d.vendedor === SEM_VENDEDOR_CMP ? "bg-slate-600" : CORES[i % CORES.length]}`} />
                      {d.vendedor === SEM_VENDEDOR_CMP ? "(sem vendedor)" : d.vendedor}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metricasVisiveis.map((m) => {
                const valores = dados.map((d) => (d.vendedor === SEM_VENDEDOR_CMP ? null : m.valor(d)));
                const validos = valores.filter((v): v is number => v !== null);
                const maximo = Math.max(0, ...validos.map(Math.abs));
                const melhor = COM_DESTAQUE.has(m.id) && pessoas.length > 1 && validos.length > 1 ? Math.max(...validos) : null;
                return (
                  <tr key={m.id} data-cmp-metrica={m.id} className="border-t border-slate-800/70 align-top">
                    <td className="p-3 text-slate-300 font-bold" title={m.dica}>{m.nome}</td>
                    {dados.map((d, i) => {
                      const v = m.valor(d);
                      const ehSem = d.vendedor === SEM_VENDEDOR_CMP;
                      if (v === null) return <td key={d.vendedor} className="p-3 text-slate-600">—</td>;
                      const lider = !ehSem && melhor !== null && v === melhor && v > 0;
                      return (
                        <td key={d.vendedor} data-cmp-celula={`${m.id}:${d.vendedor}`} data-cmp-lider={lider ? "1" : "0"} className="p-3">
                          <div className={`font-mono font-bold ${ehSem ? "text-slate-500" : lider ? "text-emerald-300" : "text-white"}`}>
                            {m.formato(v)}{lider && <span className="ml-1.5 text-[9px] font-bold uppercase text-emerald-400">maior</span>}
                          </div>
                          {!ehSem && maximo > 0 && (
                            <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              <div className={`h-full rounded-full ${CORES[i % CORES.length]}`} style={{ width: `${Math.max(0, Math.min(100, (Math.abs(v) / maximo) * 100))}%` }} />
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {mes === "" && <p className="p-3 text-[10px] text-slate-500 border-t border-slate-800">Escolha um mês para ver também os dias escalados e o rendimento por dia escalado.</p>}
        </div>
      )}
    </div>
  );
}
