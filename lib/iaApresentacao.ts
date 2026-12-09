// Apresentação Time > "Gerar apresentação do mês" com descritivo: a pessoa escreve o que foi feito no mês (estratégias, ações, promoções,
// lives, ocorrências) e a IA distribui esse texto nos slides de cada canal. Regras de ouro:
//   1) números vêm SÓ do banco (os "fatos" abaixo): a IA não calcula nem inventa valor, só copia o que está nos fatos;
//   2) ações e motivos vêm SÓ do descritivo: o que a pessoa não contou fica vazio e o slide mantém o espaço vermelho "a escrever".
// Este arquivo não depende de servidor: o prompt e o leitor da resposta são testáveis sozinhos.
import { extrairJson } from "./iaPosts";

export interface FatosProdutoAds { produto: string; unidadesAds: number; unidadesTotal: number | null; faturamentoAds: number }
export interface FatosCanal {
  chave: string;
  canal: string;
  faturamento: number;
  faturamentoMesAnterior: number | null;
  variacaoPct: number | null;
  margemLiquidaPct: number | null;
  margemLiquidaRs: number;
  margemMesAnteriorPct: number | null;
  pedidos: number;
  produtoMaisVendido: { nome: string; unidades: number; faturamento: number; pctDoCanal: number | null } | null;
  ads: { investimento: number; faturamentoAds: number; roas: number | null; acosPct: number | null; tacosPct: number | null; pctDoCanal: number | null } | null;
  produtosAds: FatosProdutoAds[];
}
/** Números do mês todo (somados dos canais) e do ano, do mesmo cálculo dos slides: servem para conferir o que está escrito nas apresentações enviadas. */
export interface FatosTotais {
  faturamentoBruto: number; faturamentoBrutoMesAnterior: number | null; margemLiquidaPct: number | null; margemLiquidaRs: number; pedidos: number;
  metaDoMes: number; investimentoAds: number; budgetAnual: number; acumuladoNoAno: number; investimentoAdsNoAno: number;
}
export interface FatosMes { mes: string; canais: FatosCanal[]; devolucoesValor: number; devolucoesPct: number | null; totais?: FatosTotais }

export interface EstrategiaIA { titulo: string; resultado: string }
export interface TextoCanalIA {
  estrategias: EstrategiaIA[];
  maiorEfeito: { titulo: string; destaque: string; explicacao: string } | null;
  produto: { tags: string[]; motivo: string } | null;
  oportunidades: string[];
}
export interface TextosIA { canais: Record<string, TextoCanalIA>; devolucoes: string[]; proximosPassos: string[] }

export const MAX_DESCRITIVO = 12000;

const limpo = (v: unknown, max = 220) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const lista = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((x) => limpo(x, max)).filter(Boolean).slice(0, n);

