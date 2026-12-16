// Afiliados > Envio de amostras: mede o retorno de cada amostra enviada. Para cada afiliado, olha as vendas DELE a partir do dia do envio
// (data de faturamento do pedido, a mesma do dashboard) e separa o que veio do produto enviado do que veio de outros produtos.
// Ex.: FeFe13 pediu um tapete e, depois do envio, vendeu R$ 1.000: R$ 300 do tapete + R$ 700 de outros produtos.
import { normHandle, type VendasAfiliadosMes } from "./afiliados";
import { carregarVendasAfiliados } from "./afiliadosDb";
import { normPedido, normSku, tabelaPedidosDoMes, type LinhaPedidoSku } from "./afiliadosLiquido";
import { datasDosPedidos, mesesDoPeriodo } from "./afiliadosPeriodo";

const r2 = (n: number) => Number(n.toFixed(2));

export interface Amostra {
  id: number | string; canal: string; afiliado: string; sku: string; quantidade: number;
  data_envio: string;            // AAAA-MM-DD (dia da solicitação/envio)
  observacao?: string | null; criado_por?: string | null; created_at?: string | null;
}

/** Uma venda do afiliado: pedido + SKU, com o dia do pedido e (quando dá) o resultado do dashboard. */
export interface LinhaVendaAfil {
  afiliado: string;              // normHandle
  pedido: string; sku: string; nome: string;
  data: string | null;           // AAAA-MM-DD (data de faturamento); null = pedido sem data
  receita: number; unidades: number;
  resultado: number | null;      // repasse − custo − frete − devoluções (antes da comissão do afiliado); null se o mês não pôde ser calculado
}

/** O SKU vendido é o produto enviado? Vale o mesmo SKU, ou uma variação dele (ex.: enviou "30001" e vendeu "30001-02"). */
export function mesmoProduto(skuVendido: string, skuEnviado: string): boolean {
  const v = String(skuVendido ?? "").trim().toLowerCase(), e = String(skuEnviado ?? "").trim().toLowerCase();
  if (!v || !e) return false;
  if (v === e || normSku(v) === normSku(e)) return true;
  return v.startsWith(e) && /^[-_./\s]/.test(v.slice(e.length));
}

export interface CustoSku { custo: number; produto: string }
/** Custo (e nome) do SKU na base de custos. Sem o SKU exato, usa o de uma variação dele (aproximado). */
export function custoDoSku(sku: string, base: Map<string, CustoSku>): { custo: number | null; produto: string; aproximado: boolean } {
  const k = normSku(sku);
  const exato = base.get(k);
  if (exato && exato.custo > 0) return { custo: exato.custo, produto: exato.produto, aproximado: false };
  if (!k) return { custo: null, produto: "", aproximado: false };
  let achado: CustoSku | null = null, achadoK = "";
  base.forEach((c, kk) => { if (c.custo > 0 && kk.startsWith(k) && (!achado || kk < achadoK)) { achado = c; achadoK = kk; } });
  if (achado) return { custo: (achado as CustoSku).custo, produto: (achado as CustoSku).produto, aproximado: true };
  return { custo: null, produto: exato?.produto || "", aproximado: false };
}

/**
 * Linhas de venda dos afiliados a partir dos meses lidos. `tabelas[i]` dá o valor e o resultado de cada pedido+SKU do mês i (ou null);
 * sem ela o valor do produto é repartido igualmente entre os pedidos dele. `datas` = data de faturamento por pedido.
 */
export function linhasDeVendas(meses: VendasAfiliadosMes[], tabelas: (Map<string, LinhaPedidoSku> | null)[], datas: Map<string, string>): LinhaVendaAfil[] {
  const out: LinhaVendaAfil[] = [];
  meses.forEach((mes, i) => {
    const tabela = tabelas[i] || null;
    for (const g of mes.grupos) {
      const afiliado = normHandle(g.a);
      if (!afiliado) continue;
      for (const p of g.pr || []) {
        const pedidos = Array.from(new Set((p.o || []).map(String)));
        for (const o of pedidos) {
          const l = tabela?.get(`${normPedido(o)}|${normSku(p.s || "sem-sku")}`);
          out.push({
            afiliado, pedido: o, sku: p.s || "", nome: p.n || "",
            data: datas.get(o) ?? datas.get(normPedido(o)) ?? null,
            receita: l ? l.r : p.r / (pedidos.length || 1), unidades: l ? l.u : p.u / (pedidos.length || 1),
            resultado: l ? l.rp - l.cmv - l.ex - l.dv : null,
          });
        }
      }
    }
  });
  return out;
}

