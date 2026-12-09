// Histórico de entrada (Mapa Best): produtos que entraram por nota fiscal de ENTRADA (GET /notas?tipo=E da API v3 do Tiny).
// Funções puras, sem rede: servem ao servidor (que lê o Tiny) e à tela (que mostra e conta os produtos).
// A API não filtra notas por produto; cada nota traz os itens (idProduto, codigo, descricao, quantidade). Na lista os itens podem vir nulos: aí é preciso ler a nota (GET /notas/{id}).
import { SITUACOES_NOTA } from "./tinyGca";

export interface LinhaEntrada {
  notaId: string;
  numero: string;
  serie: string;
  situacao: number | null;
  situacaoNome: string;
  /** data de emissão da nota pelo fornecedor (AAAA-MM-DD) */
  dataEmissao: string;
  /** data em que a nota foi lançada (incluída) no Tiny: é a "data de entrada" (campo dataInclusao, só vem ao abrir a nota) */
  dataInclusao: string;
  /** nome do emitente/fornecedor (a API chama de "cliente" na nota) */
  fornecedor: string;
  idItem: string;
  idProduto: string;
  /** código do produto na nota (o do fornecedor, não o SKU da Best Fit) */
  codigo: string;
  /** EAN/GTIN do item (só dígitos); vem de GET /notas/{id}/itens/{idItem} */
  gtin: string;
  descricao: string;
  unidade: string;
  quantidade: number | null;
  valorUnitario: number | null;
  /** natureza da operação do item (ex.: Venda de mercadoria), quando o Tiny informa */
  natureza?: string;
  /** CFOP do item (só dígitos), quando o Tiny informa */
  cfop?: string;
}

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const numero = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const soDigitos = (v: any) => txt(v).replace(/\D/g, "");
const soData = (v: any) => { const t = txt(v); return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t; };

/** Notas que não entram no estoque de verdade: cancelada (3), rejeitada (5) e denegada (10). */
export const SITUACOES_SEM_ENTRADA = [3, 5, 10];

/** Itens de uma nota (da lista ou do detalhe) -> uma linha por item. Nota sem itens devolve lista vazia. */
export function linhasDaNota(n: any): LinhaEntrada[] {
  const itens: any[] = Array.isArray(n?.itens) ? n.itens : [];
  const s = n?.situacao === null || n?.situacao === undefined || n?.situacao === "" ? NaN : Number(n.situacao);
  const sit = Number.isFinite(s) ? s : null;
  return itens.filter((i) => i && typeof i === "object").map((i) => ({
    notaId: txt(n?.id), numero: txt(n?.numero), serie: txt(n?.serie), situacao: sit, situacaoNome: sit !== null ? SITUACOES_NOTA[sit] || `Situação ${sit}` : "—",
    dataEmissao: soData(n?.dataEmissao), dataInclusao: soData(n?.dataInclusao), fornecedor: txt(n?.cliente?.nome || n?.cliente?.fantasia),
    idItem: txt(i.idItem ?? i.id), idProduto: txt(i.idProduto), codigo: txt(i.codigo), gtin: soDigitos(i.gtin), descricao: txt(i.descricao), unidade: txt(i.unidade),
    quantidade: numero(i.quantidade), valorUnitario: numero(i.valorUnitario), natureza: txt(i.naturezaOperacao), cfop: soDigitos(i.cfop),
  }));
}

/** A nota vale para o histórico de entrada? (não cancelada, rejeitada nem denegada) */
export const notaContaEntrada = (n: any): boolean => { const s = Number(n?.situacao); return !(Number.isFinite(s) && SITUACOES_SEM_ENTRADA.includes(s)); };

/** Chave do produto: o id do Tiny; sem id, o código (SKU). */
export const chaveProdutoEntrada = (l: Pick<LinhaEntrada, "idProduto" | "codigo" | "descricao">) => l.idProduto || l.codigo || l.descricao;

/**
 * Junta as linhas de uma nota ao que já foi coletado, respeitando o limite de produtos distintos do teste:
 * produto novo só entra enquanto houver vaga; produto já coletado sempre entra (outras notas dele).
 */
export function acumularEntradas(atual: LinhaEntrada[], novas: LinhaEntrada[], limiteProdutos: number): LinhaEntrada[] {
  const vistos = new Set(atual.map(chaveProdutoEntrada));
  const saida = [...atual];
  for (const l of novas) {
    const k = chaveProdutoEntrada(l);
    if (!k) continue;
    if (!vistos.has(k)) { if (vistos.size >= limiteProdutos) continue; vistos.add(k); }
    saida.push(l);
  }
  return saida;
}

/** EAN comparável: só dígitos e sem zeros à esquerda (o mesmo código aparece como 13 ou 14 dígitos conforme o cadastro). Vazio e zeros = sem EAN. */
export const normalizarEan = (v: any): string => { const d = soDigitos(v).replace(/^0+/, ""); return d.length >= 8 ? d : ""; };

export interface ProdutoComEan { id: string; sku: string; nome: string; gtin?: string | null }

/** Produtos cadastrados (por EAN) que correspondem a um EAN da nota. Vários resultados = EAN repetido no cadastro. */
export function acharPorEan<T extends ProdutoComEan>(ean: string, indice: Map<string, T[]>): T[] {
  const k = normalizarEan(ean);
  return k ? indice.get(k) || [] : [];
}

/** Índice EAN -> produtos, uma vez só (a lista de produtos tem milhares de linhas). */
export function indicePorEan<T extends ProdutoComEan>(produtos: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const p of produtos) { const k = normalizarEan(p.gtin); if (!k) continue; const l = m.get(k); if (l) l.push(p); else m.set(k, [p]); }
  return m;
}

/** Data de entrada mostrada: a de lançamento no Tiny; sem ela, a de emissão da nota (marcada como tal na tela). */
export const dataDeEntrada = (l: Pick<LinhaEntrada, "dataInclusao" | "dataEmissao">): { data: string; daEmissao: boolean } =>
  l.dataInclusao ? { data: l.dataInclusao, daEmissao: false } : { data: l.dataEmissao, daEmissao: true };

/**
 * A nota é DEVOLUÇÃO (de cliente, nas entradas; ao fornecedor, nas saídas)? Não vale como entrada de fornecedor nem como venda.
 * Pelos dados da nota: origem "devolucao"; natureza da operação com "devolu"; ou CFOP de devolução (x.2xx e x.410 a x.413, com x = 1, 2, 3, 5, 6 ou 7).
 * Sem CFOP nem natureza nos itens, a nota de entrada emitida por pessoa física (cliente) também é tratada como devolução.
 * Nota sem itens (lista do Tiny sem eles) só é reconhecida pela origem; o detalhe da nota decide o resto.
 */
export function notaEDevolucao(n: any): boolean {
  if (txt(n?.origem?.tipo).toLowerCase() === "devolucao") return true;
  const itens: any[] = Array.isArray(n?.itens) ? n.itens.filter((i: any) => i && typeof i === "object") : [];
  if (!itens.length) return false;
  let temInfo = false;
  for (const i of itens) {
    const nat = txt(i.naturezaOperacao), cfop = soDigitos(i.cfop);
    if (nat || cfop) temInfo = true;
    if (/devolu/i.test(nat) || /^[123567]2\d\d$/.test(cfop) || /^[123567]41[0-3]$/.test(cfop)) return true;
  }
  return !temInfo && txt(n?.tipo) === "E" && /^f/i.test(txt(n?.cliente?.tipoPessoa));
}
