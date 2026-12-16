"use client";
// Relatórios > Afiliados > Por período: qualquer intervalo de datas (dias quebrados ou vários meses), com o mesmo resultado da aba "Por mês":
// vendas no geral, por afiliado, método de venda e produtos. O dia de cada pedido é a data de faturamento (a mesma do dashboard).
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { analisarAfiliados, padraoAfiliados, type CfgAfiliados } from "../../lib/afiliados";
import { carregarCfgAfiliados } from "../../lib/afiliadosDb";
import { carregarPeriodoAfiliados, dataValida, mesesDoPeriodo, type ResultadoPeriodo } from "../../lib/afiliadosPeriodo";
import ResultadoAfiliados, { quando } from "./ResultadoAfiliados";

const MESES_MAX = 24;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const br = (s: string) => (dataValida(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "—");
const somarDias = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function atalhos() {
  const hoje = new Date(); const ontem = somarDias(hoje, -1);
  const primeiroMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const mesPassadoIni = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), mesPassadoFim = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
  return [
    { id: "mes", rotulo: "Mês atual", de: iso(primeiroMes), ate: iso(hoje) },
    { id: "passado", rotulo: "Mês passado", de: iso(mesPassadoIni), ate: iso(mesPassadoFim) },
    { id: "7", rotulo: "Últimos 7 dias", de: iso(somarDias(ontem, -6)), ate: iso(ontem) },
    { id: "30", rotulo: "Últimos 30 dias", de: iso(somarDias(ontem, -29)), ate: iso(ontem) },
    { id: "90", rotulo: "Últimos 90 dias", de: iso(somarDias(ontem, -89)), ate: iso(ontem) },
    { id: "ano", rotulo: "Este ano", de: `${hoje.getFullYear()}-01-01`, ate: iso(hoje) },
  ];
}