export interface RetornoVendas {
  receita: number; receitaSku: number; receitaOutros: number; unidadesSku: number;
  pedidos: number; semData: number;
  resultado: number | null;       // lucro dos pedidos (antes da comissão); null se algum pedido não pôde ser calculado
  pctOutros: number;              // parte da receita que NÃO é do produto enviado
}
export interface RetornoAmostra extends RetornoVendas {
  custoUnitario: number | null; custo: number | null; custoAproximado: boolean; produto: string;
  roi: number | null;             // receita ÷ custo da amostra
  lucro: number | null;           // resultado dos pedidos − custo da amostra
}

function somar(linhas: LinhaVendaAfil[], ehDoEnviado: (l: LinhaVendaAfil) => boolean, semData: number): RetornoVendas {
  let receita = 0, sku = 0, un = 0, resultado = 0, completo = true; const peds = new Set<string>();
  for (const l of linhas) {
    receita += l.receita; peds.add(l.pedido);
    if (ehDoEnviado(l)) { sku += l.receita; un += l.unidades; }
    if (l.resultado === null) completo = false; else resultado += l.resultado;
  }
  const outros = receita - sku;
  return { receita: r2(receita), receitaSku: r2(sku), receitaOutros: r2(outros), unidadesSku: r2(un), pedidos: peds.size, semData, resultado: linhas.length === 0 ? 0 : completo ? r2(resultado) : null, pctOutros: receita > 0 ? outros / receita : 0 };
}

/** Vendas do afiliado depois do envio, separadas entre o produto enviado e os outros. */
export function retornoDaAmostra(a: Amostra, linhas: LinhaVendaAfil[], custos: Map<string, CustoSku>): RetornoAmostra {
  const dele = linhas.filter((l) => l.afiliado === normHandle(a.afiliado));
  const semData = new Set(dele.filter((l) => !l.data).map((l) => l.pedido)).size;
  const apos = dele.filter((l) => l.data && l.data >= a.data_envio);
  const v = somar(apos, (l) => mesmoProduto(l.sku, a.sku), semData);
  const c = custoDoSku(a.sku, custos);
  const custo = c.custo === null ? null : r2(c.custo * (Number(a.quantidade) || 1));
  return { ...v, custoUnitario: c.custo, custo, custoAproximado: c.aproximado, produto: c.produto,
    roi: custo && custo > 0 ? v.receita / custo : null, lucro: custo !== null && v.resultado !== null ? r2(v.resultado - custo) : null };
}

