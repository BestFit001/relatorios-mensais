// Estoque usado nas abas de Promoções (ML, Magalu, Shopee, TikTok, Amazon).
// Fonte principal: o estoque que o app já puxa do Tiny pela API (a cada hora) e guarda em best_produtos. A planilha de estoque (inventário) vira contingência:
// vale só se a pessoa escolher, ou se a API estiver sem leitura recente. Quando as duas existem, a planilha serve de contraponto (quantos SKUs divergem).
import { buscarTudo } from "./buscarTudo";
import { lerEstoqueTiny, type ConfigPromoTiny } from "./promoTiny";

/** A API é lida de hora em hora, mas só de dia (à noite não há leitura): depois de 14 h sem nenhuma leitura algo parou. */
export const LIMITE_LEITURA_H = 14;

export type ModoEstoque = "api" | "planilha";
export interface EstoqueApi {
  /** SKU normalizado -> saldo (SKU repetido soma) */
  mapa: Map<string, number>;
  comEstoque: number;
  /** leitura mais recente e mais antiga entre os produtos lidos (ISO) */
  leituraMax: string | null;
  leituraMin: string | null;
  /** há leitura recente (dentro de LIMITE_LEITURA_H) */
  recente: boolean;
}
export interface EstoqueEscolhido { fonte: ModoEstoque; nome: string; mapa: Map<string, number>; comEstoque: number; aviso?: string }

export const horasDesde = (iso: string | null, agora = Date.now()): number | null => (iso ? Math.max(0, (agora - new Date(iso).getTime()) / 3600e3) : null);
export const textoIdade = (h: number | null): string => (h === null ? "sem leitura" : h < 1 ? "há menos de 1 h" : h < 48 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} dias`);

/** Monta o estoque da API a partir das linhas de best_produtos (pai e inativo ficam de fora; produto nunca lido também). Pura, para testar. */
export function montarEstoqueApi(linhas: { sku: any; estoque_saldo: any; estoque_em: any; situacao?: any; tipo_variacao?: any }[], normalizar: (v: any) => string, agora = Date.now()): EstoqueApi {
  const mapa = new Map<string, number>(); let max: string | null = null, min: string | null = null;
  for (const l of linhas) {
    if (String(l.situacao ?? "A") !== "A" || l.tipo_variacao === "P" || !l.estoque_em) continue;
    const sku = normalizar(l.sku); if (!sku) continue;
    mapa.set(sku, (mapa.get(sku) || 0) + (Number(l.estoque_saldo) || 0));
    const em = String(l.estoque_em);
    if (!max || em > max) max = em; if (!min || em < min) min = em;
  }
  const h = horasDesde(max, agora);
  return { mapa, comEstoque: Array.from(mapa.values()).filter((v) => v > 0).length, leituraMax: max, leituraMin: min, recente: h !== null && h <= LIMITE_LEITURA_H };
}

export async function carregarEstoqueApi(normalizar: (v: any) => string): Promise<EstoqueApi> {
  const linhas = await buscarTudo("best_produtos", "sku,estoque_saldo,estoque_em,situacao,tipo_variacao");
  return montarEstoqueApi(linhas, normalizar);
}

/** O estoque que vale para a promoção. null = não há de onde tirar (API vazia no modo api; sem planilha no modo planilha). */
export function escolherEstoque(o: { modo: ModoEstoque; api: EstoqueApi | null; planilha: { nome: string; linhas: any[][] } | null; cfg: ConfigPromoTiny; normalizar: (v: any) => string }): EstoqueEscolhido | null {
  if (o.modo === "planilha") {
    if (!o.planilha) return null;
    const l = lerEstoqueTiny(o.planilha.linhas, o.cfg, o.normalizar);
    return { fonte: "planilha", nome: o.planilha.nome, mapa: l.mapa, comEstoque: l.comEstoque, aviso: l.aviso };
  }
  if (!o.api || o.api.mapa.size === 0) return null;
  const h = horasDesde(o.api.leituraMax);
  return { fonte: "api", nome: "API do Tiny", mapa: o.api.mapa, comEstoque: o.api.comEstoque,
    aviso: o.api.recente ? undefined : `A última leitura do estoque pela API foi ${textoIdade(h)} (o normal é no máximo ${LIMITE_LEITURA_H} h). Confira em Mapa Best ou use a planilha de contingência.` };
}

/** Contraponto: quantos SKUs têm saldo diferente na API e na planilha (só entre os que a planilha traz). */
export function compararEstoques(api: Map<string, number>, planilha: Map<string, number>): { comuns: number; divergentes: number; exemplos: { sku: string; api: number; planilha: number }[] } {
  let comuns = 0, divergentes = 0; const exemplos: { sku: string; api: number; planilha: number }[] = [];
  for (const [sku, p] of planilha) {
    comuns++; const a = api.get(sku) ?? 0;
    if (a !== p) { divergentes++; if (exemplos.length < 5) exemplos.push({ sku, api: a, planilha: p }); }
  }
  return { comuns, divergentes, exemplos };
}
