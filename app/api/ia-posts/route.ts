import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { textoDoTreino } from "../../../lib/mktTreinoServidor";
import { lerAnalise, lerLegenda, pedidoAnaliseInspiracao, pedidoLegenda } from "../../../lib/iaPosts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_B64_INSPIRACAO = 3_000_000;
const MAX_B64_PRODUTO = 1_400_000;
const MIMES = /^image\/(jpeg|png|webp|gif)$/;

const lerImagem = (o: any, limite: number): { base64: string; mimeType: string } | null => {
  const base64 = String(o?.base64 || ""), mimeType = String(o?.mime || "image/jpeg");
  if (!base64 || base64.length > limite || !MIMES.test(mimeType)) return null;
  return { base64, mimeType };
};

/**
 * IA Posts (Redes Sociais), só texto: o Claude lê a imagem de inspiração e escreve a direção de arte ("analisar")
 * ou escreve a legenda do post ("legenda"). A imagem em si é gerada pelo Canva, no navegador, como no gerador de imagens.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }
  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel." }, { status: 503 });

  if (corpo?.acao === "analisar") {
    const imagem = lerImagem(corpo?.imagem, MAX_B64_INSPIRACAO);
    if (!imagem) return NextResponse.json({ erro: "imagem de inspiração ausente, grande demais ou em formato não aceito" }, { status: 400 });
    const res = await gerarTexto(provedores, pedidoAnaliseInspiracao(), { json: true, maxTokens: 3500, prazoFinal: Date.now() + 55_000, imagem, aceitar: (t) => lerAnalise(t) !== null });
    const analise = res.texto ? lerAnalise(res.texto) : null;
    if (!analise) return NextResponse.json({ erro: "Não consegui analisar a inspiração: " + (resumirFalhas(res.falhas) || "sem resposta da IA") }, { status: 502 });
    return NextResponse.json(analise, { headers: { "Cache-Control": "no-store" } });
  }

  if (corpo?.acao === "legenda") {
    const ideia = String(corpo?.ideia || "").slice(0, 1500);
    const frase = String(corpo?.frase || "").slice(0, 300);
    const resumoEstilo = String(corpo?.resumoEstilo || "").slice(0, 400);
    const imagens = (Array.isArray(corpo?.imagens) ? corpo.imagens : []).slice(0, 2).map((i: any) => lerImagem(i, MAX_B64_PRODUTO)).filter(Boolean) as { base64: string; mimeType: string }[];
    if (!ideia.trim() && !frase.trim() && imagens.length === 0) return NextResponse.json({ erro: "descreva a ideia ou envie uma foto para a IA escrever a legenda" }, { status: 400 });
    const res = await gerarTexto(provedores, pedidoLegenda({ ideia, frase, resumoEstilo, treino: await textoDoTreino({ so: "texto", exemplos: 5, evitar: 4, limite: 4500 }) }), { json: true, maxTokens: 2000, prazoFinal: Date.now() + 40_000, imagens, aceitar: (t) => lerLegenda(t) !== null });
    const legenda = res.texto ? lerLegenda(res.texto) : null;
    if (!legenda) return NextResponse.json({ erro: "Não consegui escrever a legenda: " + (resumirFalhas(res.falhas) || "sem resposta da IA") }, { status: 502 });
    return NextResponse.json({ legenda }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ erro: "ação desconhecida" }, { status: 400 });
}
