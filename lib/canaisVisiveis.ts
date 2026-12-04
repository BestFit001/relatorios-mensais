// Visibilidade dos canais nos dashboards (Simplificado e Executivo) e no resumo dos canais.
// Cada canal tem, em config_regras_canais, a coluna ativo_dashboard (padrão: visível). Canal oculto continua recebendo planilhas e guardando
// faturamento e afins, mas não aparece nem entra nas somas dos dashboards.
const normalizar = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

/** Nomes (normalizados) dos canais marcados como ocultos nos dashboards. */
export const canaisOcultosNoDashboard = (regras: any[] | null | undefined): Set<string> =>
  new Set((regras || []).filter((r: any) => r && r.ativo_dashboard === false).map((r: any) => normalizar(r.canal)).filter(Boolean));
