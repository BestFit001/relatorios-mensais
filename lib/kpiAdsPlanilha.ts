// Ads por planilha, só para os KPIs "antigo" e "gestor".
// A planilha "Relatório de ADS" (uma aba por canal, uma linha por período) é lida na aba KPIs, gravada numa tabela própria (kpi_ads_planilha)
// e usada no lugar do Ads do app nos meses anteriores ao mês de corte (padrão: outubro de 2026). Nenhuma outra tela lê esses dados.
// Períodos: até agosto de 2026 o Ads era de dia 20 a dia 20 e o período entra no mês em que TERMINA (20/Jul – 20/Ago = agosto);
// de setembro em diante é mês fechado (01 a 30/31 = o próprio mês).
import { chaveCanal } from "./ranking";
import type { DadosMes } from "./kpi";

export const CAMPO_ADS_CORTE = "kpi_ads_planilha_corte";
export const CORTE_ADS_PADRAO = "2026-10";
/** último mês cujo período ainda é de dia 20 a dia 20 */
export const ULTIMO_MES_20A20 = "2026-08";

export interface LinhaAdsPlanilha {
  canal: string; mes: string; periodo: string; tipo: "20a20" | "fechado";
  investimento: number; retorno_bruto: number; faturamento_bruto: number | null; margem_liquida_rs: number | null; unidades: number | null;
}
export interface IgnoradaAds { canal: string; periodo: string; motivo: string }
export interface LeituraAds { linhas: LinhaAdsPlanilha[]; ignoradas: IgnoradaAds[]; canais: string[]; abasLidas: string[] }

const semAcento = (v: any) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const MESES3 = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
interface Dia { y: number; m: number; d: number }

/** "20/Dez/2025 – 20/Jan/2026" (travessão, hífen ou "a"; mês por nome ou número) → dois dias; null se não for um período. */
export function lerPeriodo(txt: any): { ini: Dia; fim: Dia } | null {
  const t = semAcento(txt);
  const achados = Array.from(t.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2}|[a-z]+)\s*\/\s*(\d{4})/g));
  if (achados.length !== 2) return null;
  const dia = (a: RegExpMatchArray): Dia | null => {
    const d = Number(a[1]); let m = /^\d+$/.test(a[2]) ? Number(a[2]) : MESES3.indexOf(a[2].slice(0, 3)) + 1; const y = Number(a[3]);
    return d >= 1 && d <= 31 && m >= 1 && m <= 12 ? { y, m, d } : null;
  };
  const ini = dia(achados[0]), fim = dia(achados[1]);
  return ini && fim ? { ini, fim } : null;
}

const ultimoDia = (y: number, m: number) => new Date(y, m, 0).getDate();
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

/** Em que mês o período entra. Mês fechado = o próprio mês; 20→20 = mês em que termina, só até agosto de 2026. */
export function mesDoPeriodo(p: { ini: Dia; fim: Dia }): { mes: string; tipo: "20a20" | "fechado" } | { mes: null; motivo: string } {
  const { ini, fim } = p;
  if (ini.d === 1 && fim.y === ini.y && fim.m === ini.m && fim.d === ultimoDia(fim.y, fim.m)) return { mes: ym(ini.y, ini.m), tipo: "fechado" };
  const prox = ini.m === 12 ? { y: ini.y + 1, m: 1 } : { y: ini.y, m: ini.m + 1 };
  if (ini.d >= 18 && ini.d <= 21 && fim.d >= 18 && fim.d <= 21 && fim.y === prox.y && fim.m === prox.m) {
    const mes = ym(fim.y, fim.m);
    if (mes > ULTIMO_MES_20A20) return { mes: null, motivo: "de setembro em diante o Ads é por mês fechado (01 a 30/31); período de dia 20 a 20 ignorado" };
    return { mes, tipo: "20a20" };
  }
  return { mes: null, motivo: "período não reconhecido (esperado 20 a 20 até agosto ou mês fechado)" };
}

