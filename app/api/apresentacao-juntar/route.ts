import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import {
  MAX_FONTES, MAX_IMAGENS_IA, MAX_INSTRUCAO, MAX_INSTRUCAO_GERAL, MAX_SLIDES_TOTAL, lerPlano, pedidoJuntar,
  type FonteParaIA, type InfoRef, type SlideParaIA,
} from "../../../lib/juntarApresentacoes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BASE64_IMAGEM = 150_000;   // ~110 KB por miniatura: o pedido todo fica bem abaixo do limite de corpo da Vercel

/**
 * Apresentação Time > "Juntar apresentações com IA": recebe o conteúdo (texto) dos slides de 2 ou mais apresentações, a instrução da pessoa para cada uma
 * e a instrução geral, e devolve o PLANO da apresentação final (o que fica, o que sai e por quê, ordem, textos reescritos, slides novos, observações).
 * A IA decide e escreve; quem monta os slides (e guarda as imagens) é o navegador, e só depois que a pessoa aprova o plano.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }

  const fontesBrutas: any[] = Array.isArray(corpo?.fontes) ? corpo.fontes : [];
  if (fontesBrutas.length < 1 || fontesBrutas.length > MAX_FONTES) return NextResponse.json({ erro: `envie de 1 a ${MAX_FONTES} apresentações` }, { status: 400 });
  const fontes: FonteParaIA[] = [];
  const refs = new Map<string, InfoRef>();
  let total = 0;
  for (const f of fontesBrutas) {
    const slides: SlideParaIA[] = (Array.isArray(f?.slides) ? f.slides : []).map((s: any) => ({
      ref: String(s?.ref || "").toUpperCase(), n: Number(s?.n) || 0, tipo: s?.tipo === "capa" || s?.tipo === "secao" || s?.tipo === "imagem_pdf" ? s.tipo : "conteudo",
      titulo: String(s?.titulo || "").slice(0, 200), subtitulo: String(s?.subtitulo || "").slice(0, 200),
      textos: (Array.isArray(s?.textos) ? s.textos : []).slice(0, 30).map((t: any) => ({ b: Number(t?.b), texto: String(t?.texto || "").slice(0, 800) })).filter((t: any) => Number.isInteger(t.b)),
      imagens: Number(s?.imagens) || 0,
      ...(s?.tipo === "imagem_pdf" ? { textoPdf: String(s?.textoPdf || "").slice(0, 800), semTexto: s?.semTexto === true } : {}),
    })).filter((s: SlideParaIA) => /^[A-Z]\d{1,3}$/.test(s.ref));
    if (!slides.length) continue;
    total += slides.length;
    fontes.push({ letra: String(f?.letra || "").toUpperCase().slice(0, 2), nome: String(f?.nome || "").slice(0, 120), formato: f?.formato === "pdf" ? "pdf" : "pptx", instrucao: String(f?.instrucao || "").slice(0, MAX_INSTRUCAO), slides });
    for (const s of slides) refs.set(s.ref, { editavel: s.tipo !== "imagem_pdf", blocosTexto: s.textos.map((t) => t.b) });
  }
  if (!fontes.length) return NextResponse.json({ erro: "as apresentações não têm slides" }, { status: 400 });
  if (total > MAX_SLIDES_TOTAL) return NextResponse.json({ erro: `são ${total} slides no total; o máximo por vez é ${MAX_SLIDES_TOTAL}. Envie menos apresentações ou divida em duas etapas.` }, { status: 400 });
  const instrucaoGeral = String(corpo?.instrucaoGeral || "").slice(0, MAX_INSTRUCAO_GERAL);

  const imagens = (Array.isArray(corpo?.imagens) ? corpo.imagens : [])
    .filter((i: any) => refs.has(String(i?.ref || "").toUpperCase()) && typeof i?.base64 === "string" && i.base64.length > 0 && i.base64.length <= MAX_BASE64_IMAGEM)
    .slice(0, MAX_IMAGENS_IA)
    .map((i: any) => ({ ref: String(i.ref).toUpperCase(), base64: i.base64 as string, mimeType: "image/jpeg" }));

  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel." }, { status: 503 });

  const res = await gerarTexto(provedores, pedidoJuntar(instrucaoGeral, fontes, imagens.map((i: any) => i.ref)), {
    json: true, maxTokens: 16000, prazoFinal: Date.now() + 56_000, pesos: [1],
    imagens: imagens.length ? imagens.map((i: any) => ({ base64: i.base64, mimeType: i.mimeType })) : undefined,
    aceitar: (t) => lerPlano(t, refs) !== null,
  });
  const plano = res.texto ? lerPlano(res.texto, refs) : null;
  if (!plano) {
    const motivo = resumirFalhas(res.falhas) || "sem resposta da IA";
    const lenta = /sem resposta em|demorou demais|acabou o tempo/i.test(motivo);
    return NextResponse.json({ erro: "Não consegui montar o plano com a IA: " + motivo + (lenta ? ". A IA demorou demais para tantos slides: tente de novo, ou junte menos apresentações por vez, ou escreva uma instrução mais simples." : "") }, { status: 502 });
  }
  return NextResponse.json({ plano, imagensVistas: imagens.length }, { headers: { "Cache-Control": "no-store" } });
}
