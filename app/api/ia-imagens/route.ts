import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { MAX_PEDIDO, lerPlano, pedidoPlanejamento } from "../../../lib/iaImagens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_B64 = 1_000_000;
const MIMES = /^image\/(jpeg|png|webp|gif)$/;

/**
 * Site > Gerar imagens, só texto: o Claude lê o pedido da pessoa (e as fotos de referência) e devolve o plano — quantas imagens e o prompt de cada uma.
 * As imagens em si são geradas pelo Canva, no navegador, como no gerador de imagens e no IA Posts.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }
  const pedido = String(corpo?.pedido || "").trim().slice(0, MAX_PEDIDO);
  if (!pedido) return NextResponse.json({ erro: "escreva o pedido das imagens" }, { status: 400 });
  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel.", semIA: true }, { status: 503 });
  const lista: any[] = Array.isArray(corpo?.imagens) ? corpo.imagens : [];
  const todas = lista.map((i) => ({ base64: String(i?.base64 || ""), mimeType: String(i?.mime || "image/jpeg") })).filter((i) => i.base64 && i.base64.length <= MAX_B64 && MIMES.test(i.mimeType));
  const imagens = todas.slice(0, 3);   // o Claude só precisa ver algumas para entender as peças; o Canva recebe todas
  const qtd = Math.min(Math.max(Number(corpo?.qtdReferencias) || todas.length, 0), 10);
  const res = await gerarTexto(provedores, pedidoPlanejamento(pedido, qtd), { json: true, maxTokens: 3500, prazoFinal: Date.now() + 50_000, imagens: imagens.length ? imagens : undefined, aceitar: (t) => lerPlano(t) !== null });
  const plano = res.texto ? lerPlano(res.texto) : null;
  if (!plano) return NextResponse.json({ erro: "Não consegui entender o pedido: " + (resumirFalhas(res.falhas) || "sem resposta da IA") }, { status: 502 });
  return NextResponse.json(plano, { headers: { "Cache-Control": "no-store" } });
}
