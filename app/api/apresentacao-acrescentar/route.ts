import { NextResponse } from "next/server";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { MAX_INSTRUCAO_ACR, infoDoResumo, lerAcrescimos, pedidoAcrescentar, type BlocoResumo, type SlideResumo } from "../../../lib/acrescentarApresentacao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TIPOS_BLOCO = ["metricas", "texto", "imagens", "tabela", "grafico", "progresso", "cartao", "lista"];
const EXTENSIVEIS = ["texto", "lista", "tabela", "metricas"];

/**
 * Apresentação Time > "Acrescentar com IA": recebe o resumo dos slides da apresentação aberta e o pedido do gestor (informações novas) e devolve
 * a lista de ACRÉSCIMOS (slide novo, bloco novo, mais itens/linhas/texto num bloco existente). A IA só propõe; quem aplica é o navegador,
 * depois que a pessoa marca o que aceita, e o aplicador só sabe somar (nunca apaga nem reescreve).
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  let corpo: any; try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "corpo inválido" }, { status: 400 }); }

  const instrucao = String(corpo?.instrucao || "").trim().slice(0, MAX_INSTRUCAO_ACR);
  if (!instrucao) return NextResponse.json({ erro: "escreva as informações que quer acrescentar" }, { status: 400 });
  const brutos: any[] = Array.isArray(corpo?.slides) ? corpo.slides : [];
  if (brutos.length < 1 || brutos.length > 300) return NextResponse.json({ erro: "a apresentação não tem slides (ou tem slides demais)" }, { status: 400 });

  const resumo: SlideResumo[] = brutos.map((s: any, k: number) => ({
    n: k + 1,
    tipo: s?.tipo === "capa" || s?.tipo === "secao" || s?.tipo === "imagem_pdf" ? s.tipo : "conteudo",
    titulo: String(s?.titulo || "").slice(0, 200), subtitulo: String(s?.subtitulo || "").slice(0, 200),
    blocos: (Array.isArray(s?.blocos) ? s.blocos : []).slice(0, 40).map((b: any, i: number): BlocoResumo => {
      const tipo = TIPOS_BLOCO.includes(b?.tipo) ? b.tipo : "imagens";
      return {
        b: i, tipo, titulo: b?.titulo ? String(b.titulo).slice(0, 100) : undefined, conteudo: String(b?.conteudo || "").slice(0, 600),
        extensivel: EXTENSIVEIS.includes(tipo),
        ...(tipo === "tabela" ? { colunas: Math.min(8, Math.max(1, Number(b?.colunas) || 1)), temTotal: b?.temTotal === true } : {}),
      };
    }),
  }));
  const tamanho = JSON.stringify(resumo).length;
  if (tamanho > 120_000) return NextResponse.json({ erro: "a apresentação é grande demais para a IA ler de uma vez" }, { status: 400 });

  const provedores = provedoresConfigurados();
  if (provedores.length === 0) return NextResponse.json({ erro: "A IA de texto não está configurada: falta a chave ANTHROPIC_API_KEY na Vercel." }, { status: 503 });

  const info = infoDoResumo(resumo);
  const res = await gerarTexto(provedores, pedidoAcrescentar(instrucao, String(corpo?.titulo || ""), resumo), {
    json: true, maxTokens: 5000, prazoFinal: Date.now() + 55_000,
    aceitar: (t) => lerAcrescimos(t, info) !== null,
  });
  const plano = res.texto ? lerAcrescimos(res.texto, info) : null;
  if (!plano) return NextResponse.json({ erro: "Não consegui montar os acréscimos com a IA: " + (resumirFalhas(res.falhas) || "sem resposta da IA") }, { status: 502 });
  return NextResponse.json({ plano }, { headers: { "Cache-Control": "no-store" } });
}
