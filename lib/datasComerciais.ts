// Calendário de datas comerciais (aba Início > Datas comerciais): datas duplas (9.9, 11.11...), datas sazonais (Dia das Mães,
// Black Friday...) e campanhas dos marketplaces, cada uma com os canais em que vale. O calendário é alimentado por planilha:
// este arquivo lê/valida a planilha e monta o modelo para baixar. Só lógica (sem rede nem tela), para poder testar.
import * as XLSX from "xlsx";

export const TIPOS = ["Data dupla", "Data sazonal", "Campanha de marketplace", "Feriado", "Ação estratégica"] as const;
export const STATUS = ["Confirmada", "A confirmar"] as const;
export type Tipo = (typeof TIPOS)[number];
export type StatusData = (typeof STATUS)[number];

export interface DataComercial {
  id?: string;
  data: string;               // início, "YYYY-MM-DD"
  data_fim: string | null;    // fim (campanhas de vários dias); vazio = só no dia
  nome: string;
  tipo: Tipo;
  canais: string[];           // nomes exatos dos canais (config_regras_canais)
  status: StatusData;
  observacao: string;
  /** E-mail do analista dono da linha (ações estratégicas e datas dele). null = calendário comercial compartilhado, mantido pelos administradores. */
  responsavel?: string | null;
}

/** Canais usados quando a lista do banco ainda não carregou (e nos testes). */
export const CANAIS_PADRAO = [
  "Amazon", "Amazon GCA", "Centauro", "Clube Hebraica", "Clube Paineiras", "Magalu", "Mercado Livre 1", "Mercado Livre 2", "Mercado Livre GCA",
  "Netshoes", "Shein", "Shein GCA", "Shopee", "Shopee GCA", "Site", "TikTok", "TikTok GCA",
];

export const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const dois = (n: number) => String(n).padStart(2, "0");

// ---------- canais ----------
/** Marketplaces = tudo, menos o Site próprio e os clubes. */
export const ehMarketplace = (canal: string) => { const n = norm(canal); return !n.startsWith("site") && !n.startsWith("clube"); };
export const marketplacesDe = (validos: string[]) => validos.filter(ehMarketplace);

/**
 * Entende o texto da coluna "Canais" (separados por vírgula, ponto e vírgula ou barra).
 * Vale o nome exato do canal; ainda dá para usar atalhos: "Todos", "Marketplaces" (todos menos Site e clubes),
 * "GCA" (todos os canais GCA) e "Mercado Livre" (as três contas do Mercado Livre).
 */
export function resolverCanais(texto: string, validos: string[]): { canais: string[]; desconhecidos: string[] } {
  const partes = String(texto ?? "").split(/[,;\n|/]+/).map((p) => p.trim()).filter(Boolean);
  const porNome = new Map(validos.map((c) => [norm(c), c]));
  const achados = new Set<string>(); const desconhecidos: string[] = [];
  for (const p of partes) {
    const n = norm(p);
    if (porNome.has(n)) { achados.add(porNome.get(n)!); continue; }
    if (n === "todos" || n === "todas" || n === "todos os canais") { validos.forEach((c) => achados.add(c)); continue; }
    if (n === "marketplaces" || n === "todos os marketplaces" || n === "marketplace") { marketplacesDe(validos).forEach((c) => achados.add(c)); continue; }
    if (n === "gca" || n === "todos gca" || n === "todos os gca") { validos.filter((c) => norm(c).endsWith("gca")).forEach((c) => achados.add(c)); continue; }
    const grupo = validos.filter((c) => norm(c).startsWith(n + " ") && /^(\d+|gca)$/.test(norm(c).slice(n.length + 1)));   // "Mercado Livre" -> ML 1, ML 2 e ML GCA
    if (grupo.length) { grupo.forEach((c) => achados.add(c)); continue; }
    desconhecidos.push(p);
  }
  return { canais: validos.filter((c) => achados.has(c)), desconhecidos };
}

/** Texto curto dos canais para a tela e para a planilha: "Todos os canais", "Marketplaces" ou a lista. */
export function rotuloCanais(canais: string[], validos: string[]): string {
  const s = new Set(canais);
  if (validos.length && validos.every((c) => s.has(c))) return "Todos os canais";
  const mk = marketplacesDe(validos);
  if (mk.length && mk.length === s.size && mk.every((c) => s.has(c))) return "Marketplaces";
  return canais.join(", ");
}

