"use client";
// Relatórios > Afiliados > Por mês: quanto foi vendido por afiliados e pela própria loja (vendas APROVADAS da mesma planilha que alimenta o
// dashboard), a comissão paga a cada afiliado, como cada um vende (vídeo, live...) e os produtos mais vendidos. Aqui é só visualização:
// as colunas, os perfis próprios e as comissões ficam em Afiliados > Configurações.
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";
import { analisarAfiliados, padraoAfiliados, type CfgAfiliados, type VendasAfiliadosMes } from "../../lib/afiliados";
import { carregarCfgAfiliados, carregarVendasAfiliados } from "../../lib/afiliadosDb";
import { calcularLiquidoAfiliados } from "../../lib/afiliadosLiquido";
import { slugCanal } from "../../lib/adsImportDb";
import ResultadoAfiliados, { quando } from "./ResultadoAfiliados";

type Props = { canal: string; mes: string; setMes: (m: string) => void; meses: string[] };

export default function AfiliadosAds({ canal, mes, setMes, meses }: Props) {
  const padrao = padraoAfiliados(canal);
  const [cfg, setCfg] = useState<CfgAfiliados>(padrao);
  const [dados, setDados] = useState<VendasAfiliadosMes | null>(null);
  const [dadosLiq, setDadosLiq] = useState<VendasAfiliadosMes | null>(null);   // as mesmas vendas já com o resultado do dashboard (custo, repasse...)
  const [calculandoLiq, setCalculandoLiq] = useState(false);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const c = await carregarCfgAfiliados(supabase, canal);
      if (!ativo) return;
      setCfg(c);
    })();
    return () => { ativo = false; };
  }, [canal]);
  useEffect(() => {
    let ativo = true;
    setCarregando(true); setDadosLiq(null); setCalculandoLiq(false);
    (async () => {
      const d = await carregarVendasAfiliados(supabase, canal, mes);
      if (!ativo) return;
      setDados(d); setCarregando(false);
      if (!d) return;
      setCalculandoLiq(true);
      const l = await calcularLiquidoAfiliados(supabase, canal, mes, d);
      if (ativo) { setDadosLiq(l); setCalculandoLiq(false); }
    })();
    return () => { ativo = false; };
  }, [canal, mes]);

  const analise = useMemo(() => (dados ? analisarAfiliados(dadosLiq || dados, cfg) : null), [dados, dadosLiq, cfg]);
  const semCustoQtd = useMemo(() => (dadosLiq ? dadosLiq.grupos.reduce((t, g) => t + (g.pr || []).filter((p) => p.x?.sc).length, 0) : 0), [dadosLiq]);
  const liqNaoCalculado = (calculandoLiq ? "calculando…" : "indisponível: suba de novo a planilha de vendas do mês em Uploads");
  return (
    <div className="space-y-6" data-afiliados-ads>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">🤝 Afiliados — {canal}</h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl">Usa as vendas aprovadas da mesma planilha de vendas do dashboard (canceladas e não faturadas ficam de fora). Mostra o que foi vendido por afiliados e pela própria loja, a comissão paga, o método de venda (vídeo, live…) e os produtos mais vendidos.</p>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Mês de competência</label>
            <select data-afil-mes value={mes} onChange={(e) => setMes(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs font-bold text-white outline-none cursor-pointer">
              {meses.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>
      </div>

      {(
        carregando ? <p className="p-8 text-center text-slate-400">Carregando…</p>
        : !dados || !analise ? (
          <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 text-center text-sm text-slate-400" data-afil-vazio>
            Ainda não há vendas de afiliados lidas para {canal} em {mes}. Suba a planilha de vendas do canal em Uploads (a mesma do dashboard): ela é lida junto, usando as colunas definidas em Afiliados · Configurações.
            {!cfg.colAfiliado && !cfg.colConteudo && <span className="block mt-2 text-amber-300">As colunas do método e do afiliado ainda não foram definidas para este canal. <Link href={`/afiliados?canal=${slugCanal(canal)}`} className="underline font-bold">Definir agora</Link></span>}
          </div>
        ) : (
          <ResultadoAfiliados canal={canal} analise={analise} semCustoQtd={semCustoQtd} liqNaoCalculado={liqNaoCalculado} escopo="mês"
            rodape={`Planilha lida em ${quando(dados.atualizadoEm)} (método na coluna ${dados.colConteudo || "—"}, afiliado na coluna ${dados.colAfiliado || "—"}).`} />
        )
      )}
    </div>
  );
}
