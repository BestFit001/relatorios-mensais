// Afiliados por PERÍODO (qualquer intervalo de datas, em um ou mais meses): junta os meses já lidos e, nos meses só em parte dentro do
// intervalo, recorta pelos pedidos cujo dia (data de faturamento, a mesma do dashboard) cai dentro dele. O resultado tem o mesmo formato de um
// mês (VendasAfiliadosMes), então a análise e a tela são as mesmas da aba "Por mês".
import type { GrupoAfil, LiqX, ProdAf, VendasAfiliadosMes } from "./afiliados";
import { carregarVendasAfiliados } from "./afiliadosDb";
import { aplicarLiquido, lerPorLista, normPedido, normSku, tabelaPedidosDoMes, type LinhaPedidoSku } from "./afiliadosLiquido";

const r2 = (n: number) => Number(n.toFixed(2));
const pad = (n: number) => String(n).padStart(2, "0");
const ultimoDiaDoMes = (ano: number, mes: number) => new Date(ano, mes, 0).getDate();

export interface MesDoPeriodo { iso: string; barra: string; inicio: string; fim: string; completo: boolean }

/** "2026-12-01" válida? */
export const dataValida = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + "T12:00:00").getTime());

/** Meses tocados pelo intervalo (inclusive), com o trecho do intervalo que cai em cada um e se ele cobre o mês inteiro. */
export function mesesDoPeriodo(desde: string, ate: string): MesDoPeriodo[] {
  if (!dataValida(desde) || !dataValida(ate) || desde > ate) return [];
  const out: MesDoPeriodo[] = [];
  let ano = Number(desde.slice(0, 4)), mes = Number(desde.slice(5, 7));
  const anoFim = Number(ate.slice(0, 4)), mesFim = Number(ate.slice(5, 7));
  while (ano < anoFim || (ano === anoFim && mes <= mesFim)) {
    const ini = `${ano}-${pad(mes)}-01`, fimMes = `${ano}-${pad(mes)}-${pad(ultimoDiaDoMes(ano, mes))}`;
    const inicio = desde > ini ? desde : ini, fim = ate < fimMes ? ate : fimMes;
    out.push({ iso: `${ano}-${pad(mes)}`, barra: `${pad(mes)}/${ano}`, inicio, fim, completo: inicio === ini && fim === fimMes });
    mes++; if (mes > 12) { mes = 1; ano++; }
  }
  return out;
}

export interface RecorteMes { dados: VendasAfiliadosMes; semData: number; totalPedidos: number }

/**
 * Fica só com os pedidos do mês cujo dia está entre `desde` e `ate`. `dataDoPedido` devolve "AAAA-MM-DD" (ou undefined se o pedido não tem data:
 * esses ficam de fora e são contados em `semData`). `tabela` dá unidades/valor/resultado de cada pedido+SKU; sem ela (ou sem a linha), o valor do
 * produto é repartido igualmente entre os pedidos dele. Exige que o mês tenha a lista de pedidos por produto.
 */
export function recortarMesPorDatas(
  dados: VendasAfiliadosMes, tabela: Map<string, LinhaPedidoSku> | null, dataDoPedido: (pedido: string) => string | undefined, desde: string, ate: string,
): RecorteMes {
  let semData = 0; const vistos = new Set<string>(); const todos = new Set<string>(); let un = 0, rec = 0;
  const grupos: GrupoAfil[] = [];
  for (const g of dados.grupos) {
    const prods: ProdAf[] = []; const pedGrupo = new Set<string>();
    for (const p of g.pr || []) {
      const sku = normSku(p.s || "sem-sku"); const lista = p.o || [];
      const manter: string[] = []; let u = 0, r = 0; const x: LiqX = { rp: 0, cmv: 0, ex: 0, dv: 0, sc: false }; let temX = !!tabela;
      for (const o of lista) {
        if (!vistos.has(o)) { vistos.add(o); const d = dataDoPedido(o); if (!d) semData++; }
        const d = dataDoPedido(o);
        if (!d || d < desde || d > ate) continue;
        manter.push(o); pedGrupo.add(o); todos.add(o);
        const l = tabela?.get(`${normPedido(o)}|${sku}`);
        if (l) { u += l.u; r += l.r; x.rp += l.rp; x.cmv += l.cmv; x.ex += l.ex; x.dv += l.dv; x.sc = x.sc || l.sc; }
        else { u += p.u / (lista.length || 1); r += p.r / (lista.length || 1); temX = false; }
      }
      if (!manter.length) continue;
      const novo: ProdAf = { s: p.s, n: p.n, p: manter.length, u: r2(u), r: r2(r), o: manter };
      if (temX) novo.x = { rp: r2(x.rp), cmv: r2(x.cmv), ex: r2(x.ex), dv: r2(x.dv), sc: x.sc };
      prods.push(novo);
    }
    if (!prods.length) continue;
    const u = prods.reduce((t, p) => t + p.u, 0), r = prods.reduce((t, p) => t + p.r, 0);
    grupos.push({ a: g.a, c: g.c, p: pedGrupo.size, u: r2(u), r: r2(r), pr: prods.sort((a, b) => b.r - a.r) });
    un += u; rec += r;
  }
  return { dados: { ...dados, pedidos: todos.size, unidades: r2(un), receita: r2(rec), grupos }, semData, totalPedidos: vistos.size };
}

