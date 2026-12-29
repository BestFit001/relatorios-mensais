// Quadro de Informações gerenciais: por produto (SKU), o estoque do Tiny (API), as saídas (unidades), o GMV, a venda de afiliados e a projeção de
// esgotamento. Só lógica (sem rede nem tela), para poder testar. Quem carrega os dados é lib/quadroServidor.ts.
//  - estoque: best_produtos (lido do Tiny pela API de hora em hora); variações somam; produto pai e inativo ficam de fora
//  - saídas e GMV: as MESMAS vendas do Ranking/Dashboard (calcularResumoCanais), só e-commerce (lojas físicas ficam de fora)
//  - média por dia = metade da média dos últimos 7 dias + metade da média dos últimos 30 (acompanha a tendência sem pular a cada dia)
import { calcularResumoCanais, type BancoDash } from "./resumoCanais";
import { addDias, agoraSP } from "./tarefas";
import { chaveDaMarca } from "./vendasLinhas";

export const MAX_DESTINATARIOS = 20;
export const OPCOES_DIAS_PARADO = [30, 60, 90] as const;

export interface ConfigQuadro {
  /** e-mails que o robô avisa; vazio = ninguém */
  destinatarios: string[];
  avisosAtivos: boolean;
  /** "estoque acabando": cobertura de até X dias */
  diasAcabando: number;
  /** "parado": sem nenhuma saída nos últimos 30, 60 ou 90 dias */
  diasParado: 30 | 60 | 90;
  /** só conta como parado quem tem pelo menos X unidades em estoque */
  estoqueMinParado: number;
  /** só conta como "vendendo" quem saiu pelo menos X unidades nos últimos 30 dias */
  minSaidas: number;
}
export const CONFIG_QUADRO_PADRAO: ConfigQuadro = { destinatarios: [], avisosAtivos: true, diasAcabando: 15, diasParado: 30, estoqueMinParado: 5, minSaidas: 3 };

const inteiro = (v: any, min: number, max: number, padrao: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao; };
/** Confere a configuração guardada (qualquer lixo vira o padrão; números ficam dentro de limites razoáveis). */
export function limparConfigQuadro(bruto: any): ConfigQuadro {
  const b = bruto && typeof bruto === "object" ? bruto : {};
  const emails = Array.from(new Set((Array.isArray(b.destinatarios) ? b.destinatarios : []).map((e: any) => String(e ?? "").trim().toLowerCase()).filter((e: string) => /^[^\s@]{1,100}@[^\s@]{1,100}$/.test(e)))).slice(0, MAX_DESTINATARIOS) as string[];
  const dp = inteiro(b.diasParado, 30, 90, 30);
  return {
    destinatarios: emails,
    avisosAtivos: b.avisosAtivos !== false,
    diasAcabando: inteiro(b.diasAcabando, 3, 90, CONFIG_QUADRO_PADRAO.diasAcabando),
    diasParado: (dp >= 75 ? 90 : dp >= 45 ? 60 : 30) as 30 | 60 | 90,
    estoqueMinParado: inteiro(b.estoqueMinParado, 1, 10000, CONFIG_QUADRO_PADRAO.estoqueMinParado),
    minSaidas: inteiro(b.minSaidas, 1, 1000, CONFIG_QUADRO_PADRAO.minSaidas),
  };
}

export type AlertaQuadro = "zerado" | "acabando" | "parado" | "em_alta";
export const ROTULO_ALERTA: Record<AlertaQuadro, string> = {
  zerado: "Vendendo e sem estoque", acabando: "Vendendo e estoque acabando", parado: "Parado, sem render", em_alta: "Vendendo mais que o normal",
};

export interface LinhaEstoque { sku: any; nome?: any; estoque_saldo: any; estoque_em: any; situacao?: any; tipo_variacao?: any }
export interface VendaAfiliadoSku { sku: any; unidades: number; receita: number }

