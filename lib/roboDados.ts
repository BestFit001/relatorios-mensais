// Dados do assistente (robô com IA). Só lógica, sem rede: recebe as tabelas já carregadas e devolve números prontos.
// Quem calcula é o código (mesmas regras do Ranking/Dashboard, via calcularResumoCanais); a IA só escreve o texto em cima destes números.
// Escopo: um analista só enxerga os canais dele (home_responsaveis_canais); quem tem acesso total (`canais = null`) enxerga todos.
import { calcularResumoCanais, type BancoDash, type ResumoCanal } from "./resumoCanais";
import { chaveCanal, diaSP } from "./ranking";
import { agoraSP, addDias, hhmm, type Conclusao } from "./tarefas";
import { comPrazoDe, type Adiamento } from "./tarefasVencidas";
import { tarefasPendentes } from "./roboTarefas";
import { criarCadastroMarcas, normSku } from "./quadro";
import { chaveDaMarca } from "./vendasLinhas";

export interface EscopoRobo { email: string; /** null = todos os canais */ canais: string[] | null }
export interface BancoRobo extends BancoDash {
  home_tarefas: any[]; home_tarefas_conclusoes: any[]; home_tarefas_adiamentos: any[]; cadastros_feitos: any[];
}

const norm = (e: any) => String(e ?? "").trim().toLowerCase();
const arred = (n: number, c = 2) => { const f = 10 ** c; return Math.round((Number.isFinite(n) ? n : 0) * f) / f; };
const pct = (novo: number, antigo: number): number | null => (antigo > 0 ? arred(((novo - antigo) / antigo) * 100, 1) : null);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface Periodo { inicio: string; fim: string }
/** Confere um período pedido pela IA. Devolve o texto do erro (a IA lê e corrige) ou null se estiver certo. */
export function erroDoPeriodo(p: any): string | null {
  if (!p || !ISO.test(String(p.inicio)) || !ISO.test(String(p.fim))) return "Período inválido: use datas no formato AAAA-MM-DD em 'inicio' e 'fim'.";
  if (p.inicio > p.fim) return "O 'inicio' do período é depois do 'fim'.";
  const dias = (Date.parse(p.fim) - Date.parse(p.inicio)) / 86400000 + 1;
  if (!(dias >= 1 && dias <= 400)) return "O período pode ter no máximo 400 dias.";
  return null;
}

/** Canais (do resumo) que a pessoa pode ver. Lojas físicas ficam de fora: o assistente fala só de e-commerce. */
function canaisVisiveis(resumo: ResumoCanal[], escopo: EscopoRobo, canalPedido?: string): ResumoCanal[] {
  const permitidos = escopo.canais ? new Set(escopo.canais.map(chaveCanal)) : null;
  const so = canalPedido ? chaveCanal(canalPedido) : null;
  return resumo.filter((r) => !r.isFisico && (!permitidos || permitidos.has(chaveCanal(r.canal))) && (!so || chaveCanal(r.canal) === so));
}

export interface LinhaCanal {
  canal: string; faturamentoBruto: number; pedidos: number; unidades: number; ticketMedio: number;
  margemLiquidaPct: number; investimentoAds: number; devolucoes: number; cancelados: number;
}
export interface ResumoPeriodo {
  periodo: Periodo; canais: LinhaCanal[];
  total: { faturamentoBruto: number; pedidos: number; unidades: number; ticketMedio: number; investimentoAds: number; devolucoes: number; cancelados: number };
}

function resumoBruto(db: BancoRobo, p: Periodo, produtosLimite = 1): ResumoCanal[] {
  return calcularResumoCanais(db, p.fim.slice(0, 7), new Date(), p, { produtosLimite });
}
function montar(p: Periodo, lista: ResumoCanal[]): ResumoPeriodo {
  const canais = lista.map((r) => ({
    canal: r.canal, faturamentoBruto: arred(r.faturadoBruto), pedidos: r.pedidos, unidades: r.unidades, ticketMedio: arred(r.ticketMedio),
    margemLiquidaPct: arred(r.margemLiquidaPct, 1), investimentoAds: arred(r.adsGasto), devolucoes: arred(r.devolucoesValor), cancelados: arred(r.canceladosValor),
  })).sort((a, b) => b.faturamentoBruto - a.faturamentoBruto);
  const soma = (f: (c: LinhaCanal) => number) => arred(canais.reduce((s, c) => s + f(c), 0));
  const fat = soma((c) => c.faturamentoBruto), ped = canais.reduce((s, c) => s + c.pedidos, 0);
  return { periodo: p, canais, total: { faturamentoBruto: fat, pedidos: ped, unidades: canais.reduce((s, c) => s + c.unidades, 0), ticketMedio: ped > 0 ? arred(fat / ped) : 0, investimentoAds: soma((c) => c.investimentoAds), devolucoes: soma((c) => c.devolucoes), cancelados: soma((c) => c.cancelados) } };
}