// ---------- datas ----------
const diasNoMes = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
export function isoValida(a: number, m: number, d: number): string | null {
  if (!(a >= 2000 && a <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= diasNoMes(a, m))) return null;
  return `${a}-${dois(m)}-${dois(d)}`;
}
/** Célula de data -> "YYYY-MM-DD". Aceita data do Excel (número de série), Date, "dd/mm/aaaa", "dd/mm/aa" e "aaaa-mm-dd". */
export function lerData(v: any): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : isoValida(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === "number") {
    if (v < 1 || v > 80000) return null;
    const p = XLSX.SSF.parse_date_code(v); return p ? isoValida(p.y, p.m, p.d) : null;
  }
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/); if (m) return isoValida(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/); if (m) return isoValida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}
export const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const utcDia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const diasEntre = (de: string, ate: string) => Math.round((utcDia(ate) - utcDia(de)) / 86400000);
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const diaDaSemana = (iso: string) => SEMANA[new Date(utcDia(iso)).getUTCDay()];
const serialDeIso = (iso: string) => (utcDia(iso) - Date.UTC(1899, 11, 30)) / 86400000;

// ---------- planilha ----------
export const NOME_ABA = "Datas comerciais";
export const COLUNAS = ["Data", "Data fim", "Nome", "Tipo", "Canais", "Status", "Observação"] as const;
const ALIAS: Record<(typeof COLUNAS)[number], string[]> = {
  "Data": ["data", "data inicio", "inicio", "data de inicio", "data inicial"],
  "Data fim": ["data fim", "fim", "ate", "termino", "data final", "data de termino"],
  "Nome": ["nome", "evento", "campanha", "data comemorativa", "descricao"],
  "Tipo": ["tipo", "categoria"],
  "Canais": ["canais", "canal", "marketplaces"],
  "Status": ["status", "situacao", "confirmacao"],
  "Observação": ["observacao", "observacoes", "obs", "detalhes", "notas"],
};

export interface ErroLinha { linha: number; mensagem: string }
export interface ResultadoLeitura { itens: DataComercial[]; erros: ErroLinha[]; avisos: ErroLinha[]; total: number }

/** Lê a matriz da aba (linhas × colunas, como veio da planilha) e valida linha a linha. `linha` nas mensagens = número da linha no Excel. */
export function interpretarMatriz(matriz: any[][], validos: string[]): ResultadoLeitura {
  const vazio: ResultadoLeitura = { itens: [], erros: [], avisos: [], total: 0 };
  let cab = -1; let col: Partial<Record<(typeof COLUNAS)[number], number>> = {};
  for (let i = 0; i < Math.min(matriz.length, 15); i++) {
    const c: typeof col = {};
    (matriz[i] || []).forEach((cel, j) => { const n = norm(cel); for (const k of COLUNAS) if (c[k] === undefined && ALIAS[k].includes(n)) c[k] = j; });
    if (c["Data"] !== undefined && c["Nome"] !== undefined) { cab = i; col = c; break; }
  }
  if (cab < 0) return { ...vazio, erros: [{ linha: 1, mensagem: "Não achei o cabeçalho. A planilha precisa ter, no mínimo, as colunas “Data” e “Nome” (use o modelo para baixar)." }] };

  const tiposPorNome = new Map<string, Tipo>(TIPOS.map((t) => [norm(t), t]));
  const statusPorNome = new Map<string, StatusData>(STATUS.map((s) => [norm(s), s]));
  const itens = new Map<string, DataComercial>(); const erros: ErroLinha[] = []; const avisos: ErroLinha[] = []; let total = 0;
  const cel = (l: any[], k: (typeof COLUNAS)[number]) => (col[k] === undefined ? "" : l[col[k]!] ?? "");
  for (let i = cab + 1; i < matriz.length; i++) {
    const l = matriz[i] || []; const linha = i + 1;
    if (l.every((c) => String(c ?? "").trim() === "")) continue;
    if (String(l[0] ?? "").trim().startsWith("#")) continue;          // linhas de comentário
    total++;
    const nome = String(cel(l, "Nome")).trim();
    const data = lerData(cel(l, "Data")); const fimBruto = cel(l, "Data fim"); const fim = lerData(fimBruto);
    const problemas: string[] = []; const avisosLinha: string[] = [];   // avisos só valem para linhas aceitas
    if (!nome) problemas.push("falta o nome");
    if (!data) problemas.push(String(cel(l, "Data")).trim() ? `data inválida (“${String(cel(l, "Data")).trim()}”; use dd/mm/aaaa)` : "falta a data");
    if (String(fimBruto).trim() && !fim) problemas.push(`data fim inválida (“${String(fimBruto).trim()}”)`);
    if (data && fim && fim < data) problemas.push("a data fim é anterior ao início");
    const tipoTxt = String(cel(l, "Tipo")).trim();
    let tipo: Tipo = "Data sazonal";
    if (tipoTxt) { const t = tiposPorNome.get(norm(tipoTxt)); if (t) tipo = t; else problemas.push(`tipo “${tipoTxt}” não existe (use: ${TIPOS.join(", ")})`); }
    else avisosLinha.push("sem tipo: ficou como “Data sazonal”");
    const statusTxt = String(cel(l, "Status")).trim();
    let status: StatusData = "Confirmada";
    if (statusTxt) { const s = statusPorNome.get(norm(statusTxt)); if (s) status = s; else problemas.push(`status “${statusTxt}” não existe (use: ${STATUS.join(" ou ")})`); }
    const canaisTxt = String(cel(l, "Canais")).trim();
    let canais: string[] = [];
    if (!canaisTxt) { canais = marketplacesDe(validos); avisosLinha.push("sem canais: valeu para todos os marketplaces"); }
    else { const r = resolverCanais(canaisTxt, validos); canais = r.canais; if (r.desconhecidos.length) problemas.push(`canal não reconhecido: ${r.desconhecidos.join(", ")}`); }
    if (problemas.length) { erros.push({ linha, mensagem: problemas.join("; ") }); continue; }
    avisosLinha.forEach((mensagem) => avisos.push({ linha, mensagem }));
    const item: DataComercial = { data: data!, data_fim: fim && fim !== data ? fim : null, nome, tipo, canais, status, observacao: String(cel(l, "Observação")).trim(), responsavel: null };
    const chave = chaveDe(item);
    if (itens.has(chave)) avisos.push({ linha, mensagem: `“${nome}” em ${dataBR(item.data)} aparece mais de uma vez: vale a última linha` });
    itens.set(chave, item);
  }
  return { itens: [...itens.values()], erros, avisos, total };
}
/** Identifica a mesma data: início + nome (sem acento/maiúscula). É o que decide se a planilha atualiza uma linha ou cria outra. */
export const chaveDe = (d: Pick<DataComercial, "data" | "nome"> & { responsavel?: string | null }) => `${norm(d.responsavel || "")}|${d.data}|${norm(d.nome)}`;   // cada calendário tem a sua chave: o mesmo nome em calendários diferentes não conflita

