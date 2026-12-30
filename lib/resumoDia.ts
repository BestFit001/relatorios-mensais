// Resumos automáticos do robô, em texto: o do dia para cada analista (o que merece atenção nos canais dela) e o da semana para o gestor
// (resultado por canal). Aqui só ficam as contas e as frases (sem rede nem banco); quem junta os dados é app/api/resumo/route.ts.
// Tom: sempre gentil, só para a própria pessoa ver; nunca compara pessoas nem mostra contagem de atraso de ninguém além da própria.

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = (v: number, c = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: c });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export const LIMITE_ESTOQUE_BAIXO = 5;      // unidades disponíveis (saldo − reservado) a partir das quais o item entra no aviso
export const DIAS_PROMOCAO = 3;             // promoção que termina nos próximos N dias
export const MAX_ITENS_LISTA = 5;
export const ESTOQUE_MAX_IDADE_H = 48;      // estoque lido há mais que isso não vira aviso (poderia estar desatualizado)

export interface DadosDia {
  nome: string;
  hora: number;                              // 0–23 em Brasília
  tarefas: { atrasadas: number; hoje: number; amanha: number; proximas: number; titulos: string[] };
  videos: { canal: string; n: number }[];
  promocoes: { canal: string; n: number; ate: string }[];
  estoque: { sku: string; produto: string; disponivel: number; vendidas: number }[];
}

