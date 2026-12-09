"use client";
// Envio da planilha "Relatório de ADS" para os KPIs antigo e gestor.
// Os dados ficam na tabela kpi_ads_planilha e só essas duas sub-abas leem (nenhuma outra tela, nem o KPI dos analistas).
// Antes do mês de corte (padrão outubro/2026) vale a planilha; do corte em diante vale o Ads dos canais do app.
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import React, { useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { rotuloMes } from "../../lib/ranking";
import { CAMPO_ADS_CORTE, CORTE_ADS_PADRAO, corteAdsDe, lerArquivoAds, type LeituraAds, type LinhaAdsPlanilha } from "../../lib/kpiAdsPlanilha";
import { brl, campo, cartao } from "./ui";

const nomeCanal = (c: string) => c.replace(/(^|\s)\S/g, (x) => x.toUpperCase());
const roasTxt = (inv: number, ret: number) => (inv > 0 ? (ret / inv).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "x" : "—");

type Celula = { investimento: number; retorno_bruto: number; periodo?: string | null };

function Matriz({ celulas, corte, titulo }: { celulas: Map<string, Celula>; corte: string; titulo: string }) {
  const meses = Array.from(new Set(Array.from(celulas.keys()).map((k) => k.split("|")[1]))).sort();
  const canais = Array.from(new Set(Array.from(celulas.keys()).map((k) => k.split("|")[0]))).sort();
  if (!meses.length) return null;
  return (
    <div className="overflow-x-auto" data-ads-matriz={titulo}>
      <table className="text-xs w-full">
        <thead>
          <tr className="text-slate-400 text-left">
            <th className="py-2 pr-4 font-semibold">Canal</th>
            {meses.map((m) => <th key={m} className="py-2 px-2 font-semibold text-right whitespace-nowrap">{rotuloMes(m)}{m >= corte ? " (app)" : ""}</th>)}
          </tr>
        </thead>
        <tbody>
          {canais.map((c) => (
            <tr key={c} className="border-t border-slate-800">
              <td className="py-1.5 pr-4 text-slate-200 whitespace-nowrap">{nomeCanal(c)}</td>
              {meses.map((m) => {
                const x = celulas.get(c + "|" + m);
                return <td key={m} className={`py-1.5 px-2 text-right whitespace-nowrap ${m >= corte ? "text-slate-600" : "text-slate-300"}`} title={x?.periodo || ""}>
                  {x ? <>{brl(x.investimento)}<span className="block text-[10px] text-slate-500">ROAS {roasTxt(x.investimento, x.retorno_bruto)}</span></> : "—"}
                </td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdsPlanilha({ db, email, gravar, recarregar }: {
  db: Record<string, any[]>; email: string; gravar: (campo: string, valor: string | null) => Promise<string | null>; recarregar: () => void;
}) {
  const corteSalvo = useMemo(() => corteAdsDe(db.config_regras_tiny as any), [db.config_regras_tiny]);
  const [corte, setCorte] = useState(corteSalvo);
  const [leitura, setLeitura] = useState<(LeituraAds & { arquivo: string }) | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // aviso de carregamento no canto da tela (barra, tempo e quanto falta)
  useTarefaDoEstado(ocupado ? (leitura ? "Gravando os Ads nos KPIs…" : "Lendo a planilha de Ads…") : "", "KPI: planilha de Ads");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const gravados: any[] = db.kpi_ads_planilha || [];

  const celulasGravadas = useMemo(() => {
    const m = new Map<string, Celula>();
    gravados.forEach((g) => m.set(String(g.canal) + "|" + g.mes, { investimento: Number(g.investimento) || 0, retorno_bruto: Number(g.retorno_bruto) || 0, periodo: g.periodo }));
    return m;
  }, [gravados]);
  const celulasLidas = useMemo(() => {
    const m = new Map<string, Celula>();
    leitura?.linhas.forEach((l) => m.set(l.canal.toLowerCase() + "|" + l.mes, l));
    return m;
  }, [leitura]);

  const abrir = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0]; e.target.value = "";
    if (!arquivo) return;
    setAviso(null); setLeitura(null); setOcupado(true);
    try {
      const l = await lerArquivoAds(await arquivo.arrayBuffer());
      if (!l.linhas.length) setAviso({ ok: false, texto: "Não achei períodos com valores nas abas de canal desta planilha. Confira se é o \"Relatório de ADS\" (uma aba por canal, com Período, Total Investido e Retorno Bruto)." });
      else setLeitura({ ...l, arquivo: arquivo.name });
    } catch (err: any) { setAviso({ ok: false, texto: "Não consegui ler a planilha: " + (err?.message || err) }); }
    setOcupado(false);
  };

  const enviar = async () => {
    if (!leitura) return;
    setOcupado(true); setAviso(null);
    const agora = new Date().toISOString();
    const linhas = leitura.linhas.map((l: LinhaAdsPlanilha) => ({
      canal: l.canal.trim().toLowerCase(), mes: l.mes, periodo: l.periodo, tipo: l.tipo, investimento: l.investimento, retorno_bruto: l.retorno_bruto,
      faturamento_bruto: l.faturamento_bruto, margem_liquida_rs: l.margem_liquida_rs, unidades: l.unidades, arquivo: leitura.arquivo, enviado_por: email, enviado_em: agora,
    }));
    let erro = "";
    for (let i = 0; i < linhas.length && !erro; i += 200) {
      const { error } = await supabase.from("kpi_ads_planilha").upsert(linhas.slice(i, i + 200), { onConflict: "canal,mes" });
      if (error) erro = error.message;
    }
    if (erro) setAviso({ ok: false, texto: "Não gravei: " + erro });
    else { setAviso({ ok: true, texto: `${linhas.length} linhas gravadas. KPI antigo e KPI gestor já usam esses valores nos meses antes de ${rotuloMes(corte)}.` }); setLeitura(null); recarregar(); }
    setOcupado(false);
  };

  const salvarCorte = async () => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(corte)) { setAviso({ ok: false, texto: "Informe o mês de corte no formato AAAA-MM." }); return; }
    setOcupado(true);
    const erro = await gravar(CAMPO_ADS_CORTE, corte === CORTE_ADS_PADRAO ? null : corte);
    setAviso(erro ? { ok: false, texto: "Não salvei o corte: " + erro } : { ok: true, texto: `Corte salvo: a partir de ${rotuloMes(corte)} os KPIs antigo e gestor usam o Ads dos canais do app.` });
    if (!erro) recarregar();
    setOcupado(false);
  };

  const mesesSemDados = useMemo(() => {
    // meses (de janeiro de 2026 até o mês antes do corte) em que a planilha não tem nenhum canal
    const tem = new Set(gravados.map((g) => g.mes)); const l: string[] = [];
    for (let y = 2026, m = 1; `${y}-${String(m).padStart(2, "0")}` < corte && y < 2030; m === 12 ? (y++, m = 1) : m++) { const k = `${y}-${String(m).padStart(2, "0")}`; if (!tem.has(k)) l.push(k); }
    return l;
  }, [gravados, corte]);

  return (
    <div className={`${cartao} p-5 space-y-4`} data-ads-planilha>
      <div>
        <p className="text-base font-bold text-white">Ads por planilha (só KPI antigo e KPI gestor)</p>
        <p className="text-sm text-slate-400 mt-1 max-w-3xl">
          Suba o &quot;Relatório de ADS&quot; (uma aba por canal). Até agosto de 2026 o período era de dia 20 a dia 20 e entra no mês em que termina (20/Jul a 20/Ago = agosto); de setembro em diante vale o mês fechado.
          Esses valores aparecem só nestas duas sub-abas e não mudam nenhuma outra tela. A partir do mês de corte os KPIs passam a usar o Ads dos canais do app.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-400">Primeiro mês com Ads do app
          <input type="month" value={corte} onChange={(e) => setCorte(e.target.value)} data-ads-corte className={`${campo} block mt-1`} />
        </label>
        <button type="button" disabled={ocupado || corte === corteSalvo} onClick={salvarCorte} data-ads-salvar-corte
          className="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-700 text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer">Salvar corte</button>
        <input ref={entrada} type="file" accept=".xlsx,.xlsm,.xls" onChange={abrir} className="hidden" data-ads-arquivo />
        <button type="button" disabled={ocupado} onClick={() => entrada.current?.click()} data-ads-escolher
          className="ml-auto px-4 py-2 rounded-lg text-sm font-semibold bg-indigo-600 border border-indigo-500 text-white disabled:opacity-40 cursor-pointer">{ocupado && !leitura ? "Lendo…" : "Subir planilha de Ads"}</button>
      </div>

      {aviso && <p role="status" data-ads-aviso className={`text-sm ${aviso.ok ? "text-emerald-300" : "text-red-300"}`}>{aviso.texto}</p>}

      {leitura && (
        <div className="space-y-3 border border-indigo-500/40 rounded-xl p-4" data-ads-previa>
          <p className="text-sm text-white font-semibold">{leitura.arquivo} · abas lidas: {leitura.abasLidas.join(", ")} · {leitura.linhas.length} períodos com valores</p>
          <Matriz celulas={celulasLidas} corte={corte} titulo="previa" />
          {leitura.linhas.some((l) => l.mes >= corte) && <p className="text-xs text-slate-400">Colunas marcadas com (app) ficam guardadas, mas os KPIs usam o Ads do app a partir de {rotuloMes(corte)}.</p>}
          {leitura.ignoradas.length > 0 && (
            <div className="text-xs text-amber-300" data-ads-ignoradas>
              <p className="font-semibold">Ignorado ({leitura.ignoradas.length}):</p>
              {leitura.ignoradas.map((x, i) => <p key={i}>{nomeCanal(x.canal)} · {x.periodo}: {x.motivo}</p>)}
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={ocupado} onClick={enviar} data-ads-gravar className="px-4 py-2 rounded-lg text-sm font-semibold bg-emerald-600 border border-emerald-500 text-white disabled:opacity-40 cursor-pointer">{ocupado ? "Gravando…" : "Gravar nos KPIs"}</button>
            <button type="button" disabled={ocupado} onClick={() => setLeitura(null)} className="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-700 text-slate-300 cursor-pointer">Cancelar</button>
          </div>
        </div>
      )}

      {celulasGravadas.size > 0 ? (
        <div className="space-y-2">
          <p className="text-xs text-slate-400">Gravado: investimento e ROAS por canal e mês (último envio: {gravados.map((g) => String(g.enviado_em || "")).sort().pop()?.slice(0, 10).split("-").reverse().join("/") || "—"}, {gravados[0]?.arquivo || ""})</p>
          <Matriz celulas={celulasGravadas} corte={corte} titulo="gravado" />
        </div>
      ) : <p className="text-sm text-slate-500" data-ads-vazio>Nenhuma planilha de Ads gravada ainda: enquanto isso, os meses antes de {rotuloMes(corte)} ficam sem Ads (ROAS zerado).</p>}

      {celulasGravadas.size > 0 && mesesSemDados.length > 0 && (
        <p className="text-sm text-amber-300" data-ads-sem-dados>Sem Ads na planilha em: {mesesSemDados.map(rotuloMes).join(", ")}. Nesses meses o ROAS fica zerado nos KPIs antigo e gestor até você subir a planilha com esse período (mês fechado, de 01 ao último dia).</p>
      )}
    </div>
  );
}
