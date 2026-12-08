// Amazon com a fórmula do Mercado Livre Premium (Promoções > Amazon).
// O Mercado Livre compara o preço dos anúncios dele com o da Amazon, então o PDV da Amazon pode sair do MESMO cálculo do ML Premium:
// comissão do anúncio (ou 19% quando o SKU não tem anúncio Premium), tarifa fixa de R$ 6,50 abaixo de R$ 79, frete por peso/medidas,
// imposto de 9% e o MENOR preço que fecha o lucro (lib/pdvIdeal.ts). É a mesma conta da Calculadora para "Mercado Livre 1 Premium".
import { acharPdvIdeal } from "./pdvIdeal";

// Tabela de frete do ML igual à da Calculadora e da precificação do Mercado Livre (vai até a faixa de 7 kg; acima disso vale a última linha).
// É de propósito: o preço da Amazon só fica idêntico ao do ML se usar a MESMA conta que o ML usa hoje.
const matrizFretes = [
  { atePeso: 0.3, faixas: { "78.99": 8.15, "99.99": 12.95, "119.99": 14.95, "149.99": 16.95, "199.99": 19.05, "200": 21.65 } },
  { atePeso: 0.5, faixas: { "78.99": 8.25, "99.99": 13.85, "119.99": 16.15, "149.99": 18.15, "199.99": 20.45, "200": 23.25 } },
  { atePeso: 1.0, faixas: { "78.99": 8.45, "99.99": 14.45, "119.99": 16.85, "149.99": 19.05, "199.99": 21.35, "200": 24.45 } },
  { atePeso: 1.5, faixas: { "78.99": 8.65, "99.99": 14.75, "119.99": 17.15, "149.99": 19.45, "199.99": 21.75, "200": 25.45 } },
  { atePeso: 2.0, faixas: { "78.99": 8.75, "99.99": 15.05, "119.99": 17.65, "149.99": 19.85, "199.99": 22.25, "200": 25.55 } },
  { atePeso: 3.0, faixas: { "78.99": 9.15, "99.99": 16.45, "119.99": 19.15, "149.99": 21.65, "199.99": 24.35, "200": 27.05 } },
  { atePeso: 4.0, faixas: { "78.99": 9.75, "99.99": 17.85, "119.99": 20.75, "149.99": 23.35, "199.99": 26.35, "200": 29.25 } },
  { atePeso: 5.0, faixas: { "78.99": 10.25, "99.99": 19.75, "119.99": 22.85, "149.99": 26.05, "199.99": 29.25, "200": 32.45 } },
  { atePeso: 6.0, faixas: { "78.99": 10.35, "99.99": 25.95, "119.99": 29.15, "149.99": 33.35, "199.99": 36.45, "200": 40.85 } },
  { atePeso: 7.0, faixas: { "78.99": 10.45, "99.99": 27.55, "119.99": 31.65, "149.99": 36.75, "199.99": 40.85, "200": 45.25 } },
];

function calcularFreteMlCalculadora(pdv: number, pesoReal: number, altura: number, largura: number, comprimento: number): number {
  if (pdv < 79.00) return 0.00;
  const pesoVolumetrico = (altura * largura * comprimento) / 6000;
  const pesoConsiderado = Math.max(pesoReal, pesoVolumetrico);
  let linhaFrete = matrizFretes.find(m => pesoConsiderado <= m.atePeso);
  if (!linhaFrete) linhaFrete = matrizFretes[matrizFretes.length - 1];

  let valorFrete = 0;
  if (pdv < 79) valorFrete = linhaFrete.faixas["78.99"];
  else if (pdv < 100) valorFrete = linhaFrete.faixas["99.99"];
  else if (pdv < 120) valorFrete = linhaFrete.faixas["119.99"];
  else if (pdv < 150) valorFrete = linhaFrete.faixas["149.99"];
  else if (pdv < 200) valorFrete = linhaFrete.faixas["199.99"];
  else valorFrete = linhaFrete.faixas["200"];
  return valorFrete || 0;
}

/** Como a Calculadora: só vale o anúncio cujo SKU tem 10+ caracteres (SKU curto é código solto, não o do cadastro). */
export const skuValidoMl = (skuNormalizado: string) => skuNormalizado.length >= 10;

export interface AnuncioMl { comissao: number; peso_real: number; altura: number; largura: number; comprimento: number }

/** "19%", "0,19" ou 19 -> 19 (em %). */
export function lerComissaoMl(valor: any): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") return valor > 0 && valor < 1 ? valor * 100 : valor;
  const num = parseFloat(String(valor).replace(/%/g, "").trim().replace(",", "."));
  if (isNaN(num)) return 0;
  return num > 0 && num < 1 ? num * 100 : num;
}

export function anuncioMlDe(linha: any): AnuncioMl {
  return {
    comissao: lerComissaoMl(linha?.comissao), peso_real: Number(linha?.peso_real || 2.0), altura: Number(linha?.altura || 10),
    largura: Number(linha?.largura || 10), comprimento: Number(linha?.comprimento || 10),
  };
}

export interface PdvMlPremium { pdv: number; inviavel: boolean; comissaoPct: number; temAnuncioPremium: boolean }

export function pdvComoMlPremium(anuncios: AnuncioMl[], custo: number, margemPct: number): PdvMlPremium {
  const premium = anuncios.find((a) => a.comissao > 14);
  const comissaoPct = premium ? premium.comissao / 100 : 0.19;
  const ref = premium || anuncios[0] || null;
  const peso = ref && Number(ref.peso_real) > 0 ? Number(ref.peso_real) : 2.0;
  const altura = ref && Number(ref.altura) > 0 ? Number(ref.altura) : 10;
  const largura = ref && Number(ref.largura) > 0 ? Number(ref.largura) : 10;
  const comprimento = ref && Number(ref.comprimento) > 0 ? Number(ref.comprimento) : 10;
  const achado = acharPdvIdeal({
    pontos: [0, 79, 100, 120, 150, 200],
    paramsEm: (preco) => ({ comissaoPct, tarifaFixa: preco < 79 ? 6.5 : 0, frete: calcularFreteMlCalculadora(preco, peso, altura, largura, comprimento) }),
    custoProduto: custo, rebate: 0, margemPct, imposto: 0.09,
  });
  return { pdv: achado.pdv, inviavel: achado.inviavel, comissaoPct: achado.params.comissaoPct, temAnuncioPremium: !!premium };
}