export const saudacao = (hora: number) => (hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite");

/** O resumo do dia da pessoa; null quando não há nada a dizer (o robô não manda mensagem à toa). */
export function textoDoDia(d: DadosDia): string | null {
  const linhas: string[] = [];
  const t = d.tarefas;
  const partesT: string[] = [];
  if (t.atrasadas) partesT.push(`${plural(t.atrasadas, "passou da data", "passaram da data")}`);
  if (t.hoje) partesT.push(`${plural(t.hoje, "vence hoje", "vencem hoje")}`);
  if (t.amanha) partesT.push(`${plural(t.amanha, "vence amanhã", "vencem amanhã")}`);
  if (!partesT.length && t.proximas) partesT.push(`${plural(t.proximas, "vence", "vencem")} nos próximos dias`);
  if (partesT.length) {
    linhas.push(`- **Tarefas:** ${partesT.join(", ")}.${t.titulos.length ? " Por exemplo: " + t.titulos.slice(0, 2).map((x) => `“${x}”`).join(" e ") + "." : ""}`);
  }
  const totalVideos = d.videos.reduce((s, v) => s + v.n, 0);
  if (totalVideos) linhas.push(`- **Vídeos para corrigir:** ${plural(totalVideos, "anúncio espera", "anúncios esperam")} vídeo (${d.videos.slice(0, 4).map((v) => `${v.canal}: ${v.n}`).join(", ")}).`);
  if (d.promocoes.length) {
    const total = d.promocoes.reduce((s, p) => s + p.n, 0);
    linhas.push(`- **Promoções acabando:** ${plural(total, "promoção termina", "promoções terminam")} em até ${DIAS_PROMOCAO} dias (${d.promocoes.slice(0, 4).map((p) => `${p.canal}: ${p.n}, a primeira em ${dataCurta(p.ate)}`).join("; ")}). Vale decidir se renova.`);
  }
  if (d.estoque.length) {
    linhas.push(`- **Estoque baixo em itens que giram:**`);
    d.estoque.slice(0, MAX_ITENS_LISTA).forEach((e) => linhas.push(`  - ${e.produto ? e.produto.slice(0, 50) + " " : ""}(${e.sku}): ${plural(e.disponivel, "unidade", "unidades")} disponível, ${e.vendidas} vendidas nos últimos 30 dias`));
    if (d.estoque.length > MAX_ITENS_LISTA) linhas.push(`  - e mais ${d.estoque.length - MAX_ITENS_LISTA}`);
  }
  if (!linhas.length) return null;
  return [`${saudacao(d.hora)}${d.nome ? ", " + d.nome : ""}! ☀️ Separei o que merece um olhar hoje nos seus canais:`, ...linhas, "Se quiser, me peça ajuda com qualquer um deles. 💙"].join("\n");
}

// ---------------------------------------------------------------- semana do gestor
export interface CanalSemana { canal: string; faturamento: number; faturamentoAnterior: number; margemLiquidaPct: number; ads: number }
export interface DadosSemana {
  nome: string;
  periodo: { inicio: string; fim: string };
  canais: CanalSemana[];
  /** só do time todo, nunca por pessoa */
  time: { concluidas: number; noPrazo: number; comPrazo: number };
}

export const variacao = (novo: number, antigo: number): number | null => (antigo > 0 ? ((novo - antigo) / antigo) * 100 : null);
/** ROAS = retorno total ÷ investimento total (soma dos canais com anúncios; nunca a média dos ROAS). */
export function roasTotal(canais: CanalSemana[]): number | null {
  const com = canais.filter((c) => c.ads > 0);
  const ads = com.reduce((s, c) => s + c.ads, 0);
  return ads > 0 ? com.reduce((s, c) => s + c.faturamento, 0) / ads : null;
}

/** Resumo semanal por canal para o gestor; null se não houve faturamento nenhum no período. */
export function textoDaSemana(d: DadosSemana): string | null {
  const ativos = d.canais.filter((c) => c.faturamento > 0).sort((a, b) => b.faturamento - a.faturamento);
  if (!ativos.length) return null;
  const fat = ativos.reduce((s, c) => s + c.faturamento, 0), ant = d.canais.reduce((s, c) => s + c.faturamentoAnterior, 0);
  const v = variacao(fat, ant);
  const margem = ativos.reduce((s, c) => s + c.margemLiquidaPct * c.faturamento, 0) / fat;   // margem líquida média ponderada pelo faturamento
  const roas = roasTotal(ativos);
  const linhas = [
    `Resumo da semana (${dataCurta(d.periodo.inicio)} a ${dataCurta(d.periodo.fim)}), ${d.nome ? d.nome + "! " : ""}📊`,
    `- **Faturamento:** ${brl(fat)}${v === null ? "" : v >= 0 ? `, ${num(v)}% a mais que nos 7 dias anteriores` : `, ${num(Math.abs(v))}% abaixo dos 7 dias anteriores`}`,
    `- **Margem líquida:** ${num(margem)}% no conjunto${roas !== null ? ` · **ROAS:** ${num(roas, 2)} nos canais com anúncios` : ""}`,
    "",
    "**Por canal**",
  ];
  ativos.slice(0, 10).forEach((c) => {
    const cv = variacao(c.faturamento, c.faturamentoAnterior);
    linhas.push(`- ${c.canal}: ${brl(c.faturamento)}${cv === null ? "" : ` (${cv >= 0 ? "+" : "−"}${num(Math.abs(cv))}%)`} · margem ${num(c.margemLiquidaPct)}%${c.ads > 0 ? ` · ADS ${brl(c.ads)} · ROAS ${num(c.faturamento / c.ads, 2)}` : ""}`);
  });
  if (ativos.length > 10) linhas.push(`- e mais ${ativos.length - 10} canais`);
  const crescendo = ativos.map((c) => ({ c, v: variacao(c.faturamento, c.faturamentoAnterior) })).filter((x) => x.v !== null && x.v > 0).sort((a, b) => (b.v as number) - (a.v as number)).slice(0, 2);
  if (crescendo.length) linhas.push("", `Destaque: ${crescendo.map((x) => `**${x.c.canal}** (+${num(x.v as number)}%)`).join(" e ")} ${crescendo.length === 1 ? "cresceu" : "cresceram"} mais. 🎉`);
  if (d.time.concluidas > 0) {
    const prazo = d.time.comPrazo > 0 ? ` (${d.time.noPrazo} de ${d.time.comPrazo} ${d.time.comPrazo === 1 ? "que tinha prazo saiu" : "que tinham prazo saíram"} dentro dele)` : "";
    linhas.push("", `O time concluiu ${plural(d.time.concluidas, "tarefa", "tarefas")} na semana${prazo}. 👏`);
  }
  return linhas.join("\n");
}

// ---------------------------------------------------------------- datas
/** Segunda-feira (YYYY-MM-DD) da semana de uma data YYYY-MM-DD: chave do resumo semanal. */
export function segundaDe(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - ((dow + 6) % 7));
  return d.toISOString().slice(0, 10);
}