/** Soma vários meses (cada um já no formato VendasAfiliadosMes) num só: mesmos afiliado+método se juntam, mesmos produtos também. */
export function juntarMeses(lista: VendasAfiliadosMes[]): VendasAfiliadosMes {
  const vazio: VendasAfiliadosMes = { atualizadoEm: "", colConteudo: "", colAfiliado: "", pedidos: 0, unidades: 0, receita: 0, grupos: [] };
  if (!lista.length) return vazio;
  const todosComProdutos = lista.every((d) => d.grupos.every((g) => Array.isArray(g.pr)));
  const mapa = new Map<string, GrupoAfil & { _p: Map<string, ProdAf> }>();
  for (const d of lista) for (const g of d.grupos) {
    const k = `${g.a}\u0000${String(g.c).toLowerCase()}`;
    const acc = mapa.get(k) || { a: g.a, c: g.c, p: 0, u: 0, r: 0, _p: new Map<string, ProdAf>() };
    acc.p += g.p; acc.u += g.u; acc.r += g.r;
    if (todosComProdutos) for (const p of g.pr || []) {
      const kp = (p.s || p.n || "sem-sku").toLowerCase(); const a = acc._p.get(kp);
      if (!a) acc._p.set(kp, { ...p, o: [...(p.o || [])], x: p.x ? { ...p.x } : undefined });
      else {
        a.p += p.p; a.u += p.u; a.r += p.r; if (!a.n && p.n) a.n = p.n; a.o = [...(a.o || []), ...(p.o || [])];
        a.x = a.x && p.x ? { rp: a.x.rp + p.x.rp, cmv: a.x.cmv + p.x.cmv, ex: a.x.ex + p.x.ex, dv: a.x.dv + p.x.dv, sc: a.x.sc || p.x.sc } : undefined;
      }
    }
    mapa.set(k, acc);
  }
  const grupos: GrupoAfil[] = Array.from(mapa.values()).map(({ _p, ...g }) => ({
    ...g, u: r2(g.u), r: r2(g.r),
    ...(todosComProdutos ? { pr: Array.from(_p.values()).map((p) => ({ ...p, u: r2(p.u), r: r2(p.r) })).sort((a, b) => b.r - a.r) } : {}),
  }));
  return {
    atualizadoEm: lista.map((d) => d.atualizadoEm).sort().pop() || "", colConteudo: lista[0].colConteudo, colAfiliado: lista[0].colAfiliado,
    pedidos: lista.reduce((t, d) => t + d.pedidos, 0), unidades: r2(lista.reduce((t, d) => t + d.unidades, 0)), receita: r2(lista.reduce((t, d) => t + d.receita, 0)), grupos,
  };
}

export interface ResultadoPeriodo {
  dados: VendasAfiliadosMes | null;
  /** o resultado do dashboard (custo, repasse...) está em todos os produtos */
  comLiquido: boolean;
  mesesLidos: string[];
  /** meses do intervalo sem planilha lida (nada a mostrar) */
  mesesSemDados: string[];
  /** meses lidos antes de o painel guardar os pedidos: só entram se o mês estiver inteiro no intervalo */
  mesesSemPedidos: string[];
  /** pedidos de meses cortados ao meio que não têm data de faturamento (ficaram de fora) */
  semData: number;
  mesesParciais: string[];
}

export async function datasDosPedidos(supabase: any, pedidos: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const linhas = await lerPorLista(supabase, "faturados", "id_pedido, data_faturamento", "id_pedido", pedidos);
  for (const l of linhas) { const d = String(l.data_faturamento ?? "").slice(0, 10); if (d) { m.set(String(l.id_pedido), d); m.set(normPedido(l.id_pedido), d); } }
  return m;
}

/** Lê os meses do intervalo, recorta os que ficam só em parte e junta tudo. `mesesMax` evita intervalos enormes. */
export async function carregarPeriodoAfiliados(supabase: any, canal: string, desde: string, ate: string): Promise<ResultadoPeriodo> {
  const meses = mesesDoPeriodo(desde, ate);
  const res: ResultadoPeriodo = { dados: null, comLiquido: false, mesesLidos: [], mesesSemDados: [], mesesSemPedidos: [], semData: 0, mesesParciais: [] };
  const partes: VendasAfiliadosMes[] = []; let liquidoEmTodos = true;
  for (const m of meses) {
    const d = await carregarVendasAfiliados(supabase, canal, m.barra);
    if (!d) { res.mesesSemDados.push(m.barra); continue; }
    const temPedidos = d.grupos.length === 0 || d.grupos.some((g) => (g.pr || []).some((p) => (p.o || []).length > 0));
    const tabela = temPedidos ? await tabelaPedidosDoMes(supabase, canal, m.barra) : null;
    let parte: VendasAfiliadosMes | null = d;
    if (!m.completo) {
      if (!temPedidos) { res.mesesSemPedidos.push(m.barra); continue; }
      const pedidos = Array.from(new Set(d.grupos.flatMap((g) => (g.pr || []).flatMap((p) => p.o || []))));
      const datas = await datasDosPedidos(supabase, pedidos);
      const rec = recortarMesPorDatas(d, tabela, (o) => datas.get(o) ?? datas.get(normPedido(o)), m.inicio, m.fim);
      res.semData += rec.semData; res.mesesParciais.push(m.barra); parte = rec.dados;
      if (parte.grupos.length && !parte.grupos.every((g) => (g.pr || []).every((p) => !!p.x))) liquidoEmTodos = false;
    } else if (tabela) {
      const comLiq = aplicarLiquido(d, tabela);
      if (comLiq) parte = comLiq; else liquidoEmTodos = false;
    } else if (d.grupos.length) liquidoEmTodos = false;
    res.mesesLidos.push(m.barra); partes.push(parte);
  }
  if (!partes.length) return res;
  res.dados = juntarMeses(partes);
  res.comLiquido = liquidoEmTodos && res.dados.grupos.length > 0;
  return res;
}
