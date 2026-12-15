// Vídeos E-commerce: regras "marca + canal" em que NÃO se posta vídeo (ex.: FARM na Shopee, onde é proibido).
// Nesses pares a caixa do canal aparece sempre marcada e travada, e o produto não fica pendente por causa dela.
// A marcação é só visual/lógica (não grava nada nos produtos): se a regra for removida, a caixa volta ao que estava.
// Só lógica, sem rede nem tela, para poder testar.
import { normalizarNomeCanal } from "./vendasCanaisLogica";

/** Linha de config_regras_tiny (campo/coluna) onde as regras ficam guardadas, iguais para toda a equipe. */
export const CAMPO_REGRAS_VIDEO = "videos_marca_canal_bloqueado";

export interface RegraMarcaCanal { marca: string; canal: string }

const semAcento = (t: any) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");
/** "Farm" = "FARM" = "Fårm": compara marcas sem se importar com maiúsculas, acento ou espaços sobrando. */
export const normalizarMarca = (m: any): string => semAcento(m).toLowerCase().replace(/\s+/g, " ").trim();

const chaveRegra = (r: RegraMarcaCanal) => `${normalizarMarca(r.marca)}|${normalizarNomeCanal(r.canal)}`;

/** Lê o texto guardado; ignora lixo e repetições. */
export function lerRegras(texto: any): RegraMarcaCanal[] {
  let bruto: any;
  try { bruto = typeof texto === "string" ? JSON.parse(texto) : texto; } catch { return []; }
  if (!Array.isArray(bruto)) return [];
  const vistos = new Set<string>(); const saida: RegraMarcaCanal[] = [];
  for (const r of bruto) {
    const marca = String(r?.marca ?? "").trim(); const canal = String(r?.canal ?? "").trim();
    if (!marca || !canal) continue;
    const k = chaveRegra({ marca, canal });
    if (vistos.has(k)) continue;
    vistos.add(k); saida.push({ marca, canal });
  }
  return saida;
}
export const serializarRegras = (regras: RegraMarcaCanal[]): string => JSON.stringify(lerRegras(regras));

/** Adiciona a regra (sem repetir). */
export const adicionarRegra = (regras: RegraMarcaCanal[], nova: RegraMarcaCanal): RegraMarcaCanal[] => lerRegras([...regras, nova]);
export const removerRegra = (regras: RegraMarcaCanal[], alvo: RegraMarcaCanal): RegraMarcaCanal[] => regras.filter((r) => chaveRegra(r) !== chaveRegra(alvo));

/** Esta marca não posta vídeo neste canal? */
export function canalBloqueado(regras: RegraMarcaCanal[], marca: any, canal: string): boolean {
  const m = normalizarMarca(marca); const c = normalizarNomeCanal(canal);
  if (!m || !c) return false;
  return regras.some((r) => normalizarMarca(r.marca) === m && normalizarNomeCanal(r.canal) === c);
}

type ItemClipes = { marca?: string | null; clipes_enviados?: Record<string, any> | null };

/** Todos os itens do grupo são de marca bloqueada neste canal (a caixa fica marcada e travada). */
export const grupoBloqueado = (itens: ItemClipes[], regras: RegraMarcaCanal[], canal: string): boolean =>
  itens.length > 0 && itens.every((it) => canalBloqueado(regras, it.marca, canal));

/** Caixa do canal "cumprida": marcada de verdade em todos os itens OU bloqueada pela regra. */
export const canalCumprido = (itens: ItemClipes[], regras: RegraMarcaCanal[], canal: string): boolean =>
  itens.every((it) => canalBloqueado(regras, it.marca, canal) || Boolean((it.clipes_enviados || {})[canal]));

/** Vídeo realmente postado no canal (não conta o que só está bloqueado pela regra). */
export const canalPostado = (itens: ItemClipes[], regras: RegraMarcaCanal[], canal: string): boolean =>
  itens.length > 0 && itens.every((it) => !canalBloqueado(regras, it.marca, canal) && Boolean((it.clipes_enviados || {})[canal]));

/** Marcas diferentes (sem repetir, ordem alfabética) para escolher na configuração. */
export function marcasDisponiveis(...listas: { marca?: any }[][]): string[] {
  const mapa = new Map<string, string>();
  for (const l of listas) for (const it of l) {
    const nome = String(it?.marca ?? "").trim(); const k = normalizarMarca(nome);
    if (k && !mapa.has(k)) mapa.set(k, nome);
  }
  return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
}