/** Faturamento e demais números dos canais da pessoa num período. */
export function faturamentoPeriodo(db: BancoRobo, escopo: EscopoRobo, p: Periodo, canal?: string): ResumoPeriodo {
  return montar(p, canaisVisiveis(resumoBruto(db, p), escopo, canal));
}

export interface ItemVariacao { sku: string; produto: string; unidadesAntes: number; unidadesDepois: number; faturamentoAntes: number; faturamentoDepois: number; variacaoFaturamento: number; variacaoPct: number | null; contribuicaoNoCrescimentoPct: number | null }
export interface Comparacao {
  antes: ResumoPeriodo; depois: ResumoPeriodo;
  crescimentoFaturamento: { valor: number; pct: number | null };
  crescimentoPedidos: { valor: number; pct: number | null };
  porCanal: { canal: string; faturamentoAntes: number; faturamentoDepois: number; variacao: number; variacaoPct: number | null }[];
  itensQueMaisSubiram: ItemVariacao[]; itensQueMaisCairam: ItemVariacao[];
}

/** Compara dois períodos (o "antes" e o "depois"): crescimento total, por canal e os itens que mais puxaram a alta ou a queda. */
export function compararPeriodos(db: BancoRobo, escopo: EscopoRobo, antes: Periodo, depois: Periodo, canal?: string, topN = 5): Comparacao {
  const rA = canaisVisiveis(resumoBruto(db, antes, 2000), escopo, canal);
  const rD = canaisVisiveis(resumoBruto(db, depois, 2000), escopo, canal);
  const A = montar(antes, rA), D = montar(depois, rD);
  const delta = D.total.faturamentoBruto - A.total.faturamentoBruto;

  const juntar = (lista: ResumoCanal[]) => {
    const m = new Map<string, { sku: string; produto: string; qtd: number; fat: number }>();
    lista.forEach((r) => r.topProdutos.forEach((t) => {
      const k = String(t.sku).trim().toLowerCase();
      const x = m.get(k) || { sku: String(t.sku), produto: t.produto, qtd: 0, fat: 0 };
      x.qtd += t.qtd; x.fat += t.faturamento; m.set(k, x);
    }));
    return m;
  };
  const mA = juntar(rA), mD = juntar(rD);
  const itens: ItemVariacao[] = [];
  new Set([...mA.keys(), ...mD.keys()]).forEach((k) => {
    const a = mA.get(k), d = mD.get(k);
    const fa = a?.fat ?? 0, fd = d?.fat ?? 0, v = fd - fa;
    itens.push({
      sku: (d || a)!.sku, produto: String((d || a)!.produto || "").slice(0, 80), unidadesAntes: a?.qtd ?? 0, unidadesDepois: d?.qtd ?? 0,
      faturamentoAntes: arred(fa), faturamentoDepois: arred(fd), variacaoFaturamento: arred(v), variacaoPct: pct(fd, fa),
      contribuicaoNoCrescimentoPct: delta !== 0 ? arred((v / delta) * 100, 1) : null,
    });
  });
  const mapaA = new Map(A.canais.map((c) => [chaveCanal(c.canal), c.faturamentoBruto]));
  const porCanal = D.canais.map((c) => { const a = mapaA.get(chaveCanal(c.canal)) ?? 0; return { canal: c.canal, faturamentoAntes: a, faturamentoDepois: c.faturamentoBruto, variacao: arred(c.faturamentoBruto - a), variacaoPct: pct(c.faturamentoBruto, a) }; });
  return {
    antes: A, depois: D,
    crescimentoFaturamento: { valor: arred(delta), pct: pct(D.total.faturamentoBruto, A.total.faturamentoBruto) },
    crescimentoPedidos: { valor: D.total.pedidos - A.total.pedidos, pct: pct(D.total.pedidos, A.total.pedidos) },
    porCanal,
    itensQueMaisSubiram: itens.filter((i) => i.variacaoFaturamento > 0).sort((a, b) => b.variacaoFaturamento - a.variacaoFaturamento).slice(0, topN),
    itensQueMaisCairam: itens.filter((i) => i.variacaoFaturamento < 0).sort((a, b) => a.variacaoFaturamento - b.variacaoFaturamento).slice(0, topN),
  };
}