const num = (v: any): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").trim(); if (!s || /^[-—]$/.test(s) || s.startsWith("#")) return null;
  const n = Number(s.replace(/r\$|\s/gi, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Lê uma aba de canal: título "Canal — RELATÓRIO DE ADS", cabeçalho com Período / Total Investido / Retorno Bruto (ADS), linhas até "TOTAL". */
export function lerAbaAds(nomeAba: string, matriz: any[][]): { canal: string; linhas: LinhaAdsPlanilha[]; ignoradas: IgnoradaAds[] } | null {
  let cab = -1; const col: Record<string, number> = {};
  for (let r = 0; r < Math.min(matriz.length, 15) && cab < 0; r++) {
    const cels = (matriz[r] || []).map(semAcento);
    const iP = cels.findIndex((c) => c === "periodo"), iI = cels.findIndex((c) => c.startsWith("total investido")), iR = cels.findIndex((c) => c.startsWith("retorno bruto"));
    if (iP >= 0 && iI >= 0 && iR >= 0) {
      cab = r; col.periodo = iP; col.inv = iI; col.ret = iR;
      col.fat = cels.findIndex((c) => c.startsWith("faturamento bruto")); col.mar = cels.findIndex((c) => c === "margem liquida r$"); col.uni = cels.findIndex((c) => c.startsWith("unidades"));
    }
  }
  if (cab < 0) return null;
  let canal = "";
  for (let r = 0; r < cab && !canal; r++) for (const c of matriz[r] || []) { const t = String(c ?? ""); if (/relat[oó]rio de ads/i.test(t)) { canal = t.split(/[—–]|\s-\s/)[0].replace(/\s+/g, " ").trim(); break; } }
  if (!canal) canal = nomeAba.trim();
  const linhas: LinhaAdsPlanilha[] = []; const ignoradas: IgnoradaAds[] = [];
  for (let r = cab + 1; r < matriz.length; r++) {
    const lin = matriz[r] || []; const txt = String(lin[col.periodo] ?? "").trim();
    if (/^total/i.test(semAcento(txt))) break;
    if (!txt) continue;
    const per = lerPeriodo(txt); if (!per) continue;
    const inv = num(lin[col.inv]), ret = num(lin[col.ret]);
    if (inv === null && ret === null) continue;   // período futuro, ainda sem números
    const mes = mesDoPeriodo(per);
    if ("motivo" in mes) { ignoradas.push({ canal, periodo: txt, motivo: mes.motivo }); continue; }
    linhas.push({
      canal, mes: mes.mes, periodo: txt, tipo: mes.tipo, investimento: inv ?? 0, retorno_bruto: ret ?? 0,
      faturamento_bruto: col.fat >= 0 ? num(lin[col.fat]) : null, margem_liquida_rs: col.mar >= 0 ? num(lin[col.mar]) : null, unidades: col.uni >= 0 ? (num(lin[col.uni]) === null ? null : Math.round(num(lin[col.uni])!)) : null,
    });
  }
  return { canal, linhas, ignoradas };
}

/** Lê a planilha toda: cada aba com cara de relatório de canal vira linhas; as demais (Dashboard, bases) são ignoradas. Mesmo canal e mês repetidos: vale a última linha. */
export function lerRelatorioAds(abas: { nome: string; matriz: any[][] }[]): LeituraAds {
  const mapa = new Map<string, LinhaAdsPlanilha>(); const ignoradas: IgnoradaAds[] = []; const canais: string[] = []; const abasLidas: string[] = [];
  abas.forEach((a) => {
    const r = lerAbaAds(a.nome, a.matriz); if (!r) return;
    abasLidas.push(a.nome); canais.push(r.canal); ignoradas.push(...r.ignoradas);
    r.linhas.forEach((l) => mapa.set(chaveCanal(l.canal) + "|" + l.mes, l));
  });
  const linhas = Array.from(mapa.values()).sort((a, b) => a.mes.localeCompare(b.mes) || a.canal.localeCompare(b.canal));
  return { linhas, ignoradas, canais, abasLidas };
}

export interface AdsGravado { canal: string; mes: string; investimento: any; retorno_bruto: any }

/** Troca o Ads de cada canal pelo da planilha nos meses anteriores ao corte (corte = primeiro mês que usa o Ads do app). Canal sem linha na planilha fica sem Ads naquele mês. */
export function aplicarAdsPlanilha(d: DadosMes, gravados: AdsGravado[], corte: string): DadosMes {
  if (d.mes >= corte) return d;
  const doMes = gravados.filter((g) => g.mes === d.mes);
  return {
    ...d,
    canais: d.canais.map((c) => {
      const rs = doMes.filter((g) => chaveCanal(g.canal) === c.chave);
      return { ...c, adsInvest: rs.reduce((s, g) => s + (Number(g.investimento) || 0), 0), adsRetorno: rs.reduce((s, g) => s + (Number(g.retorno_bruto) || 0), 0) };
    }),
  };
}

/** Texto de onde vem o Ads do mês, para mostrar nas telas. */
export function fonteAdsDoMes(mes: string, gravados: { mes: string; periodo?: string | null }[], corte: string): string {
  if (mes >= corte) return "Ads do app (aba Ads dos canais)";
  const ps = Array.from(new Set(gravados.filter((g) => g.mes === mes).map((g) => String(g.periodo || "").trim()).filter(Boolean)));
  return ps.length ? `Ads da planilha importada · ${ps.join(" · ")}` : "Ads da planilha importada: sem dados deste mês ainda";
}

/** Corte salvo em config_regras_tiny (AAAA-MM); vale o padrão quando não há nada salvo ou o valor é inválido. */
export function corteAdsDe(config: { campo: string; coluna: any }[] | undefined): string {
  const v = String((config || []).find((r) => r.campo === CAMPO_ADS_CORTE)?.coluna ?? "").trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : CORTE_ADS_PADRAO;
}

/** Abas que não são relatório de canal (painel, bases de custo, apoio) e que a leitura pula: assim a planilha de 180 mil linhas de base não entra na memória. */
export const abaPodeSerRelatorio = (nome: string) => !/^(dashboard|base|_|planilha\d*$)/i.test(nome.trim());

/** Lê o arquivo .xlsx no navegador, só nas abas de canal. */
export async function lerArquivoAds(buffer: ArrayBuffer): Promise<LeituraAds> {
  const XLSX = await import("xlsx");
  const nomes = XLSX.read(buffer, { type: "array", bookSheets: true }).SheetNames.filter(abaPodeSerRelatorio);
  const wb = XLSX.read(buffer, { type: "array", sheets: nomes });
  return lerRelatorioAds(nomes.map((nome) => ({ nome, matriz: XLSX.utils.sheet_to_json<any[]>(wb.Sheets[nome], { header: 1, raw: true, defval: "" }) })));
}
