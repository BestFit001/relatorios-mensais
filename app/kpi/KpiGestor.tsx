"use client";
// Sub-aba "KPI gestor": variável de coordenador/gestor de e-commerce (planilha "KPIs E-C ALVARO2"), a partir do dia em que assumiu a função.
// Os números são calculados a cada atualização com os dados do app; só o SLA de envio é lançado à mão (o app não tem esse número consolidado).
import React, { useEffect, useMemo, useState } from "react";
import { rotuloMes } from "../../lib/ranking";
import { foraDoKpi, type DadosMes, type KpiConfig, type SkuExcluido } from "../../lib/kpi";
import { dadosDoMes, margemDoMes } from "../../lib/kpiCalculo";
import { aplicarAdsPlanilha, corteAdsDe } from "../../lib/kpiAdsPlanilha";
import AdsPlanilha from "./AdsPlanilha";
import {
  CAMPO_KPI_GESTOR, FAIXAS_SLA, calcularKpiGestorPeriodo, lerConfigGestor, mesesGestor, variavelGestorDoMes,
  type KpiGestorCfg, type ResultadoGestor, type VariavelGestor,
} from "../../lib/kpiGestor";
import { ACUM, PainelAcumulado, Selo, brl, campo, cartao, dataBR, fmt, pct1 } from "./ui";
import Avatar from "../components/Avatar";
import { nomeDeExibicao } from "../../lib/nomes";

const num = (s: string) => parseFloat(String(s).replace(/\./g, "").replace(",", "."));
const txt = (n?: number | null) => (typeof n === "number" ? String(n).replace(".", ",") : "");
const mesAtual = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);

