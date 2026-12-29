// Calendário GERAL (Informações gerenciais > Calendários): reúne num só lugar os calendários do app e deixa filtrar por analista.
// Só lógica (sem rede nem tela), para poder testar. Quem carrega as tabelas é a tela.
//  fontes: datas comerciais (Início), eventos e férias (Início), prazos de tarefas (Início/Área do gestor), tarefas do Marketing,
//          escala das lives e feriados nacionais/extras.
//  filtro por analista: vê o que é dele (eventos, férias, tarefas, tarefas do marketing, datas comerciais dele) e o que é da empresa
//  (feriados, lives e as datas comerciais dos canais pelos quais ele responde). "Ver tudo" mostra tudo de todos.
import { pessoasDoDia, type EscalaLives } from "./escalaLives";
import { ehCiclica } from "./tarefas";
import { comPrazoDe, type Adiamento } from "./tarefasVencidas";
import { nomeFeriado } from "./diasUteis";
import { norm as normTexto, type DataComercial } from "./datasComerciais";

export type FonteCal = "comercial" | "evento" | "ferias" | "tarefa" | "marketing" | "live" | "feriado";
export const FONTES: { id: FonteCal; rotulo: string; cor: string; origem: string; rotuloOrigem: string }[] = [
  { id: "comercial", rotulo: "Datas comerciais", cor: "#e60000", origem: "/inicio", rotuloOrigem: "Início › Datas comerciais" },
  { id: "evento", rotulo: "Eventos", cor: "#2563eb", origem: "/inicio", rotuloOrigem: "Início › Calendário" },
  { id: "ferias", rotulo: "Férias", cor: "#0e8a4b", origem: "/inicio", rotuloOrigem: "Início › Calendário" },
  { id: "tarefa", rotulo: "Prazos de tarefas", cor: "#b45309", origem: "/inicio", rotuloOrigem: "Início › Tarefas" },
  { id: "marketing", rotulo: "Marketing", cor: "#9333ea", origem: "/marketing", rotuloOrigem: "Marketing › Redes Sociais" },
  { id: "live", rotulo: "Escala das lives", cor: "#0891b2", origem: "/lives", rotuloOrigem: "Relatórios › Lives" },
  { id: "feriado", rotulo: "Feriados", cor: "#64748b", origem: "/inicio", rotuloOrigem: "Início › Calendário" },
];
export const FONTE_POR_ID = Object.fromEntries(FONTES.map((f) => [f.id, f])) as Record<FonteCal, (typeof FONTES)[number]>;

export interface EntradaCal {
  id: string; fonte: FonteCal; titulo: string;
  inicio: string; fim: string;          // AAAA-MM-DD (igual ao início quando é de um dia só)
  hora?: string | null;
  /** e-mail do dono; null = da empresa (todos veem) */
  pessoa: string | null;
  detalhe?: string;
  /** só para datas comerciais: canais em que vale (para o filtro por analista) */
  canais?: string[];
}

export interface FontesCal {
  datas_comerciais: any[]; home_eventos: any[]; home_tarefas: any[]; home_tarefas_adiamentos: any[]; marketing_tarefas: any[];
}
const mail = (e: any) => String(e ?? "").trim().toLowerCase();
const dia = (v: any) => String(v ?? "").slice(0, 10);
const hhmm = (h: any) => (h ? String(h).slice(0, 5) : null);

