import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { lerTextosApresentacao, MAX_DESCRITIVO, pedidoApresentacao, temTextoUtil, type FatosMes } from "../../../lib/iaApresentacao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Apresentação Time: recebe o descritivo do mês e os fatos (números já calculados no navegador, a partir do banco) e devolve os textos
 * por canal (estratégias, maior efeito, motivo do produto campeão, oportunidades). A IA só escreve texto; os números dos slides
 * continuam vindo do banco.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }
  const descritivo = String(corpo?.descritivo || "").trim().slice(0, MAX_DESCRITIVO);
  const fatos = corpo?.fatos as FatosMes | undefined;
  if (!descritivo) return NextResponse.json({ erro: "escreva o descritivo do mês" }, { status: 400 });
  if (!fatos || !Array.isArray(fatos.canais) || fatos.canais.length === 0 || fatos.canais.length > 30) return NextResponse.json({ erro: "fatos do mês ausentes" }, { status: 400 });
  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel." }, { status: 503 });

  const chaves = fatos.canais.map((c) => String(c?.chave || "")).filter(Boolean);
  const res = await gerarTexto(provedores, pedidoApresentacao(descritivo, fatos), {
    json: true, maxTokens: 6000, prazoFinal: Date.now() + 55_000,
    aceitar: (t) => lerTextosApresentacao(t, chaves) !== null,
  });
  const textos = res.texto ? lerTextosApresentacao(res.texto, chaves) : null;
  if (!textos) return NextResponse.json({ erro: "Não consegui montar os textos com a IA: " + (resumirFalhas(res.falhas) || "sem resposta da IA") }, { status: 502 });
  return NextResponse.json({ textos, util: temTextoUtil(textos) }, { headers: { "Cache-Control": "no-store" } });
}
