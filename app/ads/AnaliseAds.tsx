"use client";
// Análise dos anúncios dos canais que não são o Mercado Livre. Mesmo layout da análise do ML: cartões (investimento, retorno, ROAS, liquidez, ROI),
// filtro por campanha e por recomendação, e a lista de produtos com o que cada um deu.
import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { listarCampanhasSalvas, slugCanal, type CampanhaSalva } from "../../lib/adsImportDb";
import { carregarCfgML } from "../../lib/adsMlDb";
import { CFG_ML_PADRAO, type Acao, type CfgRecomendacao } from "../../lib/adsMl";
import { analisarCampanhas, campanhaManual, porAcaoDe, totaisAnalise, type ItemAnalise } from "../../lib/adsAnalise";
import SeletorCampanhaML from "./SeletorCampanhaML";
import { NUM, PCT, R$, ROAS, ROI, ROTULO_ACAO } from "./fmtML";
import { FiltroAcoes, PaginacaoAnalise as Paginacao, Selo, card, cor } from "./pecasAnalise";

const limpar = (nome: string) => nome.replace(/^\[Auto-created\]\s*/i, "");

export default function AnaliseAds({ canal, mes, setMes, meses }: { canal: string; mes: string; setMes: (m: string) => void; meses: string[] }) {
  const slug = slugCanal(canal);
  const [campanhas, setCampanhas] = useState<CampanhaSalva[] | null>(null);
  const [cfg, setCfg] = useState<CfgRecomendacao>(CFG_ML_PADRAO);
  const [busca, setBusca] = useState("");
  const [acao, setAcao] = useState<Acao | "todas">("todas");
  const [ordem, setOrdem] = useState<"liquidez" | "roi" | "roas" | "investimento" | "receita" | "pedidos">("liquidez");
  const [porPagina, setPorPagina] = useState(10);
  const [pag, setPag] = useState(1);
  const [aberto, setAberto] = useState<string | null>(null);
  const [campanha, setCampanha] = useState("todas");

  useEffect(() => {
    let ativo = true;
    setCampanhas(null); setCampanha("todas"); setAcao("todas"); setPag(1);
    const lerManuais = async () => {
      const linhas: any[] = [];
      for (let de = 0; de < 20000; de += 1000) {
        const { data } = await supabase.from("ads_campanhas_lancamentos").select("*").ilike("canal", canal).eq("mes_referencia", mes).order("id").range(de, de + 999);
        if (!data?.length) break;
        linhas.push(...data);
        if (data.length < 1000) break;
      }
      return linhas;
    };
    Promise.all([listarCampanhasSalvas(supabase, slug, mes), carregarCfgML(supabase, slug), lerManuais().catch(() => [] as any[])]).then(([c, g, l]) => {
      if (!ativo) return;
      const daPlanilha = new Set(c.flatMap((x) => x.ids || []));   // essas linhas já estão nas campanhas importadas
      const manual = campanhaManual(l.filter((x) => !daPlanilha.has(x.id)), mes);
      setCampanhas(manual ? [...c, manual] : c); setCfg(g);
    });
    return () => { ativo = false; };
  }, [slug, canal, mes]);

  const todos = useMemo(() => analisarCampanhas(campanhas || [], cfg), [campanhas, cfg]);
  const opcoes = useMemo(() => { const m = new Map<string, string>(); todos.forEach((i) => m.set(i.campanhaId, limpar(i.campanhaNome) || "Sem nome")); return Array.from(m.entries()); }, [todos]);
  const base = useMemo(() => (campanha === "todas" ? todos : todos.filter((i) => i.campanhaId === campanha)), [todos, campanha]);
  const t = useMemo(() => totaisAnalise(base), [base]);
  const porAcao = useMemo(() => porAcaoDe(base), [base]);
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const f = base.filter((i) => (acao === "todas" || i.acao === acao) && (!q || i.produto.toLowerCase().includes(q) || i.idProduto.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q)));
    const v: Record<string, (i: ItemAnalise) => number> = { liquidez: (i) => i.liquidez, roi: (i) => i.roi ?? -1e9, roas: (i) => i.roas, investimento: (i) => i.investimento, receita: (i) => i.receita, pedidos: (i) => i.pedidos };
    return [...f].sort((x, y) => v[ordem](y) - v[ordem](x));
  }, [base, busca, acao, ordem]);

  if (campanhas === null) return <div className="text-sm text-slate-500 p-6">Carregando…</div>;
  const filtroMes = (
    <div className="flex items-center gap-2">
      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Mês</label>
      <select data-mes-analise value={mes} onChange={(e) => setMes(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs font-bold text-white outline-none cursor-pointer">
        {meses.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
    </div>
  );
  if (!todos.length) return (
    <div className="space-y-6" data-analise-ads>
      <div className="flex justify-end">{filtroMes}</div>
      <div data-sem-dados-analise className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 text-center text-sm text-slate-500">Nenhum anúncio de {canal} com investimento em {mes}. Escolha outro mês ou envie os dados na sub-aba Campanhas (envio).</div>
    </div>
  );
  const nomeCamp = campanha === "todas" ? "" : opcoes.find(([k]) => k === campanha)?.[1] || "";
  const inicio = (pag - 1) * porPagina;

  return (
    <div className="space-y-6" data-analise-ads>
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="text-lg font-bold text-white">📈 Análise dos anúncios — {mes}{opcoes.length > 1 && <span className="text-slate-400 font-semibold"> · {campanha === "todas" ? `Geral (soma das ${opcoes.length} campanhas)` : nomeCamp}</span>}</h2>
        {filtroMes}
        </div>
        <p className="text-xs text-slate-400 mt-1 mb-5 max-w-3xl">Liquidez = receita da campanha − custo do SKU − imposto − tarifa − frete − embalagem − investimento. ROI = liquidez ÷ investimento. ROAS = retorno ÷ investimento.</p>
        {opcoes.length > 1 && <div className="mb-4"><SeletorCampanhaML attr={{ "data-filtro-campanha-ads": "" }} valor={campanha} onChange={(v) => { setCampanha(v); setAcao("todas"); setPag(1); }} opcoes={opcoes.map(([k, n]) => ({ chave: k, nome: n }))} /></div>}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3" data-cards-ads>
          {card("Investimento", R$(t.investimento), `${base.length} anúncios`)}
          {card("Retorno", R$(t.receita), `${NUM(t.pedidos)} pedidos`)}
          {card("ROAS", ROAS(t.roas), `ACOS ${PCT(t.acos)}`)}
          {card("Liquidez", R$(t.liquidez), undefined, cor(t.liquidez))}
          {card("ROI", ROI(t.roi), "liquidez ÷ investimento", cor(t.roi ?? 0))}
          {card("Margem líquida", PCT(t.margemPct), "da receita")}
        </div>
        <FiltroAcoes acao={acao} setAcao={(a) => { setAcao(a); setPag(1); }} porAcao={porAcao} total={base.length} R={R$} />
        {t.semCusto > 0 && <p className="text-[11px] text-amber-300 mt-3">⚠ {t.semCusto} anúncio(s) com SKU sem custo cadastrado: a liquidez deles aparece maior que a real.</p>}
      </div>

      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <input data-busca-ads value={busca} onChange={(e) => { setBusca(e.target.value); setPag(1); }} placeholder="Buscar produto, ID ou SKU…" className="bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-purple-500 w-64" />
          <select data-ordem-ads value={ordem} onChange={(e) => { setOrdem(e.target.value as any); setPag(1); }} className="bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none cursor-pointer">
            <option value="liquidez">Ordenar: maior liquidez</option><option value="roi">Ordenar: maior ROI</option><option value="roas">Ordenar: maior ROAS</option>
            <option value="investimento">Ordenar: maior investimento</option><option value="receita">Ordenar: maior retorno</option><option value="pedidos">Ordenar: mais pedidos</option>
          </select>
        </div>
        <div className="overflow-x-auto border border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs whitespace-nowrap" data-tabela-ads>
            <thead className="bg-slate-950 border-b border-slate-800 text-slate-400 font-bold text-[10px]">
              <tr>
                <th className="p-3 min-w-[260px]">Anúncio</th><th className="p-3 text-right">Investimento</th><th className="p-3 text-right">Retorno</th>
                <th className="p-3 text-right">ROAS</th><th className="p-3 text-right">Pedidos</th><th className="p-3 text-right">Liquidez</th><th className="p-3 text-right">ROI</th><th className="p-3">Recomendação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {lista.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">Nenhum anúncio com esse filtro.</td></tr>}
              {lista.slice(inicio, inicio + porPagina).map((i) => (
                <React.Fragment key={i.chave}>
                  <tr data-anuncio-ads={i.idProduto} onClick={() => setAberto(aberto === i.chave ? null : i.chave)} className="hover:bg-slate-800/40 cursor-pointer">
                    <td className="p-3"><div className="font-bold text-slate-100 whitespace-normal max-w-[340px] line-clamp-2">{i.produto || i.idProduto}</div><div className="text-[10px] text-slate-500">{i.idProduto}{opcoes.length > 1 && ` · ${i.campanhaId === "manual" ? "" : "campanha "}${limpar(i.campanhaNome)}`}{i.semCusto && <span className="ml-2 text-amber-400 font-bold">custo em falta</span>}</div></td>
                    <td className="p-3 text-right">{R$(i.investimento)}</td>
                    <td className="p-3 text-right">{R$(i.receita)}</td>
                    <td className="p-3 text-right">{ROAS(i.roas)}</td>
                    <td className="p-3 text-right">{NUM(i.pedidos)}</td>
                    <td className={`p-3 text-right font-bold ${cor(i.liquidez)}`}>{R$(i.liquidez)}</td>
                    <td className={`p-3 text-right font-bold ${cor(i.roi ?? 0)}`}>{ROI(i.roi)}</td>
                    <td className="p-3"><Selo acao={i.acao} /></td>
                  </tr>
                  {aberto === i.chave && (
                    <tr data-anuncio-detalhe={i.idProduto} className="bg-slate-950/60">
                      <td colSpan={8} className="p-4 whitespace-normal">
                        <p className="text-[11px] text-slate-300 mb-3"><strong>{ROTULO_ACAO[i.acao].rotulo}:</strong> {i.motivo}</p>
                        <div className="overflow-x-auto border border-slate-800 rounded-lg">
                          <table className="w-full text-left text-[11px] whitespace-nowrap">
                            <thead className="text-slate-500 border-b border-slate-800"><tr><th className="p-2">SKU</th><th className="p-2 text-right">Receita</th><th className="p-2 text-right">Custo</th><th className="p-2 text-right">Imposto + tarifa</th><th className="p-2 text-right">Frete + embal.</th><th className="p-2 text-right">Investimento</th><th className="p-2 text-right">Liquidez</th></tr></thead>
                            <tbody><tr>
                              <td className="p-2 font-mono">{i.sku || "—"}{i.semCusto && <span className="ml-1 text-amber-400">sem custo</span>}</td>
                              <td className="p-2 text-right">{R$(i.receita)}</td><td className="p-2 text-right">{R$(i.custoProduto)}</td><td className="p-2 text-right">{R$(i.imposto + i.tarifa)}</td>
                              <td className="p-2 text-right">{R$(i.frete + i.embalagem)}</td><td className="p-2 text-right">{R$(i.investimento)}</td><td className={`p-2 text-right font-bold ${cor(i.liquidez)}`}>{R$(i.liquidez)}</td>
                            </tr></tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacao total={lista.length} pag={pag} porPagina={porPagina} setPag={setPag} setPorPagina={setPorPagina} rotulo="anúncio(s)" />
      </div>
    </div>
  );
}
