// Anúncio do Mercado Livre colado como TEXTO (Ctrl+A / Ctrl+C na página do anúncio).
// Existe porque o Mercado Livre bloqueia a leitura pelo servidor (API exige token e a página responde 403 para o IP da Vercel);
// o navegador do usuário lê normalmente, então ele copia a página e cola na tela. Função pura: roda no navegador e no servidor (sem cheerio).
import type { AnuncioML } from "./anuncioML";

export const MAX_TEXTO_ANUNCIO = 9000;
export const MIN_TEXTO_ANUNCIO = 80;

// A partir destes títulos a página deixa de falar do produto (perguntas, opiniões, outros anúncios, rodapé)
const CORTE = /^(perguntas( e respostas)?|o que (você|voce) quer saber\??|opini[õo]es( do produto| sobre o produto)?|avalia[çc][õo]es|produtos relacionados|quem viu este produto|quem comprou|ofertas relacionadas|mais an[úu]ncios|outros an[úu]ncios|veja tamb[ée]m|compare com|an[úu]ncios? patrocinados?|informa[çc][õo]es sobre o vendedor|medios de pago|meios de pagamento|trabalhe conosco|sobre o mercado livre)\b/i;
// Linhas de navegação/ruído do topo e do meio da página
const RUIDO = /^(ir para o conte[úu]do|mercado livre|digite o que voc[êe] quer encontrar|entre|crie a sua conta|compre|vender|ajuda|favoritos|minhas compras|categorias|ofertas|cupons|supermercado|moda|mercado play|vender|hist[óo]rico|nossos benef[íi]cios|comprar|adicionar ao carrinho|comprar agora|ver mais|ver menos|ver todas?|compartilhar|denunciar|voltar|seguinte|anterior|pr[óo]ximo)$/i;

const limpar = (s: string) => s.replace(/\r/g, "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/[ \t\u00a0]+/g, " ").trim();

/** Tira marcas que poderiam fechar o bloco de dados do pedido à IA (o texto colado é só dado de consulta). */
const semMarcas = (s: string) => s.replace(/<<<|>>>/g, " ");

export interface ResultadoTextoColado { anuncio: AnuncioML | null; erro: string }

/** Texto da página do anúncio -> anúncio. Sem ficha técnica separada: a IA lê tudo como "descrição do anúncio". */
export function anuncioDeTextoColado(textoBruto: unknown, link = "", mlb_id = ""): ResultadoTextoColado {
  const bruto = String(textoBruto ?? "");
  if (/<\s*(html|body|div|script|head)\b/i.test(bruto)) return { anuncio: null, erro: "Isso parece o código da página (HTML). Volte ao anúncio, aperte Ctrl+A e Ctrl+C (copiar o texto que aparece na tela) e cole aqui." };

  const linhas = bruto.split("\n").map(limpar).filter(Boolean);
  const util: string[] = [];
  for (const l of linhas) {
    if (util.length >= 3 && CORTE.test(l)) break; // só corta depois de algum conteúdo, para não esvaziar o texto se ele começar por um título parecido
    if (RUIDO.test(l)) continue;
    util.push(l);
  }
  // linhas repetidas seguidas (a página repete preço e título em vários blocos)
  const semRepetir = util.filter((l, i) => i === 0 || l !== util[i - 1]);
  const texto = semMarcas(semRepetir.join("\n")).slice(0, MAX_TEXTO_ANUNCIO);
  if (texto.length < MIN_TEXTO_ANUNCIO) return { anuncio: null, erro: `Texto curto demais (${texto.length} caracteres). Abra o anúncio, aperte Ctrl+A e Ctrl+C e cole a página inteira aqui.` };

  // título: primeira linha que parece nome de produto (não é só número, preço ou condição "Novo | 120 vendidos")
  const titulo = semRepetir.find((l) => l.length >= 12 && l.length <= 200 && !/^(R\$|\d)/.test(l) && !/^(novo|usado)\b.*vendid/i.test(l)) || semRepetir[0] || "Anúncio de referência";
  const preco = (() => { const m = /R\$\s*([\d.]+(?:,\d{2})?)/.exec(texto); if (!m) return null; const n = Number(m[1].replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; })();

  return {
    erro: "",
    anuncio: {
      mlb_id, url: link, titulo: titulo.slice(0, 300), preco, marca: "", vendedor: "",
      descricao: texto, atributos: [], fotos: [], fonte: "texto",
    },
  };
}
