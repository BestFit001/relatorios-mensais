// Correção em massa dos "SKUs fora da base de custos" (Upload > Vendas Pendentes): monta a planilha para baixar
// e interpreta a planilha preenchida (SKU correto, título do produto e custo unitário) devolvendo o que deve ser gravado.

export interface GrupoForaDaBase {
  sku: string;                 // SKU normalizado
  produtos: string[];
  canais: Set<string>;
  linhas: number;
  somaPreco: number;
}

export const COL_SKU = "SKU";
export const COL_PRODUTO_PLANILHA = "PRODUTO (PLANILHA)";
export const COL_CANAIS = "CANAIS";
export const COL_VENDAS = "VENDAS";
export const COL_PRECO_MEDIO = "PREÇO MÉDIO";
export const COL_SKU_CORRETO = "SKU CORRETO";
export const COL_TITULO = "TÍTULO DO PRODUTO";
export const COL_CUSTO = "CUSTO UNITÁRIO";
export const COL_MARCA = "MARCA";
export const CABECALHO_PLANILHA = [COL_SKU, COL_PRODUTO_PLANILHA, COL_CANAIS, COL_VENDAS, COL_PRECO_MEDIO, COL_SKU_CORRETO, COL_TITULO, COL_CUSTO, COL_MARCA];

/** Linhas da planilha para baixar: uma por SKU fora da base, mais vendidos primeiro; as 4 últimas colunas ficam em branco para preencher. */
export function linhasParaPlanilha(grupos: GrupoForaDaBase[]): Record<string, string | number>[] {
  return [...grupos].sort((a, b) => b.linhas - a.linhas || a.sku.localeCompare(b.sku)).map((g) => ({
    [COL_SKU]: g.sku,
    [COL_PRODUTO_PLANILHA]: g.produtos[0] || "",
    [COL_CANAIS]: Array.from(g.canais).join(" / "),
    [COL_VENDAS]: g.linhas,
    [COL_PRECO_MEDIO]: g.linhas ? Math.round((g.somaPreco / g.linhas) * 100) / 100 : 0,
    [COL_SKU_CORRETO]: "",
    [COL_TITULO]: "",
    [COL_CUSTO]: "",
    [COL_MARCA]: "",
  }));
}

const chaveCabecalho = (t: any) =>
  String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export interface AcaoCorrecao {
  skuAtual: string;
  skuCorreto: string;
  renomear: boolean;            // o SKU das vendas muda
  titulo?: string;
  custo?: number;
  marca?: string;
  naBase: boolean;              // o SKU correto já existe na base de custos
}
export interface ResultadoInterpretacao {
  acoes: AcaoCorrecao[];
  semPreenchimento: number;
  incompletas: { sku: string; motivo: string }[];
  naoEncontradas: string[];
  repetidas: number;
}

/**
 * Lê a matriz da planilha (primeira linha com o cabeçalho) e decide o que fazer com cada SKU.
 * - sem nada preenchido: ignora;
 * - SKU correto fora da base: exige título e custo (> 0), senão a linha fica "incompleta" e nada é gravado para ela;
 * - SKU correto já na base: pode só renomear as vendas, e título/custo (se vierem) corrigem o cadastro.
 */
export function interpretarPlanilha(
  linhas: any[][],
  gruposAtuais: Set<string>,
  base: Map<string, { sku: string; produto: string }>,
  normalizarSku: (v: any) => string,
  numero: (v: any) => number,
): ResultadoInterpretacao {
  const resultado: ResultadoInterpretacao = { acoes: [], semPreenchimento: 0, incompletas: [], naoEncontradas: [], repetidas: 0 };
  let cab = -1;
  let idx: Record<string, number> = {};
  for (let i = 0; i < Math.min(linhas.length, 15); i++) {
    const m: Record<string, number> = {};
    (linhas[i] || []).forEach((c, j) => {
      const k = chaveCabecalho(c);
      if ((k === "sku" || k === "skuatual") && m.sku === undefined) m.sku = j;
      else if (k === "skucorreto" || k === "novosku") m.correto = j;
      else if (k === "titulodoproduto" || k === "titulo" || k === "nomedoproduto" || k === "titulocorreto") m.titulo = j;
      else if (k.startsWith("custo")) m.custo = j;
      else if (k === "marca") m.marca = j;
    });
    if (m.sku !== undefined && (m.correto !== undefined || m.titulo !== undefined || m.custo !== undefined)) { cab = i; idx = m; break; }
  }
  if (cab < 0) throw new Error("não encontrei o cabeçalho. Use a planilha baixada aqui (colunas SKU, SKU CORRETO, TÍTULO DO PRODUTO e CUSTO UNITÁRIO).");

  const porSku = new Map<string, AcaoCorrecao>();
  for (let i = cab + 1; i < linhas.length; i++) {
    const r = linhas[i] || [];
    const atual = normalizarSku(r[idx.sku]);
    if (!atual) continue;
    if (!gruposAtuais.has(atual)) { resultado.naoEncontradas.push(atual); continue; }
    const corretoDigitado = idx.correto !== undefined ? normalizarSku(r[idx.correto]) : "";
    const titulo = idx.titulo !== undefined ? String(r[idx.titulo] ?? "").trim() : "";
    const custo = idx.custo !== undefined ? numero(r[idx.custo]) : 0;
    const marca = idx.marca !== undefined ? String(r[idx.marca] ?? "").trim() : "";
    if (!corretoDigitado && !titulo && !(custo > 0)) { resultado.semPreenchimento++; continue; }

    const correto = corretoDigitado || atual;
    const naBase = base.has(correto);
    if (!naBase && !(titulo && custo > 0)) {
      resultado.incompletas.push({ sku: atual, motivo: `${correto} não está na base de custos: informe o título e o custo unitário (maior que zero)` });
      continue;
    }
    if (porSku.has(atual)) resultado.repetidas++;
    porSku.set(atual, { skuAtual: atual, skuCorreto: correto, renomear: correto !== atual, titulo: titulo || undefined, custo: custo > 0 ? custo : undefined, marca: marca || undefined, naBase });
  }
  resultado.acoes = Array.from(porSku.values());
  return resultado;
}
