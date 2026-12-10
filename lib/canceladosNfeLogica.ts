// Checagem de Cancelados > NF-e em cancelados: lê as planilhas de pedidos da Netshoes, do Magalu e da Centauro (podem vir juntas), separa os pedidos
// cancelados no canal e, com as notas que o Tiny (API v3) devolve para cada pedido, aponta os que continuam com NF-e APROVADA.
// Só lógica (sem rede nem tela), para a tela e os testes usarem o mesmo código.
import { statusContem } from "./checagemCanceladosLogica";
import { baixaPorSku, type ItemGuardado } from "./conferenciaCanceladosLogica";
import { idPedidoFaturado, SITUACOES_FATURADAS } from "./notasNosFaturados";

export type CanalPlanilha = "Netshoes" | "Magalu" | "Centauro";
export const CANAIS_PLANILHA: CanalPlanilha[] = ["Netshoes", "Magalu", "Centauro"];

export interface ItemPlanilha { sku: string; quantidade: number; produto: string }
export interface PedidoPlanilha {
  id: string;                // número do pedido como o canal e o Tiny escrevem (ex.: 162653938, LU-1502170665937660, 100623766301)
  canal: CanalPlanilha;
  status: string;            // status do pedido na planilha do canal
  data: string;              // AAAA-MM-DD (data do pedido), vazio se não achou
  itens: ItemPlanilha[];
  valor: number | null;      // valor do pedido na planilha (quando traz)
  nfNoCanal: string;         // NF-e que a planilha do canal já mostra (chave de acesso ou data de faturamento), vazio se não traz
}
export interface PlanilhaLida {
  canal: CanalPlanilha | null;
  arquivo: string;
  linhas: number;
  pedidos: PedidoPlanilha[];
  status: { status: string; pedidos: number }[];   // todos os status achados, com quantos pedidos cada um
  avisos: string[];
}

// ---------------------------------------------------------------- texto e números
const norm = (s: any) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Caracteres que o Windows-1252 coloca nas posições 0x80-0x9F (o "Ú" quebrado vira "Ãš": o "š" é o byte 0x9A)
const CP1252: Record<string, number> = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };

/** Planilha do Magalu vem com acentos quebrados ("NÃºmero", "Ãšltimo"): refaz o UTF-8 que foi lido como Latin-1/Windows-1252. Texto normal passa direto. */
export function repararTexto(s: any): string {
  const t = String(s ?? "");
  if (!/[ÃÂ]/.test(t)) return t;
  try {
    const bytes = Uint8Array.from(Array.from(t).map((c) => { const n = c.charCodeAt(0); if (n <= 255) return n; if (c in CP1252) return CP1252[c]; throw new Error("fora do Latin-1"); }));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return t; }
}

