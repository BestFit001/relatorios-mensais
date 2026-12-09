// Mapa Best > Consulta por SKU: a data da ÚLTIMA ENTRADA (nota de entrada, lançada no Tiny) e da ÚLTIMA SAÍDA (nota fiscal de venda emitida) de cada SKU.
// A API v3 do Tiny não filtra notas por produto: a tela lê as notas da mais nova para a mais antiga e procura o SKU nos itens. Aqui só as regras (sem rede).
import type { LinhaEntrada } from "./tinyEntradas";

export const MAX_SKUS_CONSULTA = 50;
/** Notas que não contam como "NF-e gerada": pendente (1), cancelada (3), rejeitada (5) e denegada (10). */
export const SITUACOES_SEM_NFE = [1, 3, 5, 10];
export const notaGerada = (situacao: any): boolean => { const s = Number(situacao); return !(Number.isFinite(s) && SITUACOES_SEM_NFE.includes(s)); };

export const normalizarSkuConsulta = (v: any): string => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
/** Texto comparável: minúsculo, sem acento, sem pontuação, espaços colapsados. */
export const normalizarNome = (v: any): string => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** "22938002280, 22939003280\n8872003021" -> lista sem repetição (pela forma normalizada), no máximo MAX_SKUS_CONSULTA. */
export function lerListaSkus(texto: string): string[] {
  const vistos = new Set<string>(); const lista: string[] = [];
  for (const parte of String(texto ?? "").split(/[\s,;]+/)) {
    const bruto = parte.trim(); const k = normalizarSkuConsulta(bruto);
    if (!k || vistos.has(k)) continue;
    vistos.add(k); lista.push(bruto);
    if (lista.length >= MAX_SKUS_CONSULTA) break;
  }
  return lista;
}

export interface ProdutoConsulta { id: string; sku: string; nome: string; gtin?: string | null }

/** A linha da nota é o produto pelo vínculo do Tiny (idProduto igual) ou pelo código (SKU próprio, como nas notas de saída). */
export const casaPorVinculo = (l: Pick<LinhaEntrada, "idProduto" | "codigo">, p: ProdutoConsulta): boolean =>
  (!!l.idProduto && !!p.id && l.idProduto === p.id) || (!!l.codigo && normalizarSkuConsulta(l.codigo) === normalizarSkuConsulta(p.sku));

/** Mesmo nome (sem acento/pontuação): serve só para escolher quais itens da nota de entrada valem a leitura do EAN. */
export const casaPorNome = (l: Pick<LinhaEntrada, "descricao">, p: ProdutoConsulta): boolean => { const a = normalizarNome(l.descricao); return !!a && a === normalizarNome(p.nome); };

export interface ResultadoEntradaSku {
  /** data em que a nota foi lançada no Tiny (ou, sem ela, a de emissão) */
  data: string; daEmissao: boolean; numero: string; serie: string; quantidade: number | null; unidade: string; fornecedor: string; natureza?: string;
  como: "vinculo" | "ean" | "nome";
}
export interface ResultadoSaidaSku {
  /** data de emissão da NF-e de saída */
  data: string; numero: string; serie: string; quantidade: number | null; unidade: string; canal: string; natureza: string; situacao: string;
}

export const dataBrIso = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso || "—");
