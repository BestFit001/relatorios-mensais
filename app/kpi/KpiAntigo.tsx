"use client";
// Sub-aba "KPI antigo": variável de janeiro a agosto de 2026 do Felipe quando era analista (planilha "KPI E-C").
// Os números são calculados a cada atualização com os dados do app, então meses antigos preenchidos depois entram sozinhos.
import React, { useEffect, useMemo, useState } from "react";
import { chaveCanal, rotuloMes } from "../../lib/ranking";
import { foraDoKpi, somarMeses, type DadosMes, type KpiConfig, type SkuExcluido, type VariavelDoMes } from "../../lib/kpi";
import { dadosDoMes } from "../../lib/kpiCalculo";
import { aplicarAdsPlanilha, corteAdsDe } from "../../lib/kpiAdsPlanilha";
import AdsPlanilha from "./AdsPlanilha";
import {
  CAMPO_KPI_ANTIGO, MARGEM_PLANILHA_ANTIGA, aplicarMargensAntigo, baseAntigo, calcularKpiAntigo, lerConfigAntigo, mesesAntigo, variavelAnoAntigo, type KpiAntigoCfg,
} from "../../lib/kpiAntigo";
import { ACUM, PainelAcumulado, PainelAnalista, brl, campo, cartao } from "./ui";

const num = (s: string) => parseFloat(String(s).replace(/\./g, "").replace(",", "."));
const txt = (n?: number) => (typeof n === "number" ? String(n).replace(".", ",") : "");