export interface ItemQuadro {
  sku: string; produto: string; marca: string;
  estoque: number;
  saidas7: number; saidas30: number; saidas60: number; saidas90: number;
  gmv7: number; gmv30: number;
  /** unidades por dia (metade da média de 7 dias, metade da de 30) */
  mediaDia: number;
  /** dias de estoque no ritmo atual; null = sem venda (não dá para projetar) */
  coberturaDias: number | null;
  /** dia previsto para acabar (AAAA-MM-DD); null = sem projeção ou além de 1 ano */
  esgotaEm: string | null;
  /** vendas de afiliados no mês (planilha do canal); null = nenhuma */
  afiliado: { unidades: number; receita: number } | null;
  canais: string[];
  alertas: AlertaQuadro[];
}
export interface ResumoQuadro {
  produtos: number; unidadesEmEstoque: number; saidas30: number; gmv30: number;
  zerados: number; acabando: number; parados: number; emAlta: number; comAfiliado: number;
}
export interface Quadro {
  /** dia (AAAA-MM-DD, horário de Brasília) a que os dados se referem */
  dia: string;
  geradoEm: string;
  /** leitura mais recente do estoque pela API (ISO) e se está dentro do normal (14 h) */
  estoqueLidoEm: string | null;
  estoqueRecente: boolean;
  config: ConfigQuadro;
  itens: ItemQuadro[];
  resumo: ResumoQuadro;
}

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
export const normSku = (v: any): string => {
  if (v === null || v === undefined) return "";
  let s = String(v).trim().replace(/^['"]/, "").replace(/['"]$/, "").trim();
  if (s.endsWith(".0")) s = s.substring(0, s.length - 2);
  return s.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
};
const LIMITE_LEITURA_H = 14;


/** Marca e nome de cada SKU pelo cadastro de custos (tabela_custos_skus); marcas escritas de formas diferentes viram uma só. Usado no Quadro e no robô. */
export function criarCadastroMarcas(db: { tabela_custos_skus?: any[] }): { cadastro: Map<string, { marca: string; produto: string }>; marcaDe: (skuNormalizado: string) => string } {
  const cadastro = new Map<string, { marca: string; produto: string }>();
  for (const c of (db.tabela_custos_skus || [])) { const k = normSku(c.sku); if (k && !cadastro.has(k)) cadastro.set(k, { marca: String(c.marca || "").trim(), produto: String(c.produto || "").trim() }); }
  const nomeMarca = new Map<string, string>();
  const marcaDe = (k: string) => {
    const m = cadastro.get(k)?.marca; if (!m) return "Sem marca";
    const ch = chaveDaMarca(m); if (!nomeMarca.has(ch)) nomeMarca.set(ch, m); return nomeMarca.get(ch)!;
  };
  return { cadastro, marcaDe };
}

interface Venda { produto: string; canais: Set<string>; qtd: number; gmv: number }
/** Vendas por SKU numa janela de dias terminando em `hoje` (inclusive). */
function vendasDaJanela(db: BancoDash, hoje: string, dias: number, agora: Date): Map<string, Venda> {
  const periodo = { inicio: addDias(hoje, -(dias - 1)), fim: hoje };
  const resumo = calcularResumoCanais(db, hoje.slice(0, 7), agora, periodo, { produtosLimite: 100000 });
  const m = new Map<string, Venda>();
  for (const canal of resumo) {
    if (canal.isFisico) continue;
    for (const t of canal.topProdutos) {
      const k = normSku(t.sku); if (!k) continue;
      const x = m.get(k) || { produto: String(t.produto || ""), canais: new Set<string>(), qtd: 0, gmv: 0 };
      x.qtd += Number(t.qtd) || 0; x.gmv += Number(t.faturamento) || 0; x.canais.add(canal.canal);
      if (!x.produto && t.produto) x.produto = String(t.produto);
      m.set(k, x);
    }
  }
  return m;
}

/**
 * Monta o Quadro. `db` = as tabelas do resumo (vendas_canais, faturados, tabela_custos_skus...); `estoque` = linhas de best_produtos;
 * `afiliados` = vendas de afiliados por SKU no mês corrente (já somadas de todos os canais de afiliados).
 */
export function calcularQuadro(db: BancoDash, estoque: LinhaEstoque[], afiliados: VendaAfiliadoSku[], configBruta: any, agora: Date = new Date()): Quadro {
  const config = limparConfigQuadro(configBruta);
  const hoje = agoraSP(agora).data;

  const j7 = vendasDaJanela(db, hoje, 7, agora), j30 = vendasDaJanela(db, hoje, 30, agora);
  const j60 = vendasDaJanela(db, hoje, 60, agora), j90 = vendasDaJanela(db, hoje, 90, agora);

  // estoque por SKU (variações somam; pai e inativo ficam de fora; sem leitura da API também)
  const est = new Map<string, { saldo: number; nome: string }>();
  let lidoEm: string | null = null;
  for (const l of estoque) {
    if (String(l.situacao ?? "A") !== "A" || l.tipo_variacao === "P" || !l.estoque_em) continue;
    const k = normSku(l.sku); if (!k) continue;
    const x = est.get(k) || { saldo: 0, nome: "" };
    x.saldo += Number(l.estoque_saldo) || 0;
    if (!x.nome && l.nome) x.nome = String(l.nome);
    est.set(k, x);
    const em = String(l.estoque_em); if (!lidoEm || em > lidoEm) lidoEm = em;
  }
  const horas = lidoEm ? (agora.getTime() - new Date(lidoEm).getTime()) / 3600e3 : null;

  // marca e nome pelo cadastro de custos
  const { cadastro, marcaDe } = criarCadastroMarcas(db);

  const afil = new Map<string, { unidades: number; receita: number }>();
  for (const a of afiliados) { const k = normSku(a.sku); if (!k) continue; const x = afil.get(k) || { unidades: 0, receita: 0 }; x.unidades += Number(a.unidades) || 0; x.receita += Number(a.receita) || 0; afil.set(k, x); }

  const chaves = new Set<string>([...est.keys(), ...j90.keys()]);
  const diasParadoJanela = config.diasParado;
  const itens: ItemQuadro[] = [];
  for (const k of chaves) {
    const e = est.get(k);
    const v7 = j7.get(k), v30 = j30.get(k), v60 = j60.get(k), v90 = j90.get(k);
    const saidas7 = v7?.qtd ?? 0, saidas30 = v30?.qtd ?? 0, saidas60 = v60?.qtd ?? 0, saidas90 = v90?.qtd ?? 0;
    const estoqueAtual = e ? e.saldo : 0;
    if (!(saidas90 > 0) && !(estoqueAtual > 0)) continue;   // nem vendeu nem tem estoque: não é assunto do Quadro
    const mediaDia = saidas30 > 0 ? (saidas7 / 7 + saidas30 / 30) / 2 : 0;
    const cobertura = mediaDia > 0 ? Math.max(0, estoqueAtual) / mediaDia : null;
    const esgotaEm = cobertura !== null && cobertura <= 365 ? addDias(hoje, Math.ceil(cobertura)) : null;
    const saidasJanelaParado = diasParadoJanela === 30 ? saidas30 : diasParadoJanela === 60 ? saidas60 : saidas90;

    const alertas: AlertaQuadro[] = [];
    if (estoqueAtual <= 0 && saidas30 >= config.minSaidas) alertas.push("zerado");
    else if (estoqueAtual > 0 && saidas30 >= config.minSaidas && cobertura !== null && cobertura <= config.diasAcabando) alertas.push("acabando");
    if (estoqueAtual >= config.estoqueMinParado && saidasJanelaParado === 0) alertas.push("parado");
    const anterior = saidas30 - saidas7;   // 23 dias antes da última semana
    if (estoqueAtual > 0 && saidas7 >= 5 && saidas7 / 7 >= 1.5 * (anterior / 23)) alertas.push("em_alta");

    const f = afil.get(k);
    const canais = new Set<string>([...(v30?.canais ?? []), ...(v90?.canais ?? [])]);
    const cad = cadastro.get(k);
    itens.push({
      sku: k, produto: (v90?.produto || cad?.produto || e?.nome || k).slice(0, 120), marca: marcaDe(k),
      estoque: r2(estoqueAtual), saidas7, saidas30, saidas60, saidas90, gmv7: r2(v7?.gmv ?? 0), gmv30: r2(v30?.gmv ?? 0),
      mediaDia: r2(mediaDia), coberturaDias: cobertura === null ? null : Math.round(cobertura * 10) / 10, esgotaEm,
      afiliado: f && (f.unidades > 0 || f.receita > 0) ? { unidades: f.unidades, receita: r2(f.receita) } : null,
      canais: Array.from(canais).sort(), alertas,
    });
  }
  itens.sort((a, b) => b.gmv30 - a.gmv30 || b.estoque - a.estoque);

  const conta = (al: AlertaQuadro) => itens.filter((i) => i.alertas.includes(al)).length;
  const resumo: ResumoQuadro = {
    produtos: itens.length, unidadesEmEstoque: itens.reduce((s, i) => s + Math.max(0, i.estoque), 0),
    saidas30: itens.reduce((s, i) => s + i.saidas30, 0), gmv30: r2(itens.reduce((s, i) => s + i.gmv30, 0)),
    zerados: conta("zerado"), acabando: conta("acabando"), parados: conta("parado"), emAlta: conta("em_alta"), comAfiliado: itens.filter((i) => i.afiliado).length,
  };
  return { dia: hoje, geradoEm: agora.toISOString(), estoqueLidoEm: lidoEm, estoqueRecente: horas !== null && horas <= LIMITE_LEITURA_H, config, itens, resumo };
}

// ---------------------------------------------------------------- aviso do robô
export interface AvisoQuadro { acabando: number; zerados: number; parados: number; fala: string; humor: "feliz" | "pensativo"; assinatura: string }

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;
/** O que o robô diz hoje, a quem foi escolhido. null = nada a avisar (ou avisos desligados / pessoa fora da lista). */
export function avisoDoQuadro(q: Quadro, email: string): AvisoQuadro | null {
  const c = q.config, eu = String(email || "").trim().toLowerCase();
  if (!c.avisosAtivos || !eu || !c.destinatarios.includes(eu)) return null;
  const acabando = q.resumo.acabando, zerados = q.resumo.zerados, parados = q.resumo.parados;
  const faltando = acabando + zerados;
  if (!faltando && !parados) return null;
  const partes: string[] = [];
  if (faltando) partes.push(`${plural(faltando, "produto vendendo e com estoque acabando", "produtos vendendo e com estoque acabando")}`);
  if (parados) partes.push(`${plural(parados, "produto parado, que não está rendendo", "produtos parados, que não estão rendendo")}`);
  return {
    acabando, zerados, parados, humor: faltando ? "pensativo" : "feliz",
    fala: `Dei uma olhada no Quadro de hoje: ${partes.join(" e ")}. Quer ver os detalhes?`,
    assinatura: `${q.dia}:${faltando}:${parados}`,
  };
}
