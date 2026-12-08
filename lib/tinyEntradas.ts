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
  /** data de emissão da nota (AAAA-MM-DD, como o Tiny devolve) */
  dataEmissao: string;
  /** data em que a nota foi incluída no Tiny, quando o detalhe da nota traz (campo dataInclusao) */
  dataInclusao: string;
  /** nome do emitente/fornecedor (a API chama de "cliente" na nota) */
  fornecedor: string;
  idProduto: string;
  codigo: string;
  descricao: string;
  unidade: string;
  quantidade: number | null;
  valorUnitario: number | null;
}

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const numero = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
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
    idProduto: txt(i.idProduto), codigo: txt(i.codigo), descricao: txt(i.descricao), unidade: txt(i.unidade),
    quantidade: numero(i.quantidade), valorUnitario: numero(i.valorUnitario),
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