export default function KpiAntigo({ db, config, skus, margens, email, gravar, recarregar }: {
  db: Record<string, any[]>; config: KpiConfig; skus: SkuExcluido[]; margens: Record<string, number>; email: string;
  gravar: (campo: string, valor: string | null) => Promise<string | null>; recarregar: () => void;
}) {
  const [tela, setTela] = useState<"painel" | "config">("painel");
  const cfg = useMemo(() => lerConfigAntigo((db.config_regras_tiny || []).find((r: any) => r.campo === CAMPO_KPI_ANTIGO)?.coluna), [db.config_regras_tiny]);
  const meses = useMemo(() => mesesAntigo(cfg), [cfg]);
  const [visao, setVisao] = useState("");
  useEffect(() => { if (!visao || (visao !== ACUM && !meses.includes(visao))) setVisao(meses[0] || ACUM); }, [meses, visao]);

  const corteAds = useMemo(() => corteAdsDe(db.config_regras_tiny as any), [db.config_regras_tiny]);
  const [dados, setDados] = useState<DadosMes[] | null>(null);
  useEffect(() => {
    if (!db.vendas_canais) return;
    // antes do corte o Ads vem da planilha importada; do corte em diante, do app
    const t = setTimeout(() => { try { setDados(meses.map((m) => aplicarAdsPlanilha(dadosDoMes(db, m, config, skus, margens), db.kpi_ads_planilha || [], corteAds))); } catch (e) { console.error(e); } }, 30);
    return () => clearTimeout(t);
  }, [db, meses, config, skus, margens, corteAds]);

  const res = useMemo(() => (dados ? calcularKpiAntigo(dados, cfg, config) : null), [dados, cfg, config]);
  const mesSel = res?.meses.find((m) => m.mes === visao);
  const dadosSel = dados?.find((d) => d.mes === visao);
  const rotulo = visao === ACUM ? `Acumulado ${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}` : visao ? rotuloMes(visao) : "";

  return (
    <div className="space-y-6" data-kpi-antigo>
      <div className={`${cartao} p-5 flex flex-wrap items-center gap-4`}>
        <div className="max-w-2xl">
          <p className="text-lg font-bold text-white">KPI antigo · {rotuloMes(cfg.inicio)} a {rotuloMes(cfg.fim)}</p>
          <p className="text-sm text-slate-400 mt-1">Seu variável de quando era analista, no mesmo estilo do KPI dos analistas: canais {cfg.canais.map((c) => c.replace(/(^|\s)\S/g, (x) => x.toUpperCase())).join(", ")}; variável de até {cfg.salarios} salário(s) no ano ({brl(variavelAnoAntigo(cfg))}), repartido em 12 meses ({brl(baseAntigo(cfg, meses[0] || cfg.inicio))} por mês), com a meta de margem de cada canal em cada mês.</p>
        </div>
        <div className="ml-auto flex gap-2" role="tablist" aria-label="KPI antigo">
          {([["painel", "Painel"], ["config", "Configuração"]] as const).map(([id, nome]) => (
            <button key={id} type="button" role="tab" aria-selected={tela === id} data-antigo-tela={id} onClick={() => setTela(id)}
              className={`px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer border ${tela === id ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-900 border-slate-700 text-slate-300 hover:text-white"}`}>{nome}</button>
          ))}
        </div>
      </div>

      {tela === "config" && <AdsPlanilha db={db} email={email} gravar={gravar} recarregar={recarregar} />}
      {tela === "config" && <ConfigAntigo db={db} config={config} cfg={cfg} meses={meses} gravar={gravar} recarregar={recarregar} />}

      {tela === "painel" && (
        <>
          <div className={`${cartao} p-4 flex flex-wrap items-center gap-3`} data-antigo-meses>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Período">
              {meses.map((m) => (
                <button key={m} type="button" role="tab" aria-selected={visao === m} data-antigo-mes={m} onClick={() => setVisao(m)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer border ${visao === m ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>{rotuloMes(m).split("/")[0].replace(/^./, (c) => c.toUpperCase())}</button>
              ))}
              <button type="button" role="tab" aria-selected={visao === ACUM} data-antigo-mes={ACUM} onClick={() => setVisao(ACUM)}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer border ${visao === ACUM ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>Acumulado</button>
            </div>
            <span className="text-xs text-slate-500 ml-auto" data-ads-fonte>{visao && visao !== ACUM ? (visao >= corteAds ? "Ads: app (aba Ads dos canais)" : "Ads: planilha importada") : `Ads: planilha até ${rotuloMes(corteAds)}, depois o app`} · atualiza junto com a aba dos analistas.</span>
          </div>

          {!res || !dados ? <p className="text-sm text-slate-400 p-10 text-center">Calculando o KPI antigo…</p> : visao === ACUM ? (
            <PainelAcumulado email={email} rotulo={rotulo} abrirMes={(m) => setVisao(m)}
              ac={{ linhas: res.meses.map((m) => ({ mes: m.mes, v: { valido: true, base: m.base, bruto: null, fracaoDoMes: 1 } as VariavelDoMes, r: m.r })), total: res.total, maximo: res.maximo }} />
          ) : mesSel && dadosSel ? (
            <PainelAnalista email={email} r={mesSel.r} periodo={somarMeses([aplicarMargensAntigo(dadosSel, cfg)])} notaBase={`variável do mês: salário ${brl(cfg.salario)} × ${cfg.salarios} ÷ 12`} chaves={cfg.canais} config={config} rotulo={rotulo} temSkus={skus.length > 0} margens={margens} visao="" />
          ) : null}
        </>
      )}
    </div>
  );
}

function ConfigAntigo({ db, config, cfg, meses, gravar, recarregar }: { db: Record<string, any[]>; config: KpiConfig; cfg: KpiAntigoCfg; meses: string[]; gravar: (c: string, v: string | null) => Promise<string | null>; recarregar: () => void }) {
  const lista = useMemo(() => {
    const vistos = new Set<string>(); const l: { chave: string; nome: string }[] = [];
    (db.config_regras_canais || []).forEach((c: any) => { const n = String(c.canal || "").trim(); const k = chaveCanal(n); if (n && !vistos.has(k) && !foraDoKpi(k, config)) { vistos.add(k); l.push({ chave: k, nome: n }); } });
    cfg.canais.forEach((k) => { if (!vistos.has(k)) { vistos.add(k); l.push({ chave: k, nome: k }); } });
    return l;
  }, [db.config_regras_canais, config, cfg.canais]);
  const [inicio, setInicio] = useState(cfg.inicio); const [fim, setFim] = useState(cfg.fim);
  const [canais, setCanais] = useState<string[]>(cfg.canais);
  const [salario, setSalario] = useState(txt(cfg.salario)); const [salarios, setSalarios] = useState(txt(cfg.salarios));
  const [basePor, setBasePor] = useState<Record<string, string>>({});
  const [marg, setMarg] = useState<Record<string, string>>({});   // "mes|canal" -> texto
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null); const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    setInicio(cfg.inicio); setFim(cfg.fim); setCanais(cfg.canais); setSalario(txt(cfg.salario)); setSalarios(txt(cfg.salarios));
    const b: Record<string, string> = {}; Object.entries(cfg.basePorMes).forEach(([m, v]) => { b[m] = txt(v); }); setBasePor(b);
    const m: Record<string, string> = {}; Object.entries(cfg.margemCanal).forEach(([mes, o]) => Object.entries(o).forEach(([k, v]) => { m[mes + "|" + k] = txt(v); })); setMarg(m);
  }, [cfg]);

  const mesesEd = useMemo(() => { try { return inicio && fim && fim >= inicio ? mesesAntigoLista(inicio, fim) : meses; } catch { return meses; } }, [inicio, fim, meses]);
  const nome = (k: string) => lista.find((c) => c.chave === k)?.nome || k;
  const invalido = !(num(salario) >= 0) || !(num(salarios) >= 0) || fim < inicio || canais.length === 0
    || Object.values(basePor).some((t) => t.trim() && !(num(t) >= 0))
    || Object.values(marg).some((t) => { if (!t.trim()) return false; const n = num(t); return !(n >= 0 && n <= 100); });

  const preencher = () => { const m: Record<string, string> = { ...marg }; Object.entries(MARGEM_PLANILHA_ANTIGA).forEach(([mes, o]) => canais.forEach((k) => { if (o[k] !== undefined) m[mes + "|" + k] = txt(o[k]); })); setMarg(m); setAviso({ ok: true, texto: "Valores da planilha antiga preenchidos. Confira e salve." }); };
  const salvar = async () => {
    const basePorMes: Record<string, number> = {}; Object.entries(basePor).forEach(([m, t]) => { if (t.trim()) basePorMes[m] = num(t); });
    const margemCanal: Record<string, Record<string, number>> = {};
    Object.entries(marg).forEach(([ch, t]) => { if (!t.trim()) return; const [mes, k] = ch.split("|"); if (canais.includes(k)) (margemCanal[mes] ||= {})[k] = num(t); });
    const nova: KpiAntigoCfg = { inicio, fim, canais, salario: num(salario), salarios: num(salarios), basePorMes, margemCanal };
    setSalvando(true); setAviso(null);
    const e = await gravar(CAMPO_KPI_ANTIGO, JSON.stringify(nova));
    setAviso(e ? { ok: false, texto: "Não consegui salvar: " + e } : { ok: true, texto: "KPI antigo salvo e recalculado." });
    setSalvando(false); if (!e) recarregar();
  };

  return (
    <div className={`${cartao} p-5 space-y-6`} data-antigo-config>
      {aviso && <p role="status" data-antigo-aviso className={`text-sm ${aviso.ok ? "text-emerald-300" : "text-rose-300"}`}>{aviso.texto}</p>}
      <div className="flex flex-wrap gap-4 items-end">
        <label className="text-xs font-semibold text-slate-400 block">Primeiro mês<input type="month" value={inicio} onChange={(e) => setInicio(e.target.value)} data-antigo-inicio className={campo + " block mt-1"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Último mês<input type="month" value={fim} onChange={(e) => setFim(e.target.value)} data-antigo-fim className={campo + " block mt-1"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Salário bruto mensal (R$)<input value={salario} onChange={(e) => setSalario(e.target.value)} inputMode="decimal" data-antigo-salario className={campo + " block mt-1 w-40 text-right"} /></label>
        <label className="text-xs font-semibold text-slate-400 block">Variável máximo (nº de salários)<input value={salarios} onChange={(e) => setSalarios(e.target.value)} inputMode="decimal" data-antigo-salarios className={campo + " block mt-1 w-32 text-right"} /></label>
        <p className="text-xs text-slate-500 max-w-sm pb-2" data-antigo-resumo-base>Variável do ano: <b className="text-slate-300">{brl(variavelAnoAntigo({ salario: num(salario) || 0, salarios: num(salarios) || 0 }))}</b>, ou {brl(baseAntigo({ ...cfg, salario: num(salario) || 0, salarios: num(salarios) || 0, basePorMes: {} }, meses[0] || cfg.inicio))} por mês (÷ 12). Na planilha antiga: 3.500 × 2 = 7.000. O KPI novo é de 1 salário. Se algum mês tiver outro valor, preencha na última coluna.</p>
      </div>

      <div>
        <p className="text-xs font-semibold text-slate-400 mb-2">Canais do KPI (só e-commerce)</p>
        <div className="flex flex-wrap gap-2">
          {lista.map((c) => { const on = canais.includes(c.chave); return (
            <button key={c.chave} type="button" aria-pressed={on} data-antigo-canal={c.chave} onClick={() => setCanais(on ? canais.filter((x) => x !== c.chave) : [...canais, c.chave])}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${on ? "bg-indigo-600 border-indigo-500 text-white" : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"}`}>{c.nome}</button>
          ); })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-white">Meta de margem líquida por canal e mês (%)</p>
          <button type="button" onClick={preencher} data-antigo-preencher className="px-3 py-1 rounded-lg border border-slate-700 bg-slate-950 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer">Preencher com os valores da planilha antiga</button>
        </div>
        <p className="text-xs text-slate-500 max-w-3xl">Em branco = vale a meta do mês definida em “Margem de cada mês” na aba dos analistas (herdada do último mês definido ou o padrão). Os valores cinza são os da planilha antiga, para referência. Atenção: na planilha, vários canais de janeiro a abril têm meta exatamente igual ao atingido; confirme se eram mesmo as metas.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[520px]" data-antigo-margens>
            <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-800"><th className="py-2 pr-3 font-semibold">Mês</th>{canais.map((k) => <th key={k} className="py-2 px-2 font-semibold text-right">{nome(k)}</th>)}<th className="py-2 pl-2 font-semibold text-right">Variável do mês (R$)</th></tr></thead>
            <tbody>
              {mesesEd.map((m) => (
                <tr key={m} className="border-b border-slate-800/60">
                  <td className="py-2 pr-3 text-slate-100 whitespace-nowrap">{rotuloMes(m)}</td>
                  {canais.map((k) => (
                    <td key={k} className="py-1.5 px-2"><input value={marg[m + "|" + k] ?? ""} onChange={(e) => setMarg((v) => ({ ...v, [m + "|" + k]: e.target.value }))} inputMode="decimal" data-antigo-margem={m + "|" + k} placeholder={MARGEM_PLANILHA_ANTIGA[m]?.[k] !== undefined ? txt(MARGEM_PLANILHA_ANTIGA[m][k]) : "do mês"} className={campo + " w-full text-right"} /></td>
                  ))}
                  <td className="py-1.5 pl-2"><input value={basePor[m] ?? ""} onChange={(e) => setBasePor((v) => ({ ...v, [m]: e.target.value }))} inputMode="decimal" data-antigo-base-mes={m} placeholder={txt(baseAntigo({ ...cfg, salario: num(salario) || 0, salarios: num(salarios) || 0, basePorMes: {} }, m))} className={campo + " w-full text-right"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <button type="button" disabled={salvando || invalido} onClick={salvar} data-antigo-salvar className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-60">{salvando ? "Salvando…" : "Salvar KPI antigo"}</button>
    </div>
  );
}

function mesesAntigoLista(inicio: string, fim: string): string[] {
  const out: string[] = []; let [a, m] = inicio.split("-").map(Number); const [fa, fm] = fim.split("-").map(Number);
  while (a < fa || (a === fa && m <= fm)) { out.push(`${a}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; a++; } if (out.length > 60) break; }
  return out;
}
