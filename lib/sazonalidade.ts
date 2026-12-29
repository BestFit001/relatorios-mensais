// Sazonalidade das marcas (Informações gerenciais > Sazonalidades). Padrão = a "temporada da marca" (★) da apresentação de margens anual de 2026
// ("Faturamento por marca"). Uma marca pode ter mais de uma temporada (produtos de calor e de frio, ou datas de aula e de fim de ano).
// O gestor pode ajustar; o que ele salva fica em config_regras_tiny (campo "sazonalidade_marcas"). Só lógica (sem rede nem tela).
export interface Temporada { nome: string; meses: number[] }   // meses 1..12
export interface MarcaSazonal { marca: string; temporadas: Temporada[] }
export const CAMPO_SAZONALIDADE = "sazonalidade_marcas";
export const MESES_CURTOS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"] as const;
export const MAX_MARCAS = 40; export const MAX_TEMPORADAS = 6;

export const SAZONALIDADE_PADRAO: MarcaSazonal[] = [
  // Speedo: o verão é a temporada da apresentação; o agasalho (frio) também vende forte de maio a agosto, por isso aparece em duas
  { marca: "Speedo", temporadas: [{ nome: "Verão", meses: [12, 1, 2, 3] }, { nome: "Inverno (agasalhos)", meses: [5, 6, 7, 8] }] },
  { marca: "Farm", temporadas: [{ nome: "Aulas", meses: [1, 2] }, { nome: "Fim de ano", meses: [11, 12] }] },
  { marca: "Best Fit", temporadas: [{ nome: "Inverno", meses: [5, 6, 7, 8] }] },
  { marca: "Eva Max", temporadas: [{ nome: "Início de ano", meses: [1, 2, 3] }] },
  { marca: "UV Line", temporadas: [{ nome: "Verão", meses: [12, 1, 2, 3] }] },
  { marca: "Braziline", temporadas: [{ nome: "Copa do Mundo", meses: [5, 6, 7] }] },
];

const texto = (v: any, max: number) => String(v ?? "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** Confere o que veio do banco ou da tela. Lixo ou lista vazia = o padrão da apresentação. */
export function limparSazonalidade(bruto: any): MarcaSazonal[] {
  if (!Array.isArray(bruto)) return SAZONALIDADE_PADRAO.map(clonar);
  const vistas = new Set<string>(); const out: MarcaSazonal[] = [];
  for (const m of bruto.slice(0, MAX_MARCAS)) {
    const marca = texto(m?.marca, 40); const chave = marca.toLowerCase();
    if (!marca || vistas.has(chave)) continue;
    vistas.add(chave);
    const temporadas: Temporada[] = (Array.isArray(m?.temporadas) ? m.temporadas : []).slice(0, MAX_TEMPORADAS).map((t: any) => ({
      nome: texto(t?.nome, 40) || "Temporada",
      meses: Array.from(new Set((Array.isArray(t?.meses) ? t.meses : []).map((x: any) => Math.round(Number(x))).filter((x: number) => x >= 1 && x <= 12))).sort((a: any, b: any) => a - b) as number[],
    })).filter((t: Temporada) => t.meses.length > 0);
    out.push({ marca, temporadas });
  }
  return out;
}
const clonar = (m: MarcaSazonal): MarcaSazonal => ({ marca: m.marca, temporadas: m.temporadas.map((t) => ({ nome: t.nome, meses: [...t.meses] })) });

/** Temporadas da marca que cobrem o mês (pode ser mais de uma). */
export const temporadasNoMes = (m: MarcaSazonal, mes: number): Temporada[] => m.temporadas.filter((t) => t.meses.includes(mes));
/** Marca com 2 ou mais temporadas (ex.: Speedo, com verão e inverno). */
export const temVariasTemporadas = (m: MarcaSazonal) => m.temporadas.length >= 2;
/** Marcas em temporada num mês, com o nome da(s) temporada(s). */
export function marcasEmTemporada(lista: MarcaSazonal[], mes: number): { marca: string; temporadas: string[] }[] {
  return lista.map((m) => ({ marca: m.marca, temporadas: temporadasNoMes(m, mes).map((t) => t.nome) })).filter((x) => x.temporadas.length > 0);
}
/** Meses que faltam até a próxima temporada da marca (0 = está em temporada agora; null = marca sem temporada). */
export function mesesAteTemporada(m: MarcaSazonal, mesAtual: number): { meses: number; temporada: string } | null {
  let melhor: { meses: number; temporada: string } | null = null;
  for (const t of m.temporadas) for (const x of t.meses) {
    const d = (x - mesAtual + 12) % 12;
    if (!melhor || d < melhor.meses) melhor = { meses: d, temporada: t.nome };
  }
  return melhor;
}

const CORES_CONHECIDAS: [RegExp, string][] = [
  [/inverno|agasalho|frio/i, "#38bdf8"], [/ver[ãa]o|calor/i, "#f59e0b"], [/aula/i, "#a78bfa"], [/fim de ano|natal/i, "#f43f5e"],
  [/copa/i, "#22c55e"], [/in[íi]cio de ano/i, "#14b8a6"],
];
const PALETA = ["#e879f9", "#fb923c", "#2dd4bf", "#a3e635", "#f472b6", "#60a5fa"];
/** Cor da temporada: pelo nome (verão, inverno...) e, para nomes novos, por uma cor fixa derivada do texto. */
export function corDaTemporada(nome: string): string {
  for (const [re, cor] of CORES_CONHECIDAS) if (re.test(nome)) return cor;
  let h = 0; for (const c of nome) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
}
