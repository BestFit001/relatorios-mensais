// Baixar em planilha (.xlsx) os dados que estão na tela: cada tabela vira uma aba, já com números e % como número (não texto).
// Usado pelo botão "Baixar planilha" de todas as telas de análise (app/components/BaixarPlanilhaGlobal.tsx).
// Quem quiser controlar o nome da aba: <table data-planilha-nome="Vendas por canal">. Para deixar uma tabela de fora: data-sem-planilha (na tabela ou num pai).
import * as XLSX from "xlsx";

/** "R$ 1.360,21" -> 1360.21 · "-3,8%" -> -0.038 (formato %) · "12" -> 12 · "00123" / "7891234567890" ficam texto (SKU, EAN). */
export function valorDaCelula(bruto: string): { v: string | number; z?: string } {
  const t = String(bruto ?? "").replace(/\s+/g, " ").trim();
  if (!t) return { v: "" };
  const seta = /^([▲▼↑↓])\s*/.exec(t)?.[1];
  let semSimbolo = t.replace(/^[▲▼↑↓]\s*/, "").replace(/\s*p\.p\.$/i, "").replace(/[−–]/g, "-");
  if ((seta === "▼" || seta === "↓") && !semSimbolo.startsWith("-")) semSimbolo = "-" + semSimbolo;
  const moeda = /^(-?)\s*R\$\s*(-?)\s*([\d.]+(?:,\d+)?|\d+(?:\.\d+)?)$/.exec(semSimbolo);
  const num = (s: string): number | null => {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^\d+,\d+$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    return null;
  };
  if (moeda) {
    const n = num(moeda[3]);
    if (n !== null) return { v: (moeda[1] || moeda[2] ? -1 : 1) * n, z: '"R$" #,##0.00' };
  }
  const pct = /^([+-]?)\s*([\d.]+(?:,\d+)?)\s*%$/.exec(semSimbolo);
  if (pct) {
    const n = num(pct[2]);
    if (n !== null) return { v: (pct[1] === "-" ? -1 : 1) * n / 100, z: "0.0%" };
  }
  const simples = /^([+-]?)(\d[\d.]*(?:,\d+)?)$/.exec(semSimbolo);
  if (simples) {
    const corpo = simples[2];
    if (/^0\d/.test(corpo) && !/[.,]/.test(corpo)) return { v: t };          // código com zero à esquerda
    if (!/[.,]/.test(corpo) && corpo.length > 11) return { v: t };            // EAN, nº de pedido, id longo
    const n = num(corpo);
    if (n !== null) return { v: (simples[1] === "-" ? -1 : 1) * n, ...(/[.,]/.test(corpo) && /,\d+$/.test(corpo) ? { z: "#,##0.00" } : {}) };
  }
  return { v: t };
}

const TITULOS = "h1,h2,h3,h4,h5";

