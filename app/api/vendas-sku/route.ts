// "Procurar e corrigir" das Vendas Pendentes de SKU: para cada pedido, acha a NF-e dele (notas que o app já guardou: best_notas / gca_notas, pelo ID do pedido do canal)
// e lê os itens da nota no Tiny (API v3, GET /notas/{id}): o código do item é o SKU. Pedido sem nota guardada tenta o pedido de venda do Tiny (GET /pedidos).
// SÓ LEITURA: a rota não altera nada no Tiny nem no banco; quem grava o SKU é a tela. Lê poucas notas por chamada (limite de 30 chamadas/min do Tiny).
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { supabaseServidor } from "../../../lib/concorrentes/servidor";
import { chamarV3, repositorioDa } from "../../../lib/tinyV3";
import { CONTAS, type ContaTiny } from "../../../lib/contasTiny";
import { idPedidoFaturado, SITUACOES_FATURADAS } from "../../../lib/notasNosFaturados";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const MAX_PEDIDOS = 40;
const ORCAMENTO_MS = 26000;   // folga grande: cada pedido sem nota guardada custa 2 chamadas ao Tiny e a função da Vercel é cortada (504) perto do limite

async function pode(email: any): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  return !!u && (acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && u.paginas_permitidas.includes("/upload")));
}

export interface ItemEncontrado { codigo: string; descricao: string; quantidade: number }
export interface ResultadoPedido { pedido: string; conta?: ContaTiny; via?: "nota" | "pedido"; numero?: string; itens?: ItemEncontrado[]; motivo?: string }

const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const qtd = (v: any) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

/** Itens da nota (GET /notas/{id}): o código do item é o SKU do produto no Tiny. */
export const itensDaNotaV3 = (n: any): ItemEncontrado[] =>
  (Array.isArray(n?.itens) ? n.itens : []).filter((i: any) => i && typeof i === "object").map((i: any) => ({ codigo: txt(i.codigo ?? i.sku), descricao: txt(i.descricao), quantidade: qtd(i.quantidade) })).filter((i: ItemEncontrado) => i.codigo);
/** Itens do pedido de venda (GET /pedidos/{id}): o SKU fica em itens[].produto. */
export const itensDoPedidoV3 = (p: any): ItemEncontrado[] =>
  (Array.isArray(p?.itens) ? p.itens : []).filter((i: any) => i && typeof i === "object").map((i: any) => ({ codigo: txt(i.produto?.sku ?? i.produto?.codigo ?? i.sku ?? i.codigo), descricao: txt(i.produto?.descricao ?? i.descricao), quantidade: qtd(i.quantidade) })).filter((i: ItemEncontrado) => i.codigo);

