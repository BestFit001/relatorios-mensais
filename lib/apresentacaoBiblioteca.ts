// Biblioteca de apresentações: cada uma é guardada com o MÊS a que se refere e a FINALIDADE (reunião mensal, treinamento das lives…).
// Gerar uma nova nunca substitui outra: sempre entra como um registro novo; se o nome já existir, ganha "(2)", "(3)"…

export const FINALIDADES_PADRAO = ["Reunião mensal", "Treinamento das lives", "Reciclagem de estratégias", "Proposta / pesquisa", "Importada", "Outra"];
export const SEM_FINALIDADE = "Sem finalidade";

export interface ItemBiblioteca { id: number; titulo: string; mes: string | null; finalidade: string | null; updated_at: string | null }

export const mesValido = (m: string | null | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const finalidadeDe = (f: string | null | undefined) => (f && f.trim()) || SEM_FINALIDADE;

/** Nome que ainda não existe na biblioteca: "Reunião mensal – Novembro/2026" → "… (2)" se já houver. */
export function tituloUnico(titulo: string, existentes: string[]): string {
  const base = titulo.trim() || "Nova apresentação";
  const usados = new Set(existentes.map((t) => t.trim().toLowerCase()));
  if (!usados.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n++) { const t = `${base} (${n})`; if (!usados.has(t.toLowerCase())) return t; }
  return `${base} (${Date.now()})`;
}

export interface FiltroBiblioteca { mes: string; finalidade: string; busca: string }

/** Filtra e ordena: mês mais recente primeiro (sem mês por último) e, dentro do mês, a mais mexida por último-atualizada primeiro. */
export function filtrarBiblioteca(itens: ItemBiblioteca[], f: FiltroBiblioteca): ItemBiblioteca[] {
  const q = f.busca.trim().toLowerCase();
  return itens
    .filter((i) => (!f.mes || (f.mes === "sem" ? !mesValido(i.mes) : i.mes === f.mes)))
    .filter((i) => !f.finalidade || finalidadeDe(i.finalidade) === f.finalidade)
    .filter((i) => !q || i.titulo.toLowerCase().includes(q))
    .sort((a, b) => {
      const ma = mesValido(a.mes) ? a.mes : "", mb = mesValido(b.mes) ? b.mes : "";
      if (ma !== mb) return ma < mb ? 1 : -1;
      return (b.updated_at || "").localeCompare(a.updated_at || "");
    });
}