/** Lê o arquivo .xlsx (aba "Datas comerciais" ou, se não houver, a primeira aba com dados). */
export function lerPlanilha(bytes: Uint8Array, validos: string[]): ResultadoLeitura {
  const wb = XLSX.read(bytes, { type: "array" });
  const nome = wb.SheetNames.find((n) => norm(n) === norm(NOME_ABA)) || wb.SheetNames.find((n) => (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }) as any[][]).length > 0) || wb.SheetNames[0];
  const matriz = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: "", raw: true }) as any[][];
  return interpretarMatriz(matriz, validos);
}

// ---------- modelo e exportação ----------
const EXEMPLOS: DataComercial[] = [
  { data: "2027-09-09", data_fim: null, nome: "9.9", tipo: "Data dupla", canais: [], status: "Confirmada", observacao: "Uma das maiores datas duplas. Escreva só o dia em que cai." },
  { data: "2027-11-26", data_fim: null, nome: "Black Friday", tipo: "Data sazonal", canais: [], status: "Confirmada", observacao: "Canais: use “Todos”, “Marketplaces” ou os nomes separados por vírgula." },
  { data: "2027-03-08", data_fim: "2027-03-15", nome: "Semana do Consumidor", tipo: "Campanha de marketplace", canais: [], status: "A confirmar", observacao: "Campanha de vários dias: preencha Data (início) e Data fim." },
  { data: "2027-07-01", data_fim: null, nome: "Prime Day", tipo: "Campanha de marketplace", canais: [], status: "A confirmar", observacao: "Só vale para a Amazon (e Amazon GCA); ajuste quando a data oficial sair." },
];
const CANAIS_EXEMPLO = ["Marketplaces", "Todos", "Mercado Livre, Shopee, Shopee GCA", "Amazon, Amazon GCA"];