function falhaV3(r: any): { erro: string; reconectar?: boolean; limite?: number } {
  if (r.motivo === "limite") return { erro: "O Tiny pediu uma pausa (limite de chamadas).", limite: r.esperarS ?? 60 };
  if (r.motivo === "nao_conectado" || r.motivo === "venceu") return { erro: "A conexão com o Tiny venceu. Reconecte em Mapa Best / Mapa GCA.", reconectar: true };
  return { erro: `${r.mensagem || "o Tiny recusou a leitura"}${r.status ? ` (${r.status})` : ""}` };
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  if (!(await pode(emailDaSessao(req)))) return json({ erro: "Sem acesso." }, 403);
  const lista: { pedido: string; canal?: string }[] = (Array.isArray(c?.pedidos) ? c.pedidos : []).map((x: any) => ({ pedido: txt(typeof x === "string" ? x : x?.pedido), canal: txt(x?.canal) })).filter((x: any) => x.pedido).slice(0, MAX_PEDIDOS);
  if (!lista.length) return json({ erro: "Nenhum pedido informado." }, 400);

  const sb = supabaseServidor();
  // notas guardadas pelo ID do pedido do canal (nas duas contas); vale a nota de saída autorizada, a mais antiga
  const chaves = new Map<string, string[]>();   // pedido normalizado -> formas escritas
  lista.forEach((x) => { const k = idPedidoFaturado(x.pedido); chaves.set(k, Array.from(new Set([...(chaves.get(k) || []), x.pedido, k]))); });
  const todasFormas = Array.from(new Set(Array.from(chaves.values()).flat()));
  const notas = new Map<string, { id: string; numero: string; conta: ContaTiny; data: string }>();
  for (const conta of ["best", "gca"] as ContaTiny[]) {
    for (let i = 0; i < todasFormas.length; i += 100) {
      const { data, error } = await sb.from(CONTAS[conta].tabelas.notas).select("id,numero,tipo,situacao,data_emissao,pedido_ecommerce").in("pedido_ecommerce", todasFormas.slice(i, i + 100));
      if (error) return json({ erro: "Não consegui ler as notas guardadas: " + error.message }, 500);
      for (const n of data || []) {
        if (String(n.tipo ?? "").toUpperCase() !== "S" || !SITUACOES_FATURADAS.includes(Number(n.situacao))) continue;
        const k = idPedidoFaturado(n.pedido_ecommerce); const ant = notas.get(k);
        if (!ant || String(n.data_emissao) < ant.data) notas.set(k, { id: String(n.id), numero: String(n.numero ?? ""), conta, data: String(n.data_emissao ?? "") });
      }
    }
  }

  const inicio = Date.now();
  const resultados: ResultadoPedido[] = []; const naoLidos: string[] = [];
  let parou: { erro: string; reconectar?: boolean; limite?: number } | null = null;
  for (const x of lista) {
    const k = idPedidoFaturado(x.pedido);
    if (parou || Date.now() - inicio > ORCAMENTO_MS) { naoLidos.push(x.pedido); continue; }
    const nota = notas.get(k);
    if (nota) {
      const r = await chamarV3(`/notas/${nota.id}`, {}, repositorioDa(nota.conta));
      await pausa(2100);
      if (!r.ok) { const f = falhaV3(r); if (f.limite || f.reconectar) { parou = f; naoLidos.push(x.pedido); continue; } resultados.push({ pedido: x.pedido, conta: nota.conta, via: "nota", numero: nota.numero, motivo: f.erro }); continue; }
      const itens = itensDaNotaV3(r.json);
      resultados.push({ pedido: x.pedido, conta: nota.conta, via: "nota", numero: nota.numero, itens, motivo: itens.length ? undefined : "a nota veio sem itens" });
      continue;
    }
    // sem nota guardada (mês que o app não leu): procura o pedido de venda pelo número do pedido do canal, na conta do canal
    const conta: ContaTiny = /gca/i.test(x.canal || "") ? "gca" : "best";
    const lis = await chamarV3("/pedidos", { numeroPedidoEcommerce: x.pedido, limit: 5 }, repositorioDa(conta));
    await pausa(2100);
    if (!lis.ok) { const f = falhaV3(lis); if (f.limite || f.reconectar) { parou = f; naoLidos.push(x.pedido); continue; } resultados.push({ pedido: x.pedido, motivo: `sem nota guardada e a busca do pedido no Tiny falhou: ${f.erro}` }); continue; }
    const ped = (Array.isArray(lis.json?.itens) ? lis.json.itens : []).find((p: any) => idPedidoFaturado(p?.numeroPedidoEcommerce ?? p?.ecommerce?.numeroPedidoEcommerce) === k) || (lis.json?.itens || [])[0];
    if (!ped?.id) { resultados.push({ pedido: x.pedido, motivo: "pedido não encontrado no Tiny" }); continue; }
    const det = await chamarV3(`/pedidos/${ped.id}`, {}, repositorioDa(conta));
    await pausa(2100);
    if (!det.ok) { const f = falhaV3(det); if (f.limite || f.reconectar) { parou = f; naoLidos.push(x.pedido); continue; } resultados.push({ pedido: x.pedido, conta, via: "pedido", motivo: f.erro }); continue; }
    const itens = itensDoPedidoV3(det.json);
    resultados.push({ pedido: x.pedido, conta, via: "pedido", itens, motivo: itens.length ? undefined : "o pedido veio sem itens" });
  }
  return json({ ok: true, resultados, naoLidos, parou });
}