export default function AfiliadosPeriodo({ canal }: { canal: string }) {
  const padrao = padraoAfiliados(canal);
  const lista = useMemo(atalhos, []);
  const [cfg, setCfg] = useState<CfgAfiliados>(padrao);
  const [de, setDe] = useState(lista[0].de);
  const [ate, setAte] = useState(lista[0].ate);
  const [aplicado, setAplicado] = useState<{ de: string; ate: string } | null>(null);
  const [res, setRes] = useState<ResultadoPeriodo | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => { let ativo = true; carregarCfgAfiliados(supabase, canal).then((c) => { if (ativo) setCfg(c); }); return () => { ativo = false; }; }, [canal]);

  const meses = useMemo(() => mesesDoPeriodo(de, ate), [de, ate]);
  const problema = !dataValida(de) || !dataValida(ate) ? "Escolha a data inicial e a final." : de > ate ? "A data inicial não pode ser depois da final." : meses.length > MESES_MAX ? `O período pode ter no máximo ${MESES_MAX} meses.` : "";

  const calcular = async (d = de, a = ate) => {
    setCarregando(true); setErro(""); setRes(null); setAplicado({ de: d, ate: a });
    try { setRes(await carregarPeriodoAfiliados(supabase, canal, d, a)); }
    catch (e: any) { setErro(String(e?.message || e)); }
    finally { setCarregando(false); }
  };
  // abre já com o mês atual calculado
  useEffect(() => { calcular(lista[0].de, lista[0].ate); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [canal]);

  const analise = useMemo(() => (res?.dados ? analisarAfiliados(res.dados, cfg) : null), [res, cfg]);
  const semCustoQtd = useMemo(() => (res?.comLiquido && res.dados ? res.dados.grupos.reduce((t, g) => t + (g.pr || []).filter((p) => p.x?.sc).length, 0) : 0), [res]);
  const campo = "bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs font-bold text-white outline-none focus:border-purple-500";

  return (
    <div className="space-y-6" data-afiliados-periodo>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
        <h2 className="text-lg font-bold text-white">📅 Afiliados por período — {canal}</h2>
        <p className="text-xs text-slate-400 mt-1 max-w-3xl">Escolha qualquer intervalo: dias quebrados ou vários meses. O dia de cada pedido é a data de faturamento (a mesma do dashboard). Mostra as vendas no geral e quanto cada afiliado vendeu.</p>
        <div className="flex flex-wrap items-end gap-3 mt-4">
          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">De
            <input type="date" data-per-de value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} className={`${campo} block mt-1`} />
          </label>
          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Até
            <input type="date" data-per-ate value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} className={`${campo} block mt-1`} />
          </label>
          <button type="button" data-per-aplicar disabled={!!problema || carregando} onClick={() => calcular()} className="bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-bold px-5 py-2.5 rounded-xl cursor-pointer">{carregando ? "Calculando…" : "Ver período"}</button>
        </div>
        <div className="flex flex-wrap gap-2 mt-3" data-per-atalhos>
          {lista.map((a) => (
            <button key={a.id} type="button" data-per-atalho={a.id} onClick={() => { setDe(a.de); setAte(a.ate); calcular(a.de, a.ate); }}
              className={`text-[11px] font-bold px-3 py-1.5 rounded-lg border cursor-pointer ${de === a.de && ate === a.ate ? "bg-purple-600/30 border-purple-500 text-purple-200" : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"}`}>{a.rotulo}</button>
          ))}
        </div>
        {problema && <p data-per-problema className="text-[11px] text-rose-300 mt-3">{problema}</p>}
      </div>

      {erro && <p data-per-erro className="text-sm text-rose-300 bg-rose-950/30 border border-rose-900/50 rounded-xl p-4">Não consegui calcular o período: {erro}</p>}
      {carregando && <p className="p-8 text-center text-slate-400" data-per-carregando>Calculando o período…</p>}

      {!carregando && res && aplicado && (
        <>
          <div className="bg-slate-900/90 px-6 py-4 rounded-2xl border border-slate-800 text-xs text-slate-300 space-y-1.5" data-per-resumo>
            <p>Período analisado: <b className="text-white">{br(aplicado.de)} a {br(aplicado.ate)}</b>{res.mesesLidos.length > 0 && <> · meses lidos: <b className="text-white">{res.mesesLidos.join(", ")}</b></>}</p>
            {res.mesesParciais.length > 0 && <p className="text-slate-400" data-per-parcial>Em {res.mesesParciais.join(" e ")} entram só os pedidos faturados dentro das datas escolhidas.</p>}
            {res.mesesSemDados.length > 0 && <p data-per-sem-dados className="text-amber-300">⚠ Sem planilha de vendas lida para {res.mesesSemDados.join(", ")}: {res.mesesSemDados.length === 1 ? "esse mês ficou" : "esses meses ficaram"} de fora. Suba a planilha de vendas do canal em Uploads.</p>}
            {res.mesesSemPedidos.length > 0 && <p data-per-sem-pedidos className="text-amber-300">⚠ {res.mesesSemPedidos.join(", ")} {res.mesesSemPedidos.length === 1 ? "foi lido" : "foram lidos"} antes de o painel guardar os pedidos e só dá para usar o mês inteiro: ficou de fora do recorte por dias. Suba de novo a planilha desse mês para liberar.</p>}
            {res.semData > 0 && <p data-per-sem-data className="text-amber-300">⚠ {res.semData} pedido(s) sem data de faturamento ficaram de fora do recorte por dias.</p>}
          </div>
          {!res.dados || !analise ? (
            <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 text-center text-sm text-slate-400" data-per-vazio>Não há vendas de afiliados lidas para {canal} nesse período.</div>
          ) : analise.total.pedidos === 0 ? (
            <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 text-center text-sm text-slate-400" data-per-vazio>Nenhum pedido aprovado em {canal} entre {br(aplicado.de)} e {br(aplicado.ate)}.</div>
          ) : (
            <ResultadoAfiliados canal={canal} analise={analise} semCustoQtd={semCustoQtd} liqNaoCalculado="indisponível para este período (alguma venda não conferiu com a planilha lida: suba de novo a planilha do mês em Uploads)" escopo="período"
              rodape={`Última leitura da planilha: ${quando(res.dados.atualizadoEm)} (método na coluna ${res.dados.colConteudo || "—"}, afiliado na coluna ${res.dados.colAfiliado || "—"}).`} />
          )}
        </>
      )}
    </div>
  );
}