/** Itens que mais venderam no período, por faturamento (padrão) ou por unidades; opcionalmente só de uma marca. Cada item traz a marca do cadastro. */
export function topProdutosPeriodo(db: BancoRobo, escopo: EscopoRobo, p: Periodo, canal?: string, topN = 10, ordenarPor: "faturamento" | "unidades" = "faturamento", marca?: string) {
  const lista = canaisVisiveis(resumoBruto(db, p, 2000), escopo, canal);
  const { marcaDe } = criarCadastroMarcas(db as any);
  const alvo = marca ? chaveDaMarca(marca) : null;
  const m = new Map<string, { sku: string; produto: string; marca: string; unidades: number; faturamento: number }>();
  lista.forEach((r) => r.topProdutos.forEach((t) => {
    const k = String(t.sku).trim().toLowerCase(); const x = m.get(k) || { sku: String(t.sku), produto: String(t.produto || "").slice(0, 80), marca: marcaDe(normSku(t.sku)), unidades: 0, faturamento: 0 };
    x.unidades += t.qtd; x.faturamento += t.faturamento; m.set(k, x);
  }));
  const itens = Array.from(m.values()).filter((x) => !alvo || chaveDaMarca(x.marca) === alvo).map((x) => ({ ...x, faturamento: arred(x.faturamento) }));
  itens.sort((a, b) => (ordenarPor === "unidades" ? b.unidades - a.unidades || b.faturamento - a.faturamento : b.faturamento - a.faturamento));
  return { periodo: p, ordenadoPor: ordenarPor, ...(marca ? { marca } : {}), itens: itens.slice(0, topN) };
}

export interface LinhaMarca { marca: string; unidades: number; faturamento: number; participacaoPct: number | null; skusVendidos: number; itemLider: { sku: string; produto: string; unidades: number } | null }
/** Marcas que mais venderam no período (unidades e faturamento), somando os SKUs pelo cadastro de custos. */
export function rankingMarcasPeriodo(db: BancoRobo, escopo: EscopoRobo, p: Periodo, canal?: string, topN = 10, ordenarPor: "faturamento" | "unidades" = "faturamento") {
  const lista = canaisVisiveis(resumoBruto(db, p, 100000), escopo, canal);
  const { marcaDe } = criarCadastroMarcas(db as any);
  const porSku = new Map<string, { sku: string; produto: string; marca: string; unidades: number; faturamento: number }>();
  lista.forEach((r) => r.topProdutos.forEach((t) => {
    const k = normSku(t.sku); if (!k) return;
    const x = porSku.get(k) || { sku: String(t.sku), produto: String(t.produto || "").slice(0, 80), marca: marcaDe(k), unidades: 0, faturamento: 0 };
    x.unidades += t.qtd; x.faturamento += t.faturamento; porSku.set(k, x);
  }));
  const marcas = new Map<string, LinhaMarca & { _melhor: number }>();
  let totalFat = 0, totalUn = 0;
  for (const x of porSku.values()) {
    totalFat += x.faturamento; totalUn += x.unidades;
    const m = marcas.get(x.marca) || { marca: x.marca, unidades: 0, faturamento: 0, participacaoPct: null, skusVendidos: 0, itemLider: null, _melhor: -1 };
    m.unidades += x.unidades; m.faturamento += x.faturamento; m.skusVendidos++;
    const forca = ordenarPor === "unidades" ? x.unidades : x.faturamento;
    if (forca > m._melhor) { m._melhor = forca; m.itemLider = { sku: x.sku, produto: x.produto, unidades: x.unidades }; }
    marcas.set(x.marca, m);
  }
  const base = ordenarPor === "unidades" ? totalUn : totalFat;
  const ordenadas = Array.from(marcas.values()).map(({ _melhor, ...m }) => ({ ...m, faturamento: arred(m.faturamento), participacaoPct: base > 0 ? arred(((ordenarPor === "unidades" ? m.unidades : m.faturamento) / base) * 100, 1) : null }))
    .sort((a, b) => (ordenarPor === "unidades" ? b.unidades - a.unidades : b.faturamento - a.faturamento));
  return { periodo: p, ordenadoPor: ordenarPor, totalUnidades: totalUn, totalFaturamento: arred(totalFat), marcas: ordenadas.slice(0, topN) };
}

// ---------------------------------------------------------------- produtividade (só da própria pessoa)
const diaDe = (iso: any) => diaSP(iso);