function linhaPlanilha(d: DataComercial, canaisTxt: string): any[] {
  return [d.data, d.data_fim || "", d.nome, d.tipo, canaisTxt, d.status, d.observacao];
}
function planilhaDeLinhas(linhas: any[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([[...COLUNAS], ...linhas.map((l) => l.map((v, j) => (j <= 1 ? "" : v)))]);
  linhas.forEach((l, i) => {
    [0, 1].forEach((j) => {
      const iso = l[j]; if (!iso) return;
      ws[XLSX.utils.encode_cell({ r: i + 1, c: j })] = { t: "n", v: serialDeIso(String(iso)), z: "dd/mm/yyyy" };   // data de verdade no Excel, não texto
    });
  });
  ws["!cols"] = [{ wch: 12 }, { wch: 12 }, { wch: 30 }, { wch: 24 }, { wch: 36 }, { wch: 13 }, { wch: 70 }];
  return ws;
}
function abaInstrucoes(validos: string[]): XLSX.WorkSheet {
  const linhas: string[][] = [
    ["Como preencher a aba “Datas comerciais”"],
    [""],
    ["Data", "Obrigatória. Dia em que a data cai (ou o 1º dia da campanha). Formato dd/mm/aaaa."],
    ["Data fim", "Opcional. Só para campanhas de vários dias (último dia). Deixe vazio para datas de um dia só."],
    ["Nome", "Obrigatório. Ex.: 9.9, Black Friday, Dia das Mães. Data + Nome identificam a linha: subir de novo a mesma data com o mesmo nome ATUALIZA a linha em vez de duplicar."],
    ["Tipo", `Um destes: ${TIPOS.join(" | ")}. Vazio = Data sazonal.`],
    ["Canais", "Onde a data vale, separados por vírgula. Atalhos: Todos | Marketplaces (todos, menos Site e clubes) | GCA (todos os GCA) | Mercado Livre (as três contas). Vazio = Marketplaces."],
    ["Status", "Confirmada (data oficial/fixa) ou A confirmar (campanha do marketplace ainda sem janela oficial). Vazio = Confirmada."],
    ["Observação", "Opcional. Texto livre."],
    [""],
    ["Canais válidos (escreva exatamente assim):", validos.join(" | ")],
    [""],
    ["Linhas que começam com # são ignoradas."],
  ];
  const ws = XLSX.utils.aoa_to_sheet(linhas); ws["!cols"] = [{ wch: 34 }, { wch: 130 }]; return ws;
}
/** Modelo para baixar: exemplos já preenchidos (apague e escreva as suas) + aba de instruções. */
export function montarModelo(validos: string[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, planilhaDeLinhas(EXEMPLOS.map((e, i) => linhaPlanilha(e, CANAIS_EXEMPLO[i]))), NOME_ABA);
  XLSX.utils.book_append_sheet(wb, abaInstrucoes(validos), "Instruções");
  return wb;
}
/** O calendário que está no app, no mesmo formato do modelo (baixar, editar e subir de volta). */
export function montarExportacao(itens: DataComercial[], validos: string[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, planilhaDeLinhas(itens.filter((d) => !d.responsavel).map((d) => linhaPlanilha(d, rotuloCanais(d.canais, validos)))), NOME_ABA);   // só o calendário comercial: as ações dos analistas não vão na planilha
  XLSX.utils.book_append_sheet(wb, abaInstrucoes(validos), "Instruções");
  return wb;
}
export const bytesDoLivro = (wb: XLSX.WorkBook): Uint8Array => new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));

// ---------- listas ----------
export type Quando = "proximas" | "todas" | "passadas";
/** Ainda não terminou? (data fim, ou o próprio dia, é hoje ou depois) */
export const vigenteOuFutura = (d: DataComercial, hoje: string) => (d.data_fim || d.data) >= hoje;
export function filtrar(lista: DataComercial[], f: { quando: Quando; canal: string; tipo: string; busca: string; resp?: string }, hoje: string): DataComercial[] {
  const b = norm(f.busca);
  return lista.filter((d) =>
    (f.quando === "todas" || (f.quando === "proximas") === vigenteOuFutura(d, hoje)) &&
    (!f.canal || d.canais.includes(f.canal)) && (!f.tipo || d.tipo === f.tipo) &&
    (!f.resp || (f.resp === "__comercial" ? !d.responsavel : mesmoEmail(d.responsavel, f.resp))) &&
    (!b || norm(`${d.nome} ${d.observacao} ${d.tipo}`).includes(b)),
  ).sort((a, c) => (f.quando === "passadas" ? c.data.localeCompare(a.data) : a.data.localeCompare(c.data)) || a.nome.localeCompare(c.nome));
}
/** Texto de contagem: "hoje", "em 3 dias", "em andamento (até 15/03)", "há 2 dias". */
export function quandoTexto(d: DataComercial, hoje: string): string {
  if (d.data <= hoje && (d.data_fim || d.data) >= hoje) return d.data === hoje && !d.data_fim ? "hoje" : d.data_fim ? `em andamento (até ${dataCurta(d.data_fim)})` : "hoje";
  if (d.data > hoje) { const n = diasEntre(hoje, d.data); return n === 1 ? "amanhã" : `em ${n} dias`; }
  const n = diasEntre(d.data_fim || d.data, hoje); return n === 1 ? "ontem" : `há ${n} dias`;
}

