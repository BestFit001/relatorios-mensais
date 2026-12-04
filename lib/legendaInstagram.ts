// Apoio ao modo apresentação das Redes Sociais: separa a legenda em pedaços (texto, #hashtag, @menção, link)
// para pintar como no Instagram, e formata a data do post ("5 de dezembro").

export type PedacoLegenda = { texto: string; tipo: "texto" | "tag" | "mencao" | "link" };

// #hashtag e @menção (letras com acento, números, _ e . nas menções); links http(s)
const PADRAO = /(https?:\/\/[^\s]+|#[\p{L}\p{N}_]+|@[\p{L}\p{N}_.]*[\p{L}\p{N}_])/gu;

export function partirLegenda(legenda: string | null | undefined): PedacoLegenda[] {
  const texto = String(legenda ?? "");
  if (!texto) return [];
  const saida: PedacoLegenda[] = [];
  let fim = 0;
  for (const m of texto.matchAll(PADRAO)) {
    const ini = m.index ?? 0;
    if (ini > fim) saida.push({ texto: texto.slice(fim, ini), tipo: "texto" });
    const achado = m[0];
    saida.push({ texto: achado, tipo: achado.startsWith("#") ? "tag" : achado.startsWith("@") ? "mencao" : "link" });
    fim = ini + achado.length;
  }
  if (fim < texto.length) saida.push({ texto: texto.slice(fim), tipo: "texto" });
  return saida;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "2026-12-05" → "5 de dezembro" (sem depender do fuso do navegador). Vazio se a data for inválida. */
export function dataPorExtenso(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return "";
  const mes = MESES[Number(m[2]) - 1];
  return mes ? `${Number(m[3])} de ${mes}` : "";
}