function nomeDaTabela(tabela: HTMLTableElement, usados: Set<string>, indice: number): string {
  let nome = tabela.getAttribute("data-planilha-nome") || tabela.querySelector("caption")?.textContent || "";
  if (!nome.trim()) {
    // último título que vem antes da tabela na página
    let achado = "";
    document.querySelectorAll(TITULOS).forEach((h) => {
      if (h.compareDocumentPosition(tabela) & Node.DOCUMENT_POSITION_FOLLOWING) achado = h.textContent || achado;
    });
    nome = achado;
  }
  nome = nome.replace(/[\[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || `Tabela ${indice + 1}`;
  let final = nome; let n = 2;
  while (usados.has(final.toLowerCase())) { final = `${nome.slice(0, 26)} ${n++}`; }
  usados.add(final.toLowerCase());
  return final;
}

function tabelaVisivel(t: HTMLTableElement): boolean {
  if (t.closest("[data-sem-planilha]")) return false;
  const r = t.getClientRects();
  return r.length > 0 && t.rows.length > 1;
}

/** As tabelas que aparecem agora na tela e têm pelo menos uma linha de dados. */
export function tabelasDaTela(raiz: ParentNode = document): HTMLTableElement[] {
  return Array.from(raiz.querySelectorAll("table")).filter(tabelaVisivel) as HTMLTableElement[];
}

export function planilhaDasTabelas(tabelas: HTMLTableElement[], extras: AbaExtra[] = []): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const usados = new Set<string>();
  extras.forEach((a, i) => {
    const ws = XLSX.utils.json_to_sheet(a.linhas);
    const cab = Object.keys(a.linhas[0] || {});
    // formato pelo título da coluna: "(R$)" = moeda, "%"/"Margem" = percentual (valor guardado como fração)
    cab.forEach((c, ci) => {
      const z = /\(R\$/.test(c) ? '"R$" #,##0.00' : /%|margem/i.test(c) ? "0.0%" : "";
      if (!z) return;
      for (let l = 1; l <= a.linhas.length; l++) { const cel = ws[XLSX.utils.encode_cell({ r: l, c: ci })]; if (cel && cel.t === "n") cel.z = z; }
    });
    ws["!cols"] = cab.map((c) => ({ wch: Math.min(40, Math.max(c.length + 2, ...a.linhas.slice(0, 200).map((l) => String(l[c] ?? "").length + 2))) }));
    let nome = a.nome.replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 28) || `Dados ${i + 1}`; let n = 2;
    while (usados.has(nome.toLowerCase())) nome = `${nome.slice(0, 26)} ${n++}`;
    usados.add(nome.toLowerCase());
    XLSX.utils.book_append_sheet(wb, ws, nome);
  });
  tabelas.forEach((tabela, i) => {
    const ws = XLSX.utils.table_to_sheet(tabela, { raw: true, display: true });
    Object.keys(ws).forEach((ref) => {
      if (ref.startsWith("!")) return;
      const cel = ws[ref] as XLSX.CellObject;
      const { v, z } = valorDaCelula(String(cel.v ?? ""));
      if (typeof v === "number") { cel.t = "n"; cel.v = v; if (z) cel.z = z; delete (cel as any).w; }
      else { cel.t = "s"; cel.v = v; delete (cel as any).w; }
    });
    // largura das colunas pelo maior texto (limitada)
    const ref = ws["!ref"];
    if (ref) {
      const r = XLSX.utils.decode_range(ref); const larg: number[] = [];
      for (let c = r.s.c; c <= r.e.c; c++) {
        let max = 8;
        for (let l = r.s.r; l <= r.e.r; l++) { const cel = ws[XLSX.utils.encode_cell({ r: l, c })]; if (cel) max = Math.max(max, String(cel.w ?? cel.v ?? "").length + 2); }
        larg.push(Math.min(max, 48));
      }
      ws["!cols"] = larg.map((wch) => ({ wch }));
    }
    XLSX.utils.book_append_sheet(wb, ws, nomeDaTabela(tabela, usados, i));
  });
  return wb;
}

// ---------- telas que mostram dados em cards (sem <table>): elas mesmas entregam as linhas ----------
export interface AbaExtra { nome: string; linhas: Record<string, string | number | null>[] }
type FonteExtra = () => AbaExtra[];
const fontesExtras = new Set<FonteExtra>();
export const EVENTO_ABAS_EXTRAS = "planilha-abas-extras";
/** A tela registra de onde tirar as linhas (cada aba = lista de objetos, uma chave por coluna). Devolve a função que desfaz o registro. */
export function registrarAbasDaTela(fonte: FonteExtra): () => void {
  fontesExtras.add(fonte);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_ABAS_EXTRAS));
  return () => { fontesExtras.delete(fonte); if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_ABAS_EXTRAS)); };
}
export const temAbasExtras = () => fontesExtras.size > 0;
function abasExtras(): AbaExtra[] {
  const out: AbaExtra[] = [];
  fontesExtras.forEach((f) => { try { out.push(...f().filter((a) => a.linhas.length > 0)); } catch { /* uma fonte com erro não derruba a planilha */ } });
  return out;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Põe todas as listas paginadas em "Todos" (ou no maior tamanho) para a planilha sair completa; devolve a função que volta ao que estava. */
async function abrirTodasAsPaginas(): Promise<() => Promise<void>> {
  const selects = Array.from(document.querySelectorAll<HTMLSelectElement>("select[data-paginacao-tamanho]"));
  const anteriores = selects.map((s) => ({ s, valor: s.value }));
  const trocar = (s: HTMLSelectElement, valor: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    set?.call(s, valor);
    s.dispatchEvent(new Event("change", { bubbles: true }));
  };
  let mudou = false;
  selects.forEach((s) => {
    const opcoes = Array.from(s.options).map((o) => Number(o.value)).filter((n) => !isNaN(n));
    const maior = opcoes.length ? Math.max(...opcoes) : NaN;
    if (!isNaN(maior) && String(maior) !== s.value) { trocar(s, String(maior)); mudou = true; }
  });
  if (mudou) await espera(500);
  return async () => {
    if (!mudou) return;
    anteriores.forEach(({ s, valor }) => { if (document.contains(s) && s.value !== valor) trocar(s, valor); });
    await espera(50);
  };
}

export function nomeDoArquivoDaTela(titulo: string): string {
  const base = (titulo || "dados").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "dados";
  const d = new Date();
  return `${base}_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.xlsx`;
}

/** Baixa as tabelas da tela (todas as páginas das listas) numa planilha .xlsx. Devolve quantas abas saíram. */
export async function baixarPlanilhaDaTela(titulo: string): Promise<number> {
  const voltar = await abrirTodasAsPaginas();
  try {
    const tabelas = tabelasDaTela();
    const extras = abasExtras();
    if (tabelas.length + extras.length === 0) return 0;
    const wb = planilhaDasTabelas(tabelas, extras);
    XLSX.writeFile(wb, nomeDoArquivoDaTela(titulo));
    return tabelas.length + extras.length;
  } finally {
    await voltar();
  }
}
