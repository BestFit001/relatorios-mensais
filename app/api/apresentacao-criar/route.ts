import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { MAX_SLIDES_CRIAR, SEPARADOR_TAREFA, lerLoteCanais, lerLoteGeral, pedidoLoteCanais, pedidoLoteGeral, sanearFontes } from "../../../lib/criarDasFontes";
import type { FatosMes } from "../../../lib/iaApresentacao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Apresentação Time > "Criar apresentação nova com IA". O navegador manda os textos dos slides das fontes, a instrução da pessoa e os FATOS do banco
 * (números já calculados) e pede um pedaço do trabalho por vez: "canais" (um lote de canais) ou "geral" (devoluções, próximos passos, slides a manter,
 * conferência dos totais). Cada pedido tem resposta curta, então não há limite de tokens que corte nada nem prazo que estoure. A IA só copia textos
 * e aponta divergências; quem monta os slides (com os números do banco) é o navegador.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }

  const fatos = corpo?.fatos as FatosMes | undefined;
  if (!fatos || !Array.isArray(fatos.canais) || fatos.canais.length > 30 || typeof fatos.mes !== "string") return NextResponse.json({ erro: "fatos do mês ausentes" }, { status: 400 });
  const { fontes, refs, total } = sanearFontes(corpo?.fontes);
  if (!fontes.length) return NextResponse.json({ erro: "as apresentações não têm slides" }, { status: 400 });
  if (total > MAX_SLIDES_CRIAR) return NextResponse.json({ erro: `são ${total} slides; o máximo por vez é ${MAX_SLIDES_CRIAR}` }, { status: 400 });
  const instrucaoGeral = String(corpo?.instrucaoGeral || "").slice(0, 4000);
  const tipo = corpo?.tipo === "geral" ? "geral" : "canais";

  const imagens = (Array.isArray(corpo?.imagens) ? corpo.imagens : [])
    .filter((i: any) => refs.has(String(i?.ref || "").toUpperCase()) && typeof i?.base64 === "string" && i.base64.length > 0 && i.base64.length <= 150_000)
    .slice(0, 8).map((i: any) => ({ ref: String(i.ref).toUpperCase(), base64: i.base64 as string, mimeType: "image/jpeg" }));
  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel." }, { status: 503 });

  let prompt: string, aceitar: (t: string) => boolean, ler: (t: string) => any;
  if (tipo === "geral") {
    const titulos: string[] = (Array.isArray(corpo?.titulosGerados) ? corpo.titulosGerados : []).map((t: any) => String(t).slice(0, 120)).slice(0, 80);
    prompt = pedidoLoteGeral(fatos, fontes, instrucaoGeral, titulos, imagens.map((i: any) => i.ref));
    ler = (t) => lerLoteGeral(t, refs, titulos);
  } else {
    const validas = new Set(fatos.canais.map((c) => String(c?.chave || "")));
    const chaves: string[] = (Array.isArray(corpo?.chaves) ? corpo.chaves : []).map(String).filter((k: string) => validas.has(k)).slice(0, 6);
    if (!chaves.length) return NextResponse.json({ erro: "nenhum canal para preencher" }, { status: 400 });
    prompt = pedidoLoteCanais(fatos, fontes, instrucaoGeral, chaves, imagens.map((i: any) => i.ref));
    const nomes: Record<string, string> = {}; for (const c of fatos.canais) nomes[String(c?.chave || "")] = String(c?.canal || "");
    ler = (t) => lerLoteCanais(t, chaves, refs, nomes);
  }
  aceitar = (t) => ler(t) !== null;

  // A parte comum (fontes + fatos) vai num bloco à parte, guardado no cache da IA: as chamadas seguintes do mesmo pedido leem do cache (mais rápido, e não pesa no limite por minuto).
  const corte = prompt.indexOf(SEPARADOR_TAREFA);
  const prefixo = corte > 0 ? prompt.slice(0, corte) : undefined;
  const tarefa = corte > 0 ? prompt.slice(corte + SEPARADOR_TAREFA.length) : prompt;

  // Sem limite prático de tokens (16 mil, bem acima do que um pedido deste tamanho escreve) e uma tentativa com o prazo inteiro; a nova tentativa em caso de falha é do navegador.
  const res = await gerarTexto(provedores, tarefa, {
    prefixo,
    json: true, maxTokens: 16000, prazoFinal: Date.now() + 56_000, pesos: [1], aceitar,
    imagens: imagens.length ? imagens.map((i: any) => ({ base64: i.base64, mimeType: i.mimeType })) : undefined,
  });
  const resultado = res.texto ? ler(res.texto) : null;
  if (!resultado) return NextResponse.json({ erro: resumirFalhas(res.falhas) || "sem resposta da IA" }, { status: 502 });
  return NextResponse.json({ resultado }, { headers: { "Cache-Control": "no-store" } });
}