export interface RetornoAfiliado extends RetornoVendas {
  canal: string; afiliado: string; envios: number; unidadesEnviadas: number; primeiroEnvio: string; skus: string[];
  custo: number; semCusto: number; roi: number | null; lucro: number | null;
}
/** Uma linha por canal + afiliado, sem contar a mesma venda duas vezes quando ele recebeu mais de uma amostra (vale desde o 1º envio). */
export function resumoPorAfiliado(amostras: Amostra[], linhasPorCanal: Map<string, LinhaVendaAfil[]>, custos: Map<string, CustoSku>): RetornoAfiliado[] {
  const grupos = new Map<string, Amostra[]>();
  for (const a of amostras) { const k = `${a.canal}\u0000${normHandle(a.afiliado)}`; grupos.set(k, [...(grupos.get(k) || []), a]); }
  const out: RetornoAfiliado[] = [];
  grupos.forEach((lista, k) => {
    const canal = lista[0].canal, h = normHandle(lista[0].afiliado);
    const primeiro = lista.map((a) => a.data_envio).sort()[0];
    const dele = (linhasPorCanal.get(canal) || []).filter((l) => l.afiliado === h);
    const semData = new Set(dele.filter((l) => !l.data).map((l) => l.pedido)).size;
    const apos = dele.filter((l) => l.data && l.data >= primeiro);
    // é "do produto enviado" se bate com algum SKU enviado e o pedido é do dia do envio dele em diante
    const v = somar(apos, (l) => lista.some((a) => l.data! >= a.data_envio && mesmoProduto(l.sku, a.sku)), semData);
    let custo = 0, semCusto = 0;
    for (const a of lista) { const c = custoDoSku(a.sku, custos); if (c.custo === null) semCusto++; else custo += c.custo * (Number(a.quantidade) || 1); }
    custo = r2(custo);
    out.push({ ...v, canal, afiliado: lista[0].afiliado.trim(), envios: lista.length, unidadesEnviadas: lista.reduce((t, a) => t + (Number(a.quantidade) || 1), 0),
      primeiroEnvio: primeiro, skus: Array.from(new Set(lista.map((a) => a.sku.trim()))), custo, semCusto,
      roi: custo > 0 ? v.receita / custo : null, lucro: v.resultado !== null ? r2(v.resultado - custo) : null });
    void k;
  });
  return out.sort((a, b) => b.receita - a.receita);
}

export interface TotaisAmostras {
  envios: number; unidades: number; afiliados: number; custo: number; semCusto: number;
  receita: number; receitaSku: number; receitaOutros: number; roi: number | null; lucro: number | null;
}
export function totaisDeAmostras(amostras: Amostra[], porAfiliado: RetornoAfiliado[]): TotaisAmostras {
  const custo = r2(porAfiliado.reduce((t, x) => t + x.custo, 0));
  const receita = r2(porAfiliado.reduce((t, x) => t + x.receita, 0));
  const lucros = porAfiliado.map((x) => x.lucro);
  return {
    envios: amostras.length, unidades: amostras.reduce((t, a) => t + (Number(a.quantidade) || 1), 0), afiliados: porAfiliado.length, custo,
    semCusto: porAfiliado.reduce((t, x) => t + x.semCusto, 0),
    receita, receitaSku: r2(porAfiliado.reduce((t, x) => t + x.receitaSku, 0)), receitaOutros: r2(porAfiliado.reduce((t, x) => t + x.receitaOutros, 0)),
    roi: custo > 0 ? receita / custo : null, lucro: lucros.length && lucros.every((l) => l !== null) ? r2((lucros as number[]).reduce((t, l) => t + l, 0)) : null,
  };
}

export interface VendasDoCanal { linhas: LinhaVendaAfil[]; mesesSemDados: string[]; mesesLidos: string[] }
/** Lê as vendas dos afiliados do canal desde `desde` (AAAA-MM-DD) até hoje: um mês por vez, com a data de faturamento de cada pedido. */
export async function carregarVendasDoCanal(supabase: any, canal: string, desde: string, ate: string): Promise<VendasDoCanal> {
  const res: VendasDoCanal = { linhas: [], mesesSemDados: [], mesesLidos: [] };
  const meses: VendasAfiliadosMes[] = []; const tabelas: (Map<string, LinhaPedidoSku> | null)[] = []; const pedidos = new Set<string>();
  for (const m of mesesDoPeriodo(desde, ate)) {
    const d = await carregarVendasAfiliados(supabase, canal, m.barra);
    if (!d) { res.mesesSemDados.push(m.barra); continue; }
    const tem = d.grupos.some((g) => (g.pr || []).some((p) => (p.o || []).length > 0));
    tabelas.push(tem ? await tabelaPedidosDoMes(supabase, canal, m.barra) : null);
    meses.push(d); res.mesesLidos.push(m.barra);
    d.grupos.forEach((g) => (g.pr || []).forEach((p) => (p.o || []).forEach((o) => pedidos.add(String(o)))));
  }
  const datas = pedidos.size ? await datasDosPedidos(supabase, Array.from(pedidos)) : new Map<string, string>();
  res.linhas = linhasDeVendas(meses, tabelas, datas);
  return res;
}