// ---------- calendário mensal ----------
export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const DIAS_SEMANA_CAB = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export interface CelulaMes { iso: string; dia: number; doMes: boolean; domingo: boolean }
/** Grade do mês começando no domingo (5 ou 6 semanas): dias do mês anterior/seguinte completam as pontas. `mes` = 1..12. */
export function gradeDoMes(ano: number, mes: number): CelulaMes[] {
  const primeiro = Date.UTC(ano, mes - 1, 1);
  const inicio = primeiro - new Date(primeiro).getUTCDay() * 86400000;
  const celulas: CelulaMes[] = [];
  for (let i = 0; i < 42; i++) {
    const t = new Date(inicio + i * 86400000);
    celulas.push({ iso: t.toISOString().slice(0, 10), dia: t.getUTCDate(), doMes: t.getUTCMonth() === mes - 1, domingo: t.getUTCDay() === 0 });
  }
  return celulas.slice(35).some((c) => c.doMes) ? celulas : celulas.slice(0, 35);   // sem a 6ª semana quando ela é só do mês seguinte
}
/** "2026-12" + n meses. */
export function somarMeses(ym: string, n: number): string {
  const t = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1));
  return `${t.getUTCFullYear()}-${dois(t.getUTCMonth() + 1)}`;
}
/** Datas que caem no dia (campanhas de vários dias valem em todos os dias do período). */
export const eventosDoDia = (lista: DataComercial[], iso: string) => lista.filter((d) => d.data <= iso && (d.data_fim || d.data) >= iso);
/** Datas que tocam o mês (início, fim ou período que o atravessa), em ordem de data. */
export function eventosDoMes(lista: DataComercial[], ym: string): DataComercial[] {
  const ini = `${ym}-01`; const fim = `${ym}-31`;
  return lista.filter((d) => d.data <= fim && (d.data_fim || d.data) >= ini).sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome));
}

// ---------- edição manual ----------
/** Confere uma data digitada no formulário. Devolve a lista de problemas (vazia = pode salvar). `outras` = as demais datas já salvas (para não duplicar data + nome). */
export function validarDataComercial(d: DataComercial, outras: DataComercial[]): string[] {
  const erros: string[] = [];
  if (!d.nome.trim()) erros.push("Informe o nome.");
  if (!lerData(d.data)) erros.push("Informe a data de início.");
  if (d.data_fim && !lerData(d.data_fim)) erros.push("A data fim é inválida.");
  if (d.data && d.data_fim && d.data_fim < d.data) erros.push("A data fim não pode ser antes do início.");
  if (!d.canais.length) erros.push("Marque pelo menos um canal.");
  if (!TIPOS.includes(d.tipo)) erros.push("Escolha o tipo.");
  if (lerData(d.data) && d.nome.trim() && outras.some((o) => chaveDe(o) === chaveDe(d))) erros.push("Já existe uma data com esse nome nesse dia. Edite a que já existe.");
  return erros;
}
export const dataVazia = (data = "", responsavel: string | null = null): DataComercial => ({ data, data_fim: null, nome: "", tipo: responsavel ? "Ação estratégica" : "Data sazonal", canais: [], status: "Confirmada", observacao: "", responsavel });

// ---------- quem vê e quem mexe ----------
export const mesmoEmail = (a?: string | null, b?: string | null) => norm(a) !== "" && norm(a) === norm(b);
export interface Visao { admin: boolean; email: string; meusCanais: string[] }
/**
 * O que cada pessoa enxerga: administradores veem tudo (o calendário comercial e as ações de todos os analistas);
 * o analista vê as datas comerciais dos SEUS canais (se não tiver canal vinculado, todas) e só o que ele mesmo cadastrou.
 */
export function visiveisPara(lista: DataComercial[], v: Visao): DataComercial[] {
  if (v.admin) return lista;
  const meus = new Set(v.meusCanais.map(norm));
  return lista.filter((d) => (d.responsavel ? mesmoEmail(d.responsavel, v.email) : !meus.size || d.canais.some((c) => meus.has(norm(c)))));
}
/** Quem pode editar/excluir a linha: administradores em qualquer uma; o analista só nas que ele cadastrou. */
export const podeMexer = (d: Pick<DataComercial, "responsavel">, v: Pick<Visao, "admin" | "email">) => v.admin || (!!d.responsavel && mesmoEmail(d.responsavel, v.email));
export const COMERCIAL = "__comercial";   // valor do filtro "só o calendário comercial (sem as ações dos analistas)"
