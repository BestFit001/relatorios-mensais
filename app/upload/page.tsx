"use client";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import { useState, ChangeEvent, useEffect, useRef } from "react";
import { extrairIdPedidoDaObservacao } from "../../lib/idPedidoFaturados";
import * as XLSX from "xlsx";
import { supabase } from "../../lib/supabase";
import Navbar from "../components/Navbar";
import FaturadosPelaApi from "../components/FaturadosPelaApi";
import { useRouter } from "next/navigation";
import { lerArquivoComoMatriz, lerArquivoComoLinhas } from "../../lib/lerArquivo";
import { mesNoNomeDoArquivo } from "../../lib/mesNoNomeDoArquivo";
import { caminhoDoArquivo, selecionarPlanilhas, textoIgnorados } from "../../lib/arquivosDaPasta";
import { expandirZips } from "../../lib/lerZip";
import { removerSufixoFba } from "../../lib/fulfillment";
import { planejarPedido } from "../../lib/corrigirSkusVendas";
import { CABECALHO_PLANILHA, linhasParaPlanilha, interpretarPlanilha } from "../../lib/skusForaDaBase";
import { alimentarFullPeloUpload, mesDoFull } from "../../lib/fullMotor";
import { registrarSkusNaBaseCadastrada, linhaAvisoCadastro } from "../../lib/cadastros";
import { AcumuladorAfiliados, analisarAfiliados } from "../../lib/afiliados";
import { carregarCfgAfiliados, excluirVendasAfiliados, salvarVendasAfiliados } from "../../lib/afiliadosDb";
import { detectarColunaDataLive, montarConfigLives, ehCanalDasLives, ehModalLive, lerLinhaLive, montarRegistroLive, normalizarSkuLive } from "../../lib/livesVendas";
import { herdarConfigDosCanais, nomeNormalizado } from "../../lib/canalBase";

async function fetchTodosRegistros(tabela: string, select: string = '*', eqCampo?: string, eqValor?: any) {
  let todos: any[] = [];
  let from = 0;
  const step = 1000;
  let continuar = true;
  
  while (continuar) {
    let query = supabase.from(tabela).select(select).range(from, from + step - 1);
    if (eqCampo && eqValor !== undefined) {
      query = query.eq(eqCampo, eqValor);
    }
    
    const { data, error } = await query;
    if (error || !data) break;
    todos = [...todos, ...data];
    from += step;
    if (data.length < step) continuar = false;
  }
  return todos;
}

function letraParaIndice(letra: string): number {
  if (!letra) return -1;
  let l = letra.trim().toUpperCase();
  if (!l || !/^[A-Z]+$/.test(l)) return -1;
  let num = 0;
  for (let i = 0; i < l.length; i++) {
    num = num * 26 + (l.charCodeAt(i) - 64);
  }
  return Math.max(0, num - 1);
}

// Procura, na linha de cabeçalho, a coluna cujo título bate (sem acento/maiúscula) com um dos nomes. -1 se não achar.
function acharColunaPorCabecalho(cabecalho: any[] | undefined, nomes: string[]): number {
  if (!cabecalho) return -1;
  const norm = (v: any) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const alvo = nomes.map(norm);
  for (let i = 0; i < cabecalho.length; i++) if (alvo.includes(norm(cabecalho[i]))) return i;
  return -1;
}

function nomeDoMes(chave: string): string {   // "2026-10" -> "10/2026"
  const [a, m] = chave.split("-");
  return `${m}/${a}`;
}