export default function KpiGestor({ db, config, skus, margens, email, gravar, recarregar }: {
  db: Record<string, any[]>; config: KpiConfig; skus: SkuExcluido[]; margens: Record<string, number>; email: string;
  gravar: (campo: string, valor: string | null) => Promise<string | null>; recarregar: () => void;
}) {
  const [tela, setTela] = useState<"painel" | "config">("painel");
  const cfg = useMemo(() => lerConfigGestor((db.config_regras_tiny || []).find((r: any) => r.campo === CAMPO_KPI_GESTOR)?.coluna), [db.config_regras_tiny]);
  const meses = useMemo(() => mesesGestor(cfg), [cfg]);
  const hoje = mesAtual();
  const mesInicio = cfg.inicio.slice(0, 7);
  const [visao, setVisao] = useState("");
  useEffect(() => {
    if (visao && (visao === ACUM || meses.includes(visao))) return;
    const alvo = meses.includes(hoje) && hoje >= mesInicio ? hoje : meses.find((m) => m >= mesInicio) || meses[0];
    setVisao(alvo || ACUM);
  }, [meses, visao, hoje, mesInicio]);

  const corteAds = useMemo(() => corteAdsDe(db.config_regras_tiny as any), [db.config_regras_tiny]);
  const [dados, setDados] = useState<DadosMes[] | null>(null);
  useEffect(() => {
    if (!db.vendas_canais) return;
    // antes do corte o Ads vem da planilha importada; do corte em diante, do app
    const t = setTimeout(() => { try { setDados(meses.filter((m) => m >= mesInicio).map((m) => aplicarAdsPlanilha(dadosDoMes(db, m, config, skus, margens), db.kpi_ads_planilha || [], corteAds))); } catch (e) { console.error(e); } }, 30);
    return () => clearTimeout(t);
  }, [db, meses, mesInicio, config, skus, margens, corteAds]);

  const res = useMemo(() => (dados ? calcularKpiGestorPeriodo(dados, cfg, config, (m) => margemDoMes(margens, m, config.margemPadrao).valor, hoje) : null), [dados, cfg, config, margens, hoje]);
  const dadosSel = dados?.find((d) => d.mes === visao);
  const resSel = res?.meses.find((m) => m.mes === visao);
  const vSel = variavelGestorDoMes(cfg, visao || meses[0] || mesInicio);
  const rotulo = visao === ACUM ? `Acumulado até ${rotuloMes(meses.filter((m) => m <= hoje).pop() || mesInicio)}` : visao ? rotuloMes(visao) : "";
  const semSalario = cfg.salario === null && Object.keys(cfg.brutoPorMes).length === 0;

  return (
    <div className="space-y-6" data-kpi-gestor>
      <div className={`${cartao} p-5 flex flex-wrap items-center gap-4`}>
        <div className="max-w-2xl">
          <p className="text-lg font-bold text-white">KPI gestor · desde {dataBR(cfg.inicio)}</p>
          <p className="text-sm text-slate-400 mt-1">Indicadores do e-commerce inteiro: receita ({cfg.pesos.receita}%), ROAS ({cfg.pesos.roas}%) e margem líquida total ({cfg.pesos.margem}%), com redutor pelo SLA de envio. Variável de até {cfg.salarios} salário(s) no ano, repartido em 12 meses, contado a partir do dia em que você assumiu.</p>
        </div>
        <div className="ml-auto flex gap-2" role="tablist" aria-label="KPI gestor">
          {([["painel", "Painel"], ["config", "Configuração"]] as const).map(([id, nome]) => (
            <button key={id} type="button" role="tab" aria-selected={tela === id} data-gestor-tela={id} onClick={() => setTela(id)}
              className={`px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer border ${tela === id ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:text-white"}`}>{nome}</button>
          ))}
        </div>
      </div>

      {semSalario && <p className="text-sm text-amber-300" data-gestor-sem-salario>Informe o seu salário bruto em Configuração para calcular os valores em reais. Os indicadores já aparecem.</p>}

      {tela === "config" && <AdsPlanilha db={db} email={email} gravar={gravar} recarregar={recarregar} />}
      {tela === "config" && <ConfigGestor cfg={cfg} meses={meses} gravar={gravar} recarregar={recarregar} />}

      {tela === "painel" && (
        <>
          <div className={`${cartao} p-4 flex flex-wrap items-center gap-3`} data-gestor-meses>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Período">
              {meses.map((m) => (
                <button key={m} type="button" role="tab" aria-selected={visao === m} data-gestor-mes={m} onClick={() => setVisao(m)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer border ${visao === m ? "bg-indigo-600 border-indigo-500 text-white" : m < mesInicio ? "bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>{rotuloMes(m).split("/")[0].replace(/^./, (c) => c.toUpperCase())}</button>
              ))}
              <button type="button" role="tab" aria-selected={visao === ACUM} data-gestor-mes={ACUM} onClick={() => setVisao(ACUM)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer border ${visao === ACUM ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>Acumulado</button>
            </div>
            <span className="text-xs text-slate-500 ml-auto" data-ads-fonte>{visao && visao !== ACUM ? (visao >= corteAds ? "Ads: app (aba Ads dos canais)" : "Ads: planilha importada") : `Ads: planilha até ${rotuloMes(corteAds)}, depois o app`} · atualiza junto com a aba dos analistas.</span>
          </div>

          {!res || !dados ? <p className="text-sm text-slate-400 p-10 text-center">Calculando o KPI gestor…</p> : visao === ACUM ? (
            <PainelAcumulado email={email} rotulo={rotulo} textoInicio="função começou em" abrirMes={(m) => setVisao(m)}
              ac={{ linhas: meses.filter((m) => m <= hoje).map((m) => { const x = res.meses.find((y) => y.mes === m); return { mes: m, v: x?.v || variavelGestorDoMes(cfg, m), r: x?.r || null }; }), total: res.total, maximo: res.maximo }} />
          ) : !vSel.valido ? (
            <div className={`${cartao} p-6`} data-gestor-nao-valia><p className="text-sm text-slate-300">A função começou em <b>{dataBR(cfg.inicio)}</b>, então {rotulo} não conta.</p></div>
          ) : resSel?.r && dadosSel ? (
            <PainelGestor email={email} r={resSel.r} v={vSel} d={dadosSel} cfg={cfg} config={config} rotulo={rotulo} margens={margens} mes={visao} />
          ) : null}
        </>
      )}
    </div>
  );
}

function PainelGestor({ email, r, v, d, cfg, config, rotulo, margens, mes }: { email: string; r: ResultadoGestor; v: VariavelGestor; d: DadosMes; cfg: KpiGestorCfg; config: KpiConfig; rotulo: string; margens: Record<string, number>; mes: string }) {
  const p = r.maximo > 0 ? (r.total / r.maximo) * 100 : 0;
  const canais = d.canais.filter((c) => !foraDoKpi(c.chave, config));
  const mm = margemDoMes(margens, mes, config.margemPadrao);
  return (
    <div className="space-y-6" data-painel-gestor={email}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className={`${cartao} p-5`}>
          <div className="flex items-center gap-3"><Avatar email={email} tamanho={44} /><div><p className="text-base font-bold text-white">{nomeDeExibicao(email)}</p><p className="text-xs text-slate-400">Gestor de e-commerce</p></div></div>
          <p className="mt-5 text-xs text-slate-400">Variável a receber · {rotulo}</p>
          <p className="text-3xl font-black text-white" data-gestor-total>{brl(r.total)}</p>
          <div className="h-2 rounded bg-slate-800 mt-3"><div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.min(100, Math.max(1, p))}%` }} /></div>
          <p className="mt-2 text-xs text-slate-400">{pct1(p)} do máximo de {brl(r.maximo)} (variável do mês{v.bruto !== null ? `: salário ${brl(v.bruto)} × ${cfg.salarios} ÷ 12` : ""}{v.fracaoDoMes < 1 ? `, proporcional a ${Math.round(v.fracaoDoMes * 100)}% do mês` : ""})</p>
        </div>
        <div className={`${cartao} p-5`}>
          <p className="text-sm font-semibold text-slate-200">Redutor por SLA de envio</p>
          <p className="mt-3 text-3xl font-black text-white" data-gestor-sla>{r.sla.pct === null ? "—" : pct1(r.sla.pct)}</p>
          <p className="text-xs text-slate-400 mt-1">pedidos confirmados enviados dentro do prazo</p>
          <p className={`mt-3 text-sm font-semibold ${r.sla.reducao > 0 ? "text-rose-300" : "text-emerald-300"}`} data-gestor-faixa-sla>{r.sla.faixa}{r.sla.reducao > 0 ? ` (−${brl(r.reducaoValor)})` : ""}</p>
          {r.sla.pct === null && <p className="text-[11px] text-slate-500 mt-2">Lance o SLA do mês em Configuração; sem ele não há redutor.</p>}
        </div>
        <div className={`${cartao} p-5`}>
          <p className="text-sm font-semibold text-slate-200">Faixas do redutor</p>
          <table className="w-full text-xs mt-3"><tbody>
            {FAIXAS_SLA.map((f) => (
              <tr key={f.rotulo} className={`border-b border-slate-800/70 ${r.sla.pct !== null && r.sla.reducao === f.reducao ? "bg-indigo-950/30" : ""}`}>
                <td className="py-2 pr-2 text-slate-300">SLA {f.rotulo}</td>
                <td className={`py-2 text-right font-semibold ${f.reducao > 0 ? "text-rose-300" : "text-emerald-300"}`}>{f.reducao > 0 ? `−${Math.round(f.reducao * 100)}% no total` : "Sem redutor"}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      </div>

      <div className={`${cartao} p-5 overflow-x-auto`} data-gestor-tabela>
        <h2 className="text-base font-bold text-white">Indicadores · {rotulo}</h2>
        <p className="text-xs text-slate-400 mt-1">Meta de margem líquida do mês: {pct1(mm.valor)}{mm.definida ? "" : " (herdada de um mês anterior; defina na aba dos analistas, em Margem de cada mês)"}. Receita só de e-commerce, sem os clubes.</p>
        <table className="w-full text-sm mt-4 min-w-[860px]">
          <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-800">
            <th className="py-2 pr-3 font-semibold">Indicador</th><th className="py-2 px-2 text-right font-semibold">Peso</th><th className="py-2 px-2 text-right font-semibold">Meta</th><th className="py-2 px-2 text-right font-semibold">Atingido</th>
            <th className="py-2 px-2 text-right font-semibold">% da meta</th><th className="py-2 px-2 font-semibold">Resultado</th><th className="py-2 px-2 text-right font-semibold">Máximo</th><th className="py-2 pl-2 text-right font-semibold">A receber</th>
          </tr></thead>
          <tbody>
            {r.linhas.map((l) => (
              <tr key={l.id} data-gestor-linha={l.id} className="border-b border-slate-800/60">
                <td className="py-3 pr-3"><p className="font-semibold text-slate-100">{l.rotulo}</p>{l.detalhe && <p className="text-[11px] text-slate-500">{l.detalhe}</p>}</td>
                <td className="py-3 px-2 text-right text-slate-300">{pct1(l.peso * 100)}</td>
                <td className="py-3 px-2 text-right text-slate-300" data-meta>{l.semMeta ? "—" : fmt(l.formato, l.meta)}</td>
                <td className="py-3 px-2 text-right font-semibold text-white" data-atingido>{fmt(l.formato, l.atingido)}</td>
                <td className="py-3 px-2 text-right text-slate-300">{l.semMeta ? "—" : pct1(l.pct * 100)}</td>
                <td className="py-3 px-2"><Selo l={l} /></td>
                <td className="py-3 px-2 text-right text-slate-400">{brl(l.maximo)}</td>
                <td className="py-3 pl-2 text-right font-bold text-white" data-a-receber-linha>{brl(l.aReceber)}</td>
              </tr>
            ))}
            <tr className="border-b border-slate-800/60"><td className="py-3 pr-3 text-slate-300" colSpan={6}>Soma dos indicadores</td><td className="py-3 px-2 text-right text-slate-400">{brl(r.maximo)}</td><td className="py-3 pl-2 text-right font-semibold text-slate-100">{brl(r.subtotal)}</td></tr>
            <tr className="border-b border-slate-800/60"><td className="py-3 pr-3 text-slate-300" colSpan={7}>Redutor por SLA ({r.sla.faixa.toLowerCase()})</td><td className="py-3 pl-2 text-right font-semibold text-rose-300">{r.reducaoValor > 0 ? `−${brl(r.reducaoValor)}` : brl(0)}</td></tr>
            <tr><td className="py-3 pr-3 font-bold text-white" colSpan={7}>Variável a receber</td><td className="py-3 pl-2 text-right text-lg font-black text-white">{brl(r.total)}</td></tr>
          </tbody>
        </table>
        <p className="text-[11px] text-slate-500 mt-3">Como lê: bateu a meta, o indicador paga o máximo; ficando na faixa de 95% ou 90% da meta (na margem, 95% ou 92%), paga o mesmo percentual do máximo; abaixo disso, zero.</p>
      </div>

      <div className={`${cartao} p-5 overflow-x-auto`} data-gestor-canais>
        <h2 className="text-base font-bold text-white">Canais de e-commerce · {rotulo}</h2>
        <table className="w-full text-sm mt-4 min-w-[760px]">
          <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-800">
            <th className="py-2 pr-3 font-semibold">Canal</th><th className="py-2 px-2 text-right font-semibold">Meta de receita</th><th className="py-2 px-2 text-right font-semibold">Faturado</th><th className="py-2 px-2 text-right font-semibold">% da meta</th><th className="py-2 px-2 text-right font-semibold">Margem líquida</th><th className="py-2 pl-2 text-right font-semibold">ROAS</th>
          </tr></thead>
          <tbody>
            {canais.map((c) => (
              <tr key={c.chave} className="border-b border-slate-800/60">
                <td className="py-2.5 pr-3 font-semibold text-slate-100">{c.canal}</td>
                <td className="py-2.5 px-2 text-right text-slate-300">{c.metaReceita > 0 ? brl(c.metaReceita) : "—"}</td>
                <td className="py-2.5 px-2 text-right font-semibold text-white">{brl(c.faturado)}</td>
                <td className="py-2.5 px-2 text-right text-slate-300">{c.metaReceita > 0 ? pct1((c.faturado / c.metaReceita) * 100) : "—"}</td>
                <td className="py-2.5 px-2 text-right text-slate-200">{c.brutoMargem > 0 ? pct1((c.lucroMargem / c.brutoMargem) * 100) : "—"}</td>
                <td className="py-2.5 pl-2 text-right text-slate-200">{c.adsInvest > 0 ? (c.adsRetorno / c.adsInvest).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "x" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ConfigGestor({ cfg, meses, gravar, recarregar }: { cfg: KpiGestorCfg; meses: string[]; gravar: (c: string, v: string | null) => Promise<string | null>; recarregar: () => void }) {
  const [inicio, setInicio] = useState(cfg.inicio); const [fim, setFim] = useState(cfg.fim);
  const [salario, setSalario] = useState(txt(cfg.salario)); const [salarios, setSalarios] = useState(txt(cfg.salarios));
  const [pesos, setPesos] = useState({ receita: txt(cfg.pesos.receita), roas: txt(cfg.pesos.roas), margem: txt(cfg.pesos.margem) });
  const [metaRoas, setMetaRoas] = useState(txt(cfg.metaRoas)); const [modo, setModo] = useState<"media" | "total">(cfg.roasModo);
  const [reaj, setReaj] = useState<Record<string, string>>({}); const [sla, setSla] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null); const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    setInicio(cfg.inicio); setFim(cfg.fim); setSalario(txt(cfg.salario)); setSalarios(txt(cfg.salarios)); setModo(cfg.roasModo); setMetaRoas(txt(cfg.metaRoas));
    setPesos({ receita: txt(cfg.pesos.receita), roas: txt(cfg.pesos.roas), margem: txt(cfg.pesos.margem) });
    const a: Record<string, string> = {}; Object.entries(cfg.brutoPorMes).forEach(([m, v]) => { a[m] = txt(v); }); setReaj(a);
    const b: Record<string, string> = {}; Object.entries(cfg.slaPorMes).forEach(([m, v]) => { b[m] = txt(v); }); setSla(b);
  }, [cfg]);

  const mesesEd = useMemo(() => {
    const ini = inicio.slice(0, 4) + "-01"; const out: string[] = []; let [a, m] = ini.split("-").map(Number); const [fa, fm] = fim.split("-").map(Number);
    while (a < fa || (a === fa && m <= fm)) { out.push(`${a}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; a++; } if (out.length > 36) break; }
    return out.length ? out : meses;
  }, [inicio, fim, meses]);
  const somaPesos = (num(pesos.receita) || 0) + (num(pesos.roas) || 0) + (num(pesos.margem) || 0);
  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(inicio);
  const invalido = !dataOk || fim < inicio.slice(0, 7) || (salario.trim() !== "" && !(num(salario) >= 0)) || !(num(salarios) >= 0) || !(num(metaRoas) > 0) || Math.abs(somaPesos - 100) > 0.01
    || Object.values(reaj).some((t) => t.trim() && !(num(t) >= 0)) || Object.values(sla).some((t) => { if (!t.trim()) return false; const n = num(t); return !(n >= 0 && n <= 100); });
  const resumoBase = salario.trim() && num(salario) >= 0 ? (num(salario) * (num(salarios) || 0)) / 12 : null;

  const salvar = async () => {
    const brutoPorMes: Record<string, number> = {}; Object.entries(reaj).forEach(([m, t]) => { if (t.trim()) brutoPorMes[m] = num(t); });
    const slaPorMes: Record<string, number> = {}; Object.entries(sla).forEach(([m, t]) => { if (t.trim()) slaPorMes[m] = num(t); });
    const nova: KpiGestorCfg = { inicio, fim, salario: salario.trim() ? num(salario) : null, salarios: num(salarios), brutoPorMes, pesos: { receita: num(pesos.receita), roas: num(pesos.roas), margem: num(pesos.margem) }, metaRoas: num(metaRoas), roasModo: modo, slaPorMes };
    setSalvando(true); setAviso(null);
    const e = await gravar(CAMPO_KPI_GESTOR, JSON.stringify(nova));
    setAviso(e ? { ok: false, texto: "Não consegui salvar: " + e } : { ok: true, texto: "KPI gestor salvo e recalculado." });
    setSalvando(false); if (!e) recarregar();
  };

  return (
    <div className={`${cartao} p-5 space-y-6`} data-gestor-config>
      {aviso && <p role="status" data-gestor-aviso className={`text-sm ${aviso.ok ? "text-emerald-300" : "text-rose-300"}`}>{aviso.texto}</p>}
      <div className="flex flex-wrap gap-4 items-end">
        <label className="text-xs font-semibold text-slate-400 block">Comecei na função em<input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} data-gestor-inicio className={campo + " block mt-1"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Último mês do ciclo<input type="month" value={fim} onChange={(e) => setFim(e.target.value)} data-gestor-fim className={campo + " block mt-1"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Salário bruto mensal (R$)<input value={salario} onChange={(e) => setSalario(e.target.value)} inputMode="decimal" data-gestor-salario placeholder="informe" className={campo + " block mt-1 w-40 text-right"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Variável máximo (nº de salários)<input value={salarios} onChange={(e) => setSalarios(e.target.value)} inputMode="decimal" data-gestor-salarios className={campo + " block mt-1 w-32 text-right"} /></label>
        <p className="text-xs text-slate-500 max-w-sm pb-2" data-gestor-resumo>{resumoBase !== null ? <>Variável do ano: <b className="text-slate-300">{brl(num(salario) * (num(salarios) || 0))}</b>, ou {brl(resumoBase)} por mês (÷ 12). </> : "Informe o salário para ver o variável por mês. "}Na planilha do coordenador anterior: 5.500 × 2 = 11.000. No mês em que você assumiu, o valor é proporcional aos dias.</p>
      </div>

      <div className="flex flex-wrap gap-4 items-end">
        {([["receita", "Peso da receita (%)"], ["roas", "Peso do ROAS (%)"], ["margem", "Peso da margem (%)"]] as const).map(([k, rot]) => (
          <label key={k} className="text-xs font-semibold text-slate-400 block">{rot}<input value={pesos[k]} onChange={(e) => setPesos((p) => ({ ...p, [k]: e.target.value }))} inputMode="decimal" data-gestor-peso={k} className={campo + " block mt-1 w-28 text-right"} /></label>
        ))}
        <label className="text-xs font-semibold text-slate-400 block">Meta de ROAS (x)<input value={metaRoas} onChange={(e) => setMetaRoas(e.target.value)} inputMode="decimal" data-gestor-meta-roas className={campo + " block mt-1 w-28 text-right"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">ROAS calculado como
          <select value={modo} onChange={(e) => setModo(e.target.value as "media" | "total")} data-gestor-roas-modo className={campo + " block mt-1"}><option value="media">Média do ROAS dos canais com Ads</option><option value="total">Retorno ÷ investimento de todos os canais</option></select>
        </label>
        <p className={`text-xs pb-2 ${Math.abs(somaPesos - 100) > 0.01 ? "text-rose-300" : "text-slate-500"}`}>Soma dos pesos: {somaPesos.toLocaleString("pt-BR")}% (precisa ser 100%).</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold text-white">Por mês</p>
        <p className="text-xs text-slate-500 max-w-3xl">SLA = % de pedidos confirmados enviados dentro do prazo (o app não tem esse número consolidado, então é lançado aqui; mês em branco = sem redutor). Reajuste = novo salário bruto a partir do mês, se houve.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[460px]" data-gestor-meses-config>
            <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-800"><th className="py-2 pr-3 font-semibold">Mês</th><th className="py-2 px-2 font-semibold text-right">SLA de envio (%)</th><th className="py-2 pl-2 font-semibold text-right">Reajuste: novo salário bruto (R$)</th></tr></thead>
            <tbody>
              {mesesEd.map((m) => (
                <tr key={m} className={`border-b border-slate-800/60 ${m < inicio.slice(0, 7) ? "opacity-50" : ""}`}>
                  <td className="py-1.5 pr-3 text-slate-100 whitespace-nowrap">{rotuloMes(m)}</td>
                  <td className="py-1.5 px-2"><input value={sla[m] ?? ""} onChange={(e) => setSla((v) => ({ ...v, [m]: e.target.value }))} inputMode="decimal" data-gestor-sla-mes={m} placeholder="sem redutor" className={campo + " w-full text-right"} /></td>
                  <td className="py-1.5 pl-2"><input value={reaj[m] ?? ""} onChange={(e) => setReaj((v) => ({ ...v, [m]: e.target.value }))} inputMode="decimal" data-gestor-reajuste={m} placeholder="igual" className={campo + " w-full text-right"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <button type="button" disabled={salvando || invalido} onClick={salvar} data-gestor-salvar className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-60">{salvando ? "Salvando…" : "Salvar KPI gestor"}</button>
    </div>
  );
}