/** Tudo o que tem data própria (sem lives e feriados, que são calculados por dia). */
export function entradasDasTabelas(f: FontesCal): EntradaCal[] {
  const out: EntradaCal[] = [];
  for (const d of f.datas_comerciais || []) {
    const x = d as DataComercial & { id?: string };
    if (!x.data) continue;
    out.push({ id: `c${x.id ?? x.data + x.nome}`, fonte: "comercial", titulo: String(x.nome), inicio: dia(x.data), fim: dia(x.data_fim || x.data), pessoa: x.responsavel ? mail(x.responsavel) : null, detalhe: [x.tipo, x.status === "A confirmar" ? "a confirmar" : "", x.observacao].filter(Boolean).join(" · "), canais: Array.isArray(x.canais) ? x.canais.map(String) : [] });
  }
  for (const e of f.home_eventos || []) {
    if (!e.data_inicio) continue;
    const ferias = e.tipo === "ferias";
    out.push({ id: `e${e.id}`, fonte: ferias ? "ferias" : "evento", titulo: ferias ? "Férias" : String(e.titulo || "Evento"), inicio: dia(e.data_inicio), fim: dia(e.data_fim || e.data_inicio), hora: ferias ? null : hhmm(e.hora), pessoa: mail(e.email) || null, detalhe: String(e.descricao || "") });
  }
  const adiamentos = (f.home_tarefas_adiamentos || []) as Adiamento[];
  for (const t of f.home_tarefas || []) {
    if (t.legado || ehCiclica(t) || !t.data_entrega) continue;      // recorrentes não têm uma data só
    const donos: string[] = Array.isArray(t.responsaveis) && t.responsaveis.length ? t.responsaveis.map(mail) : [mail(t.criado_por)];
    for (const dono of donos) {
      const v = comPrazoDe(t, dono, adiamentos);
      out.push({ id: `t${t.id}-${dono}`, fonte: "tarefa", titulo: String(t.titulo || "Tarefa"), inicio: dia(v.data_entrega), fim: dia(v.data_entrega), hora: hhmm(v.hora_entrega), pessoa: dono || null, detalhe: String(t.descricao || "") });
    }
  }
  for (const m of f.marketing_tarefas || []) {
    if (!m.data_conclusao || m.concluida) continue;
    out.push({ id: `m${m.id}`, fonte: "marketing", titulo: String(m.titulo || "Tarefa do Marketing"), inicio: dia(m.data_conclusao), fim: dia(m.data_conclusao), pessoa: mail(m.responsavel_email) || null, detalhe: String(m.descricao || "") });
  }
  return out;
}

/** Feriados e lives de um intervalo de dias (calculados dia a dia: não há linha no banco para eles). */
export function entradasCalculadas(de: string, fim: string, escala: EscalaLives | null): EntradaCal[] {
  const out: EntradaCal[] = [];
  for (let t = Date.UTC(+de.slice(0, 4), +de.slice(5, 7) - 1, +de.slice(8, 10)); ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d > fim) break;
    const f = nomeFeriado(d); if (f) out.push({ id: `f${d}`, fonte: "feriado", titulo: f, inicio: d, fim: d, pessoa: null });
    if (escala && escala.vendedores.length) {
      for (const p of pessoasDoDia(escala, d)) out.push({ id: `l${d}-${p.nome}`, fonte: "live", titulo: `Live: ${p.nome}`, inicio: d, fim: d, pessoa: null, detalhe: p.reserva ? "reserva" : p.parcial ? "parte do dia" : "" });
    }
  }
  return out;
}

export interface FiltroCal { pessoa: string; fontes: Set<FonteCal>; canaisDaPessoa: string[] }
/** "Ver tudo" = pessoa vazia. Com pessoa: o dela + o da empresa (feriados, lives e datas comerciais dos canais dela). */
export function entradaVisivel(e: EntradaCal, f: FiltroCal): boolean {
  if (!f.fontes.has(e.fonte)) return false;
  if (!f.pessoa) return true;
  const eu = mail(f.pessoa);
  if (e.pessoa) return e.pessoa === eu;
  if (e.fonte === "comercial") {
    if (!e.canais || e.canais.length === 0) return true;                                  // vale para todos
    const meus = new Set(f.canaisDaPessoa.map(normTexto));
    return e.canais.some((c) => meus.has(normTexto(c)));
  }
  return true;
}

export const entradaNoDia = (e: Pick<EntradaCal, "inicio" | "fim">, d: string) => e.inicio <= d && d <= e.fim;
/** Ordem do dia: feriado, data comercial, férias, depois por hora e título. */
const PESO: Record<FonteCal, number> = { feriado: 0, comercial: 1, ferias: 2, evento: 3, tarefa: 4, marketing: 5, live: 6 };
export function entradasDoDia(lista: EntradaCal[], d: string): EntradaCal[] {
  return lista.filter((e) => entradaNoDia(e, d)).sort((a, b) => PESO[a.fonte] - PESO[b.fonte] || (a.hora || "99:99").localeCompare(b.hora || "99:99") || a.titulo.localeCompare(b.titulo, "pt-BR"));
}
export function entradasDoMes(lista: EntradaCal[], ym: string): EntradaCal[] {
  const ini = `${ym}-01`, fim = `${ym}-31`;
  return lista.filter((e) => e.inicio <= fim && e.fim >= ini).sort((a, b) => a.inicio.localeCompare(b.inicio) || PESO[a.fonte] - PESO[b.fonte] || a.titulo.localeCompare(b.titulo, "pt-BR"));
}