function normalizarSku(valor: any): string {
  if (valor === null || valor === undefined) return "";
  let s = String(valor).trim().replace(/^['"]/, "").replace(/['"]$/, "").trim();
  if (s.endsWith(".0")) s = s.substring(0, s.length - 2);
  return s.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function normalizarIdPedido(val: any): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .trim()
    .replace(/\.0$/, "")
    .replace(/^['"]/, "")
    .replace(/['"]$/, "")
    .replace(/\s+/g, "")
    .toUpperCase();
}

// Data em qualquer formato comum (dd/mm/aaaa [hh:mm], aaaa-mm-dd, número serial do Excel) -> "aaaa-mm-dd" ("" se não reconhecer)
function paraDataIso(v: any): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

// Célula "com valor": ignora vazio, "-", "0", "0,00", "R$ 0,00"
function celulaTemValor(v: any): boolean {
  const s = String(v ?? "").trim();
  if (!s) return false;
  return !/^[\s0.,\-R$]+$/i.test(s);
}

function textoSemAcento(v: any): string {
  return String(v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}

// Regras de leitura por canal que não ficam na tela de Regras: status (cancelado), nota fiscal e data do pedido.
type CfgImportCanal = { colStatus: string; textoCancelado: string; colNF: string; colData: string };
/** Linha de config_regras_canais do canal, com fórmula e colunas em branco completadas pelo canal-base (TikTok GCA ← TikTok). */
async function buscarRegraDoCanal(canal: string): Promise<any | null> {
  const { data } = await supabase.from('config_regras_canais').select('id, canal, coluna_sku, formula_excel, col_id_pedido, col_sku, col_estado, col_pdv, col_quantidade, col_repasse, col_cupom');
  return herdarConfigDosCanais(data || []).find((r: any) => nomeNormalizado(r.canal) === nomeNormalizado(canal)) || null;
}

function cfgImportPadrao(canal: string): CfgImportCanal {
  // O Site (Wake) tem layout fixo: Situação = AL, Nota Fiscal = AU, Data = C
  if (normalizarCanal(canal).includes("site")) return { colStatus: "AL", textoCancelado: "cancel", colNF: "AU", colData: "C" };
  return { colStatus: "", textoCancelado: "cancel", colNF: "", colData: "" };
}

function normalizarCanal(canal: any): string {
  return String(canal ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// Clubes (Hebraica, Paineiras e qualquer outro "Clube ...") vendem em loja física: não têm ID de pedido nem SKU de marketplace
// e nunca entram na aba de vendas pendentes nem nas planilhas auxiliares.
function ehCanalClube(canal: any): boolean {
  const n = normalizarCanal(canal);
  return n.includes("clube") || n.includes("hebraica") || n.includes("paineiras");
}

function ehCanalAmazon(canal: any): boolean {
  return normalizarCanal(canal).includes("amazon");
}

// SKU já normalizado (sem hífen) que termina em "f" ou "fba": é o "-F"/"-FBA" da Amazon colado ao código (ex.: 18181042001f)
function skuTerminaEmF(skuNorm: string): boolean {
  return /(f|fba)$/.test(skuNorm);
}

// SKU da Amazon sem o sufixo de FBA: "18181042001-F", "18181042001-FBA" e "18181042001F" viram "18181042001".
// Um SKU que já existe exatamente assim na base de custos é preservado.
function limparSkuAmazon(valor: any, skusBase?: Set<string>): string {
  const original = normalizarSku(valor);
  if (!original) return "";
  const semHifen = normalizarSku(removerSufixoFba(String(valor ?? "")));
  if (skusBase && skusBase.has(original) && semHifen === original) return original;
  if (skusBase && skusBase.has(semHifen)) return semHifen;
  return semHifen.replace(/(\d)(fba|f)$/, "$1");
}

function parseSmartFloat(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') {
    if (isNaN(val)) return 0;
    if (val >= 44000 && val <= 49000 && Number.isInteger(Math.floor(val))) return 0;
    return val;
  }

  let strVal = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(strVal) || /^\d{2}\/\d{2}\/\d{4}/.test(strVal)) return 0;

  strVal = strVal.replace(/[^\d.,-]/g, '');
  if (!strVal) return 0;

  const hasComma = strVal.includes(',');
  const hasDot = strVal.includes('.');

  if (hasComma && hasDot) {
    if (strVal.lastIndexOf(',') > strVal.lastIndexOf('.')) {
      strVal = strVal.replace(/\./g, '').replace(',', '.');
    } else {
      strVal = strVal.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    strVal = strVal.replace(/\./g, '').replace(',', '.');
  } else if (hasDot && !hasComma) {
    const parts = strVal.split('.');
    if (parts.length > 2) {
      strVal = strVal.replace(/\./g, '');
    }
  }

  const num = parseFloat(strVal);
  if (isNaN(num)) return 0;
  if (num >= 44000 && num <= 49000 && Number.isInteger(Math.floor(num))) return 0;
  if (num > 500000) return 0;

  return num;
}

// AVALIADOR UNIVERSAL: SUPORTA CONDICIONAIS (EX: Q >= 79 ? 21.95 : 0)
function avaliarExpressaoOuColuna(expr: string, row: any[], variaveis?: { PDV?: number; QTD?: number }): number {
  if (!expr || !expr.trim()) return 0;
  const s = expr.trim();

  if (/^[A-Za-z]{1,3}$/.test(s)) {
    const idx = letraParaIndice(s);
    if (idx >= 0 && row[idx] !== undefined) {
      return parseSmartFloat(row[idx]);
    }
    return 0;
  }

  try {
    let exp = s;

    if (variaveis) {
      if (variaveis.PDV !== undefined) exp = exp.replace(/\bPDV\b/gi, String(variaveis.PDV));
      if (variaveis.QTD !== undefined) {
        exp = exp.replace(/\bQTD\b/gi, String(variaveis.QTD));
        exp = exp.replace(/\bQUANTIDADE\b/gi, String(variaveis.QTD));
      }
    }

    exp = exp.replace(/\b([A-Za-z]{1,2})\d*\b/g, (match, colLetra) => {
      if (/^(true|false|null|undefined)$/i.test(colLetra)) return match;
      const idx = letraParaIndice(colLetra);
      if (idx >= 0 && row[idx] !== undefined) {
        return String(parseSmartFloat(row[idx]));
      }
      return '0';
    });

    exp = exp.replace(/(\d+(\.\d+)?)%/g, '($1 / 100)');

    if (/^[0-9+\-*/().\s><=?:!&|]+$/.test(exp)) {
      const res = Function(`"use strict"; return (${exp})`)();
      if (typeof res === 'number' && !isNaN(res)) {
        return Math.max(0, res);
      }
    }
  } catch (err) {}

  return 0;
}

// Repasse da linha: faixas de preço, tarifa fixa e frete valem para o preço de UMA unidade.
// Ex. Amazon "Q - (Q * 14%) - 4 - (Q >= 79 ? 21.95 : 0)": 10 itens de R$ 20 (linha de R$ 200) NÃO pagam frete
// (unidade abaixo de R$ 79), só a tarifa fixa de cada item. Só vale para fórmulas que dependem apenas do PDV
// (e constantes); fórmulas que usam QTD ou outras colunas da planilha são avaliadas como estão.
function repasseDaFormula(formula: string, row: any[], pdvLinha: number, qtd: number, colPdvDef: string, colQtdDef: string): number {
  const tokens = formula.match(/\b[A-Za-z]{1,3}\d*\b/g) || [];
  const pdvLetra = /^[A-Za-z]{1,3}$/.test((colPdvDef || "").trim()) ? colPdvDef.trim().toUpperCase() : "";
  const qtdLetra = (colQtdDef || "").trim().toUpperCase();
  const usaQtd = tokens.some((t) => /^(QTD|QUANTIDADE)$/i.test(t) || t.toUpperCase() === qtdLetra);
  const soPdv = tokens.length > 0 && tokens.every((t) => /^PDV$/i.test(t) || (!!pdvLetra && t.toUpperCase() === pdvLetra));
  if (qtd > 1 && pdvLetra && soPdv && !usaQtd) {
    const unit = pdvLinha / qtd;
    const linhaUnit = row.slice();
    linhaUnit[letraParaIndice(pdvLetra)] = unit;
    return qtd * avaliarExpressaoOuColuna(formula, linhaUnit, { PDV: unit, QTD: 1 });
  }
  return avaliarExpressaoOuColuna(formula, row, { PDV: pdvLinha, QTD: qtd });
}

const MESES_NOMES: Record<string, string> = {
  "01": "janeiro", "02": "fevereiro", "03": "março", "04": "abril",
  "05": "maio", "06": "junho", "07": "julho", "08": "agosto",
  "09": "setembro", "10": "outubro", "11": "novembro", "12": "dezembro"
};

type ResultadoVendasMes = { texto: string; importados: number; cancelados: number; descartados: number; foraDoMes: number; vistos: Set<string>; entraram: Set<string>; semFaturados: boolean };

/** As notas fiscais do Tiny (GCA e Best Fit, com o ID do pedido do e-commerce) valem como faturados. Refaz a tabela `faturados` a partir das notas JÁ guardadas (sem chamar o Tiny),
 *  para pegar notas novas e trocar linhas de planilha. Devolve o motivo se falhar (null se deu certo); a mesma chamada não repete em menos de 1 minuto. */
let ultimaSincNotas = 0;
async function atualizarFaturadosDasNotas(forcar = false): Promise<string | null> {
  if (!forcar && Date.now() - ultimaSincNotas < 60000) return null;
  const email = (() => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } })();
  const falhas: string[] = [];
  for (const conta of ["gca", "best"]) {   // GCA primeiro: a nota da GCA vale mais que a da Best Fit para o mesmo pedido
    try {
      const r = await fetch("/api/gca-faturados", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, conta }) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j?.ok === false) { if (conta === "best" || !/não está conectad|sem_conexao|conectar/i.test(String(j?.erro || ""))) falhas.push(`${conta === "best" ? "Best Fit" : "GCA"}: ${j?.erro || `erro ${r.status}`}`); }
    } catch (e: any) { falhas.push(`${conta === "best" ? "Best Fit" : "GCA"}: ${e?.message || "sem rede"}`); }
  }
  if (!falhas.length) ultimaSincNotas = Date.now();
  return falhas.length ? falhas.join(" | ") : null;
}
const refazerFaturadosDaGca = async (): Promise<void> => { await atualizarFaturadosDasNotas(true); };

/** "2026-03-14" -> "março de 2026" (o mesmo texto de mes_referencia que o resto do sistema usa). Datas fora de 2000-2100 não valem. */
function rotuloMesDaData(iso: string): string {
  const ano = Number(iso.slice(0, 4));
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso) || ano < 2000 || ano > 2100 || !MESES_NOMES[iso.slice(5, 7)]) return "";
  return `${MESES_NOMES[iso.slice(5, 7)]} de ${iso.slice(0, 4)}`;
}

export default function UpdatesPage() {
  const router = useRouter();
  const [abaAtiva, setAbaAtiva] = useState<"relatorios" | "custos" | "regras_ml" | "vendas_pendentes" | "dashboard_admin">("relatorios");

  const [mes, setMes] = useState("10");
  const [ano, setAno] = useState("2026");
  const [ficheiroABC, setFicheiroABC] = useState("");
  const [dadosABC, setDadosABC] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingDelete, setLoadingDelete] = useState(false);
  const [loadingDownloadCustos, setLoadingDownloadCustos] = useState(false);

  
  const [contaMlSelecionada, setContaMlSelecionada] = useState<"Mercado Livre 1" | "Mercado Livre 2">("Mercado Livre 1");

  const [colunasPorConta, setColunasPorConta] = useState<{ [key: string]: { ml_mlb: string, ml_sku: string, ml_comissao: string, ml_peso: string, ml_altura: string, ml_largura: string, ml_comprimento: string } }>({
    "Mercado Livre 1": { ml_mlb: 'B', ml_sku: 'E', ml_comissao: 'AA', ml_peso: 'AF', ml_altura: 'AC', ml_largura: 'AD', ml_comprimento: 'AE' },
    "Mercado Livre 2": { ml_mlb: 'B', ml_sku: 'E', ml_comissao: 'AA', ml_peso: 'AF', ml_altura: 'AC', ml_largura: 'AD', ml_comprimento: 'AE' }
  });

  const [regrasColsCusto, setRegrasColsCusto] = useState({
    custo_sku: 'B', custo_produto: 'C', custo_valor: 'E', custo_marca: 'D'
  });

  const [pesquisaCusto, setPesquisaCusto] = useState("");
  const [listaCustosFiltrados, setListaCustosFiltrados] = useState<any[]>([]);
  const [pesquisaMl, setPesquisaMl] = useState("");

  const [vendasPendentes, setVendasPendentes] = useState<any[]>([]);

  // Planilhas auxiliares de SKU (ID do pedido -> SKU): corrigem vendas importadas com o SKU oculto/em branco
  const [auxLinha, setAuxLinha] = useState("2");
  const [auxColPedido, setAuxColPedido] = useState("A");
  const [auxColSku, setAuxColSku] = useState("B");
  const [auxArquivos, setAuxArquivos] = useState<File[]>([]);
  const [auxProcessando, setAuxProcessando] = useState(false);
  const [procurando, setProcurando] = useState(false);               // "Procurar e corrigir": lê o pedido/NF-e no Tiny e preenche o SKU
  const [procuraDetalhe, setProcuraDetalhe] = useState("");
  const [procuraResultado, setProcuraResultado] = useState<{ ok: boolean; linhas: string[] } | null>(null);
  const procuraParar = useRef(false);
  const [auxResultado, setAuxResultado] = useState<any | null>(null);
  const [auxCfgPronta, setAuxCfgPronta] = useState(false);
  const [edicoesPendentes, setEdicoesPendentes] = useState<{ [id: number]: string }>({});
  const [selecionadosPendentes, setSelecionadosPendentes] = useState<{ [id: number]: boolean }>({});
  const [skuEmLote, setSkuEmLote] = useState("");
  const [filtroPendentes, setFiltroPendentes] = useState<"todos" | "sem_sku" | "fora_base">("todos");
  const [selecionadosGrupos, setSelecionadosGrupos] = useState<{ [sku: string]: boolean }>({});   // SKUs marcados na tabela "fora da base"
  const [planilhaForaProcessando, setPlanilhaForaProcessando] = useState(false);
  const [resultadoPlanilhaFora, setResultadoPlanilhaFora] = useState<any | null>(null);
  // Cadastro rápido de custo (lápis) para SKUs que existem nas vendas mas não na base de custos
  // `novo` = SKU digitado à mão (aba Custos); `vendas` = quantas linhas de venda serão atualizadas (vindo das pendentes)
  const [cadastroCusto, setCadastroCusto] = useState<{ sku: string; produto: string; marca: string; custo: string; novo?: boolean; vendas?: number; skusOriginais?: string[] } | null>(null);
  // edição de um custo já salvo (aba Custos)
  const [editCusto, setEditCusto] = useState<{ id: number; sku: string; produtoOriginal: string; produto: string; marca: string; custo: string } | null>(null);
  const [editCustoSalvando, setEditCustoSalvando] = useState(false);
  const [cadastroSalvando, setCadastroSalvando] = useState(false);

  const [mesUpload, setMesUpload] = useState("10");
  const [anoUpload, setAnoUpload] = useState("2026");
  const mesAlvoDash = `${MESES_NOMES[mesUpload] || "outubro"} de ${anoUpload}`;
  // Vários meses de uma vez: cada NF-e vai para o mês da SUA data e os pedidos seguem a NF-e (em vez de tudo cair no mês escolhido)
  const [variosMeses, setVariosMeses] = useState(false);
  const [progressoMeses, setProgressoMeses] = useState("");
  // aviso de carregamento no canto da tela (barra, tempo e quanto falta)
  useTarefaDoEstado(loading ? (progressoMeses || "Lendo e gravando a planilha…") : loadingDelete ? "Apagando os dados…" : loadingDownloadCustos ? "Gerando a planilha de custos…" : "", "Upload de planilhas");

  const [canalAlvoDash, setCanalAlvoDash] = useState("Mercado Livre 1");
  const [canaisDashList, setCanaisDashList] = useState<string[]>([
    "Mercado Livre 1", "Mercado Livre 2", "Amazon", "Magalu", "Shopee", "TikTok", "Shein", "Netshoes", "Site", "Clube Hebraica", "Clube Paineiras", "Centauro"
  ]);
  // Todos os canais cadastrados em Regras (inclui as contas da GCA e canais novos) entram na lista, sem precisar mexer no código
  useEffect(() => {
    supabase.from('config_regras_canais').select('canal').order('id').then(({ data }) => {
      const nomes = (data || []).map((r: any) => String(r.canal || '').trim()).filter(Boolean);
      if (nomes.length) setCanaisDashList((atual) => [...atual, ...nomes.filter((n) => !atual.some((a) => nomeNormalizado(a) === nomeNormalizado(n)))]);
    });
  }, []);
  const [colunaIdFaturados, setColunaIdFaturados] = useState("AI");
  const [colunaDataFaturados, setColunaDataFaturados] = useState("D");
  const [colunaIdSite, setColunaIdSite] = useState("A");
  const [colunaTarifaSite, setColunaTarifaSite] = useState("E");

  // Status (cancelado), Nota Fiscal e Data do pedido por canal: ficam salvos junto com as demais colunas
  const [cfgImportPorCanal, setCfgImportPorCanal] = useState<Record<string, CfgImportCanal>>({});
  const cfgImportAtual: CfgImportCanal = { ...cfgImportPadrao(canalAlvoDash), ...(cfgImportPorCanal[canalAlvoDash] || {}) };
  const setCfgImportCampo = (campo: keyof CfgImportCanal, valor: string) =>
    setCfgImportPorCanal((prev) => ({ ...prev, [canalAlvoDash]: { ...cfgImportPadrao(canalAlvoDash), ...(prev[canalAlvoDash] || {}), [campo]: valor } }));

  // Colunas/linhas definidas nesta tela ficam salvas (neste navegador) e voltam sozinhas no próximo acesso
  const [uploadCfgPronta, setUploadCfgPronta] = useState(false);
  const cfgSalvaRef = useRef<any>(null);
  const baselineUploadCfg = useRef<string>("");
  const jaSalvouUploadCfg = useRef(false);

  const mesReferencia = mes && ano ? `${mes}/${ano}` : "";
  const meses = [
    { valor: "01", nome: "Janeiro" }, { valor: "02", nome: "Fevereiro" },
    { valor: "03", nome: "Março" }, { valor: "04", nome: "Abril" },
    { valor: "05", nome: "Maio" }, { valor: "06", nome: "Junho" },
    { valor: "07", nome: "Julho" }, { valor: "08", nome: "Agosto" },
    { valor: "09", nome: "Setembro" }, { valor: "10", nome: "Outubro" },
    { valor: "11", nome: "Novembro" }, { valor: "12", nome: "Dezembro" }
  ];
  const anoAtual = new Date().getFullYear();
  const anos = Array.from({ length: 11 }, (_, i) => anoAtual - 1 + i);

  useEffect(() => {
    const usuarioLogado = localStorage.getItem("usuario_logado");
    if (!usuarioLogado) {
      router.push("/login");
      return;
    }
    // Restaura as colunas salvas (as que dependem do banco são reaplicadas depois que ele responde)
    try {
      const salva = JSON.parse(localStorage.getItem("upload_cfg_v2") || "null");
      if (salva && typeof salva === "object") {
        cfgSalvaRef.current = salva;
        if (salva.mes) setMes(String(salva.mes));
        if (salva.ano) setAno(String(salva.ano));
        if (salva.mesUpload) setMesUpload(String(salva.mesUpload));
        if (salva.anoUpload) setAnoUpload(String(salva.anoUpload));
        if (salva.canalAlvoDash) setCanalAlvoDash(String(salva.canalAlvoDash));
        if (salva.colunaIdFaturados) setColunaIdFaturados(String(salva.colunaIdFaturados));
        if (salva.colunaDataFaturados) setColunaDataFaturados(String(salva.colunaDataFaturados));
        if (salva.colunaIdSite) setColunaIdSite(String(salva.colunaIdSite));
        if (salva.colunaTarifaSite) setColunaTarifaSite(String(salva.colunaTarifaSite));
        if (salva.contaMlSelecionada) setContaMlSelecionada(salva.contaMlSelecionada);
        if (salva.colunasPorConta) setColunasPorConta((prev) => ({ ...prev, ...salva.colunasPorConta }));
        if (salva.cfgImportPorCanal) setCfgImportPorCanal(salva.cfgImportPorCanal);
      }
    } catch { /* configuração corrompida: usa o padrão */ }
    carregarDadosCadastros().finally(() => {
      const salva = cfgSalvaRef.current;
      if (salva?.regrasColsCusto) setRegrasColsCusto((prev) => ({ ...prev, ...salva.regrasColsCusto }));
      setUploadCfgPronta(true);
    });
    carregarVendasPendentes();
    try {
      const cfg = JSON.parse(localStorage.getItem("upload_sku_aux_cfg") || "null");
      if (cfg) {
        if (cfg.linha) setAuxLinha(String(cfg.linha));
        if (cfg.colPedido) setAuxColPedido(String(cfg.colPedido));
        if (cfg.colSku) setAuxColSku(String(cfg.colSku));
      }
    } catch { /* configuração corrompida: usa o padrão */ }
    setAuxCfgPronta(true);
  }, []);

  // Linha e colunas da planilha auxiliar ficam salvas
  useEffect(() => {
    if (!auxCfgPronta) return;
    try { localStorage.setItem("upload_sku_aux_cfg", JSON.stringify({ linha: auxLinha, colPedido: auxColPedido, colSku: auxColSku })); } catch { /* ignora */ }
  }, [auxCfgPronta, auxLinha, auxColPedido, auxColSku]);

  // Salva sozinho toda coluna/linha/mês que o usuário alterar (não grava os valores padrão antes de qualquer edição)
  useEffect(() => {
    if (!uploadCfgPronta) return;
    const atual = JSON.stringify({
      mes, ano, mesUpload, anoUpload, canalAlvoDash, colunaIdFaturados, colunaDataFaturados, colunaIdSite, colunaTarifaSite,
      contaMlSelecionada, colunasPorConta, regrasColsCusto, cfgImportPorCanal,
    });
    if (baselineUploadCfg.current === "") { baselineUploadCfg.current = atual; return; }
    if (atual === baselineUploadCfg.current && !jaSalvouUploadCfg.current) return;
    jaSalvouUploadCfg.current = true;
    try { localStorage.setItem("upload_cfg_v2", atual); } catch { /* ignora */ }
  }, [uploadCfgPronta, mes, ano, mesUpload, anoUpload, canalAlvoDash, colunaIdFaturados, colunaDataFaturados, colunaIdSite, colunaTarifaSite, contaMlSelecionada, colunasPorConta, regrasColsCusto, cfgImportPorCanal]);

  useEffect(() => {
    pesquisarCustosNoBanco();
  }, [pesquisaCusto]);

  // Colunas padrão da planilha de custos (as de Tiny/Status/Canais agora ficam em Mapa de Cadastros > Configurações)
  const carregarDadosCadastros = async () => {
    const { data: tinyConfig } = await supabase.from('config_regras_tiny').select('*');
    if (tinyConfig) {
      const getC = (k: string, d: string) => tinyConfig.find((t: any) => t.campo === k)?.coluna || d;
      setRegrasColsCusto({
        custo_sku: getC('custo_sku', 'B'), custo_produto: getC('custo_produto', 'C'), custo_valor: getC('custo_valor', 'E'), custo_marca: getC('custo_marca', 'D')
      });
    }
  };

  const carregarVendasPendentes = async () => {
    try {
      const vendas = await fetchTodosRegistros('vendas_canais');
      const custos = await fetchTodosRegistros('tabela_custos_skus', 'sku');

      const skusComCusto = new Set(custos.map((c: any) => normalizarSku(c.sku)));

      // Vendas de clubes nunca entram nesta aba
      const pendentes = vendas
        .filter((v: any) => !ehCanalClube(v.canal))
        .map((v: any) => {
          const skuNorm = normalizarSku(v.sku);
          const semSku = !skuNorm || skuNorm === 'semsku';
          return { ...v, __semSku: semSku, __foraBase: !semSku && !skusComCusto.has(skuNorm) };
        })
        .filter((v: any) => v.__semSku || v.__foraBase);

      setVendasPendentes(pendentes);
    } catch (err) {
      console.error("Erro ao carregar vendas pendentes:", err);
    }
  };

  // Itens com SKU preenchido que não existem na base de custos, agrupados por SKU
  const agruparForaDaBase = () => {
    const mapa = new Map<string, { sku: string; produtos: string[]; canais: Set<string>; linhas: number; somaPreco: number; skusOriginais: Set<string> }>();
    vendasPendentes.filter((v) => v.__foraBase).forEach((v) => {
      const sku = normalizarSku(v.sku);
      const g = mapa.get(sku) || { sku, produtos: [], canais: new Set<string>(), linhas: 0, somaPreco: 0, skusOriginais: new Set<string>() };
      g.skusOriginais.add(String(v.sku ?? ""));
      const nome = String(v.produto ?? "").trim();
      if (nome && isNaN(Number(nome)) && !g.produtos.includes(nome)) g.produtos.push(nome);
      g.canais.add(String(v.canal || ""));
      g.linhas += 1;
      g.somaPreco += Number(v.preco_venda || v.valor || 0);
      mapa.set(sku, g);
    });
    return Array.from(mapa.values());
  };

  const abrirCadastroCusto = (item: any) => {
    const nome = String(item.produto ?? "").trim();
    const sku = normalizarSku(item.sku);
    const grupo = agruparForaDaBase().find((g) => g.sku === sku);
    setCadastroCusto({
      sku, produto: nome && isNaN(Number(nome)) ? nome : "", marca: "BEST FIT", custo: "",
      vendas: grupo?.linhas, skusOriginais: grupo ? Array.from(grupo.skusOriginais) : undefined,
    });
  };

  const abrirCadastroGrupo = (g: { sku: string; produtos: string[]; linhas: number; skusOriginais: Set<string> }) => {
    setCadastroCusto({ sku: g.sku, produto: g.produtos[0] || "", marca: "BEST FIT", custo: "", vendas: g.linhas, skusOriginais: Array.from(g.skusOriginais) });
  };

  const salvarCadastroCusto = async () => {
    if (!cadastroCusto) return;
    const sku = normalizarSku(cadastroCusto.sku);
    const produto = cadastroCusto.produto.trim();
    const marca = cadastroCusto.marca.trim() || "BEST FIT";
    const custoTxt = cadastroCusto.custo.trim();
    if (!sku) return alert("Informe o SKU.");
    if (!produto) return alert("Informe o título do produto.");
    if (!custoTxt) return alert("Informe o custo unitário.");
    const custo = parseSmartFloat(custoTxt);
    if (!(custo > 0)) return alert("Informe um custo unitário válido (maior que zero).");

    setCadastroSalvando(true);
    try {
      if (cadastroCusto.novo) {
        const { data: jaExiste } = await supabase.from("tabela_custos_skus").select("id").eq("sku", sku).maybeSingle();
        if (jaExiste) { setCadastroSalvando(false); return alert(`O SKU ${sku} já está cadastrado. Pesquise por ele na lista e use “Editar”.`); }
      }
      const { error } = await supabase
        .from("tabela_custos_skus")
        .upsert({ sku, produto, marca, custo_unitario: custo }, { onConflict: "sku" });
      if (error) throw error;
      // Todas as vendas desse SKU passam a mostrar o título cadastrado (o custo é lido da base por SKU)
      const skusDasVendas = Array.from(new Set([sku, ...(cadastroCusto.skusOriginais || [])])).filter(Boolean);
      for (let k = 0; k < skusDasVendas.length; k += 50) {
        await supabase.from("vendas_canais").update({ produto }).in("sku", skusDasVendas.slice(k, k + 50));
      }
      setCadastroCusto(null);
      await carregarVendasPendentes();
      pesquisarCustosNoBanco();
    } catch (err: any) {
      alert("Erro ao cadastrar o produto: " + err.message);
    }
    setCadastroSalvando(false);
  };

  const editarCusto = (item: any) =>
    setEditCusto({ id: item.id, sku: item.sku, produtoOriginal: String(item.produto ?? ""), produto: String(item.produto ?? ""), marca: String(item.marca ?? ""), custo: String(Number(item.custo_unitario).toFixed(2)).replace(".", ",") });

  const salvarEdicaoCusto = async () => {
    if (!editCusto) return;
    const produto = editCusto.produto.trim();
    const marca = editCusto.marca.trim();
    const custo = parseSmartFloat(editCusto.custo.trim());
    if (!produto) return alert("O título não pode ficar vazio.");
    if (!(custo > 0)) return alert("Informe um custo unitário válido (maior que zero).");
    setEditCustoSalvando(true);
    try {
      const { error } = await supabase.from("tabela_custos_skus").update({ produto, marca, custo_unitario: custo }).eq("id", editCusto.id);
      if (error) throw error;
      // título novo vale também para as vendas desse SKU
      if (produto !== editCusto.produtoOriginal.trim()) await supabase.from("vendas_canais").update({ produto }).eq("sku", editCusto.sku);
      setListaCustosFiltrados((prev) => prev.map((c) => (c.id === editCusto.id ? { ...c, produto, marca, custo_unitario: custo } : c)));
      setEditCusto(null);
    } catch (err: any) {
      alert("Erro ao salvar o custo: " + err.message);
    }
    setEditCustoSalvando(false);
  };

  const salvarSkuPendente = async (id: number, skuInput?: string) => {
    const novoSku = (skuInput !== undefined ? skuInput : edicoesPendentes[id] || "").trim();
    if (!novoSku) {
      if (skuInput === undefined) alert("Digite um SKU válido.");
      return;
    }

    setLoading(true);
    try {
      const skuNorm = normalizarSku(novoSku);
      const { data: custoMatch } = await supabase
        .from('tabela_custos_skus')
        .select('sku, produto')
        .eq('sku', skuNorm)
        .maybeSingle();

      const produtoNome = custoMatch?.produto ? custoMatch.produto : "Produto Cadastrado";

      const { error } = await supabase
        .from('vendas_canais')
        .update({ sku: skuNorm, produto: produtoNome })
        .eq('id', id);

      if (error) throw error;

      setVendasPendentes(prev => prev.filter(item => item.id !== id));
      setEdicoesPendentes(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });

      if (skuInput === undefined) {
        alert("✅ SKU atualizado e validado com sucesso!");
      }
    } catch (err: any) {
      if (skuInput === undefined) alert("Erro ao atualizar SKU: " + err.message);
    }
    setLoading(false);
  };

  // Lê as planilhas auxiliares (2 colunas: ID do pedido e SKU) e grava o SKU nas vendas que estão SEM SKU.
  // Vendas que já têm SKU não são alteradas; as demais colunas da planilha são descartadas.
  const aplicarSkusAuxiliares = async () => {
    if (auxArquivos.length === 0) return alert("Escolha ao menos uma planilha auxiliar.");
    const colPed = auxColPedido.trim().toUpperCase();
    const colSku = auxColSku.trim().toUpperCase();
    if (!/^[A-Z]+$/.test(colPed) || !/^[A-Z]+$/.test(colSku)) return alert("Informe as letras das colunas do ID do pedido e do SKU.");
    const inicio = Math.max(0, (parseInt(auxLinha, 10) || 1) - 1);

    setAuxProcessando(true);
    setAuxResultado(null);
    try {
      // 1) Lê todos os arquivos: ID do pedido -> SKUs (na ordem em que aparecem)
      const porPedido = new Map<string, string[]>();
      const porArquivo: { nome: string; lidas: number; ignoradas: number; erro?: string }[] = [];
      for (const arq of auxArquivos) {
        try {
          const matriz = await lerArquivoComoMatriz(arq);
          const doArquivo = new Map<string, string[]>();
          let lidas = 0, ignoradas = 0;
          for (let r = inicio; r < matriz.length; r++) {
            const row = matriz[r];
            if (!row) continue;
            const pedido = normalizarIdPedido(row[colPed]);
            const sku = normalizarSku(removerSufixoFba(String(row[colSku] ?? "")));   // "-F"/"-FBA" (e o que vier depois) não faz parte do SKU
            if (!pedido && !sku) continue;                   // linha vazia
            if (!pedido || !sku || sku === "sku" || sku === "semsku") { ignoradas++; continue; }
            lidas++;
            doArquivo.set(pedido, [...(doArquivo.get(pedido) || []), sku]);
          }
          // Mesma venda em mais de uma planilha: não duplica o item (SKU já visto em outro arquivo é ignorado)
          doArquivo.forEach((skus, pedido) => {
            const atual = porPedido.get(pedido) || [];
            if (atual.length === 0) porPedido.set(pedido, skus);
            else skus.forEach((sk) => { if (!atual.includes(sk)) atual.push(sk); });
          });
          porArquivo.push({ nome: arq.name, lidas, ignoradas });
        } catch (e: any) {
          porArquivo.push({ nome: arq.name, lidas: 0, ignoradas: 0, erro: e.message });
        }
      }

      // 2) Vendas no banco e custos (para informar o nome do produto)
      const vendas = await fetchTodosRegistros("vendas_canais", "id, id_pedido, sku, canal");
      const custos = await fetchTodosRegistros("tabela_custos_skus", "sku, produto");
      const produtoPorSku = new Map<string, string>();
      custos.forEach((c: any) => { const k = normalizarSku(c.sku); if (k && c.produto) produtoPorSku.set(k, c.produto); });

      const existentes = new Set<string>();
      const pendentesPorPedido = new Map<string, any[]>();
      const idsComSufixo = new Set<number>();   // vendas da Amazon cujo SKU terminava em f/-f/-fba e serão substituídas
      vendas.forEach((v: any) => {
        if (ehCanalClube(v.canal)) return;                       // clubes nunca são alterados
        const ped = normalizarIdPedido(v.id_pedido);
        if (!ped) return;
        existentes.add(ped);
        const sk = normalizarSku(v.sku);
        const vazio = !sk || sk === "semsku";
        // Na Amazon, além dos vazios, também troca o SKU que termina em "f"/"fba" (o "-F"/"-FBA" colado), desde que não seja um SKU válido da base
        const comSufixo = !vazio && ehCanalAmazon(v.canal) && skuTerminaEmF(sk) && !produtoPorSku.has(sk);
        if (vazio || comSufixo) {
          if (comSufixo) idsComSufixo.add(v.id);
          pendentesPorPedido.set(ped, [...(pendentesPorPedido.get(ped) || []), v]);
        }
      });

      // 3) Casa pedido a pedido: 1 SKU -> todas as linhas em branco do pedido; vários SKUs -> um por linha, na ordem
      const atualizar = new Map<string, number[]>();          // sku -> ids das vendas
      let pedidosCorrigidos = 0, jaTinhamSku = 0, naoEncontrados = 0, linhasSemSku = 0, vendasCorrigidas = 0, sufixosSubstituidos = 0;
      const exemplosNaoEncontrados: string[] = [];
      porPedido.forEach((skus, pedido) => {
        const linhas = (pendentesPorPedido.get(pedido) || []).slice().sort((a: any, b: any) => Number(a.id) - Number(b.id));
        if (linhas.length === 0) {
          if (existentes.has(pedido)) jaTinhamSku++;
          else { naoEncontrados++; if (exemplosNaoEncontrados.length < 15) exemplosNaoEncontrados.push(pedido); }
          return;
        }
        let algum = false;
        linhas.forEach((linha: any, i: number) => {
          const sku = skus.length === 1 ? skus[0] : skus[i];
          if (!sku) { linhasSemSku++; return; }
          atualizar.set(sku, [...(atualizar.get(sku) || []), linha.id]);
          vendasCorrigidas++; algum = true;
          if (idsComSufixo.has(linha.id)) sufixosSubstituidos++;
        });
        if (algum) pedidosCorrigidos++;
      });

      // 4) Grava (em lotes por SKU)
      const erros: string[] = [];
      let skusForaDaBase = 0;
      for (const [sku, ids] of atualizar) {
        const produto = produtoPorSku.get(sku);
        if (!produto) skusForaDaBase++;
        const campos: any = produto ? { sku, produto } : { sku };
        for (let i = 0; i < ids.length; i += 100) {
          const { error } = await supabase.from("vendas_canais").update(campos).in("id", ids.slice(i, i + 100));
          if (error) { erros.push(`${sku}: ${error.message}`); break; }
        }
      }

      setAuxResultado({
        arquivos: porArquivo, pedidosNaPlanilha: porPedido.size, pedidosCorrigidos, vendasCorrigidas, sufixosSubstituidos, jaTinhamSku,
        naoEncontrados, exemplosNaoEncontrados, linhasSemSku, skusForaDaBase, erros,
      });
      await carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro ao aplicar as planilhas auxiliares: " + err.message);
    }
    setAuxProcessando(false);
  };

  /**
   * "Procurar e corrigir": para cada pedido com venda sem SKU (ou com SKU que a base não conhece), lê a NF-e do pedido no Tiny (itens da nota; sem nota guardada, o pedido de venda)
   * e grava o SKU nas vendas. É a alternativa à planilha auxiliar. Só preenche quando dá para ter certeza de qual item é qual; o resto continua na lista para preencher à mão.
   */
  const procurarECorrigirSkus = async () => {
    const alvo = vendasPendentes.filter((v) => v.__semSku || v.__foraBase);
    if (alvo.length === 0) return alert("Não há vendas pendentes para procurar.");
    const email = (() => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } })();
    setProcurando(true); setProcuraResultado(null); procuraParar.current = false;
    const resumo = { pedidos: 0, pedidosCorrigidos: 0, vendasCorrigidas: 0, foraDaBase: 0, ambiguos: 0, semNota: 0, semItens: 0, jaCertos: 0, foraDaBaseTiny: 0 };
    const exemplosSem: string[] = []; const erros: string[] = [];
    let aviso = "";
    try {
      const custos = await fetchTodosRegistros("tabela_custos_skus", "sku, produto");
      const base = new Set<string>(); const produtoPorSku = new Map<string, string>();
      custos.forEach((c: any) => { const k = normalizarSku(c.sku); if (k) { base.add(k); if (c.produto) produtoPorSku.set(k, c.produto); } });
      const todas = await fetchTodosRegistros("vendas_canais", "id, id_pedido, sku, canal");
      const idsPendentes = new Set<number>(alvo.map((v: any) => v.id));
      const certasPorPedido = new Map<string, string[]>();   // SKUs das outras linhas do pedido, que já estão certas
      todas.forEach((v: any) => { if (idsPendentes.has(v.id)) return; const sk = normalizarSku(v.sku); const ped = normalizarIdPedido(v.id_pedido); if (ped && sk && sk !== "semsku") certasPorPedido.set(ped, [...(certasPorPedido.get(ped) || []), sk]); });
      const porPedido = new Map<string, { bruto: string; canal: string; linhas: any[] }>();
      alvo.forEach((v: any) => { const ped = normalizarIdPedido(v.id_pedido); if (!ped) return; const g = porPedido.get(ped) || { bruto: String(v.id_pedido), canal: String(v.canal || ""), linhas: [] }; g.linhas.push(v); porPedido.set(ped, g); });
      resumo.pedidos = porPedido.size;
      const fila = Array.from(porPedido.keys());
      let feitos = 0, falhasSeguidas = 0, tamanho = 8;
      while (fila.length && !procuraParar.current) {
        const lote = fila.splice(0, tamanho);
        setProcuraDetalhe(`Lendo no Tiny… ${feitos} de ${resumo.pedidos} pedido(s)`);
        let j: any = {}; let status = 0;
        try {
          const r = await fetch("/api/vendas-sku", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, pedidos: lote.map((p) => ({ pedido: porPedido.get(p)!.bruto, canal: porPedido.get(p)!.canal })) }) });
          status = r.status; j = await r.json().catch(() => ({}));
        } catch { status = 0; }
        if (status !== 200 || !j?.ok) {
          // tempo esgotado (504) ou queda de rede: devolve o lote à fila, diminui o tamanho e tenta de novo; só desiste depois de 4 falhas seguidas
          fila.unshift(...lote); falhasSeguidas++; tamanho = Math.max(2, Math.floor(tamanho / 2));
          if (status === 403 || falhasSeguidas >= 4) { aviso = j?.erro || `Erro ${status || "de rede"} ao consultar o Tiny; tente de novo em instantes.`; break; }
          setProcuraDetalhe(`O Tiny demorou a responder; tentando de novo com lotes menores… (${falhasSeguidas}/4)`);
          await new Promise((ok) => setTimeout(ok, 4000)); continue;
        }
        falhasSeguidas = 0;
        const naoLidos = new Set<string>((j.naoLidos || []).map((p: string) => normalizarIdPedido(p)));
        const atualizar = new Map<string, number[]>();
        for (const res of j.resultados || []) {
          const ped = normalizarIdPedido(res.pedido); const g = porPedido.get(ped); if (!g) continue;
          feitos++;
          if (!res.itens || !res.itens.length) {
            const m = String(res.motivo || "");
            if (!res.via || /não encontrado/.test(m)) { resumo.semNota++; if (exemplosSem.length < 8) exemplosSem.push(`${res.pedido}${m ? ` (${m})` : ""}`); }
            else if (/veio sem itens/.test(m)) resumo.semItens++;
            else if (erros.length < 3) erros.push(`${res.pedido}: ${m || "o Tiny recusou a leitura"}`);
            continue;
          }
          const plano = planejarPedido(g.linhas.map((l: any) => ({ id: l.id, sku: l.sku, semSku: !!l.__semSku, foraBase: !!l.__foraBase })), certasPorPedido.get(ped) || [], res.itens, (v: any) => normalizarSku(removerSufixoFba(String(v ?? ""))), base);
          if (plano.atribuicoes.length === 0) { if (plano.motivo === "ambiguo") resumo.ambiguos++; else if (plano.motivo === "ja_certo") resumo.jaCertos++; else if (plano.motivo === "fora_da_base") resumo.foraDaBaseTiny++; else resumo.semItens++; continue; }
          resumo.pedidosCorrigidos++; resumo.foraDaBase += plano.foraDaBase;
          plano.atribuicoes.forEach((a) => { atualizar.set(a.sku, [...(atualizar.get(a.sku) || []), a.id]); resumo.vendasCorrigidas++; });
        }
        for (const [sku, ids] of atualizar) {
          const produto = produtoPorSku.get(sku);
          for (let i = 0; i < ids.length; i += 100) {
            const { error } = await supabase.from("vendas_canais").update(produto ? { sku, produto } : { sku }).in("id", ids.slice(i, i + 100));
            if (error) { erros.push(`${sku}: ${error.message}`); break; }
          }
        }
        // pedidos que o servidor não leu (tempo ou limite do Tiny) voltam para a fila
        const voltar = lote.filter((p) => naoLidos.has(p));
        if (voltar.length) fila.unshift(...voltar);
        if (j.parou?.reconectar) { aviso = j.parou.erro; break; }
        if (j.parou?.limite) { for (let t = Number(j.parou.limite) || 60; t > 0 && !procuraParar.current; t--) { setProcuraDetalhe(`O Tiny pediu uma pausa; retomando em ${t}s`); await new Promise((ok) => setTimeout(ok, 1000)); } }
      }
      if (procuraParar.current) aviso = aviso || "Parei a pedido seu; o que já foi lido ficou salvo.";
      const linhas = [
        `${resumo.vendasCorrigidas} venda(s) corrigida(s) em ${resumo.pedidosCorrigidos} de ${resumo.pedidos} pedido(s) pendente(s).`,
        ...(resumo.foraDaBase ? [`⚠️ ${resumo.foraDaBase} venda(s) receberam um SKU que ainda não está na base de custos: cadastre-o abaixo (SKUs fora da base).`] : []),
        ...(resumo.ambiguos ? [`↷ ${resumo.ambiguos} pedido(s) com vários itens que não dá para casar com segurança: ficaram para você preencher.`] : []),
        ...(resumo.foraDaBaseTiny ? [`↷ ${resumo.foraDaBaseTiny} pedido(s): o SKU da nota também não está na base de custos; ficaram como estavam.`] : []),
        ...(resumo.semNota ? [`⚠️ ${resumo.semNota} pedido(s) sem nota/pedido encontrado no Tiny${exemplosSem.length ? ` (ex.: ${exemplosSem.slice(0, 4).join("; ")})` : ""}.`] : []),
        ...(resumo.semItens ? [`↷ ${resumo.semItens} pedido(s) sem itens utilizáveis na nota.`] : []),
        ...(erros.length ? [`❌ Erros ao gravar: ${erros.slice(0, 3).join(" | ")}`] : []),
        ...(aviso ? [`⚠️ ${aviso}`] : []),
      ];
      setProcuraResultado({ ok: !aviso && !erros.length, linhas });
      await carregarVendasPendentes();
    } catch (err: any) {
      setProcuraResultado({ ok: false, linhas: [`Erro ao procurar: ${err?.message || err}`] });
    }
    setProcurando(false); setProcuraDetalhe("");
  };

  const listaPendentesVisivel = () =>
    vendasPendentes.filter((v) => filtroPendentes === "todos" || (filtroPendentes === "sem_sku" ? v.__semSku : v.__foraBase));

  // ---- Exclusão de vendas pendentes (uma, várias ou todas as vendas dos SKUs marcados)
  const excluirVendasPendentes = async (ids: number[], descricao: string) => {
    if (ids.length === 0) return alert("Nada selecionado para excluir.");
    if (!confirm(`Excluir ${descricao}?\n\n${ids.length} venda(s) serão apagadas do banco e isso não pode ser desfeito.`)) return;
    setLoading(true);
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase.from("vendas_canais").delete().in("id", ids.slice(i, i + 100));
        if (error) throw error;
      }
      const apagados = new Set(ids);
      setVendasPendentes((prev) => prev.filter((v) => !apagados.has(v.id)));
      setSelecionadosPendentes((prev) => { const c = { ...prev }; ids.forEach((id) => delete c[id]); return c; });
      setSelecionadosGrupos({});
      await carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro ao excluir: " + err.message);
    }
    setLoading(false);
  };

  const excluirPendentesSelecionados = () => {
    const ids = listaPendentesVisivel().filter((v) => selecionadosPendentes[v.id]).map((v) => v.id);
    excluirVendasPendentes(ids, "os pedidos selecionados");
  };

  const idsDosGrupos = (skus: string[]) => {
    const alvo = new Set(skus);
    return vendasPendentes.filter((v) => v.__foraBase && alvo.has(normalizarSku(v.sku))).map((v) => v.id);
  };

  const excluirGruposSelecionados = () => {
    const skus = Object.keys(selecionadosGrupos).filter((k) => selecionadosGrupos[k]);
    excluirVendasPendentes(idsDosGrupos(skus), `todas as vendas de ${skus.length} SKU(s) fora da base`);
  };

  // ---- Planilha de correção em massa (SKU correto, título e custo)
  const baixarPlanilhaForaDaBase = () => {
    const grupos = agruparForaDaBase();
    if (grupos.length === 0) return alert("Não há SKUs fora da base para baixar.");
    const ws = XLSX.utils.json_to_sheet(linhasParaPlanilha(grupos), { header: CABECALHO_PLANILHA });
    ws["!cols"] = [{ wch: 18 }, { wch: 40 }, { wch: 34 }, { wch: 8 }, { wch: 12 }, { wch: 18 }, { wch: 40 }, { wch: 14 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SKUs fora da base");
    XLSX.writeFile(wb, `skus_fora_da_base_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const subirPlanilhaForaDaBase = async (arquivo: File) => {
    setPlanilhaForaProcessando(true);
    setResultadoPlanilhaFora(null);
    try {
      const linhas = await lerArquivoComoLinhas(arquivo);
      const grupos = agruparForaDaBase();
      const custos = await fetchTodosRegistros("tabela_custos_skus", "sku, produto");
      const base = new Map<string, { sku: string; produto: string }>();
      custos.forEach((c: any) => { const k = normalizarSku(c.sku); if (k) base.set(k, { sku: String(c.sku), produto: String(c.produto ?? "") }); });

      const plano = interpretarPlanilha(linhas, new Set(grupos.map((g) => g.sku)), base, normalizarSku, parseSmartFloat);
      const erros: string[] = [];
      let cadastrados = 0, corrigidosNaBase = 0, vendasAtualizadas = 0, skusRenomeados = 0;

      for (const a of plano.acoes) {
        try {
          const existente = base.get(a.skuCorreto);
          // 1) base de custos
          if (existente) {
            const campos: any = {};
            if (a.titulo) campos.produto = a.titulo;
            if (a.custo) campos.custo_unitario = a.custo;
            if (a.marca) campos.marca = a.marca;
            if (Object.keys(campos).length > 0) {
              const { error } = await supabase.from("tabela_custos_skus").update(campos).eq("sku", existente.sku);
              if (error) throw error;
              corrigidosNaBase++;
            }
          } else {
            const { error } = await supabase.from("tabela_custos_skus").upsert({ sku: a.skuCorreto, produto: a.titulo, marca: a.marca || "BEST FIT", custo_unitario: a.custo }, { onConflict: "sku" });
            if (error) throw error;
            cadastrados++;
            base.set(a.skuCorreto, { sku: a.skuCorreto, produto: a.titulo || "" });
          }
          // 2) vendas desse SKU: novo SKU e título (o custo é lido da base por SKU)
          const produto = a.titulo || existente?.produto || "";
          const ids = idsDosGrupos([a.skuAtual]);
          const camposVenda: any = {};
          if (a.renomear) camposVenda.sku = a.skuCorreto;
          if (produto) camposVenda.produto = produto;
          if (Object.keys(camposVenda).length > 0) {
            for (let i = 0; i < ids.length; i += 100) {
              const { error } = await supabase.from("vendas_canais").update(camposVenda).in("id", ids.slice(i, i + 100));
              if (error) throw error;
            }
            vendasAtualizadas += ids.length;
          }
          if (a.renomear) skusRenomeados++;
        } catch (e: any) {
          erros.push(`${a.skuAtual}: ${e.message}`);
        }
      }

      setResultadoPlanilhaFora({ arquivo: arquivo.name, linhasAplicadas: plano.acoes.length - erros.length, cadastrados, corrigidosNaBase, skusRenomeados, vendasAtualizadas, semPreenchimento: plano.semPreenchimento, incompletas: plano.incompletas, naoEncontradas: plano.naoEncontradas, repetidas: plano.repetidas, erros });
      await carregarVendasPendentes();
      pesquisarCustosNoBanco();
    } catch (err: any) {
      setResultadoPlanilhaFora({ arquivo: arquivo.name, falha: err.message });
    }
    setPlanilhaForaProcessando(false);
  };

  const selecionarTodosPendentes = (e: ChangeEvent<HTMLInputElement>) => {
    const checked = e.target.checked;
    const novoMap: { [id: number]: boolean } = {};
    if (checked) {
      listaPendentesVisivel().forEach(item => {
        novoMap[item.id] = true;
      });
    }
    setSelecionadosPendentes(novoMap);
  };

  const salvarSelecionadosEmLote = async () => {
    const idsParaSalvar = Object.keys(selecionadosPendentes).filter(id => selecionadosPendentes[Number(id)]);
    if (idsParaSalvar.length === 0) {
      alert("Nenhum item selecionado.");
      return;
    }
    if (!skuEmLote.trim()) {
      alert("Digite o SKU correto para aplicar aos itens selecionados.");
      return;
    }

    setLoading(true);
    try {
      for (const idStr of idsParaSalvar) {
        await salvarSkuPendente(Number(idStr), skuEmLote);
      }
      alert(`✅ ${idsParaSalvar.length} itens atualizados com sucesso em lote!`);
      setSkuEmLote("");
      setSelecionadosPendentes({});
      carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro ao salvar em lote: " + err.message);
    }
    setLoading(false);
  };

  const salvarRegrasMlSupabase = async () => {
    try {
      setLoading(true);
      for (const conta of ["Mercado Livre 1", "Mercado Livre 2"] as const) {
        const c = colunasPorConta[conta];
        await supabase.from('config_regras_canais').upsert({
          canal: conta,
          coluna_mlb: c.ml_mlb,
          coluna_sku: c.ml_sku,
          coluna_comissao: c.ml_comissao,
          coluna_peso: c.ml_peso,
          coluna_altura: c.ml_altura,
          coluna_largura: c.ml_largura,
          coluna_comprimento: c.ml_comprimento,
        }, { onConflict: 'canal' });
      }
      alert("✅ Regras de Mercado Livre salvas com sucesso!");
    } catch (err: any) {
      alert("Erro ao salvar: " + err.message);
    }
    setLoading(false);
  };

  const limparTabelaCustos = async () => {
    if (!confirm("Apagar todos os custos guardados?")) return;
    try {
      await supabase.from('tabela_custos_skus').delete().neq('id', 0);
      setListaCustosFiltrados([]);
      alert("✅ Custos limpos com sucesso.");
    } catch (err: any) {
      alert("Erro ao limpar custos: " + err.message);
    }
  };

  // EXPORTAÇÃO DOS CUSTOS SALVOS NO SUPABASE PARA EXCEL
  const baixarCustosExcel = async () => {
    try {
      setLoadingDownloadCustos(true);
      const custos = await fetchTodosRegistros('tabela_custos_skus', 'sku, produto, custo_unitario, marca');
      
      if (!custos || custos.length === 0) {
        alert("⚠️ Nenhum custo encontrado no banco de dados para exportação.");
        setLoadingDownloadCustos(false);
        return;
      }

      const dadosFormatados = custos.map((c: any) => ({
        "SKU": c.sku || "",
        "PRODUTO": c.produto || "",
        "CUSTO UNITÁRIO": Number(c.custo_unitario) || 0,
        "MARCA": c.marca || ""
      }));

      const worksheet = XLSX.utils.json_to_sheet(dadosFormatados);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Custos por SKU");

      const dataHoje = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(workbook, `base_custos_skus_${dataHoje}.xlsx`);
    } catch (err: any) {
      alert("Erro ao baixar custos: " + err.message);
    } finally {
      setLoadingDownloadCustos(false);
    }
  };

  /**
   * Lê a seleção do campo de arquivo: abre os .zip (no navegador), separa as planilhas do resto e monta o aviso de ignorados.
   * O campo é limpo na hora (os arquivos já estão copiados), para dar para escolher a mesma coisa de novo.
   */
  const prepararSelecao = async (entrada: HTMLInputElement) => {
    const brutos = Array.from(entrada.files || []);
    try { entrada.value = ""; } catch { /* ignora */ }
    const exp = await expandirZips(brutos);
    const sel = selecionarPlanilhas(exp.arquivos);
    const aviso = [textoIgnorados(sel.ignorados), ...exp.avisos.map((a) => `⚠️ ${a}`)].filter(Boolean).join("\n");
    return { arquivos: sel.planilhas, ignorados: sel.ignorados, avisosZip: exp.avisos, aviso, vazia: brutos.length === 0 };
  };
  const avisoSemPlanilha = (aviso: string) => `Nenhuma planilha encontrada na seleção.${aviso ? `\n${aviso}` : ""}\nFormatos aceitos: xlsx, xls, ods, csv, tsv e txt (também dentro de pastas e arquivos .zip).`;

  const handleSubirFaturados = async (e: ChangeEvent<HTMLInputElement>) => {
    setLoading(true);
    try {
      const sel = await prepararSelecao(e.target);
      const arquivos = sel.arquivos, avisoIgnorados = sel.aviso;
      if (sel.vazia) return;
      if (arquivos.length === 0) { alert(avisoSemPlanilha(avisoIgnorados)); return; }
      // Com mais de um arquivo o mês escolhido na tela não serve (valeria para todos): cada pedido vai para o mês da data da NF-e
      const modoNota = variosMeses || arquivos.length > 1;
      const idxId = letraParaIndice(colunaIdFaturados);
      const idxData = letraParaIndice(colunaDataFaturados);

      const registros = [];
      const porId = new Map<string, { id_pedido: string; data_faturamento: string; mes_referencia: string }>();   // vários meses: um registro por pedido
      let semData = 0, duplicados = 0;
      const porArquivo: string[] = [];
      for (const file of arquivos) {
        const json = await lerArquivoComoLinhas(file);   // qualquer formato: xlsx, xls, csv, txt...
        let pedidosDoArquivo = 0, semDataDoArquivo = 0;
        for (let i = 1; i < json.length; i++) {
          const row = json[i];
          if (!row) continue;
          const rawObs = idxId >= 0 && row[idxId] !== undefined ? String(row[idxId]).trim() : '';

          const pedidoId = extrairIdPedidoDaObservacao(rawObs);

          const dataFaturamento = paraDataIso(row[idxData]);

          if (pedidoId && modoNota) {
            // o mês vem da data da NF-e; sem data válida não dá para saber o mês, então a linha fica de fora
            const mesDaNota = dataFaturamento ? rotuloMesDaData(dataFaturamento) : "";
            if (!mesDaNota) { semData++; semDataDoArquivo++; continue; }
            const idN = normalizarIdPedido(pedidoId);
            const ant = porId.get(idN);
            pedidosDoArquivo++;
            if (ant) { duplicados++; if (dataFaturamento >= ant.data_faturamento) continue; }   // pedido com mais de uma NF (ou em dois arquivos): vale a mais antiga
            porId.set(idN, { id_pedido: idN, data_faturamento: dataFaturamento, mes_referencia: mesDaNota });
            continue;
          }

          if (pedidoId) {
            registros.push({
              id_pedido: normalizarIdPedido(pedidoId),
              data_faturamento: dataFaturamento || new Date().toISOString().slice(0, 10),
              mes_referencia: mesAlvoDash
            });
          }
        }
        porArquivo.push(`• ${caminhoDoArquivo(file)}: ${pedidosDoArquivo} pedido${pedidosDoArquivo === 1 ? "" : "s"}${semDataDoArquivo ? ` (${semDataDoArquivo} sem data de NF válida)` : ""}`);
      }

      if (modoNota) {
        // Cada pedido vai para o mês da data da NF-e. Troca só os pedidos que vieram nas planilhas (não apaga o resto de nenhum mês),
        // então dá para reenviar a planilha sem duplicar e sem perder o que já estava salvo.
        const lista = Array.from(porId.values());
        const ids = lista.map((r) => r.id_pedido);
        for (let i = 0; i < ids.length; i += 150) {
          const { error } = await supabase.from('faturados').delete().in('id_pedido', ids.slice(i, i + 150));
          if (error) throw new Error("ao limpar os faturados antigos: " + error.message);
        }
        for (let i = 0; i < lista.length; i += 500) {
          const { error } = await supabase.from('faturados').insert(lista.slice(i, i + 500));
          if (error) throw new Error("ao gravar os faturados: " + error.message);
        }
        await refazerFaturadosDaGca();
        const porMes = new Map<string, number>();
        lista.forEach((r) => porMes.set(r.data_faturamento.slice(0, 7), (porMes.get(r.data_faturamento.slice(0, 7)) || 0) + 1));
        const linhasMes = Array.from(porMes.entries()).sort().map(([k, n]) => `• ${MESES_NOMES[k.slice(5, 7)]} de ${k.slice(0, 4)}: ${n} pedido${n === 1 ? "" : "s"}`);
        alert([`✅ Faturados salvos, cada pedido no mês da data da NF-e (${lista.length} pedidos):`, ...linhasMes,
          ...(arquivos.length > 1 ? [`📎 ${arquivos.length} arquivos lidos:`, ...porArquivo] : []),
          ...(duplicados > 0 ? [`• ${duplicados} linha(s) repetidas do mesmo pedido: valeu a NF mais antiga.`] : []),
          ...(semData > 0 ? [`⚠️ ${semData} linha(s) sem data de NF válida na coluna ${colunaDataFaturados}: ficaram de fora.`] : []),
          ...(avisoIgnorados ? [avisoIgnorados] : []),
          "Agora suba as vendas de cada canal (Passo 2); pode escolher várias planilhas de uma vez."].join("\n"));
        return;
      }

      if (registros.length > 0) {
        await supabase.from('faturados').delete().eq('mes_referencia', mesAlvoDash);
        for (let i = 0; i < registros.length; i += 500) {
          await supabase.from('faturados').insert(registros.slice(i, i + 500));
        }
        await refazerFaturadosDaGca();
      }

      alert(`✅ Faturados salvos na tabela 'faturados' (${mesAlvoDash})!\nTotal: ${registros.length} pedidos identificados.${avisoIgnorados ? `\n${avisoIgnorados}` : ""}`);
    } catch (err: any) {
      alert("Erro ao importar Faturados: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Importa as vendas de UM mês de competência a partir das linhas já lidas da planilha. Só entram os pedidos faturados naquele mês
   * (pela tabela de faturados ou pela Nota Fiscal da planilha). O envio de vários meses chama isto uma vez por mês.
   */
  const importarVendasMes = async (file: File, json: any[][], ctx: { mesAlvoDash: string; mesUpload: string; anoUpload: string; pularFull?: boolean }): Promise<ResultadoVendasMes> => {
    const { mesAlvoDash, mesUpload, anoUpload } = ctx;
    const idsVistos = new Set<string>();
    const avisosNotasFaturados: string[] = [];   // por que não deu para atualizar os faturados pelas notas do Tiny (aparece no resumo)
    {
        const canalNorm = canalAlvoDash.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const isFisico = ehCanalClube(canalAlvoDash);
        const isML = canalNorm.includes("mercado livre");
        const isAmazon = canalNorm.includes("amazon");
        const isSite = canalNorm.includes("site");

        // Mercado Livre: a mesma planilha alimenta o relatório do Full (pedidos "Mercado Envios Full") e a base das recomendações.
        // Os pedidos do Full têm nota fiscal própria (não aparecem nos faturados), então entram sem exigir faturamento.
        let msgFull = "";
        if (isML && !ctx.pularFull) {
          try {
            const matrizFull = await lerArquivoComoMatriz(file);
            const rFull = await alimentarFullPeloUpload(supabase, { canal: canalAlvoDash, mes: mesDoFull(mesUpload, anoUpload), matriz: matrizFull });
            if (rFull.texto) msgFull = `• ${rFull.texto}`;
          } catch (errFull: any) { msgFull = `• Full: não consegui atualizar (${errFull?.message || errFull}).`; }
        }

        // Status (cancelado), Nota Fiscal e Data do pedido configurados para este canal
        const cfgI = cfgImportAtual;
        let idxStatus = letraParaIndice(cfgI.colStatus);
        let idxNF = letraParaIndice(cfgI.colNF);
        let idxDataPed = letraParaIndice(cfgI.colData);

        // Site (Wake): a planilha traz os títulos "Pedido Id", "Situacao - Nome", "Nota Fiscal", "Data", "Produto - SKU".
        // Eles valem mais que as letras salvas (que podem estar vazias ou antigas): se o título existir, usa a coluna dele.
        const cabWake = isSite && json.length ? json[0] : undefined;
        const wIdPedido = acharColunaPorCabecalho(cabWake, ["pedido id"]);
        const wStatus = acharColunaPorCabecalho(cabWake, ["situacao - nome"]);
        const wNF = acharColunaPorCabecalho(cabWake, ["nota fiscal"]);
        const wData = acharColunaPorCabecalho(cabWake, ["data"]);
        const wSku = acharColunaPorCabecalho(cabWake, ["produto - sku"]);
        const ehWake = isSite && wIdPedido >= 0 && wNF >= 0 && wSku >= 0;
        if (ehWake) {
          if (wStatus >= 0) idxStatus = wStatus;
          idxNF = wNF;
          if (wData >= 0) idxDataPed = wData;
        }
        const textoCancel = textoSemAcento(cfgI.textoCancelado || "cancel");
        const novosFaturados = new Map<string, any>();      // pedidos faturados pela Nota Fiscal da própria planilha (Site)
        const exemplosDescartados: string[] = [];
        let foraDoMesData = 0;
        const hojeIso = new Date().toISOString().slice(0, 10);

        // antes de cruzar: faturados = notas do Tiny já guardadas (pedido + data da NF-e) + o que veio de planilha. Assim as vendas de hoje entram sem esperar o agendador.
        const falhaNotas = await atualizarFaturadosDasNotas();
        if (falhaNotas) avisosNotasFaturados.push(falhaNotas);
        const faturadosBanco = await fetchTodosRegistros('faturados', 'id_pedido', 'mes_referencia', mesAlvoDash);
        
        const idsFaturadosSet = new Set<string>();
        const idsFaturadosSemTracos = new Set<string>();

        faturadosBanco.forEach((f: any) => {
          const idLimpo = normalizarIdPedido(f.id_pedido);
          if (idLimpo) {
            idsFaturadosSet.add(idLimpo);
            idsFaturadosSemTracos.add(idLimpo.replace(/[^A-Z0-9]/g, ''));
          }
        });
        
        if (!isFisico && idsFaturadosSet.size === 0 && idxNF < 0) {
          return {
            texto: `⚠️ ATENÇÃO: Nenhum pedido faturado encontrado na tabela 'faturados' para o mês [${mesAlvoDash}]. Os faturados vêm do Tiny: clique em “Puxar do Tiny agora” no Passo 1 para esse mês (ou suba a planilha de NF-e de contingência, ou informe a coluna da Nota Fiscal nesta planilha).${msgFull ? `\n\n${msgFull}` : ""}${avisosNotasFaturados.length ? ` Motivo ao ler as notas do Tiny: ${avisosNotasFaturados[0]}.` : ""}`,
            importados: 0, cancelados: 0, descartados: 0, foraDoMes: 0, vistos: idsVistos, entraram: new Set<string>(), semFaturados: true,
          };
        }

        const regraData = await buscarRegraDoCanal(canalAlvoDash);   // inclui o que o canal herda do canal-base (TikTok GCA ← TikTok)

        const custosBanco = await fetchTodosRegistros('tabela_custos_skus', 'sku, produto, custo_unitario');
        const mapaProdutos = new Map();
        const custosLivesMap = new Map<string, any>();
        const skusBaseSet = new Set();
        custosBanco.forEach((c: any) => {
          const sNorm = normalizarSku(c.sku);
          const pVal = String(c.produto || "").trim();
          if (sNorm) {
            mapaProdutos.set(sNorm, pVal);
            skusBaseSet.add(sNorm);
          }
          const sLive = normalizarSkuLive(c.sku);
          if (sLive) custosLivesMap.set(sLive, c);
        });

        const colIdDef = regraData?.col_id_pedido || 'A';
        const colSkuDef = regraData?.col_sku || regraData?.coluna_sku || (isML ? 'E' : (isAmazon ? 'L' : 'B'));
        const colPdvDef = regraData?.col_pdv || regraData?.col_preco_venda || (isML ? 'I' : (isAmazon ? 'Q' : 'P'));
        const colQtdDef = regraData?.col_quantidade || regraData?.coluna_quantidade || (isML ? 'H' : (isAmazon ? 'O' : 'O'));
        const colCupomDef = String(regraData?.col_cupom || '').trim();   // cupom / benefício da plataforma (opcional)
        const colRepasseDef = regraData?.col_repasse || regraData?.col_estado || (isML ? 'T' : '');
        const formulaExcel = regraData?.formula_excel || '';

        const idxId = ehWake ? wIdPedido : letraParaIndice(colIdDef);
        const idxSku = ehWake ? wSku : letraParaIndice(colSkuDef);
        // ML: nas linhas de "Pacote de N produtos" só a linha de cima traz a receita e o Total; as linhas dos itens vêm sem valor,
        // só com o "Preço unitário de venda do anúncio". Essa coluna é usada para repartir a receita do pacote entre os itens.
        const idxPrecoUnitAnuncio = isML
          ? (() => { const k = acharColunaPorCabecalho(json[5], ["preco unitario de venda do anuncio (brl)"]); return k >= 0 ? k : letraParaIndice("AC"); })()
          : -1;
        const mesesDosPedidos = new Map<string, number>();   // mês (aaaa-mm) da data do pedido -> nº de pedidos com Nota Fiscal
        // Centauro: a coluna D da planilha é a data de criação; o nome do produto está em "NomeProduto" (col. M).
        // Sem isso a lista de pendentes mostrava a data no lugar do produto e não dava para saber o que era cada venda sem SKU.
        const idxNomeCentauro = canalNorm.includes("centauro") ? acharColunaPorCabecalho(json[0], ["nomeproduto", "nome do produto"]) : -1;
        const idxDescricao = !regraData?.col_descricao && idxNomeCentauro >= 0
          ? idxNomeCentauro
          : letraParaIndice(regraData?.col_descricao || (isAmazon ? 'K' : (isSite ? 'BE' : (canalNorm.includes("centauro") ? 'M' : 'D'))));

        // Lives: a mesma planilha de vendas alimenta a aba Lives. Só entram as linhas faturadas (as mesmas que viram venda aqui),
        // não canceladas, cujo "modal de venda" indica live; o vendedor vem da coluna configurada na aba Lives.
        const { data: cfgLivesRows } = await supabase.from('config_regras_tiny').select('campo, coluna').like('campo', 'live_%');
        const { data: regrasLivesRows } = await supabase.from('config_regras_canais').select('canal, formula_excel, col_pdv');
        const cfgLivesBase = montarConfigLives(cfgLivesRows, regrasLivesRows);
        const cfgLives = ehCanalDasLives(cfgLivesBase, canalAlvoDash) ? cfgLivesBase : null;
        // Data e hora do pedido: confere se a coluna configurada traz datas; se não, acha a coluna certa pelo título ou pelo conteúdo.
        const colDataLive = cfgLives ? detectarColunaDataLive(json, cfgLives.colData) : null;
        if (cfgLives && colDataLive) cfgLives.colData = colDataLive.letra;
        const livesNovas: any[] = [];
        const modaisVistos = new Map<string, number>();

        // Afiliados: a mesma planilha traz o método de venda (ex.: LIVE, Videos) e o afiliado (Creator Handle). Só as linhas aprovadas
        // (as mesmas que viram venda aqui, sem canceladas) entram; as colunas ficam em Adsense > (canal) > Afiliados.
        const cfgAfil = await carregarCfgAfiliados(supabase, canalAlvoDash);
        const afil = new AcumuladorAfiliados(cfgAfil, json[0]);

        const novasVendas = [];
        let totalImportados = 0;
        let ignoradosForaDoMes = 0;

        let ignoradosTotalClube = 0;
        let totalCancelados = 0;

        // Clubes: a ÚLTIMA linha com valores é o total (soma) da planilha e nunca entra nas vendas
        let ultimaLinhaComValor = -1;
        const colsRelevantes: number[] = [];
        if (isFisico) {
          [colIdDef, colSkuDef, colPdvDef, colQtdDef, colRepasseDef, formulaExcel].forEach((c) => {
            if (/^[A-Za-z]{1,3}$/.test(String(c || "").trim())) colsRelevantes.push(letraParaIndice(String(c).trim()));
          });
          if (idxDescricao >= 0) colsRelevantes.push(idxDescricao);
          for (let r = json.length - 1; r >= 1; r--) {
            const rw = json[r];
            if (rw && colsRelevantes.some((c) => c >= 0 && celulaTemValor(rw[c]))) { ultimaLinhaComValor = r; break; }
          }
        }

        let i = isML ? 6 : 1;

        while (i < json.length) {
          const row = json[i];
          if (!row || row.length === 0) {
            i++;
            continue;
          }

          if (isFisico) {
            if (i === ultimaLinhaComValor) { ignoradosTotalClube++; i++; continue; }
            if (!colsRelevantes.some((c) => c >= 0 && celulaTemValor(row[c]))) { i++; continue; }   // linha sem nenhum valor
          }

          let rawId = idxId >= 0 && row[idxId] !== undefined ? String(row[idxId]).trim() : '';

          if (isFisico && !rawId) {
            rawId = `${canalAlvoDash.replace(/\s+/g, '').toUpperCase()}-${i}`;
          }

          if (!rawId) {
            i++;
            continue;
          }

          const idFormatado = normalizarIdPedido(rawId);
          const idSemTracos = idFormatado.replace(/[^A-Z0-9]/g, '');
          idsVistos.add(idFormatado);

          if (!isFisico) {
            const noBanco = idsFaturadosSet.has(idFormatado) || idsFaturadosSemTracos.has(idSemTracos);
            const comNF = idxNF >= 0 && celulaTemValor(row[idxNF]);
            if (!noBanco && !comNF) {
              ignoradosForaDoMes++;
              if (exemplosDescartados.length < 6 && !exemplosDescartados.includes(idFormatado)) exemplosDescartados.push(idFormatado);
              i++;
              continue;
            }
            if (!noBanco && comNF) {
              // Faturado pela Nota Fiscal da própria planilha: só entra se a data do pedido estiver no mês escolhido
              const dataIso = idxDataPed >= 0 ? paraDataIso(row[idxDataPed]) : "";
              if (dataIso) mesesDosPedidos.set(dataIso.slice(0, 7), (mesesDosPedidos.get(dataIso.slice(0, 7)) || 0) + 1);
              if (dataIso && dataIso.slice(0, 7) !== `${anoUpload}-${mesUpload}`) { foraDoMesData++; i++; continue; }
              if (!novosFaturados.has(idFormatado)) novosFaturados.set(idFormatado, { id_pedido: idFormatado, data_faturamento: dataIso || hojeIso, mes_referencia: mesAlvoDash });
            }
          }

          const statusTxt = idxStatus >= 0 ? textoSemAcento(row[idxStatus]) : "";
          const cancelado = idxStatus >= 0 && !!textoCancel && statusTxt.includes(textoCancel);
          if (cancelado) totalCancelados++;

          if (cfgLives && !cancelado) {
            const ll = lerLinhaLive(row, cfgLives);
            if (ll.sku) {
              const chaveModal = ll.modal || "(vazio)";
              modaisVistos.set(chaveModal, (modaisVistos.get(chaveModal) || 0) + 1);
              if (ehModalLive(ll.modal, cfgLives.textoLive)) {
                livesNovas.push({
                  ...montarRegistroLive(ll, cfgLives, custosLivesMap.get(normalizarSkuLive(ll.sku))),
                  canal: canalAlvoDash, mes_referencia: mesAlvoDash, id_pedido: idFormatado,
                });
              }
            }
          }

          const descRaw = idxDescricao >= 0 && row[idxDescricao] !== undefined ? String(row[idxDescricao]).trim() : '';

          if (isML && descRaw.toLowerCase().includes("pacote de") && descRaw.toLowerCase().includes("produtos")) {
            const match = descRaw.match(/\d+/);
            const qtdItensNoPacote = match ? parseInt(match[0], 10) : 0;
            
            if (qtdItensNoPacote > 0) {
              const pdvPrincipal = avaliarExpressaoOuColuna(colPdvDef, row);
              let repasseTotal = 0;

              if (formulaExcel) {
                repasseTotal = avaliarExpressaoOuColuna(formulaExcel, row, { PDV: pdvPrincipal, QTD: 1 });
              } else if (colRepasseDef) {
                repasseTotal = avaliarExpressaoOuColuna(colRepasseDef, row, { PDV: pdvPrincipal, QTD: 1 });
              }
              if (repasseTotal <= 0) repasseTotal = Math.max(0, pdvPrincipal - (pdvPrincipal * 0.16));

              let subItens: { skuFinal: string; nome: any; pdvSub: number; qtdSub: number; peso: number; base: number }[] = [];
              let somaPdvSubItens = 0;

              for (let j = 1; j <= qtdItensNoPacote; j++) {
                const subRow = json[i + j];
                if (subRow) {
                  const skuSub = normalizarSku(subRow[idxSku >= 0 ? idxSku : 23]);
                  const pdvSub = parseSmartFloat(subRow[letraParaIndice(colPdvDef) >= 0 ? letraParaIndice(colPdvDef) : 8]);
                  const qtdSub = Number(subRow[letraParaIndice(colQtdDef) >= 0 ? letraParaIndice(colQtdDef) : 7] !== undefined ? subRow[letraParaIndice(colQtdDef)] : 1) || 1;
                  
                  const existe = skuSub && skusBaseSet.has(skuSub);
                  const skuFinal = existe ? skuSub : (skuSub || 'sem-sku');
                  const nome = existe ? mapaProdutos.get(skuSub) : 'Produto Carrinho';
                  
                  const precoUnitAnuncio = idxPrecoUnitAnuncio >= 0 ? parseSmartFloat(subRow[idxPrecoUnitAnuncio]) : 0;
                  somaPdvSubItens += (pdvSub * qtdSub);
                  subItens.push({ skuFinal, nome, pdvSub, qtdSub, peso: pdvSub * qtdSub, base: precoUnitAnuncio * qtdSub });
                }
              }

              // Itens sem valor próprio (ML): a receita do pacote (linha de cima) é repartida entre eles pelo preço do anúncio.
              // Sem isto o item entrava com venda R$ 0 e repasse cheio, e a margem passava de 100%.
              if (somaPdvSubItens <= 0 && pdvPrincipal > 0 && subItens.length > 0) {
                const somaBase = subItens.reduce((t, it) => t + it.base, 0);
                subItens.forEach((it) => {
                  const parte = somaBase > 0 ? it.base / somaBase : 1 / subItens.length;
                  it.pdvSub = Number((pdvPrincipal * parte).toFixed(2));
                  it.peso = it.pdvSub;
                });
                const resto = Number((pdvPrincipal - subItens.reduce((t, it) => t + it.pdvSub, 0)).toFixed(2));
                if (resto !== 0) { subItens[subItens.length - 1].pdvSub = Number((subItens[subItens.length - 1].pdvSub + resto).toFixed(2)); subItens[subItens.length - 1].peso = subItens[subItens.length - 1].pdvSub; }
                somaPdvSubItens = pdvPrincipal;
              }

              for (const item of subItens) {
                let repasseRateado = 0;
                if (somaPdvSubItens > 0) {
                  repasseRateado = repasseTotal * (item.peso / somaPdvSubItens);
                } else {
                  repasseRateado = repasseTotal / qtdItensNoPacote;
                }

                novasVendas.push({
                  id_pedido: idFormatado,
                  canal: canalAlvoDash,
                  mes_referencia: mesAlvoDash,
                  sku: item.skuFinal,
                  produto: item.nome,
                  quantidade: item.qtdSub,
                  preco_venda: item.pdvSub,
                  repasse_liquido: repasseRateado,
                  __cancelado: cancelado
                });
                totalImportados++;
              }

              i += (qtdItensNoPacote + 1);
              continue;
            }
          }

          const skuRaw = idxSku >= 0 && row[idxSku] !== undefined ? row[idxSku] : '';
          // Amazon: "-F", "-FBA" (e o que vier depois) e o "F"/"FBA" colado ao código não fazem parte do SKU
          const skuNorm = isAmazon ? limparSkuAmazon(skuRaw, skusBaseSet as Set<string>) : normalizarSku(skuRaw);

          const quantidade = Math.max(1, avaliarExpressaoOuColuna(colQtdDef, row) || 1);
          const precoVenda = avaliarExpressaoOuColuna(colPdvDef, row, { QTD: quantidade });

          if (isFisico && precoVenda <= 0 && !skuNorm) { i++; continue; }   // linha de clube sem valor nenhum

          const existeNaBase = skuNorm && skusBaseSet.has(skuNorm);
          const skuFinal = existeNaBase ? skuNorm : (skuNorm || 'sem-sku');
          const nomeProduto = existeNaBase ? mapaProdutos.get(skuNorm) : (descRaw || (skuRaw && isNaN(Number(skuRaw)) ? String(skuRaw).trim() : 'Produto Comercial'));

          let repasseLiquido = 0;
          if (formulaExcel && formulaExcel.trim()) {
            repasseLiquido = repasseDaFormula(formulaExcel, row, precoVenda, quantidade, colPdvDef, colQtdDef);
          } else if (colRepasseDef && colRepasseDef.trim()) {
            repasseLiquido = avaliarExpressaoOuColuna(colRepasseDef, row, { PDV: precoVenda, QTD: quantidade });
          }

          if (isFisico && repasseLiquido <= 0) {
            repasseLiquido = precoVenda;
          } else if (repasseLiquido <= 0 || (precoVenda > 0 && repasseLiquido > precoVenda * quantidade * 1.5)) {
            // O PDV da linha já é o valor total da linha (todas as unidades): não multiplica pela quantidade de novo.
            // (Antes, uma venda de 10 unidades sem Total no ML ganhava repasse 10x maior que o próprio valor da venda.)
            const taxaFallback = isAmazon ? 0.14 : 0.16;
            repasseLiquido = Math.max(0, precoVenda - (precoVenda * taxaFallback));
          }

          // Loja física: guarda o dia real da linha (a planilha não tem linha nos dias sem venda, então a posição da linha não serve de dia).
          // Só vale a data que cai no mês que está sendo enviado.
          let dataVendaClube = "";
          if (isFisico) {
            const dIso = paraDataIso(row[idxDataPed >= 0 ? idxDataPed : 0]);
            if (dIso && dIso.slice(0, 7) === `${anoUpload}-${mesUpload}`) dataVendaClube = dIso;
          }

          novasVendas.push({
            id_pedido: idFormatado,
            canal: canalAlvoDash,
            mes_referencia: mesAlvoDash,
            ...(dataVendaClube ? { data_venda: dataVendaClube } : {}),
            sku: skuFinal,
            produto: nomeProduto,
            quantidade: quantidade,
            preco_venda: precoVenda,
            repasse_liquido: repasseLiquido,
            ...(colCupomDef ? { cupom: Math.max(0, avaliarExpressaoOuColuna(colCupomDef, row, { PDV: precoVenda, QTD: quantidade }) || 0) } : {}),
            __cancelado: cancelado
          });
          if (!cancelado) afil.add(row, idFormatado, precoVenda, quantidade, skuFinal, existeNaBase ? String(mapaProdutos.get(skuNorm) || "") : "");
          totalImportados++;

          i++;
        }

        // Site (Wake): "Valor do Pedido" e "Quantidade de Produtos" se repetem em cada item do pedido.
        // Quando todos os itens do mesmo pedido trazem o mesmo valor, ele é dividido entre os itens (não soma em dobro).
        if (isSite) {
          const grupos = new Map<string, any[]>();
          novasVendas.forEach((v: any) => grupos.set(v.id_pedido, [...(grupos.get(v.id_pedido) || []), v]));
          grupos.forEach((linhas) => {
            const n = linhas.length;
            if (n < 2) return;
            const todosIguais = (campo: string) => linhas.every((l) => Math.abs(Number(l[campo]) - Number(linhas[0][campo])) < 0.005);
            // O último item fica com o centavo que sobra, para a soma bater exatamente com o valor do pedido
            const ratear = (campo: string) => {
              const total = Number(linhas[0][campo]);
              const parte = Number((total / n).toFixed(2));
              linhas.forEach((l, idx) => { l[campo] = idx === n - 1 ? Number((total - parte * (n - 1)).toFixed(2)) : parte; });
            };
            if (todosIguais("preco_venda") && linhas[0].preco_venda > 0) ratear("preco_venda");
            if (todosIguais("repasse_liquido") && linhas[0].repasse_liquido > 0) ratear("repasse_liquido");
            if (todosIguais("quantidade") && linhas[0].quantidade >= n && linhas[0].quantidade % n === 0) linhas.forEach((l) => { l.quantidade = l.quantidade / n; });
          });
        }

        let canceladosGravados = 0;
        let msgLives = "";
        let msgAfil = "";
        let avisoCadastro = "";
        if (novasVendas.length > 0) {
          // SKUs vendidos que ainda não constam na base de cadastrados entram lá (estoque 0, sem mexer nos que já existem)
          const regCad = await registrarSkusNaBaseCadastrada(novasVendas.map((v: any) => v.sku));
          avisoCadastro = linhaAvisoCadastro(regCad);

          const vendasGravar = novasVendas.map(({ __cancelado, ...v }: any) => v);
          await supabase.from('vendas_canais').delete().eq('canal', canalAlvoDash).eq('mes_referencia', mesAlvoDash);
          for (let k = 0; k < vendasGravar.length; k += 500) {
            const { error } = await supabase.from('vendas_canais').insert(vendasGravar.slice(k, k + 500));
            if (error) throw error;
          }

          // Cancelados do canal/mês: refeitos a cada upload. O dashboard abate receita, repasse, CMV e frete deles.
          const { error: erroLimpaCanc } = await supabase.from('cancelados').delete().eq('canal', canalAlvoDash).eq('mes_referencia', mesAlvoDash);
          if (erroLimpaCanc) throw new Error("tabela 'cancelados': " + erroLimpaCanc.message);
          const listaCancelados = novasVendas.filter((v: any) => v.__cancelado).map((v: any) => ({
            canal: canalAlvoDash, mes_referencia: mesAlvoDash, id_pedido: v.id_pedido, sku: v.sku, quantidade: v.quantidade, valor: v.preco_venda,
          }));
          for (let k = 0; k < listaCancelados.length; k += 500) {
            const { error } = await supabase.from('cancelados').insert(listaCancelados.slice(k, k + 500));
            if (error) throw new Error("tabela 'cancelados': " + error.message);
          }
          canceladosGravados = listaCancelados.length;

          // Lives do canal/mês: refeitas a cada upload de vendas. As linhas antigas (subidas à mão na aba Lives, sem canal nem mês)
          // só saem quando esta planilha traz vendas de live, para não duplicar nem perder o histórico por engano.
          if (cfgLives) {
            try {
              const { error: erroLimpaLives } = await supabase.from('vendas_lives_separadas').delete().eq('canal', canalAlvoDash).eq('mes_referencia', mesAlvoDash);
              if (erroLimpaLives) throw erroLimpaLives;
              if (livesNovas.length > 0) {
                const { error: erroLimpaAntigas } = await supabase.from('vendas_lives_separadas').delete().is('mes_referencia', null);
                if (erroLimpaAntigas) throw erroLimpaAntigas;
                for (let k = 0; k < livesNovas.length; k += 500) {
                  const { error } = await supabase.from('vendas_lives_separadas').insert(livesNovas.slice(k, k + 500));
                  if (error) throw error;
                }
              }
              const vendedores = new Set(livesNovas.map((v: any) => v.vendedor).filter(Boolean));
              const topModais = Array.from(modaisVistos.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m, n]) => `${m} (${n})`).join(", ");
              msgLives = `• Lives (coluna ${cfgLives.colModal} contém "${cfgLives.textoLive}"): ${livesNovas.length} linhas, ${vendedores.size} vendedor(es) pela coluna ${cfgLives.colVendedor}. Modais encontrados: ${topModais || "nenhum"}.`;
              const comData = livesNovas.filter((v: any) => v.data_hora).length;
              const comHora = livesNovas.filter((v: any) => /\d{1,2}:\d{2}/.test(String(v.data_hora || ""))).length;
              msgLives += ` Data e hora do pedido lidas da coluna ${cfgLives.colData}${colDataLive && colDataLive.origem !== "configurada" ? " (achada automaticamente)" : ""}: ${comData} com data, ${comHora} com hora.`;
              if (livesNovas.length > 0 && comData < livesNovas.length) msgLives += " ⚠️ Há vendas sem data: confira a coluna de data em Lives > Configurações.";
              if (livesNovas.length === 0) msgLives += " Nenhuma venda de live: confira a coluna e o texto em Lives > Configurações.";
            } catch (errLives: any) {
              msgLives = `⚠️ As vendas foram salvas, mas as lives não: ${errLives?.message || errLives}`;
            }
          }

          // Afiliados do canal/mês: refeitos a cada upload de vendas (só se as colunas de método/afiliado estiverem configuradas)
          if (afil.ativo) {
            try {
              const res = afil.resultado();
              const erroAfil = await salvarVendasAfiliados(supabase, canalAlvoDash, `${anoUpload}-${String(mesUpload).padStart(2, "0")}`, res);
              if (erroAfil) throw new Error(erroAfil);
              const an = analisarAfiliados(res, cfgAfil);
              msgAfil = `• Afiliados (método na coluna ${cfgAfil.colConteudo || "—"}, afiliado na coluna ${cfgAfil.colAfiliado || "—"}): ${res.pedidos} pedido(s) aprovado(s), sendo ${an.afiliados.pedidos} de ${an.afiliados.quantos} afiliado(s)${an.afiliados.semComissao ? ` (${an.afiliados.semComissao} sem comissão definida)` : ""}. Veja em Relatórios > Afiliados.`;
            } catch (errAfil: any) {
              msgAfil = `⚠️ As vendas foram salvas, mas os afiliados não: ${errAfil?.message || errAfil}`;
            }
          }

          // Pedidos faturados pela Nota Fiscal da planilha (Site) passam a constar em 'faturados' para o dashboard enxergá-los
          const idsNovos = Array.from(novosFaturados.keys());
          for (let k = 0; k < idsNovos.length; k += 100) {
            await supabase.from('faturados').delete().eq('mes_referencia', mesAlvoDash).in('id_pedido', idsNovos.slice(k, k + 100));
          }
          const regsFat = Array.from(novosFaturados.values());
          for (let k = 0; k < regsFat.length; k += 500) {
            const { error } = await supabase.from('faturados').insert(regsFat.slice(k, k + 500));
            if (error) throw error;
          }
        }

        const linhasMsg = [
          `✅ Vendas salvas em 'vendas_canais' (${mesAlvoDash})!`,
          `• Canal: ${canalAlvoDash} ${isFisico ? '(Loja Física)' : ''}`,
          `• Importados com sucesso: ${totalImportados} itens`,
        ];
        if (idxStatus >= 0) linhasMsg.push(`• Cancelados (abatidos no dashboard): ${canceladosGravados}`);
        linhasMsg.push(`• Descartados (${idxNF >= 0 ? 'sem faturamento nem Nota Fiscal' : 'não faturados'}): ${ignoradosForaDoMes}${exemplosDescartados.length ? ` (ex.: ${exemplosDescartados.join(', ')})` : ''}`);
        if (avisosNotasFaturados.length) linhasMsg.push(`⚠️ Não consegui atualizar os faturados pelas notas do Tiny (${avisosNotasFaturados[0]}). Pedidos com nota só dos últimos dias podem ter ficado de fora: puxe do Tiny no Passo 1 e reenvie.`);
        if (novosFaturados.size > 0) linhasMsg.push(`• Faturados registrados pela Nota Fiscal da planilha: ${novosFaturados.size}`);
        if (foraDoMesData > 0) linhasMsg.push(`• Fora do mês escolhido (pela data do pedido): ${foraDoMesData}`);
        if (isFisico) linhasMsg.push(`• Linha de total da planilha ignorada: ${ignoradosTotalClube > 0 ? 'sim' : 'não encontrada'}`);
        if (avisoCadastro) linhasMsg.push(avisoCadastro);
        if (msgLives) linhasMsg.push(msgLives);
        if (msgAfil) linhasMsg.push(msgAfil);
        if (msgFull) linhasMsg.push(msgFull);
        if (foraDoMesData > 0 && mesesDosPedidos.size > 0) {
          const lista = Array.from(mesesDosPedidos.entries()).sort().map(([k, n]) => `${nomeDoMes(k)} (${n})`).join(", ");
          linhasMsg.push(`• Meses encontrados nas datas dos pedidos: ${lista}. O mês escolhido nesta tela é ${nomeDoMes(`${anoUpload}-${mesUpload}`)}. Se a planilha for de outro mês, troque o mês acima e envie de novo.`);
        }
        if (totalImportados === 0) {
          const motivos: string[] = [];
          if (foraDoMesData > 0) motivos.push(`os pedidos são de outro mês que o escolhido (${foraDoMesData})`);
          if (ignoradosForaDoMes > 0) motivos.push(`${ignoradosForaDoMes} linha(s) sem faturamento${idxNF >= 0 ? " nem Nota Fiscal" : ""}${isSite && idxNF < 0 ? " — a coluna da Nota Fiscal não foi encontrada: preencha 'Col. Nota Fiscal'" : ""}`);
          linhasMsg.push(`⚠️ Nada foi importado${motivos.length ? ": " + motivos.join("; ") : ""}. Confira a coluna do ID do pedido (${isSite && ehWake ? "Pedido Id" : colIdDef}) e se os faturados do mês foram subidos antes.`);
        }
        if (isSite && ehWake) linhasMsg.push(`• Colunas lidas pelo título da planilha Wake: Pedido Id, Produto - SKU, Nota Fiscal${wStatus >= 0 ? ", Situacao - Nome" : ""}${wData >= 0 ? ", Data" : ""}.`);
        return {
          texto: linhasMsg.join("\n"), importados: totalImportados, cancelados: canceladosGravados, descartados: ignoradosForaDoMes, foraDoMes: foraDoMesData,
          vistos: idsVistos, entraram: new Set<string>(novasVendas.map((v: any) => String(v.id_pedido))), semFaturados: false,
        };
    }
  };

  /**
   * Vários meses de uma vez: a planilha inteira é cruzada com os faturados de cada mês (que o Passo 1 gravou pela data da NF-e) e cada
   * pedido entra no mês da sua NF-e. A importação de um mês é a mesma de sempre, rodada uma vez por mês: um mês sem pedidos nesta
   * planilha não é apagado nem alterado.
   */
  const importarVendasVariosMeses = async (file: File, json: any[][]): Promise<string> => {
    const canalNorm = canalAlvoDash.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (ehCanalClube(canalAlvoDash)) return "⚠️ Loja física (clubes) não tem Nota Fiscal para decidir o mês. Desligue 'Vários meses de uma vez' e envie mês a mês.";
    // Site (Wake): o faturamento vem da Nota Fiscal da própria planilha, e o mês é o da data do pedido (testa todos os meses do ano escolhido)
    const usaNFDaPlanilha = !!String(cfgImportAtual.colNF || "").trim() || canalNorm.includes("site");
    const ano = Number(anoUpload);
    const candidatos: { mm: string; aa: number; rotulo: string }[] = [];
    for (const aa of usaNFDaPlanilha ? [ano] : [ano - 1, ano]) for (let m = 1; m <= 12; m++) { const mm = String(m).padStart(2, "0"); candidatos.push({ mm, aa, rotulo: `${MESES_NOMES[mm]} de ${aa}` }); }

    const meses: typeof candidatos = [];
    for (const c of candidatos) {
      if (usaNFDaPlanilha) { meses.push(c); continue; }
      const { count, error } = await supabase.from('faturados').select('id', { count: 'exact', head: true }).eq('mes_referencia', c.rotulo);
      if (error) throw new Error("ao conferir os faturados: " + error.message);
      if ((count || 0) > 0) meses.push(c);
    }
    if (meses.length === 0) return "⚠️ Não há faturados salvos para cruzar. Puxe os faturados do Tiny no Passo 1 (um mês de cada vez) ou, se a API falhar, suba as NF-e em planilha antes das vendas.";

    const linhas: string[] = [];
    const vistos = new Set<string>(), entraram = new Set<string>();
    let totalItens = 0, totalCancelados = 0, mesesComVendas = 0;
    for (const c of meses) {
      setProgressoMeses(`Importando ${c.rotulo}…`);
      const r = await importarVendasMes(file, json, { mesAlvoDash: c.rotulo, mesUpload: c.mm, anoUpload: String(c.aa), pularFull: true });
      r.vistos.forEach((id) => vistos.add(id)); r.entraram.forEach((id) => entraram.add(id));
      if (r.importados > 0) {
        mesesComVendas++; totalItens += r.importados; totalCancelados += r.cancelados;
        linhas.push(`• ${c.rotulo}: ${r.importados} itens${r.cancelados ? ` (${r.cancelados} cancelados)` : ""}`);
      }
    }
    setProgressoMeses("");
    const sem = Array.from(vistos).filter((id) => !entraram.has(id));
    const topo = totalItens === 0
      ? `⚠️ Nada foi importado em ${canalAlvoDash}. Confira se os faturados do mês foram puxados do Tiny no Passo 1 (ou enviados pela planilha de contingência) e a coluna do ID do pedido.`
      : `✅ Vendas de ${canalAlvoDash} importadas em ${mesesComVendas} mês(es), cada pedido no mês da sua NF-e: ${totalItens} itens${totalCancelados ? `, ${totalCancelados} cancelados (abatidos no dashboard)` : ""}.`;
    return [topo, ...linhas,
      `• Pedidos da planilha sem NF-e em nenhum mês (não entram, como sempre): ${sem.length}${sem.length ? ` (ex.: ${sem.slice(0, 6).join(", ")})` : ""}`,
      ...(canalNorm.includes("mercado livre") ? ["• Full do Mercado Livre: não foi atualizado neste envio de vários meses; para o Full, suba a planilha do mês corrente normalmente."] : []),
    ].join("\n");
  };

  // Clubes (sem Nota Fiscal): o mês de cada planilha não dá para deduzir sozinho, então a tela mostra a lista para o usuário conferir antes de gravar
  const [filaClube, setFilaClube] = useState<{ id: string; file: File; mm: string; aa: string; detectado: boolean }[]>([]);
  const [filaIgnorados, setFilaIgnorados] = useState<string[]>([]);
  useEffect(() => { setFilaClube([]); setFilaIgnorados([]); }, [canalAlvoDash]);   // a fila é de um canal só
  const mesesRepetidosFila = (() => {
    const cont = new Map<string, number>();
    filaClube.filter((f) => f.mm).forEach((f) => cont.set(`${f.aa}-${f.mm}`, (cont.get(`${f.aa}-${f.mm}`) || 0) + 1));
    return Array.from(cont.entries()).filter(([, n]) => n > 1).map(([k]) => `${MESES_NOMES[k.slice(5, 7)]} de ${k.slice(0, 4)}`);
  })();
  const filaCompleta = filaClube.length > 0 && filaClube.every((f) => !!f.mm) && mesesRepetidosFila.length === 0;

  const importarFilaClube = async () => {
    if (!filaCompleta) return;
    setLoading(true);
    const linhas: string[] = [];
    let precisaRecarregar = false;
    try {
      const ordem = filaClube.slice().sort((x, y) => `${x.aa}-${x.mm}`.localeCompare(`${y.aa}-${y.mm}`));
      for (const item of ordem) {
        const rotulo = `${MESES_NOMES[item.mm]} de ${item.aa}`;
        const nomeArq = caminhoDoArquivo(item.file);
        setProgressoMeses(`Importando ${nomeArq} (${rotulo})…`);
        try {
          const json = await lerArquivoComoLinhas(item.file);
          const r = await importarVendasMes(item.file, json, { mesAlvoDash: rotulo, mesUpload: item.mm, anoUpload: item.aa });
          if (!r.semFaturados) precisaRecarregar = true;
          linhas.push(r.importados > 0 ? `• ${rotulo} ← ${nomeArq}: ${r.importados} itens${r.cancelados ? ` (${r.cancelados} cancelados)` : ""}` : `⚠️ ${rotulo} ← ${nomeArq}: nada importado.\n${r.texto}`);
        } catch (err: any) {
          linhas.push(`⚠️ ${rotulo} ← ${nomeArq}: erro (${err?.message || err}). Os outros meses seguiram normalmente.`);
        }
      }
      alert([`Planilhas de ${canalAlvoDash} processadas (${ordem.length}):`, ...linhas, ...(filaIgnorados.length ? [textoIgnorados(filaIgnorados)] : [])].join("\n"));
      setFilaClube([]); setFilaIgnorados([]);
      if (precisaRecarregar) carregarVendasPendentes();
    } finally {
      setProgressoMeses("");
      setLoading(false);
    }
  };

  // Arquivos de layouts diferentes na mesma seleção (ex.: o zip do Magalu traz "pedidos" e "pacotes"): só um deles é o relatório de vendas
  const [escolhaLayout, setEscolhaLayout] = useState<{ grupos: { id: string; cabecalho: string[]; arquivos: File[] }[]; escolhido: string; aviso: string } | null>(null);
  useEffect(() => { setEscolhaLayout(null); }, [canalAlvoDash]);

  /** Agrupa os arquivos pelo cabeçalho (primeira linha) e diz quais grupos têm "SKU" na coluna de SKU configurada do canal. */
  const agruparPorLayout = async (arquivos: File[]) => {
    const regra = await buscarRegraDoCanal(canalAlvoDash);
    const n = normalizarCanal(canalAlvoDash);
    const letraSku = regra?.col_sku || regra?.coluna_sku || (n.includes("mercado livre") ? 'E' : (n.includes("amazon") ? 'L' : 'B'));
    const grupos = new Map<string, { id: string; cabecalho: string[]; arquivos: File[]; temSku: boolean }>();
    for (const f of arquivos) {
      const json = await lerArquivoComoLinhas(f);
      const cab = (json[0] || []).map((c: any) => String(c ?? "").trim());
      const assinatura = cab.map((c: string) => textoSemAcento(c)).join("|").slice(0, 600);
      const g = grupos.get(assinatura) || { id: `layout-${grupos.size + 1}`, cabecalho: cab, arquivos: [], temSku: false };
      if (g.arquivos.length === 0) {
        const idxSku = n.includes("site") ? acharColunaPorCabecalho(cab, ["produto - sku"]) : letraParaIndice(letraSku);
        g.temSku = idxSku >= 0 && textoSemAcento(cab[idxSku] || "").includes("sku");
      }
      g.arquivos.push(f);
      grupos.set(assinatura, g);
    }
    return Array.from(grupos.values());
  };

  /** modoNota: o mês de cada pedido vem da NF-e (vários arquivos escolhidos, ou "Vários meses" ligado), mesmo que sobre um arquivo só depois de separar os layouts. */
  const processarVendasArquivos = async (arquivos: File[], avisoIgnorados: string, modoNota: boolean) => {
    setLoading(true);
    try {
      if (modoNota || arquivos.length > 1 || variosMeses) {
        // Cada pedido entra no mês da sua NF-e, arquivo por arquivo (serve para planilha de um mês só ou de vários)
        const partes: string[] = [];
        for (let i = 0; i < arquivos.length; i++) {
          const file = arquivos[i];
          try {
            const json = await lerArquivoComoLinhas(file);
            setProgressoMeses(arquivos.length > 1 ? `Arquivo ${i + 1} de ${arquivos.length}: ${caminhoDoArquivo(file)}` : "");
            const texto = await importarVendasVariosMeses(file, json);
            partes.push(arquivos.length > 1 ? `━━ ${caminhoDoArquivo(file)} ━━\n${texto}` : texto);
          } catch (err: any) {
            partes.push(`━━ ${caminhoDoArquivo(file)} ━━\n⚠️ Erro: ${err?.message || err}. Os outros arquivos seguiram normalmente.`);
          }
        }
        alert(arquivos.length > 1 ? [`Vendas de ${canalAlvoDash}: ${arquivos.length} planilhas processadas, cada pedido no mês da sua NF-e.`, ...partes, ...(avisoIgnorados ? [avisoIgnorados] : [])].join("\n\n") : [partes[0], avisoIgnorados].filter(Boolean).join("\n\n"));
        carregarVendasPendentes();
      } else {
        const json = await lerArquivoComoLinhas(arquivos[0]);   // qualquer formato: xlsx, xls, csv, txt...
        const r = await importarVendasMes(arquivos[0], json, { mesAlvoDash, mesUpload, anoUpload });
        alert([r.texto, avisoIgnorados].filter(Boolean).join("\n\n"));
        if (!r.semFaturados) carregarVendasPendentes();
      }
    } catch (err: any) {
      alert("Erro ao cruzar e importar vendas: " + err.message);
    } finally {
      setProgressoMeses("");
      setLoading(false);
    }
  };

  const importarLayoutEscolhido = async () => {
    if (!escolhaLayout) return;
    const escolhido = escolhaLayout.grupos.find((g) => g.id === escolhaLayout.escolhido);
    if (!escolhido) return;
    const fora = escolhaLayout.grupos.filter((g) => g.id !== escolhido.id).flatMap((g) => g.arquivos);
    const avisoFora = fora.length ? `• Não importados (outro layout): ${fora.length} (ex.: ${fora.slice(0, 2).map(caminhoDoArquivo).join(", ")}${fora.length > 2 ? ", ..." : ""})` : "";
    const aviso = [escolhaLayout.aviso, avisoFora].filter(Boolean).join("\n");
    setEscolhaLayout(null);
    await processarVendasArquivos(escolhido.arquivos, aviso, true);
  };

  const handleSubirVendasCanal = async (e: ChangeEvent<HTMLInputElement>) => {
    setLoading(true);
    let arquivos: File[] = [], ignorados: string[] = [], avisosZip: string[] = [], avisoIgnorados = "", modoNota = false;
    try {
      const sel = await prepararSelecao(e.target);
      if (sel.vazia) { setLoading(false); return; }
      arquivos = sel.arquivos; ignorados = sel.ignorados; avisosZip = sel.avisosZip; avisoIgnorados = sel.aviso;
      modoNota = arquivos.length > 1;   // com vários arquivos escolhidos, cada pedido entra no mês da sua NF-e
      if (arquivos.length === 0) { alert(avisoSemPlanilha(avisoIgnorados)); setLoading(false); return; }

      // Vários arquivos de uma loja física: monta a lista com o mês detectado pelo nome (ou pelas pastas/zips) para o usuário conferir
      if (arquivos.length > 1 && ehCanalClube(canalAlvoDash)) {
        setFilaClube(arquivos.map((file, i) => {
          const d = mesNoNomeDoArquivo(file.name, anoUpload) || mesNoNomeDoArquivo(caminhoDoArquivo(file), anoUpload);
          return { id: `${i}-${caminhoDoArquivo(file)}`, file, mm: d?.mm || "", aa: d?.aa || anoUpload, detectado: !!d };
        }));
        setFilaIgnorados(ignorados);
        if (avisosZip.length) alert(avisosZip.map((a) => `⚠️ ${a}`).join("\n"));
        setLoading(false);
        return;
      }

      // E-commerce com vários arquivos: se forem de layouts diferentes, só um é o relatório de vendas
      if (arquivos.length > 1) {
        let grupos: Awaited<ReturnType<typeof agruparPorLayout>> = [];
        try { grupos = await agruparPorLayout(arquivos); } catch { grupos = []; }   // se não deu para ler um arquivo, segue: o erro aparece na importação dele
        if (grupos.length > 1) {
          const comSku = grupos.filter((g) => g.temSku);
          if (comSku.length === 1) {
            // só um layout tem a coluna de SKU do canal: é o de vendas; os outros ficam de fora e o aviso diz quais
            const fora = grupos.filter((g) => g !== comSku[0]).flatMap((g) => g.arquivos);
            avisoIgnorados = [avisoIgnorados, `• Não importados (layout sem a coluna de SKU de ${canalAlvoDash}): ${fora.length} (ex.: ${fora.slice(0, 2).map(caminhoDoArquivo).join(", ")}${fora.length > 2 ? ", ..." : ""})`].filter(Boolean).join("\n");
            arquivos = comSku[0].arquivos;
          } else {
            setEscolhaLayout({ grupos, escolhido: comSku[0]?.id || "", aviso: avisoIgnorados });
            setLoading(false);
            return;
          }
        }
      }
    } catch (err: any) {
      alert("Erro ao ler os arquivos: " + (err?.message || err));
      setLoading(false);
      return;
    }
    await processarVendasArquivos(arquivos, avisoIgnorados, modoNota);
  };

  const handleSubirTarifasSite = async (e: ChangeEvent<HTMLInputElement>) => {
    setLoading(true);
    try {
      const sel = await prepararSelecao(e.target);
      const arquivos = sel.arquivos, avisoIgnorados = sel.aviso;
      if (sel.vazia) return;
      if (arquivos.length === 0) { alert(avisoSemPlanilha(avisoIgnorados)); return; }
      // A base de tarifas é regravada inteira a cada envio: com vários arquivos, todos são lidos antes e gravados juntos
      // (enviar um de cada vez apagaria o anterior).
      const porPedido = new Map<string, number>();
      const arquivosPorPedido = new Map<string, number>();
      let tarifasCanceladas = 0, tarifasZeradas = 0, textoColunas = "";
      const porArquivo: string[] = [];
      for (const file of arquivos) {
        const json = await lerArquivoComoLinhas(file);   // qualquer formato: xlsx, xls, csv, txt...

        // Gateway (Vindi): os títulos "Número pedido" e "Taxa" valem mais que as letras salvas na tela
        // (o padrão A/E pegava o Id da transação e o nome do vendedor, e as tarifas saíam zeradas).
        const cab = json[0] || [];
        const hId = acharColunaPorCabecalho(cab, ["numero pedido", "numero do pedido", "n pedido", "id do pedido", "pedido id", "pedido"]);
        const hTarifa = acharColunaPorCabecalho(cab, ["taxa", "tarifa", "taxas", "valor taxa", "valor da taxa"]);
        const hStatus = acharColunaPorCabecalho(cab, ["status", "situacao"]);
        const porTitulo = hId >= 0 && hTarifa >= 0;
        const idxId = porTitulo ? hId : letraParaIndice(colunaIdSite);
        const idxTarifa = porTitulo ? hTarifa : letraParaIndice(colunaTarifaSite);
        if (idxId < 0 || idxTarifa < 0) throw new Error(`${arquivos.length > 1 ? `em ${caminhoDoArquivo(file)}: ` : ""}não achei as colunas do pedido e da tarifa. Preencha 'Col ID Pedido' e 'Col Valor Tarifa' com as letras das colunas.`);
        if (!textoColunas) textoColunas = porTitulo ? `pelo título da planilha (${String(cab[idxId]).trim()} / ${String(cab[idxTarifa]).trim()})` : `${colunaIdSite} / ${colunaTarifaSite}`;

        // Um pedido pode ter mais de uma transação aprovada (ex.: tentou cartão e pagou no Pix): as tarifas somam.
        const doArquivo = new Map<string, number>();
        for (let i = 1; i < json.length; i++) {
          const row = json[i];
          if (!row) continue;
          const idPedido = normalizarIdPedido(row[idxId]);
          if (!idPedido) continue;
          // Transação cancelada/recusada no gateway (ex.: Vindi "Cancelada") não gera tarifa
          const statusTxt = textoSemAcento(hStatus >= 0 ? row[hStatus] : "");
          const recusada = hStatus >= 0
            ? /^(cancelad|recusad|reprovad|negad|estornad|expirad)/.test(statusTxt)
            : row.some((c: any) => /^cancelad[ao]$/i.test(String(c ?? "").trim()));
          if (recusada) { tarifasCanceladas++; continue; }
          const valorTarifa = parseSmartFloat(row[idxTarifa]);
          if (!(valorTarifa > 0)) tarifasZeradas++;
          doArquivo.set(idPedido, Number(((doArquivo.get(idPedido) || 0) + valorTarifa).toFixed(2)));
        }
        doArquivo.forEach((v, id) => {
          porPedido.set(id, Number(((porPedido.get(id) || 0) + v).toFixed(2)));
          arquivosPorPedido.set(id, (arquivosPorPedido.get(id) || 0) + 1);
        });
        porArquivo.push(`• ${caminhoDoArquivo(file)}: ${doArquivo.size} pedido${doArquivo.size === 1 ? "" : "s"} com tarifa`);
      }
      const registros = Array.from(porPedido.entries()).map(([id_pedido, valor_tarifa]) => ({ id_pedido, valor_tarifa }));
      const emMaisDeUm = Array.from(arquivosPorPedido.values()).filter((n) => n > 1).length;

      if (registros.length === 0) throw new Error("nenhuma tarifa válida encontrada na planilha (confira as colunas do pedido e da tarifa). A base atual não foi alterada.");
      // Se quase tudo veio zerado é coluna errada: não apaga a base que já estava boa
      if (tarifasZeradas >= registros.length) throw new Error(`todas as tarifas lidas estão zeradas (coluna usada: ${textoColunas.startsWith("pelo título") ? "título da planilha" : colunaTarifaSite}). Confira a coluna do valor da tarifa. A base atual não foi alterada.`);

      const { error: erroApaga } = await supabase.from('tarifas_site').delete().neq('id', 0);
      if (erroApaga) throw new Error("não consegui limpar a base antiga: " + erroApaga.message);
      for (let i = 0; i < registros.length; i += 500) {
        const { error: erroGrava } = await supabase.from('tarifas_site').upsert(registros.slice(i, i + 500), { onConflict: 'id_pedido' });
        if (erroGrava) throw new Error("não consegui gravar as tarifas: " + erroGrava.message);
      }

      const somaTarifas = registros.reduce((s, r) => s + r.valor_tarifa, 0);
      alert(`✅ Tarifas do Site salvas em 'tarifas_site'!\n• Pedidos com tarifa: ${registros.length} (soma R$ ${somaTarifas.toFixed(2).replace(".", ",")})\n• Colunas lidas: ${textoColunas}${arquivos.length > 1 ? `\n• ${arquivos.length} arquivos juntados numa base só:\n${porArquivo.join("\n")}` : ""}${emMaisDeUm ? `\n• Pedidos que aparecem em mais de um arquivo (tarifas somadas): ${emMaisDeUm}` : ""}${avisoIgnorados ? `\n${avisoIgnorados}` : ""}${tarifasCanceladas ? `\n• Transações canceladas/recusadas ignoradas: ${tarifasCanceladas}` : ""}${tarifasZeradas ? `\n• Pedidos com tarifa zero: ${tarifasZeradas}` : ""}`);
    } catch (err: any) {
      alert("Erro ao importar Tarifas do Site: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const apagarDadosPorTipo = async (tabela: string) => {
    const alvo = tabela === 'vendas' ? `vendas do canal ${canalAlvoDash}` : tabela;
    if (!confirm(`Deseja limpar os registros de [${alvo}] para o mês [${mesAlvoDash}]?`)) return;
    setLoading(true);
    try {
      if (tabela === 'faturados') {
        await supabase.from('faturados').delete().eq('mes_referencia', mesAlvoDash);
      } else if (tabela === 'vendas') {
        await supabase.from('vendas_canais').delete().eq('canal', canalAlvoDash).eq('mes_referencia', mesAlvoDash);
        await supabase.from('vendas_lives_separadas').delete().eq('canal', canalAlvoDash).eq('mes_referencia', mesAlvoDash);
        await excluirVendasAfiliados(supabase, canalAlvoDash, `${anoUpload}-${String(mesUpload).padStart(2, "0")}`);
      }
      alert(`✅ Registros de ${tabela} limpos.`);
      carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro: " + err.message);
    }
    setLoading(false);
  };

  // Apaga as vendas do mês de TODOS os canais de uma vez (vendas, lives separadas e afiliados). Não mexe nos faturados nem em outros meses.
  const apagarVendasTodosCanais = async () => {
    const mesAAAAMM = `${anoUpload}-${String(mesUpload).padStart(2, "0")}`;
    let total: number | null = null;
    try {
      const { count } = await supabase.from('vendas_canais').select('id', { count: 'exact', head: true }).eq('mes_referencia', mesAlvoDash);
      total = typeof count === 'number' ? count : null;
    } catch { /* sem a contagem, o aviso sai sem o número */ }
    if (total === 0 && !confirm(`Não há vendas de ${mesAlvoDash} nos canais. Limpar mesmo assim as lives separadas e os afiliados do mês?`)) return;
    if (total !== 0 && !confirm(`⚠️ Apagar as vendas de TODOS os canais de ${mesAlvoDash}${total !== null ? ` (${total} linhas)` : ""}?\n\nIsso inclui lives separadas e afiliados do mês. Os faturados e os outros meses não são alterados.\n\nEsta ação não pode ser desfeita.`)) return;
    setLoading(true);
    try {
      const r1 = await supabase.from('vendas_canais').delete().eq('mes_referencia', mesAlvoDash);
      if (r1.error) throw new Error(r1.error.message);
      const r2 = await supabase.from('vendas_lives_separadas').delete().eq('mes_referencia', mesAlvoDash);
      if (r2.error) throw new Error(r2.error.message);
      const r3 = await supabase.from('config_regras_tiny').delete().like('campo', `afiliados_vendas_%_${mesAAAAMM}`);
      if (r3.error) throw new Error(r3.error.message);
      alert(`✅ Vendas de todos os canais de ${mesAlvoDash} apagadas.`);
      carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro: " + err.message);
    }
    setLoading(false);
  };

  const zerarBancoTotal = async () => {
    if (!confirm("⚠️ Deseja apagar TODAS as informações das novas bases?")) return;
    setLoading(true);
    try {
      await supabase.from('vendas_canais').delete().neq('id', 0);
      await supabase.from('faturados').delete().neq('id', 0);
      await supabase.from('tarifas_site').delete().neq('id', 0);
      alert("✅ Bases limpas com sucesso!");
      carregarVendasPendentes();
    } catch (err: any) {
      alert("Erro: " + err.message);
    }
    setLoading(false);
  };

  const processarABC = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFicheiroABC(file.name);
    const reader = new FileReader();
    reader.onload = (evento) => {
      try {
        const data = new Uint8Array(evento.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[];
        const formatado = [];
        for (let i = 0; i < json.length; i++) {
          const row = json[i];
          if (!row || row.length === 0) continue;
          const produto = String(row[0] || "").trim();
          const codigo = normalizarSku(row[1]);
          const quantidade = Number(row[2]);
          const valor = Number(row[3]);
          if (codigo && !isNaN(quantidade)) {
            formatado.push({ mes_referencia: mesReferencia, codigo, produto, quantidade, valor: isNaN(valor) ? 0 : valor });
          }
        }
        setDadosABC(formatado);
        alert(`Curva ABC processada: ${formatado.length} produtos válidos.`);
      } catch (err: any) { alert("Erro ao ler Curva ABC: " + err.message); }
    };
    reader.readAsArrayBuffer(file);
  };

  const enviarParaBanco = async () => {
    if (dadosABC.length === 0) return;
    setLoading(true);
    await supabase.from('curva_abc').delete().eq('mes_referencia', mesReferencia);
    await supabase.from('curva_abc').insert(dadosABC);
    setLoading(false);
    alert(`🚀 Dados guardados no Supabase com sucesso!`);
    setFicheiroABC(""); setDadosABC([]);
  };

  const limparDadosCompetencia = async () => {
    if (!mesReferencia) return;
    setLoadingDelete(true);
    await supabase.from('curva_abc').delete().eq('mes_referencia', mesReferencia);
    setLoadingDelete(false);
    alert(`🗑 Dados limpos.`);
  };

  const handleUploadCustosUnitarios = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    const idxSku = letraParaIndice(regrasColsCusto.custo_sku);
    const idxProd = letraParaIndice(regrasColsCusto.custo_produto);
    const idxCusto = letraParaIndice(regrasColsCusto.custo_valor);
    const idxMarca = letraParaIndice(regrasColsCusto.custo_marca);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" }) as any[];
        const mapaUnicoCustos = new Map();
        for (let i = 1; i < json.length; i++) {
          const row = json[i];
          if (!row || row.length === 0) continue;
          const sku = normalizarSku(row[idxSku]);
          const produto = String(row[idxProd] || "Produto").trim();
          const custo = parseSmartFloat(row[idxCusto]);
          const marca = String(row[idxMarca] || "").trim();
          if (sku && !isNaN(custo)) {
            mapaUnicoCustos.set(sku, { sku, produto, custo_unitario: custo, marca });
          }
        }
        const registros = Array.from(mapaUnicoCustos.values());
        for (let i = 0; i < registros.length; i += 500) {
          await supabase.from('tabela_custos_skus').upsert(registros.slice(i, i + 500), { onConflict: 'sku' });
        }
        alert(`💰 Custos salvos com sucesso! Total: ${registros.length} registos.`);
        setLoading(false);
        pesquisarCustosNoBanco();
        carregarVendasPendentes();
      } catch (err: any) { alert("Erro: " + err.message); setLoading(false); }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleUploadRegrasML = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    const cols = colunasPorConta[contaMlSelecionada];
    const idxMlb = letraParaIndice(cols.ml_mlb);
    const idxSku = letraParaIndice(cols.ml_sku);
    const idxCom = letraParaIndice(cols.ml_comissao);
    const idxPeso = cols.ml_peso ? letraParaIndice(cols.ml_peso) : -1;
    const idxAlt = cols.ml_altura ? letraParaIndice(cols.ml_altura) : -1;
    const idxLarg = cols.ml_largura ? letraParaIndice(cols.ml_largura) : -1;
    const idxComp = cols.ml_comprimento ? letraParaIndice(cols.ml_comprimento) : -1;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        let sheetName = workbook.SheetNames[0];
        if (workbook.SheetNames.includes("Anúncios")) sheetName = "Anúncios";
        const worksheet = workbook.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" }) as any[];
        const mapaMlPendente = new Map<string, any>();
        for (let i = 4; i < json.length; i++) {
          const row = json[i];
          if (!row || row.length <= Math.max(idxMlb, idxSku)) continue;
          const mlb = String(row[idxMlb] || "").trim().toUpperCase();
          if (!mlb || !mlb.startsWith("MLB")) continue;
          let sku = idxSku !== -1 ? normalizarSku(row[idxSku]) : "";
          let comissaoNum = 14;
          let rawComissao = row[idxCom];
          if (rawComissao !== undefined && rawComissao !== "") {
            let parsed = parseFloat(String(rawComissao).replace("%", "").trim().replace(",", "."));
            if (!isNaN(parsed) && parsed > 0) comissaoNum = parsed < 1 ? parsed * 100 : parsed;
          }
          let pesoReal = 2.000;
          if (idxPeso >= 0 && row[idxPeso] !== undefined) {
            let p = Number(String(row[idxPeso]).replace(",", "."));
            if (!isNaN(p) && p > 0) pesoReal = p;
          }
          const altura = idxAlt >= 0 ? Number(String(row[idxAlt] || "0").replace(",", ".")) || 0 : 0;
          const largura = idxLarg >= 0 ? Number(String(row[idxLarg] || "0").replace(",", ".")) || 0 : 0;
          const comprimento = idxComp >= 0 ? Number(String(row[idxComp] || "0").replace(",", ".")) || 0 : 0;

          mapaMlPendente.set(mlb, { mlb, sku, comissao: comissaoNum, peso_real: pesoReal, altura, largura, comprimento, canal: contaMlSelecionada });
        }
        const registros = Array.from(mapaMlPendente.values());
        for (let i = 0; i < registros.length; i += 500) {
          await supabase.from('ml_anuncios_regras').upsert(registros.slice(i, i + 500), { onConflict: 'mlb' });
        }
        // SKUs dos anúncios que não constam na base de cadastrados entram lá (estoque 0)
        const regCad = await registrarSkusNaBaseCadastrada(registros.map((r: any) => r.sku));
        alert(`🚀 Regras de ${contaMlSelecionada} processadas (${registros.length} anúncios).\n${linhaAvisoCadastro(regCad)}`);
        setLoading(false);
      } catch (err: any) { alert("Erro: " + err.message); setLoading(false); }
    };
    reader.readAsArrayBuffer(file);
  };

  const pesquisarCustosNoBanco = async () => {
    if (!pesquisaCusto || pesquisaCusto.trim() === "") { setListaCustosFiltrados([]); return; }
    const termo = pesquisaCusto.trim();
    const { data } = await supabase.from('tabela_custos_skus').select('*').or(`sku.ilike.%${termo}%,produto.ilike.%${termo}%`).limit(50);
    if (data) setListaCustosFiltrados(data);
  };

  const excluirCusto = async (id: number) => {
    if (!confirm("Excluir?")) return;
    await supabase.from('tabela_custos_skus').delete().eq('id', id);
    pesquisarCustosNoBanco();
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-6xl mx-auto">
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Central de Abastecimento & Updates</h1>
            <p className="text-sm font-medium text-slate-400">Gestão completa de relatórios, bases ERP, custos, faturamento e tarifas do site</p>
          </div>
          <Navbar />
        </div>

        {/* NAVEGAÇÃO DE ABAS */}
        <div className="flex flex-wrap gap-3 mb-6">
          <button onClick={() => setAbaAtiva("relatorios")} className={`px-4 py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${abaAtiva === "relatorios" ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'}`}>
            📊 Relatórios (Curva ABC)
          </button>
          <button onClick={() => setAbaAtiva("custos")} className={`px-4 py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${abaAtiva === "custos" ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'}`}>
            💰 Custos por SKU
          </button>
          <button onClick={() => setAbaAtiva("regras_ml")} className={`px-4 py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${abaAtiva === "regras_ml" ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'}`}>
            📦 Regras & Medidas ML
          </button>
          <button onClick={() => setAbaAtiva("vendas_pendentes")} className={`px-4 py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${abaAtiva === "vendas_pendentes" ? 'bg-amber-600 text-white' : 'bg-slate-900 text-amber-400 border border-amber-900/50'}`}>
            ⚠️ Vendas Pendentes de Ajustes ({vendasPendentes.length})
          </button>
          <button onClick={() => setAbaAtiva("dashboard_admin")} className={`px-4 py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${abaAtiva === "dashboard_admin" ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-emerald-400 border border-emerald-800'}`}>
            ⚙️ Updates & Alimenta Dashboard
          </button>
        </div>

        {/* ABA: RELATÓRIOS */}
        {abaAtiva === "relatorios" && (
          <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 shadow-xl">
            <h2 className="text-lg font-bold mb-1 text-white">Relatórios Mensais</h2>
            <p className="text-xs text-slate-400 mb-6">Defina a competência e envie a Curva ABC do mês. Ela é usada pelo Full e pelo Ads como o total de vendas de cada SKU no mês.</p>
            <div className="bg-slate-950 p-6 rounded-xl border border-slate-800/80 mb-6">
              <div className="mb-6 border-b border-slate-800 pb-6">
                <div className="flex justify-between items-center mb-3">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">Competência</label>
                  <button onClick={limparDadosCompetencia} disabled={!mesReferencia || loadingDelete} className="bg-rose-950/60 text-rose-400 border border-rose-900/50 text-[11px] font-bold py-1.5 px-3 rounded-lg cursor-pointer">
                    {loadingDelete ? "A limpar..." : `🗑️ Limpar Base (${mesReferencia})`}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <select className="border border-slate-700 rounded-xl p-3 bg-slate-900 text-xs text-white outline-none cursor-pointer" value={mes} onChange={(e) => setMes(e.target.value)}>
                    {meses.map(m => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
                  </select>
                  <select className="border border-slate-700 rounded-xl p-3 bg-slate-900 text-xs text-white outline-none cursor-pointer" value={ano} onChange={(e) => setAno(e.target.value)}>
                    {anos.map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-2 uppercase tracking-wider">Curva ABC</label>
                <input type="file" accept=".xls,.xlsx" disabled={!mesReferencia} onChange={processarABC} className="block w-full text-xs text-slate-400 file:py-2 file:px-4 file:rounded-lg file:bg-indigo-600 file:text-white cursor-pointer bg-slate-900 p-3 rounded-xl border border-slate-700" />
                {ficheiroABC && <p className="mt-2 text-xs text-emerald-400 font-bold">✓ {ficheiroABC}</p>}
              </div>
              {dadosABC.length > 0 && (
                <div className="mt-6 pt-5 border-t border-slate-800 flex justify-end">
                  <button onClick={enviarParaBanco} disabled={loading} className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer">
                    {loading ? "A gravar..." : "🚀 Gravar Dados no Supabase"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ABA: CUSTOS POR SKU */}
        {abaAtiva === "custos" && (
          <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 shadow-xl">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
              <h2 className="text-lg font-bold text-white">Gestão de Custos Unitários por SKU</h2>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setCadastroCusto({ sku: "", produto: "", marca: "BEST FIT", custo: "", novo: true })}
                  data-cadastrar-sku
                  className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition shadow"
                >
                  ➕ Cadastrar SKU
                </button>
                <button 
                  onClick={baixarCustosExcel} 
                  disabled={loadingDownloadCustos}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition shadow flex items-center gap-2"
                >
                  {loadingDownloadCustos ? "A descarregar..." : "📥 Baixar Custos Salvos (Excel)"}
                </button>
                <button onClick={limparTabelaCustos} className="bg-rose-950/60 hover:bg-rose-900/60 text-rose-400 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition">
                  🗑️ Limpar Custos
                </button>
              </div>
            </div>
            
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-950 p-4 rounded-xl border border-slate-800 mb-6">
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Col. SKU:</label>
                <input type="text" value={regrasColsCusto.custo_sku} onChange={e => setRegrasColsCusto({...regrasColsCusto, custo_sku: e.target.value.toUpperCase()})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Col. Produto:</label>
                <input type="text" value={regrasColsCusto.custo_produto} onChange={e => setRegrasColsCusto({...regrasColsCusto, custo_produto: e.target.value.toUpperCase()})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Col. Custo:</label>
                <input type="text" value={regrasColsCusto.custo_valor} onChange={e => setRegrasColsCusto({...regrasColsCusto, custo_valor: e.target.value.toUpperCase()})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Col. Marca:</label>
                <input type="text" value={regrasColsCusto.custo_marca} onChange={e => setRegrasColsCusto({...regrasColsCusto, custo_marca: e.target.value.toUpperCase()})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
            </div>

            <input type="file" accept=".xlsx, .xls, .csv" onChange={handleUploadCustosUnitarios} className="block w-full text-xs text-slate-400 file:py-3 file:px-5 file:rounded-xl file:bg-emerald-600 file:text-white cursor-pointer bg-slate-900 p-3 rounded-xl border border-slate-700 mb-6" />
            <input type="text" value={pesquisaCusto} onChange={(e) => setPesquisaCusto(e.target.value)} placeholder="🔍 Pesquisar SKU..." className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none mb-4" />
            
            {pesquisaCusto.trim() !== "" && (
              <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[400px]" data-tabela-custos>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 font-bold uppercase text-[10px]">
                    <tr><th className="p-3">SKU</th><th className="p-3">Produto</th><th className="p-3">Marca</th><th className="p-3">Custo Unitário</th><th className="p-3 text-center">Ações</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {listaCustosFiltrados.map(item => editCusto?.id === item.id ? (
                      <tr key={item.id} className="bg-indigo-950/30" data-linha-edicao>
                        <td className="p-3 font-mono">{item.sku}</td>
                        <td className="p-2"><input type="text" value={editCusto!.produto} onChange={(e) => { const v = e.target.value; setEditCusto((p) => (p ? { ...p, produto: v } : p)); }} data-edit-produto className="w-full min-w-[220px] bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none focus:border-indigo-500" /></td>
                        <td className="p-2"><input type="text" value={editCusto!.marca} onChange={(e) => { const v = e.target.value; setEditCusto((p) => (p ? { ...p, marca: v } : p)); }} data-edit-marca className="w-full min-w-[110px] bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white outline-none focus:border-indigo-500" /></td>
                        <td className="p-2"><input type="text" inputMode="decimal" value={editCusto!.custo} onChange={(e) => { const v = e.target.value; setEditCusto((p) => (p ? { ...p, custo: v } : p)); }} data-edit-custo className="w-28 bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs font-mono text-white outline-none focus:border-indigo-500" /></td>
                        <td className="p-2 text-center whitespace-nowrap">
                          <button onClick={salvarEdicaoCusto} disabled={editCustoSalvando} data-salvar-edicao className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg font-bold cursor-pointer">{editCustoSalvando ? "Salvando..." : "Salvar"}</button>
                          <button onClick={() => setEditCusto(null)} disabled={editCustoSalvando} className="ml-2 bg-slate-800 text-slate-200 px-3 py-1.5 rounded-lg font-bold cursor-pointer">Cancelar</button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={item.id} className="hover:bg-slate-800/40">
                        <td className="p-3 font-mono">{item.sku}</td>
                        <td className="p-3">{item.produto}</td>
                        <td className="p-3 text-slate-300">{item.marca || "—"}</td>
                        <td className="p-3 font-mono text-emerald-400 font-bold">R$ {Number(item.custo_unitario).toFixed(2)}</td>
                        <td className="p-3 text-center whitespace-nowrap">
                          <button onClick={() => editarCusto(item)} data-editar-custo className="text-indigo-300 font-bold mr-4 cursor-pointer">✏️ Editar</button>
                          <button onClick={() => excluirCusto(item.id)} className="text-rose-400 font-bold cursor-pointer">Remover</button>
                        </td>
                      </tr>
                    ))}
                    {listaCustosFiltrados.length === 0 && (
                      <tr><td colSpan={5} className="p-6 text-center text-slate-500">Nenhum SKU encontrado. Use “Cadastrar SKU” para criar um novo.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ABA: REGRAS & MEDIDAS ML */}
        {abaAtiva === "regras_ml" && (
          <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 shadow-xl space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-lg font-bold text-white">Regras & Medidas do Mercado Livre</h2>
                <p className="text-xs text-slate-400">Mapeamento de colunas para leitura de anúncios por conta (MLB, SKU, Comissão, Peso, Altura, Largura, Comprimento).</p>
              </div>
              <button onClick={salvarRegrasMlSupabase} className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2.5 px-5 rounded-xl text-xs uppercase cursor-pointer">
                Salvar Configurações
              </button>
            </div>

            <div className="flex bg-slate-950 p-2 rounded-xl border border-slate-800 w-fit gap-2">
              <button type="button" onClick={() => setContaMlSelecionada("Mercado Livre 1")} className={`px-4 py-2 rounded-lg font-bold text-xs uppercase cursor-pointer ${contaMlSelecionada === "Mercado Livre 1" ? "bg-indigo-600 text-white" : "text-slate-400"}`}>Mercado Livre 1</button>
              <button type="button" onClick={() => setContaMlSelecionada("Mercado Livre 2")} className={`px-4 py-2 rounded-lg font-bold text-xs uppercase cursor-pointer ${contaMlSelecionada === "Mercado Livre 2" ? "bg-indigo-600 text-white" : "text-slate-400"}`}>Mercado Livre 2</button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-950 p-5 rounded-xl border border-slate-800">
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna MLB (ID):</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_mlb} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_mlb: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna SKU:</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_sku} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_sku: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna Comissão:</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_comissao} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_comissao: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna Peso (kg):</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_peso} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_peso: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna Altura (cm):</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_altura} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_altura: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna Largura (cm):</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_largura} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_largura: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Coluna Comprimento (cm):</label>
                <input type="text" value={colunasPorConta[contaMlSelecionada].ml_comprimento} onChange={e => setColunasPorConta({...colunasPorConta, [contaMlSelecionada]: {...colunasPorConta[contaMlSelecionada], ml_comprimento: e.target.value.toUpperCase()}})} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white font-mono font-bold text-center uppercase outline-none" />
              </div>
            </div>

            <input type="file" accept=".xlsx, .xls" onChange={handleUploadRegrasML} className="block w-full text-xs text-slate-400 file:py-3 file:px-5 file:rounded-xl file:bg-indigo-600 file:text-white cursor-pointer bg-slate-950 p-3 rounded-xl border border-slate-700" />
            <input type="text" value={pesquisaMl} onChange={(e) => setPesquisaMl(e.target.value)} placeholder="🔍 Pesquisar MLB ou SKU..." className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none" />
          </div>
        )}

        {/* ABA: VENDAS PENDENTES DE AJUSTES */}
        {abaAtiva === "vendas_pendentes" && (
          <div className="bg-slate-900/90 p-8 rounded-2xl border border-amber-900/50 shadow-xl space-y-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <h2 className="text-lg font-bold text-white">⚠️ Vendas Pendentes de Ajustes de SKU</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Estes itens foram importados nas vendas, mas o SKU veio inválido, vazio ou não foi encontrado na base de custos. Vendas dos clubes não aparecem aqui.
                </p>
              </div>

              <div className="flex flex-col gap-2 items-end">
                <div className="flex items-center gap-2">
                  <button type="button" data-procurar-corrigir onClick={procurarECorrigirSkus} disabled={procurando || vendasPendentes.length === 0}
                    title="Lê o pedido e a NF-e no Tiny (API) e preenche o SKU das vendas pendentes. O que não der para ter certeza continua na lista."
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold px-4 py-2 rounded-lg text-xs cursor-pointer shadow whitespace-nowrap">
                    {procurando ? "Procurando…" : "🔎 Procurar e corrigir"}
                  </button>
                  {procurando && <button type="button" onClick={() => { procuraParar.current = true; }} className="border border-rose-700/60 text-rose-300 px-3 py-2 rounded-lg text-xs font-bold cursor-pointer">Parar</button>}
                </div>
                {procurando && procuraDetalhe && <span data-procura-detalhe className="text-[10px] text-amber-300">{procuraDetalhe}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-2.5 rounded-xl border border-slate-800">
                <input
                  type="text"
                  value={skuEmLote}
                  onChange={(e) => setSkuEmLote(e.target.value)}
                  placeholder="SKU para aplicar aos selecionados..."
                  className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white font-mono uppercase outline-none w-52"
                />
                <button
                  type="button"
                  onClick={salvarSelecionadosEmLote}
                  disabled={loading}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-1.5 rounded-lg text-xs uppercase transition cursor-pointer shadow"
                >
                  Salvar Selecionados
                </button>
                <button
                  type="button"
                  onClick={excluirPendentesSelecionados}
                  disabled={loading}
                  data-excluir-selecionados
                  className="bg-rose-700 hover:bg-rose-600 text-white font-bold px-4 py-1.5 rounded-lg text-xs uppercase transition cursor-pointer shadow"
                >
                  🗑️ Excluir selecionados ({listaPendentesVisivel().filter((v) => selecionadosPendentes[v.id]).length})
                </button>
              </div>
            </div>

            {procuraResultado && (
              <div data-procura-resultado className={`rounded-xl border p-4 text-xs space-y-1 ${procuraResultado.ok ? "bg-emerald-950/30 border-emerald-800 text-emerald-200" : "bg-amber-950/30 border-amber-800 text-amber-200"}`}>
                <div className="font-black">{procuraResultado.ok ? "✅ Procura concluída" : "Procura concluída com avisos"}</div>
                {procuraResultado.linhas.map((l, k) => <div key={k}>{l}</div>)}
              </div>
            )}

            {/* PLANILHAS AUXILIARES DE SKU (ID do pedido -> SKU) */}
            <div className="bg-slate-950/70 border border-violet-900/40 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-black text-violet-300 uppercase tracking-wider">📎 Planilhas auxiliares de SKU (ID do pedido → SKU)</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Quando o canal oculta o SKU, suba aqui a planilha com 2 colunas: o ID do pedido e o SKU dele. O SKU é gravado nas vendas que estão <strong>sem SKU</strong>;
                  vendas que já têm SKU não são alteradas, <strong>exceto na Amazon</strong>, onde SKUs terminados em <strong>f, -f ou -fba</strong> (que não existem na base) também são substituídos. Clubes nunca são alterados.
                  As outras colunas da planilha são descartadas. Você pode selecionar várias planilhas de uma vez (qualquer formato: xlsx, xls, csv, txt…).
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Linha inicial</label>
                  <input type="number" min={1} value={auxLinha} onChange={(e) => setAuxLinha(e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs font-mono text-center text-white outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-violet-300 uppercase mb-1">Coluna ID do pedido</label>
                  <input type="text" value={auxColPedido} onChange={(e) => setAuxColPedido(e.target.value.toUpperCase())} className="w-full bg-slate-900 border border-violet-600/50 rounded-lg p-2 text-xs font-mono text-center text-violet-300 font-bold outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-emerald-300 uppercase mb-1">Coluna SKU</label>
                  <input type="text" value={auxColSku} onChange={(e) => setAuxColSku(e.target.value.toUpperCase())} className="w-full bg-slate-900 border border-emerald-600/50 rounded-lg p-2 text-xs font-mono text-center text-emerald-300 font-bold outline-none" />
                </div>
                <div className="col-span-2 md:col-span-3">
                  <input
                    type="file"
                    multiple
                    onChange={(e) => { setAuxArquivos(Array.from(e.target.files || [])); setAuxResultado(null); }}
                    className="block w-full text-xs text-slate-400 file:py-2 file:px-4 file:rounded-lg file:bg-violet-600 file:text-white file:border-0 cursor-pointer bg-slate-900 p-2 rounded-xl border border-slate-700"
                  />
                </div>
              </div>
              {auxArquivos.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {auxArquivos.map((a, i) => <span key={i} className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-300">{a.name}</span>)}
                  <button type="button" onClick={aplicarSkusAuxiliares} disabled={auxProcessando}
                    className="ml-auto bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold px-5 py-2 rounded-lg text-xs uppercase tracking-wider cursor-pointer shadow-lg">
                    {auxProcessando ? "Aplicando..." : `Aplicar SKUs (${auxArquivos.length} planilha${auxArquivos.length > 1 ? "s" : ""})`}
                  </button>
                </div>
              )}
              {auxResultado && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-xs space-y-1.5" data-resultado-aux>
                  <div className="text-sm font-black text-emerald-400">✅ {auxResultado.vendasCorrigidas} venda(s) corrigida(s) em {auxResultado.pedidosCorrigidos} pedido(s)</div>
                  {auxResultado.sufixosSubstituidos > 0 && <div className="text-emerald-300">↻ {auxResultado.sufixosSubstituidos} venda(s) da Amazon tinham SKU terminado em f/-f/-fba e foram substituídas.</div>}
                  {auxResultado.arquivos.map((a: any, i: number) => (
                    <div key={i} className={a.erro ? "text-rose-300" : "text-slate-400"}>
                      📄 {a.nome}: {a.erro ? `não foi possível ler (${a.erro})` : `${a.lidas} linha(s) lida(s)${a.ignoradas ? `, ${a.ignoradas} ignorada(s) (sem ID ou sem SKU)` : ""}`}
                    </div>
                  ))}
                  <div className="text-slate-300">Pedidos distintos nas planilhas: {auxResultado.pedidosNaPlanilha}</div>
                  {auxResultado.jaTinhamSku > 0 && <div className="text-slate-400">↷ {auxResultado.jaTinhamSku} pedido(s) já tinham SKU e foram mantidos como estão.</div>}
                  {auxResultado.naoEncontrados > 0 && (
                    <div className="text-amber-300">⚠️ {auxResultado.naoEncontrados} pedido(s) não existem nas vendas importadas{auxResultado.exemplosNaoEncontrados.length ? ` (ex.: ${auxResultado.exemplosNaoEncontrados.slice(0, 5).join(", ")})` : ""}.</div>
                  )}
                  {auxResultado.linhasSemSku > 0 && <div className="text-amber-300">⚠️ {auxResultado.linhasSemSku} linha(s) de venda ficaram sem SKU: o pedido tem mais itens do que SKUs na planilha.</div>}
                  {auxResultado.skusForaDaBase > 0 && <div className="text-amber-300">⚠️ {auxResultado.skusForaDaBase} SKU(s) aplicado(s) não estão na base de custos; as vendas continuam na lista até o cadastro.</div>}
                  {auxResultado.erros.length > 0 && <div className="text-rose-300">❌ Erros ao gravar: {auxResultado.erros.slice(0, 3).join(" | ")}</div>}
                </div>
              )}
            </div>

            {/* FILTRO + DOWNLOAD DOS ITENS FORA DA BASE */}
            <div className="flex flex-wrap items-center gap-2" data-barra-pendentes>
              {([
                ["todos", `Todos (${vendasPendentes.length})`],
                ["sem_sku", `Sem SKU (${vendasPendentes.filter((v) => v.__semSku).length})`],
                ["fora_base", `Fora da base (${vendasPendentes.filter((v) => v.__foraBase).length})`],
              ] as const).map(([chave, rotulo]) => (
                <button key={chave} type="button" onClick={() => setFiltroPendentes(chave)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider cursor-pointer border transition ${filtroPendentes === chave ? "bg-amber-600 text-white border-amber-500" : "bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-700"}`}>
                  {rotulo}
                </button>
              ))}
            </div>

            {/* CADASTRAR PRODUTO: 1 linha por SKU fora da base (vale para todas as vendas dele) */}
            {filtroPendentes !== "sem_sku" && agruparForaDaBase().length > 0 && (
              <div className="rounded-xl border border-yellow-700/40 bg-slate-950/60" data-painel-fora-base>
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-black text-yellow-300 uppercase tracking-wider">➕ SKUs fora da base de custos ({agruparForaDaBase().length})</h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">Cadastre o produto uma única vez: o custo e o título passam a valer para todas as vendas desse SKU.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" data-baixar-planilha-fora onClick={baixarPlanilhaForaDaBase}
                      className="bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase cursor-pointer">
                      ⬇️ Baixar planilha
                    </button>
                    <label className={`bg-yellow-500/20 hover:bg-yellow-500/40 border border-yellow-500/50 text-yellow-200 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${planilhaForaProcessando ? "opacity-60 pointer-events-none" : ""}`}>
                      {planilhaForaProcessando ? "Aplicando…" : "⬆️ Subir planilha preenchida"}
                      <input type="file" accept=".xlsx,.xls,.csv,.txt" data-subir-planilha-fora className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) subirPlanilhaForaDaBase(f); }} />
                    </label>
                    <button type="button" data-excluir-grupos onClick={excluirGruposSelecionados} disabled={loading}
                      className="bg-rose-700 hover:bg-rose-600 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase cursor-pointer">
                      🗑️ Excluir selecionados ({Object.keys(selecionadosGrupos).filter((k) => selecionadosGrupos[k]).length})
                    </button>
                  </div>
                </div>
                <p className="px-4 pt-2 text-[11px] text-slate-500">
                  Na planilha baixada, preencha <strong>SKU CORRETO</strong> (se o SKU estiver errado), <strong>TÍTULO DO PRODUTO</strong> e <strong>CUSTO UNITÁRIO</strong> (marca é opcional; sem ela fica BEST FIT) e suba de volta aqui.
                  SKU que já está na base só precisa do SKU correto; linhas em branco são ignoradas.
                </p>
                {resultadoPlanilhaFora && (
                  <div data-resultado-planilha-fora className="mx-4 mt-3 rounded-lg border border-slate-700 bg-slate-900/70 p-3 text-[11px] space-y-1">
                    {resultadoPlanilhaFora.falha ? (
                      <div className="text-rose-300">❌ {resultadoPlanilhaFora.arquivo}: {resultadoPlanilhaFora.falha}</div>
                    ) : (<>
                      <div className="text-emerald-300 font-bold">✅ {resultadoPlanilhaFora.arquivo}: {resultadoPlanilhaFora.linhasAplicadas} SKU(s) corrigido(s), {resultadoPlanilhaFora.vendasAtualizadas} venda(s) atualizada(s).</div>
                      <div className="text-slate-300">{resultadoPlanilhaFora.cadastrados} cadastrado(s) na base · {resultadoPlanilhaFora.corrigidosNaBase} corrigido(s) na base · {resultadoPlanilhaFora.skusRenomeados} SKU(s) renomeado(s) · {resultadoPlanilhaFora.semPreenchimento} linha(s) em branco ignorada(s)</div>
                      {resultadoPlanilhaFora.incompletas.length > 0 && <div className="text-amber-300">⚠️ {resultadoPlanilhaFora.incompletas.length} linha(s) incompleta(s), nada foi gravado para elas: {resultadoPlanilhaFora.incompletas.slice(0, 3).map((x: any) => `${x.sku} (${x.motivo})`).join(" | ")}</div>}
                      {resultadoPlanilhaFora.naoEncontradas.length > 0 && <div className="text-amber-300">⚠️ {resultadoPlanilhaFora.naoEncontradas.length} SKU(s) da planilha não estão mais fora da base (ex.: {resultadoPlanilhaFora.naoEncontradas.slice(0, 5).join(", ")}).</div>}
                      {resultadoPlanilhaFora.repetidas > 0 && <div className="text-amber-300">⚠️ {resultadoPlanilhaFora.repetidas} SKU(s) apareciam mais de uma vez; valeu a última linha.</div>}
                      {resultadoPlanilhaFora.erros.length > 0 && <div className="text-rose-300">❌ Erros: {resultadoPlanilhaFora.erros.slice(0, 3).join(" | ")}</div>}
                    </>)}
                  </div>
                )}
                <div className="overflow-x-auto max-h-[280px]">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-slate-950 sticky top-0 text-slate-400 font-bold uppercase text-[10px]">
                      <tr><th className="p-3 text-center w-10"><input type="checkbox" data-selecionar-todos-grupos aria-label="Selecionar todos os SKUs"
                          checked={agruparForaDaBase().length > 0 && agruparForaDaBase().every((g) => selecionadosGrupos[g.sku])}
                          onChange={(e) => { const m: { [k: string]: boolean } = {}; if (e.target.checked) agruparForaDaBase().forEach((g) => { m[g.sku] = true; }); setSelecionadosGrupos(m); }}
                          className="w-4 h-4 rounded bg-slate-900 border-slate-700 cursor-pointer" /></th><th className="p-3">SKU</th><th className="p-3">Produto (planilha)</th><th className="p-3">Canais</th><th className="p-3 text-right">Vendas</th><th className="p-3 text-right">Preço médio</th><th className="p-3 text-center">Ação</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {agruparForaDaBase().sort((x, y) => y.linhas - x.linhas).map((g) => (
                        <tr key={g.sku} className="hover:bg-slate-800/40" data-grupo-fora-base={g.sku}>
                          <td className="p-3 text-center">
                            <input type="checkbox" data-grupo-check aria-label={`Selecionar ${g.sku}`} checked={!!selecionadosGrupos[g.sku]}
                              onChange={(e) => setSelecionadosGrupos({ ...selecionadosGrupos, [g.sku]: e.target.checked })}
                              className="w-4 h-4 rounded bg-slate-900 border-slate-700 cursor-pointer" />
                          </td>
                          <td className="p-3 font-mono font-bold text-rose-400">{g.sku}</td>
                          <td className="p-3 max-w-[280px] truncate text-slate-300" title={g.produtos[0] || ""}>{g.produtos[0] || "—"}</td>
                          <td className="p-3 text-slate-400">{Array.from(g.canais).join(" / ")}</td>
                          <td className="p-3 text-right font-mono text-white font-bold">{g.linhas}</td>
                          <td className="p-3 text-right font-mono text-emerald-400">R$ {(g.somaPreco / g.linhas).toFixed(2)}</td>
                          <td className="p-3 text-center">
                            <button type="button" onClick={() => abrirCadastroGrupo(g)} data-cadastrar-grupo
                              className="bg-yellow-500/20 hover:bg-yellow-500/40 border border-yellow-500/50 text-yellow-200 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase cursor-pointer">
                              Cadastrar produto
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[500px]">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                <thead className="bg-slate-950 sticky top-0 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px] z-10">
                  <tr>
                    <th className="p-3 text-center w-10">
                      <input 
                        type="checkbox" 
                        onChange={selecionarTodosPendentes}
                        checked={listaPendentesVisivel().length > 0 && listaPendentesVisivel().every(item => selecionadosPendentes[item.id])}
                        className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </th>
                    <th className="p-3">ID Pedido</th>
                    <th className="p-3">Canal</th>
                    <th className="p-3">Mês Ref.</th>
                    <th className="p-3">Produto (Planilha)</th>
                    <th className="p-3 text-right">Preço Venda</th>
                    <th className="p-3 text-center">SKU Atual</th>
                    <th className="p-3 min-w-[220px]">Atribuir SKU Correto (Base de Custos)</th>
                    <th className="p-3 text-center">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-slate-950/40">
                  {listaPendentesVisivel().map((item) => (
                    <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="p-3 text-center">
                        <input 
                          type="checkbox"
                          checked={!!selecionadosPendentes[item.id]}
                          onChange={(e) => setSelecionadosPendentes({ ...selecionadosPendentes, [item.id]: e.target.checked })}
                          className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                      <td className="p-3 font-mono font-bold text-indigo-400">{item.id_pedido}</td>
                      <td className="p-3 font-bold text-white">{item.canal}</td>
                      <td className="p-3 font-mono text-slate-400">{item.mes_referencia}</td>
                      <td className="p-3 max-w-[250px] truncate" title={item.__foraBase ? `Planilha: ${item.produto ?? ""}` : item.produto}>
                        {item.__foraBase
                          ? <span className="inline-block px-2 py-0.5 rounded-md bg-yellow-400/15 border border-yellow-500/40 text-yellow-300 font-black uppercase tracking-wider text-[10px]">fora da base</span>
                          : <span className="text-slate-300">{item.produto}</span>}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-400 font-bold">R$ {Number(item.preco_venda || item.valor || 0).toFixed(2)}</td>
                      <td className="p-3 text-center font-mono text-rose-400 font-bold">{item.sku || "vazio"}</td>
                      <td className="p-3">
                        <input
                          type="text"
                          value={edicoesPendentes[item.id] ?? ""}
                          onChange={(e) => setEdicoesPendentes({ ...edicoesPendentes, [item.id]: e.target.value })}
                          placeholder="Digite o SKU correto..."
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs font-mono text-white outline-none focus:border-amber-500 uppercase"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => salvarSkuPendente(item.id)}
                            disabled={loading}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer shadow-sm transition-all"
                          >
                            Salvar
                          </button>
                          {item.__foraBase && (
                            <button
                              type="button"
                              onClick={() => abrirCadastroCusto(item)}
                              title="Cadastrar este SKU na base de custos (vale para todas as vendas dele)"
                              aria-label="Cadastrar produto"
                              data-lapis
                              className="bg-yellow-500/20 hover:bg-yellow-500/40 border border-yellow-500/50 text-yellow-300 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all"
                            >
                              ➕ Cadastrar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => excluirVendasPendentes([item.id], `o pedido ${item.id_pedido} (${item.canal})`)}
                            disabled={loading}
                            title="Excluir este pedido"
                            aria-label="Excluir pedido"
                            data-excluir-pedido
                            className="bg-rose-900/40 hover:bg-rose-800/60 border border-rose-700/60 text-rose-300 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {listaPendentesVisivel().length === 0 && (
                    <tr>
                      <td colSpan={9} className="p-12 text-center text-emerald-400 font-bold">
                        {vendasPendentes.length === 0
                          ? "🎉 Parabéns! Não há nenhuma venda pendente de ajustes. Todos os SKUs estão validados com sucesso."
                          : "Nenhum item neste filtro."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

          </div>
        )}

        {/* CADASTRAR PRODUTO (usado nas Vendas Pendentes e na aba Custos) */}
        {cadastroCusto && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" data-modal-custo onClick={() => !cadastroSalvando && setCadastroCusto(null)}>
            <div className="w-full max-w-md bg-slate-900 border border-yellow-600/50 rounded-2xl p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div>
                <h3 className="text-sm font-black text-yellow-300 uppercase tracking-wider">➕ Cadastrar produto</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Grava o SKU na base de custos.
                  {cadastroCusto.vendas ? <> As <strong className="text-white">{cadastroCusto.vendas} venda(s)</strong> desse SKU passam a usar esse título e esse custo e saem da lista de pendentes.</> : null}
                </p>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">SKU</label>
                <input type="text" value={cadastroCusto.sku} readOnly={!cadastroCusto.novo}
                  onChange={(e) => { const v = e.target.value; setCadastroCusto((p) => (p ? { ...p, sku: v } : p)); }} data-cad-sku
                  placeholder={cadastroCusto.novo ? "Digite o SKU" : ""}
                  className={`w-full bg-slate-950 border rounded-lg p-2.5 text-xs font-mono outline-none ${cadastroCusto.novo ? "border-slate-700 text-white focus:border-yellow-500" : "border-slate-800 text-slate-400"}`} />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Título do produto</label>
                <input type="text" value={cadastroCusto.produto} data-cad-produto
                  onChange={(e) => { const v = e.target.value; setCadastroCusto((p) => (p ? { ...p, produto: v } : p)); }}
                  placeholder="Ex.: Tapete para Yoga em EVA" className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-yellow-500" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Marca</label>
                  <input type="text" value={cadastroCusto.marca} data-cad-marca
                    onChange={(e) => { const v = e.target.value; setCadastroCusto((p) => (p ? { ...p, marca: v } : p)); }}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none focus:border-yellow-500" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Preço de custo (R$)</label>
                  <input type="text" inputMode="decimal" value={cadastroCusto.custo} data-cad-custo
                    onChange={(e) => { const v = e.target.value; setCadastroCusto((p) => (p ? { ...p, custo: v } : p)); }}
                    placeholder="0,00" className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs font-mono text-white outline-none focus:border-yellow-500" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setCadastroCusto(null)} disabled={cadastroSalvando}
                  className="px-4 py-2 rounded-lg text-xs font-bold uppercase bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">Cancelar</button>
                <button type="button" onClick={salvarCadastroCusto} disabled={cadastroSalvando} data-cad-salvar
                  className="px-5 py-2 rounded-lg text-xs font-bold uppercase bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer shadow">
                  {cadastroSalvando ? "Salvando..." : "Cadastrar"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ABA: UPDATES & ALIMENTA DASHBOARD (ADMIN) */}
        {abaAtiva === "dashboard_admin" && (
          <div className="space-y-6">
            
            <label data-varios-meses className={`flex items-start gap-3 max-w-3xl cursor-pointer rounded-2xl border p-4 ${variosMeses ? "border-emerald-700 bg-emerald-950/30" : "border-slate-800 bg-slate-900/90"}`}>
              <input type="checkbox" checked={variosMeses} onChange={(e) => setVariosMeses(e.target.checked)} className="mt-1 h-4 w-4 cursor-pointer accent-emerald-500" />
              <span className="text-xs text-slate-300 leading-relaxed">
                <strong className="text-white">📅 Vários meses de uma vez</strong> — para enviar o ano todo (ex.: janeiro a setembro) numa planilha só. Cada NF-e vai para o mês da <strong className="text-white">data da NF-e</strong>, e cada pedido entra no mês da sua NF-e.
                Use nos dois passos: primeiro as NF-e (Passo 1), depois as vendas de cada canal (Passo 2).
              </span>
            </label>

            {/* PASSO 1: FATURADOS */}
            <div className="grid grid-cols-1 gap-6 max-w-xl">
              <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4">
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Passo 1: Faturados (NFes Saída)</h3>
                <FaturadosPelaApi />
                <p className="text-[11px] font-bold text-slate-300 pt-1" data-faturados-contingencia>Contingência: planilha de NF-e (só se a API do Tiny falhar)</p>
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Mês de Referência dos Faturados</label>
                    <div className="grid grid-cols-2 gap-2">
                      <select 
                        value={mesUpload} 
                        onChange={e => setMesUpload(e.target.value)} disabled={variosMeses} 
                        className="bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none font-bold cursor-pointer"
                      >
                        {meses.map(m => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
                      </select>
                      <select 
                        value={anoUpload} 
                        onChange={e => setAnoUpload(e.target.value)} 
                        className="bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none font-bold cursor-pointer"
                      >
                        {anos.map(a => <option key={a} value={String(a)}>{a}</option>)}
                      </select>
                    </div>
                    <span className="text-[10px] text-emerald-400 font-bold mt-1.5 block">
                      {variosMeses ? <span data-varios-meses-nota>Cada NF-e entra no mês da sua data (o ano escolhido vale só para o Passo 2)</span> : <>Cadastrando como: <span className="font-mono uppercase">{mesAlvoDash}</span></>}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Coluna ID (Observações / AI)</label>
                      <input type="text" value={colunaIdFaturados} onChange={e => setColunaIdFaturados(e.target.value.toUpperCase())} className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-indigo-400 font-mono font-bold text-center uppercase outline-none" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Coluna Data (D)</label>
                      <input type="text" value={colunaDataFaturados} onChange={e => setColunaDataFaturados(e.target.value.toUpperCase())} className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-xs text-emerald-400 font-mono font-bold text-center uppercase outline-none" />
                    </div>
                  </div>
                  <label className="block w-full text-center bg-emerald-600 hover:bg-emerald-500 transition text-white font-extrabold text-xs py-3 rounded-xl shadow-lg cursor-pointer">
                    <span>Subir Faturados (Excel/CSV)</span>
                    <input type="file" multiple data-upload-faturados onChange={handleSubirFaturados} className="hidden" />
                  </label>
                  <label className="block w-full text-center border border-dashed border-emerald-700 text-slate-200 hover:bg-slate-800/60 transition font-bold text-[11px] py-2 rounded-lg cursor-pointer" data-botao-pasta="faturados">
                    <span>📁 Escolher uma pasta inteira</span>
                    <input type="file" multiple data-pasta-faturados onChange={handleSubirFaturados} className="hidden" {...({ webkitdirectory: "", directory: "" } as any)} />
                  </label>
                  <p className="text-[10px] text-slate-500" data-dica-multi-faturados>Pode escolher vários arquivos, uma pasta inteira ou arquivos .zip: com mais de um arquivo, cada pedido entra no mês da data da NF-e.</p>
                </div>
              </div>
            </div>

            {/* PASSO 2: VENDAS POR CANAL E TARIFAS DO SITE */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-6">
                <h3 className="text-sm font-black text-white uppercase tracking-wider">Passo 2: Importar Vendas (Canal)</h3>
                <div className="bg-slate-950 p-5 rounded-xl border border-slate-800 space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Mês de Referência</label>
                    <div className="grid grid-cols-2 gap-2">
                      <select 
                        value={mesUpload} 
                        onChange={e => setMesUpload(e.target.value)} disabled={variosMeses} 
                        className="bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none font-bold cursor-pointer"
                      >
                        {meses.map(m => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
                      </select>
                      <select 
                        value={anoUpload} 
                        onChange={e => setAnoUpload(e.target.value)} 
                        className="bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none font-bold cursor-pointer"
                      >
                        {anos.map(a => <option key={a} value={String(a)}>{a}</option>)}
                      </select>
                    </div>
                    <span className="text-[10px] text-emerald-400 font-bold mt-1.5 block">
                      {variosMeses ? <span data-varios-meses-nota>Cada pedido entra no mês da sua NF-e (ano base {anoUpload})</span> : <>Referência: <span className="font-mono uppercase">{mesAlvoDash}</span></>}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Canal de Destino</label>
                    <select value={canalAlvoDash} onChange={e => setCanalAlvoDash(e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs text-white outline-none font-bold cursor-pointer">
                      {canaisDashList.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="rounded-lg border border-slate-800 p-3 space-y-2" data-cfg-import>
                    <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Opcional · cancelados e nota fiscal ({canalAlvoDash})</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1" title="Coluna com a situação do pedido. Linhas cujo texto contenha a palavra ao lado são canceladas e abatidas no dashboard.">Col. Status</label>
                        <input type="text" value={cfgImportAtual.colStatus} onChange={e => setCfgImportCampo("colStatus", e.target.value.toUpperCase())} placeholder="ex.: AL" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono font-bold text-white uppercase outline-none" />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">Cancelado se contiver</label>
                        <input type="text" value={cfgImportAtual.textoCancelado} onChange={e => setCfgImportCampo("textoCancelado", e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono text-white outline-none" />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1" title="Se preenchida, o pedido com Nota Fiscal nesta coluna conta como faturado mesmo sem estar na tabela de faturados (Site/Wake).">Col. Nota Fiscal</label>
                        <input type="text" value={cfgImportAtual.colNF} onChange={e => setCfgImportCampo("colNF", e.target.value.toUpperCase())} placeholder="ex.: AU" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono font-bold text-white uppercase outline-none" />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1" title="Data do pedido, usada com a Nota Fiscal para conferir o mês e registrar o faturamento.">Col. Data do pedido</label>
                        <input type="text" value={cfgImportAtual.colData} onChange={e => setCfgImportCampo("colData", e.target.value.toUpperCase())} placeholder="ex.: C" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono font-bold text-white uppercase outline-none" />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500">Em branco = não usa. Vale para qualquer formato de arquivo (xlsx, xls, csv, txt). Nos clubes, a última linha com valores (total) é sempre ignorada.</p>
                  </div>
                  <label className="block w-full text-center bg-purple-600 hover:bg-purple-500 transition text-white font-bold text-xs py-2.5 rounded-lg shadow cursor-pointer">
                    <span>{variosMeses ? "Importar e Cruzar Vendas (vários meses)" : "Importar e Cruzar Vendas"}</span>
                    <input type="file" multiple data-upload-vendas onChange={handleSubirVendasCanal} className="hidden" />
                  </label>
                  <label className="block w-full text-center border border-dashed border-purple-700 text-slate-200 hover:bg-slate-800/60 transition font-bold text-[11px] py-2 rounded-lg cursor-pointer" data-botao-pasta="vendas">
                    <span>📁 Escolher uma pasta inteira</span>
                    <input type="file" multiple data-pasta-vendas onChange={handleSubirVendasCanal} className="hidden" {...({ webkitdirectory: "", directory: "" } as any)} />
                  </label>
                  <p className="text-[10px] text-slate-500" data-dica-multi-vendas>
                    {ehCanalClube(canalAlvoDash)
                      ? "Pode escolher várias planilhas (uma por mês), uma pasta ou arquivos .zip: você confere o mês de cada uma antes de gravar."
                      : "Pode escolher várias planilhas, uma pasta ou arquivos .zip: cada pedido entra no mês da sua NF-e, então os faturados dos meses precisam estar salvos."}
                  </p>
                  {filaClube.length > 0 && (
                    <div className="rounded-lg border border-purple-500/40 bg-slate-900 p-3 space-y-2" data-fila-clube>
                      <p className="text-[10px] font-bold text-purple-300">Confira o mês de cada planilha de {canalAlvoDash}</p>
                      {filaClube.map((item) => (
                        <div key={item.id} className="grid grid-cols-[1fr_auto_auto] gap-2 items-center" data-fila-item={caminhoDoArquivo(item.file)}>
                          <span className="truncate text-[11px] text-slate-200" title={caminhoDoArquivo(item.file)}>{caminhoDoArquivo(item.file)}</span>
                          <select data-fila-mes value={item.mm} onChange={(e) => setFilaClube((f) => f.map((x) => x.id === item.id ? { ...x, mm: e.target.value } : x))}
                            className={`bg-slate-950 border rounded-lg p-1.5 text-[11px] font-bold text-white outline-none cursor-pointer ${item.mm ? "border-slate-700" : "border-amber-500"}`}>
                            {!item.mm && <option value="">Escolha o mês</option>}
                            {meses.map((m) => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
                          </select>
                          <select data-fila-ano value={item.aa} onChange={(e) => setFilaClube((f) => f.map((x) => x.id === item.id ? { ...x, aa: e.target.value } : x))}
                            className="bg-slate-950 border border-slate-700 rounded-lg p-1.5 text-[11px] font-bold text-white outline-none cursor-pointer">
                            {anos.map((a) => <option key={a} value={String(a)}>{a}</option>)}
                          </select>
                        </div>
                      ))}
                      {filaIgnorados.length > 0 && <p className="text-[10px] text-slate-400" data-fila-ignorados>{filaIgnorados.length} arquivo(s) da pasta ignorado(s) por não serem planilhas (ex.: {filaIgnorados.slice(0, 2).join(", ")}).</p>}
                      {filaClube.some((f) => !f.mm) && <p className="text-[10px] text-amber-400" data-fila-sem-mes>Não deu para saber o mês pelo nome de alguma planilha: escolha acima.</p>}
                      {mesesRepetidosFila.length > 0 && <p className="text-[10px] text-rose-400" data-fila-repetido>Duas planilhas estão no mesmo mês ({mesesRepetidosFila.join(", ")}): a segunda apagaria a primeira. Ajuste o mês.</p>}
                      <div className="flex gap-2">
                        <button type="button" data-fila-importar disabled={!filaCompleta || loading} onClick={importarFilaClube} className="flex-1 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs py-2 rounded-lg cursor-pointer">Importar {filaClube.length} planilhas</button>
                        <button type="button" data-fila-cancelar disabled={loading} onClick={() => { setFilaClube([]); setFilaIgnorados([]); }} className="px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-lg cursor-pointer">Cancelar</button>
                      </div>
                    </div>
                  )}
                  {escolhaLayout && (
                    <div className="rounded-lg border border-amber-500/50 bg-slate-900 p-3 space-y-2" data-escolha-layout>
                      <p className="text-[10px] font-bold text-amber-300">Os arquivos têm layouts diferentes. Qual deles é o relatório de vendas de {canalAlvoDash}?</p>
                      {escolhaLayout.grupos.map((g) => (
                        <label key={g.id} className={`block rounded-lg border p-2 cursor-pointer ${escolhaLayout.escolhido === g.id ? "border-amber-400 bg-amber-500/10" : "border-slate-700"}`} data-layout-grupo={g.id}>
                          <span className="flex items-start gap-2">
                            <input type="radio" name="layout-vendas" data-layout-radio={g.id} checked={escolhaLayout.escolhido === g.id} onChange={() => setEscolhaLayout((x) => x ? { ...x, escolhido: g.id } : x)} className="mt-0.5 cursor-pointer" />
                            <span className="min-w-0">
                              <span className="block text-[11px] font-bold text-slate-100">{g.arquivos.length} arquivo{g.arquivos.length === 1 ? "" : "s"}: {g.arquivos.slice(0, 2).map(caminhoDoArquivo).join(", ")}{g.arquivos.length > 2 ? ", ..." : ""}</span>
                              <span className="block text-[10px] text-slate-400 truncate" title={g.cabecalho.join(" | ")}>Colunas: {g.cabecalho.slice(0, 6).join(" · ")}{g.cabecalho.length > 6 ? " …" : ""}</span>
                            </span>
                          </span>
                        </label>
                      ))}
                      <div className="flex gap-2">
                        <button type="button" data-layout-importar disabled={!escolhaLayout.escolhido || loading} onClick={importarLayoutEscolhido} className="flex-1 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs py-2 rounded-lg cursor-pointer">Importar só este layout</button>
                        <button type="button" data-layout-cancelar disabled={loading} onClick={() => setEscolhaLayout(null)} className="px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-lg cursor-pointer">Cancelar</button>
                      </div>
                    </div>
                  )}
                  {progressoMeses && <p className="text-[11px] font-bold text-emerald-400" data-progresso-meses>{progressoMeses}</p>}
                </div>
              </div>

              <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-6">
                <h3 className="text-sm font-black text-emerald-400 uppercase tracking-wider">Consulta Tarifas Site</h3>
                <div className="bg-slate-950 p-5 rounded-xl border border-slate-800 space-y-3">
                  <p className="text-[10px] text-slate-400">Cruza ID do Pedido com a tarifa para descontar do líquido final. Na planilha da Vindi as colunas são achadas sozinhas pelos títulos <b>Número pedido</b> e <b>Taxa</b>; as letras abaixo só valem se a planilha não tiver esses títulos.</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Col ID Pedido</label>
                      <input type="text" value={colunaIdSite} onChange={e => setColunaIdSite(e.target.value.toUpperCase())} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono font-bold text-white uppercase outline-none" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Col Valor Tarifa</label>
                      <input type="text" value={colunaTarifaSite} onChange={e => setColunaTarifaSite(e.target.value.toUpperCase())} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-center font-mono font-bold text-white uppercase outline-none" />
                    </div>
                  </div>
                  <label className="block w-full text-center bg-indigo-600 hover:bg-indigo-500 transition text-white font-bold text-xs py-2.5 rounded-lg shadow cursor-pointer">
                    <span>Subir Tarifas do Site</span>
                    <input type="file" multiple data-upload-tarifas onChange={handleSubirTarifasSite} className="hidden" />
                  </label>
                  <label className="block w-full text-center border border-dashed border-indigo-700 text-slate-200 hover:bg-slate-800/60 transition font-bold text-[11px] py-2 rounded-lg cursor-pointer" data-botao-pasta="tarifas">
                    <span>📁 Escolher uma pasta inteira</span>
                    <input type="file" multiple data-pasta-tarifas onChange={handleSubirTarifasSite} className="hidden" {...({ webkitdirectory: "", directory: "" } as any)} />
                  </label>
                  <p className="text-[10px] text-slate-500" data-dica-multi-tarifas>Com várias planilhas (uma por mês, por exemplo), escolha todas de uma vez, a pasta inteira ou arquivos .zip: a base é regravada a cada envio e as tarifas são juntadas.</p>
                </div>
              </div>
            </div>

            {/* ZONA DE LIMPEZA DE DADOS */}
            <div className="bg-slate-900/90 p-6 rounded-2xl border border-rose-950/60 shadow-xl space-y-4 max-w-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <h3 className="text-sm font-black text-rose-400 uppercase tracking-wider">⚠️ Zona de Limpeza de Dados</h3>
                <div className="grid grid-cols-2 gap-2 w-48">
                  <select 
                    value={mesUpload} 
                    onChange={e => setMesUpload(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg p-1.5 text-xs text-white font-bold outline-none cursor-pointer"
                  >
                    {meses.map(m => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
                  </select>
                  <select 
                    value={anoUpload} 
                    onChange={e => setAnoUpload(e.target.value)} 
                    className="bg-slate-950 border border-slate-700 rounded-lg p-1.5 text-xs text-white font-bold outline-none cursor-pointer"
                  >
                    {anos.map(a => <option key={a} value={String(a)}>{a}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                <button onClick={() => apagarDadosPorTipo('faturados')} className="bg-slate-950 hover:bg-rose-950/40 text-rose-300 border border-rose-900 font-bold py-2 px-4 rounded-xl text-xs transition cursor-pointer">
                  Apagar Faturados ({mesAlvoDash})
                </button>
                <button onClick={() => apagarDadosPorTipo('vendas')} className="bg-slate-950 hover:bg-rose-950/40 text-rose-300 border border-rose-900 font-bold py-2 px-4 rounded-xl text-xs transition cursor-pointer">
                  Apagar Vendas · {canalAlvoDash} ({mesAlvoDash})
                </button>
                <button onClick={apagarVendasTodosCanais} data-apagar-vendas-todos className="bg-slate-950 hover:bg-rose-950/40 text-rose-300 border border-rose-900 font-bold py-2 px-4 rounded-xl text-xs transition cursor-pointer">
                  Apagar Vendas · todos os canais ({mesAlvoDash})
                </button>
              </div>
              <div className="pt-3 border-t border-slate-800 flex justify-end">
                <button onClick={zerarBancoTotal} className="bg-rose-600 hover:bg-rose-500 text-white font-black py-2.5 px-5 rounded-xl text-xs uppercase tracking-wider cursor-pointer">
                  🗑️ Zerar Banco Principal
                </button>
              </div>
            </div>

          </div>
        )}

      </div>
    </div>
  );
}