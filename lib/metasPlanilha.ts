// Importação das metas mensais por planilha (tela Regras): uma linha por canal e uma coluna por mês.
// Funções puras (sem Supabase nem tela) para poder testar: ler a planilha, comparar com o que já existe e montar os registros de tb_metas.

export const MESES_META = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;
/** O modelo baixado traz só os meses 1 a 9 (os mais recentes já estão preenchidos pela tela); a leitura aceita qualquer coluna de mês. */
export const MESES_DO_MODELO = 9;

const semAcento = (v: any) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const norm = (v: any) => semAcento(v).replace(/\s+/g, " ");

/** Nome do mês gravado em tb_metas.mes_referencia: "março de 2026". */
export const mesReferencia = (mes: number, ano: number) => `${MESES_META[mes - 1]} de ${ano}`;

/** Cabeçalho da coluna → mês (1–12) e, se vier escrito, o ano: "Jan", "janeiro", "Março/2026", "mar-26", "3", "03". */
export function lerCabecalhoMes(cab: any): { mes: number; ano?: number } | null {
  const t = norm(cab); if (!t) return null;
  let ano: number | undefined;
  const a4 = t.match(/(?:^|[^\d])(20\d{2})(?!\d)/);
  if (a4) ano = Number(a4[1]);
  else { const a2 = t.match(/[\/\-\s](\d{2})$/); if (a2 && !/^\d{1,2}$/.test(t)) ano = 2000 + Number(a2[1]); }
  const nome = t.replace(/(20\d{2}|[\/\-\s]\d{2}$)/g, "").replace(/[^a-z0-9]/g, " ").trim();
  if (/^\d{1,2}$/.test(nome)) { const n = Number(nome); return n >= 1 && n <= 12 ? { mes: n, ano } : null; }
  const palavra = nome.split(" ")[0] || "";
  if (palavra.length < 3) return null;
  const i = MESES_META.findIndex((m) => semAcento(m).startsWith(palavra.slice(0, 3)) && (palavra.length <= 3 || semAcento(m).startsWith(palavra)));
  return i >= 0 ? { mes: i + 1, ano } : null;
}

/** Valor de célula → número em reais. Aceita número do Excel, "5000", "5.000", "5.000,50", "R$ 5.000,00", "5,000.50". Vazio = null (não altera a meta). */
export function lerValorMeta(v: any): number | null | "invalido" {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : "invalido";
  let s = String(v).trim(); if (!s || s === "-") return null;
  s = s.replace(/r\$|\s/gi, "");
  if (!/^[\d.,]+$/.test(s)) return "invalido";
  const virgula = s.lastIndexOf(","), ponto = s.lastIndexOf(".");
  if (virgula >= 0 && ponto >= 0) s = virgula > ponto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (virgula >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  else if (ponto >= 0) s = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : "invalido";
}

export interface LinhaMeta { canal: string; mes: number; ano: number; mes_referencia: string; valor: number; atual: number | null; acao: "nova" | "atualiza" | "igual" }
export interface LeituraMetas {
  linhas: LinhaMeta[];
  /** canais da planilha que não existem na lista de canais da tela (ignorados) */
  canaisDesconhecidos: string[];
  /** células com texto que não é valor (canal / mês) */
  invalidas: { canal: string; coluna: string; valor: string }[];
  /** colunas que não são mês (ignoradas) */
  colunasIgnoradas: string[];
  erro?: string;
}

/**
 * `matriz` = planilha como linhas de células (a 1ª linha é o cabeçalho; 1ª coluna = canal).
 * `existentes` = metas já gravadas, chaveadas por "canal|mes_referencia" (canal em minúsculas, sem acento).
 */
export function lerMetasDaPlanilha(matriz: any[][], canais: string[], anoPadrao: number, existentes: Map<string, number>): LeituraMetas {
  const saida: LeituraMetas = { linhas: [], canaisDesconhecidos: [], invalidas: [], colunasIgnoradas: [] };
  const linhasNaoVazias = (matriz || []).filter((l) => Array.isArray(l) && l.some((c) => String(c ?? "").trim() !== ""));
  if (linhasNaoVazias.length < 2) return { ...saida, erro: "A planilha está vazia: preencha o modelo (uma linha por canal, uma coluna por mês)." };
  const cab = linhasNaoVazias[0];
  const colunas: { i: number; mes: number; ano: number; rotulo: string }[] = [];
  cab.forEach((c, i) => {
    if (i === 0) return;
    const m = lerCabecalhoMes(c);
    if (m) colunas.push({ i, mes: m.mes, ano: m.ano ?? anoPadrao, rotulo: String(c) });
    else if (String(c ?? "").trim()) saida.colunasIgnoradas.push(String(c));
  });
  if (!colunas.length) return { ...saida, erro: "Não achei colunas de mês no cabeçalho (use Janeiro, Fevereiro, Março… ou Jan, Fev, Mar…)." };
  const porNome = new Map(canais.map((c) => [norm(c), c]));
  const vistos = new Set<string>(), desconhecidos = new Set<string>();
  for (const l of linhasNaoVazias.slice(1)) {
    const nome = String(l[0] ?? "").trim(); if (!nome) continue;
    const canal = porNome.get(norm(nome));
    if (!canal) { desconhecidos.add(nome); continue; }
    for (const c of colunas) {
      const v = lerValorMeta(l[c.i]);
      if (v === null) continue;
      if (v === "invalido") { saida.invalidas.push({ canal, coluna: c.rotulo, valor: String(l[c.i]) }); continue; }
      const mr = mesReferencia(c.mes, c.ano); const chave = `${norm(canal)}|${mr}`;
      if (vistos.has(chave)) continue; // canal repetido na planilha: vale a 1ª linha
      vistos.add(chave);
      const atual = existentes.has(chave) ? existentes.get(chave)! : null;
      saida.linhas.push({ canal, mes: c.mes, ano: c.ano, mes_referencia: mr, valor: v, atual, acao: atual === null ? "nova" : Math.abs(atual - v) < 0.005 ? "igual" : "atualiza" });
    }
  }
  saida.canaisDesconhecidos = Array.from(desconhecidos);
  saida.linhas.sort((a, b) => a.canal.localeCompare(b.canal) || a.ano - b.ano || a.mes - b.mes);
  return saida;
}

/** Linhas do modelo para baixar: canal + meses 1–9 do ano, já com o que está gravado (para corrigir/continuar em vez de recomeçar). */
export function montarModelo(canais: string[], ano: number, existentes: Map<string, number>): any[][] {
  const meses = MESES_META.slice(0, MESES_DO_MODELO);
  const cab = ["Canal", ...meses.map((m) => m[0].toUpperCase() + m.slice(1))];
  return [cab, ...canais.map((c) => [c, ...meses.map((_, i) => { const v = existentes.get(`${norm(c)}|${mesReferencia(i + 1, ano)}`); return v === undefined ? "" : v; })])];
}

export const chaveMeta = (canal: string, mesRef: string) => `${norm(canal)}|${norm(mesRef)}`;