export function pedidoApresentacao(descritivo: string, fatos: FatosMes): string {
  return `Você é analista de e-commerce da Best Fit (marca brasileira de garrafas, copos, squeezes, lancheiras, mochilas e acessórios) e prepara os textos da reunião mensal de ${fatos.mes}. Escreva em português do Brasil, direto e objetivo, no tom de uma apresentação executiva.

O GESTOR ESCREVEU ESTE DESCRITIVO DO MÊS (estratégias, ações, promoções, lives, ocorrências; pode vir por canal ou misturado):
"""
${descritivo.slice(0, MAX_DESCRITIVO)}
"""

FATOS DO MÊS, calculados pelo sistema a partir do banco de dados (valores em reais; percentuais já em %):
${JSON.stringify(fatos)}

TAREFA: para cada canal da lista de fatos, preencha os textos dos slides "Estratégias do mês".
REGRAS (leia com atenção):
1. Ações, campanhas, promoções e motivos só podem vir do DESCRITIVO. Não invente nenhuma ação. Se o descritivo não fala de um canal, devolva esse canal com listas vazias e campos "" (o slide ficará para a pessoa preencher).
2. Todo número que você escrever tem de estar no DESCRITIVO ou nos FATOS, copiado exatamente. Nunca calcule, estime nem arredonde de um jeito novo. Se faltar o número, escreva a frase sem número.
3. Nome do canal: use a "chave" de cada canal dos fatos como chave do JSON.
4. "estrategias": até 4 itens, na ordem de importância. "titulo": a ação em até 60 caracteres. "resultado": o efeito medido, em até 70 caracteres (ex.: "Pico de R$ 96 mil na semana da BF"); "" se o descritivo não traz resultado.
5. "maiorEfeito": a ação de maior efeito. Só preencha se o descritivo apontar claramente (ou se uma ação tiver número de resultado bem maior que as outras). "titulo" até 40 caracteres, "destaque" é o número-chave curto (ex.: "+29% de conversão"), "explicacao" uma frase de até 130 caracteres. Se não houver base, use null.
6. "produto": por que o produto mais vendido do canal (está em "produtoMaisVendido") vendeu bem, só se o descritivo explicar. "tags": até 2 palavras em maiúsculas (ex.: "PROMOÇÃO", "LIVE", "FULL"); "motivo": uma frase de até 130 caracteres. Se o descritivo não explica, use null.
7. "oportunidades": até 3 frases curtas (até 110 caracteres) com o que fazer no próximo mês. Podem vir do descritivo OU de algo claro nos fatos (ex.: ACOS alto, margem que caiu em relação a "margemMesAnteriorPct", produto com pouca venda via ADS), sem inventar causas. Se não houver base, lista vazia.
8. "devolucoes": até 3 ações do descritivo para reduzir devoluções e trocas ([] se não houver). "proximosPassos": até 4 itens do descritivo sobre o próximo mês, orçamento de campanhas ou propostas à diretoria ([] se não houver).
9. Sem emojis. Sem markdown.

Responda SOMENTE com JSON neste formato, sem texto antes ou depois:
{"canais":{"<chave>":{"estrategias":[{"titulo":"","resultado":""}],"maiorEfeito":{"titulo":"","destaque":"","explicacao":""},"produto":{"tags":[""],"motivo":""},"oportunidades":[""]}},"devolucoes":[""],"proximosPassos":[""]}`;
}

/** Lê a resposta da IA: só aceita chaves de canais que existem e devolve null quando não dá para usar nada. */
export function lerTextosApresentacao(texto: string, chavesValidas: string[]): TextosIA | null {
  const j = extrairJson(texto);
  if (!j || typeof j !== "object" || typeof j.canais !== "object" || j.canais === null || Array.isArray(j.canais)) return null;
  const canais: Record<string, TextoCanalIA> = {};
  for (const k of chavesValidas) {
    const c = (j.canais as Record<string, any>)[k];
    if (!c || typeof c !== "object") continue;
    const estrategias = (Array.isArray(c.estrategias) ? c.estrategias : [])
      .map((e: any) => ({ titulo: limpo(e?.titulo, 90), resultado: limpo(e?.resultado, 110) }))
      .filter((e: EstrategiaIA) => e.titulo).slice(0, 4);
    const me = c.maiorEfeito && typeof c.maiorEfeito === "object"
      ? { titulo: limpo(c.maiorEfeito.titulo, 60), destaque: limpo(c.maiorEfeito.destaque, 40), explicacao: limpo(c.maiorEfeito.explicacao, 190) } : null;
    const pr = c.produto && typeof c.produto === "object"
      ? { tags: lista(c.produto.tags, 2, 22).map((t) => t.toUpperCase()), motivo: limpo(c.produto.motivo, 190) } : null;
    canais[k] = {
      estrategias,
      maiorEfeito: me && (me.titulo || me.destaque || me.explicacao) ? me : null,
      produto: pr && pr.motivo ? pr : null,
      oportunidades: lista(c.oportunidades, 3, 150),
    };
  }
  if (Object.keys(canais).length === 0) return null;
  return { canais, devolucoes: lista(j.devolucoes, 3, 160), proximosPassos: lista(j.proximosPassos, 4, 160) };
}

/** True se a IA trouxe algum texto útil (usado para avisar "o descritivo não deu base para nenhum canal"). */
export function temTextoUtil(t: TextosIA | null): boolean {
  if (!t) return false;
  return Object.values(t.canais).some((c) => c.estrategias.length > 0 || c.maiorEfeito || c.produto || c.oportunidades.length > 0) || t.devolucoes.length > 0 || t.proximosPassos.length > 0;
}