/** "R$ 114.6", "1.234,56", 57.3, "57,3" -> número. Ponto sozinho é decimal; com vírgula, o ponto é milhar. */
export function numeroFlex(v: any): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = String(v ?? "").replace(/R\$/gi, "").replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Data da planilha (dd/mm/aaaa hh:mm, aaaa-mm-dd hh:mm ou número do Excel) -> AAAA-MM-DD. */
export function dataIso(v: any): string {
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

const textoSku = (v: any) => (typeof v === "number" ? String(Math.round(v)) : String(v ?? "").trim().replace(/\.0$/, ""));
const textoPedido = (v: any) => (typeof v === "number" ? String(Math.round(v)) : String(v ?? "").trim().replace(/\.0$/, ""));

// ---------------------------------------------------------------- leitura das planilhas dos canais
interface Cols { pedido: string[]; status: string[]; sku: string[]; qtd: string[]; produto: string[]; data: string[]; valor: string[]; nf: string[] }
const COLUNAS: Record<CanalPlanilha, Cols> = {
  Netshoes: {
    pedido: ["numero pedido"], status: ["status do pedido"], sku: ["sku lojista", "sku mktplace"], qtd: ["qtd sku"], produto: ["nome do produto"],
    data: ["data da compra"], valor: ["valor total pedido lojista"], nf: ["chave de acesso", "data da emissao da nota fiscal"],
  },
  Magalu: {
    pedido: ["numero do pedido"], status: ["ultimo evento"], sku: ["codigo sku seller"], qtd: ["quantidade de itens"], produto: ["titulo do produto"],
    data: ["data do pedido"], valor: ["valor bruto do pedido"], nf: [],
  },
  Centauro: {
    pedido: ["numeropedido"], status: ["statusentrega"], sku: ["skuseller", "skucentauro"], qtd: ["quantidadesku"], produto: ["nomeproduto"],
    data: ["datacriacao"], valor: [], nf: ["datafaturamento"],
  },
};

/** Qual canal é, pelos cabeçalhos (e, na dúvida, pelo nome do arquivo). */
export function detectarCanal(cabecalhos: string[], arquivo = ""): CanalPlanilha | null {
  const h = new Set(cabecalhos.map((c) => norm(repararTexto(c))));
  if (h.has("numeropedido") && h.has("statusentrega")) return "Centauro";
  if (h.has("numero do pedido") && h.has("ultimo evento")) return "Magalu";
  if (h.has("numero pedido") && (h.has("status do pedido") || h.has("sku lojista"))) return "Netshoes";
  const a = norm(arquivo);
  return a.includes("centauro") ? "Centauro" : a.includes("magalu") || a.includes("magazine") ? "Magalu" : a.includes("netshoes") ? "Netshoes" : null;
}

/** Linhas da planilha (a primeira é o cabeçalho) -> pedidos do canal, com SKU e quantidade. Aceita o canal já escolhido (`forcar`). */
export function lerPlanilha(linhas: any[][], arquivo: string, forcar?: CanalPlanilha): PlanilhaLida {
  const vazia: PlanilhaLida = { canal: null, arquivo, linhas: 0, pedidos: [], status: [], avisos: [] };
  const iCab = linhas.findIndex((l) => (l || []).some((c) => String(c ?? "").trim() !== ""));
  if (iCab < 0) return { ...vazia, avisos: ["O arquivo está vazio."] };
  const cab = (linhas[iCab] || []).map((c) => norm(repararTexto(c)));
  const canal = forcar ?? detectarCanal(linhas[iCab] || [], arquivo);
  if (!canal) return { ...vazia, avisos: ["Não reconheci de qual canal é esta planilha (esperava Netshoes, Magalu ou Centauro). Escolha o canal ao lado."] };
  const col = (nomes: string[]) => { for (const n of nomes) { const i = cab.indexOf(n); if (i >= 0) return i; } return -1; };
  const c = COLUNAS[canal];
  const iPed = col(c.pedido), iSt = col(c.status), iSkus = c.sku.map((n) => cab.indexOf(n)).filter((i) => i >= 0), iQtd = col(c.qtd), iProd = col(c.produto), iData = col(c.data), iVal = col(c.valor);
  const iNf = c.nf.map((n) => cab.indexOf(n)).filter((i) => i >= 0);
  const avisos: string[] = [];
  if (iPed < 0) return { ...vazia, canal, avisos: [`Não achei a coluna do número do pedido (${c.pedido[0]}).`] };
  if (iSt < 0) avisos.push(`Não achei a coluna de status (${c.status[0]}): sem ela não dá para saber o que foi cancelado.`);
  if (!iSkus.length) avisos.push("Não achei a coluna de SKU: os SKUs virão só da nota do Tiny.");

  const porPedido = new Map<string, PedidoPlanilha>();
  let lidas = 0;
  for (let i = iCab + 1; i < linhas.length; i++) {
    const r = linhas[i];
    if (!r || r.every((x: any) => String(x ?? "").trim() === "")) continue;
    const id = textoPedido(r[iPed]);
    if (!id) continue;
    lidas++;
    let p = porPedido.get(id);
    if (!p) {
      p = {
        id, canal, status: iSt >= 0 ? repararTexto(r[iSt]).trim() : "", data: iData >= 0 ? dataIso(r[iData]) : "", itens: [],
        valor: iVal >= 0 ? numeroFlex(r[iVal]) : null,
        nfNoCanal: iNf.map((k) => repararTexto(r[k]).trim()).find((t) => t && t !== "0") || "",
      };
      porPedido.set(id, p);
    }
    const sku = iSkus.map((k) => textoSku(r[k])).find((t) => t) || "";      // 1ª coluna de SKU preenchida (a Centauro deixa o SKU do seller em branco em muitas linhas)
    const qtdBruta = iQtd >= 0 ? numeroFlex(r[iQtd]) : null;
    const quantidade = qtdBruta && qtdBruta > 0 ? qtdBruta : 1;
    if (sku) {
      const ja = p.itens.find((x) => x.sku === sku);
      if (ja) ja.quantidade += quantidade;
      else p.itens.push({ sku, quantidade, produto: iProd >= 0 ? repararTexto(r[iProd]).trim() : "" });
    }
    if (!p.nfNoCanal && iNf.length) p.nfNoCanal = iNf.map((k) => repararTexto(r[k]).trim()).find((t) => t && t !== "0") || "";
  }
  const pedidos = Array.from(porPedido.values());
  const cont = new Map<string, number>();
  for (const p of pedidos) cont.set(p.status, (cont.get(p.status) || 0) + 1);
  const status = Array.from(cont, ([s, n]) => ({ status: s, pedidos: n })).sort((a, b) => b.pedidos - a.pedidos);
  return { canal, arquivo, linhas: lidas, pedidos, status, avisos };
}

/** Status que, por padrão, contam como cancelado (contém "cancel"). O resto (entregue, pagamento recusado, código solto...) a pessoa marca se quiser. */
export const statusPadraoCancelado = (status: string) => statusContem(status, "cancel");

export const pedidosMarcados = (p: PlanilhaLida, statusMarcados: Set<string>): PedidoPlanilha[] => p.pedidos.filter((x) => statusMarcados.has(x.status));

// ---------------------------------------------------------------- notas do Tiny
export interface ItemNota { codigo: string; descricao: string; quantidade: number }
export interface NotaTiny {
  id: string; numero: string; serie: string; tipo: string; situacao: number | null; situacaoNome: string; dataEmissao: string; valor: number | null;
  chaveAcesso: string; canal: string; pedidoEcommerce: string; itens: ItemNota[];
  /** nome do comprador (campo "cliente" da nota), se o Tiny trouxe */
  cliente?: string;
}

export type SituacaoNfe = "aprovada" | "cancelada" | "pendente" | "sem_nota";
export const SITUACOES_NFE_CANCELADA = [3, 5, 10];       // cancelada, rejeitada, denegada: a nota não vale
export const SITUACOES_NFE_PENDENTE = [1, 4, 9];          // ainda sem autorização
export const ROTULO_SITUACAO: Record<SituacaoNfe, string> = { aprovada: "NF-e aprovada", cancelada: "NF-e já cancelada", pendente: "NF-e pendente", sem_nota: "Sem NF-e" };

const ehSaida = (n: NotaTiny) => { const t = String(n.tipo || "").trim().toUpperCase(); return !t || t === "S"; };
const ehEntrada = (n: NotaTiny) => String(n.tipo || "").trim().toUpperCase() === "E";
const sit = (n: NotaTiny) => (n.situacao === null || n.situacao === undefined ? NaN : Number(n.situacao));

export interface ResultadoNotas { situacao: SituacaoNfe; nota: NotaTiny | null; devolucao: NotaTiny | null; outras: number }

/**
 * Das notas de um pedido: a NF-e de SAÍDA que vale (emitida, autorizada, emitida com Danfe ou registrada, as mesmas "faturadas" do app) = aprovada.
 * Só tem nota cancelada/rejeitada/denegada = já cancelada; só pendente = pendente; nada = sem NF-e.
 * `devolucao`: nota de ENTRADA válida do mesmo pedido (a NF-e de devolução, quando já foi lançada).
 */
export function classificarNotas(notas: NotaTiny[], pedido: string): ResultadoNotas {
  const alvo = idPedidoFaturado(pedido);
  const doPedido = (notas || []).filter((n) => !alvo || idPedidoFaturado(n.pedidoEcommerce) === alvo);
  const saidas = doPedido.filter(ehSaida);
  const validas = saidas.filter((n) => SITUACOES_FATURADAS.includes(sit(n))).sort((a, b) => (a.dataEmissao || "").localeCompare(b.dataEmissao || ""));
  const devolucao = doPedido.filter(ehEntrada).find((n) => !SITUACOES_NFE_CANCELADA.includes(sit(n)) && !SITUACOES_NFE_PENDENTE.includes(sit(n))) ?? null;
  if (validas.length) return { situacao: "aprovada", nota: validas[0], devolucao, outras: doPedido.length - 1 };
  const canceladas = saidas.filter((n) => SITUACOES_NFE_CANCELADA.includes(sit(n)));
  if (canceladas.length) return { situacao: "cancelada", nota: canceladas[0], devolucao, outras: doPedido.length - 1 };
  const pendentes = saidas.filter((n) => SITUACOES_NFE_PENDENTE.includes(sit(n)));
  if (pendentes.length) return { situacao: "pendente", nota: pendentes[0], devolucao, outras: doPedido.length - 1 };
  return { situacao: "sem_nota", nota: null, devolucao, outras: doPedido.length };
}

// ---------------------------------------------------------------- SKU e quantidade
/** Itens do pedido: os da NF-e (o que de fato saiu, com o SKU do Tiny); sem itens na nota, os da planilha do canal. */
export function itensDoPedido(p: PedidoPlanilha, nota: NotaTiny | null): ItemGuardado[] {
  const daNota = (nota?.itens || []).filter((i) => i.codigo);
  if (daNota.length) {
    const m = new Map<string, ItemGuardado>();
    for (const i of daNota) {
      const ja = m.get(i.codigo);
      if (ja) ja.quantidade = Number(ja.quantidade) + (i.quantidade || 0);
      else m.set(i.codigo, { chave: idPedidoFaturado(p.id), sku: i.codigo, quantidade: i.quantidade || 0, produto: i.descricao, origem: "NF-e" });
    }
    return Array.from(m.values()).sort((a, b) => a.sku.localeCompare(b.sku));
  }
  return p.itens.map((i) => ({ chave: idPedidoFaturado(p.id), sku: i.sku, quantidade: i.quantidade, produto: i.produto, origem: "Planilha do canal" })).sort((a, b) => a.sku.localeCompare(b.sku));
}

export interface LinhaResultado {
  pedido: PedidoPlanilha;
  situacao: SituacaoNfe | "falhou" | "aguardando";
  nota: NotaTiny | null;
  devolucao: NotaTiny | null;
  itens: ItemGuardado[];
}

/** Monta a linha de resultado de um pedido. `notas` undefined = ainda não consultado; null = a consulta falhou. */
export function montarLinha(p: PedidoPlanilha, notas: NotaTiny[] | null | undefined): LinhaResultado {
  if (notas === undefined) return { pedido: p, situacao: "aguardando", nota: null, devolucao: null, itens: itensDoPedido(p, null) };
  if (notas === null) return { pedido: p, situacao: "falhou", nota: null, devolucao: null, itens: itensDoPedido(p, null) };
  const r = classificarNotas(notas, p.id);
  return { pedido: p, situacao: r.situacao, nota: r.nota, devolucao: r.devolucao, itens: itensDoPedido(p, r.situacao === "aprovada" ? r.nota : null) };
}

/** Saídas por SKU (quantidade e nº de pedidos) das linhas dadas. */
export const saidasPorSku = (linhas: LinhaResultado[]) => baixaPorSku(linhas.map((l) => l.itens));

export const resumoPorSituacao = (linhas: LinhaResultado[]) => {
  const r: Record<string, number> = { aprovada: 0, cancelada: 0, pendente: 0, sem_nota: 0, falhou: 0, aguardando: 0 };
  for (const l of linhas) r[l.situacao]++;
  return r;
};

/** Variações do número do pedido para procurar no Tiny (o Magalu aparece como "LU-123..." ou só "123..."). */
export function variantesDoPedido(id: string): string[] {
  const t = String(id).trim();
  const v = [t];
  if (/^LU-/i.test(t)) v.push(t.replace(/^LU-/i, ""));
  return v;
}