export interface Produtividade {
  periodo: Periodo;
  tarefasConcluidas: number; tarefasConcluidasNoPrazo: number; tarefasRecorrentesConcluidas: number;
  cadastrosFeitos: number; cadastrosPorCanal: { canal: string; cadastros: number }[];
}
/** O que a pessoa fez no período: tarefas concluídas (e quantas dentro do prazo) e cadastros marcados como feitos. */
export function produtividadePeriodo(db: BancoRobo, email: string, p: Periodo): Produtividade {
  const eu = norm(email);
  const porId = new Map<string, any>((db.home_tarefas || []).map((t) => [String(t.id), t]));
  let concl = 0, noPrazo = 0, recorrentes = 0;
  (db.home_tarefas_conclusoes || []).forEach((c: any) => {
    if (norm(c.email) !== eu) return;
    const dia = diaDe(c.concluida_em);
    if (!dia || dia < p.inicio || dia > p.fim) return;
    const t0 = porId.get(String(c.tarefa_id));
    if (!t0 || t0.legado) return;
    concl++;
    if (t0.tipo === "ciclica") { recorrentes++; return; }
    const t = comPrazoDe(t0, eu, (db.home_tarefas_adiamentos || []) as Adiamento[]);
    if (!t.data_entrega) { noPrazo++; return; }   // tarefa sem data não tem prazo para estourar
    const hora = hhmm(t.hora_entrega) || "23:59";
    const limite = new Date(`${String(t.data_entrega).slice(0, 10)}T${hora}:59-03:00`).getTime();
    const feita = new Date(c.concluida_em).getTime();
    if (Number.isFinite(feita) && feita <= limite) noPrazo++;
  });
  const porCanal = new Map<string, number>();
  let cad = 0;
  (db.cadastros_feitos || []).forEach((r: any) => {
    if (norm(r.por) !== eu) return;
    const dia = diaDe(r.feito_em);
    if (!dia || dia < p.inicio || dia > p.fim) return;
    cad++; const c = String(r.canal || "").trim() || "—"; porCanal.set(c, (porCanal.get(c) || 0) + 1);
  });
  return {
    periodo: p, tarefasConcluidas: concl, tarefasConcluidasNoPrazo: noPrazo, tarefasRecorrentesConcluidas: recorrentes,
    cadastrosFeitos: cad, cadastrosPorCanal: Array.from(porCanal.entries()).map(([canal, cadastros]) => ({ canal, cadastros })).sort((a, b) => b.cadastros - a.cadastros),
  };
}

/** Tarefas abertas da própria pessoa que pedem atenção (atrasadas, de hoje, de amanhã ou dos próximos dias). */
export function minhasTarefas(db: BancoRobo, email: string, agora: Date = new Date()) {
  const pend = tarefasPendentes(db.home_tarefas as any[], email, (db.home_tarefas_conclusoes || []) as Conclusao[], (db.home_tarefas_adiamentos || []) as Adiamento[], agora);
  const rotulo = { atrasada: "passou da data", hoje: "vence hoje", amanha: "vence amanhã", chegando: "vence nos próximos dias" } as const;
  return { total: pend.length, tarefas: pend.slice(0, 15).map((t) => ({ titulo: t.titulo, situacao: rotulo[t.urgencia], vencimento: t.data, hora: t.hora, recorrente: t.ciclica })) };
}

// ---------------------------------------------------------------- mensagem semanal (só celebra)
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Janela de "esta semana" = os últimos 7 dias, hoje incluído; e os 7 dias anteriores a ela. */
export function janelasSemana(agora: Date = new Date()): { semana: Periodo; anterior: Periodo } {
  const hoje = agoraSP(agora).data;
  return { semana: { inicio: addDias(hoje, -6), fim: hoje }, anterior: { inicio: addDias(hoje, -13), fim: addDias(hoje, -7) } };
}

/** Mensagem de parabéns da semana: só entra o que foi bom (nada de metas não batidas, ranking ou comparação com colegas). null = nada a comemorar. */
export function mensagemSemanal(db: BancoRobo, escopo: EscopoRobo, nome: string, agora: Date = new Date()): string | null {
  const { semana, anterior } = janelasSemana(agora);
  const prod = produtividadePeriodo(db, escopo.email, semana);
  const partes: string[] = [];
  if (prod.tarefasConcluidas > 0) {
    const noPrazo = prod.tarefasConcluidasNoPrazo;
    partes.push(`concluiu ${plural(prod.tarefasConcluidas, "tarefa", "tarefas")}${noPrazo > 0 ? ` (${noPrazo} dentro do prazo)` : ""}`);
  }
  if (prod.cadastrosFeitos > 0) partes.push(`fez ${plural(prod.cadastrosFeitos, "cadastro", "cadastros")}`);
  let crescimento = "";
  if (escopo.canais === null || escopo.canais.length) {
    try {
      const a = faturamentoPeriodo(db, escopo, anterior).total.faturamentoBruto, d = faturamentoPeriodo(db, escopo, semana).total.faturamentoBruto;
      const c = pct(d, a);
      if (c !== null && c > 0) crescimento = ` Os seus canais faturaram ${brl(d)}, ${String(c).replace(".", ",")}% a mais que nos 7 dias anteriores.`;
    } catch { /* sem dados de vendas: só fala do resto */ }
  }
  if (!partes.length && !crescimento) return null;
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}` : partes[0];
  const saud = nome ? `Parabéns, ${nome}!` : "Parabéns!";
  return `${saud}${lista ? ` Nos últimos 7 dias você ${lista}.` : ""}${crescimento} Bom trabalho! 🎉`.replace(/\s+/g, " ").trim();
}
