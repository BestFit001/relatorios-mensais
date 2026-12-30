import { NextResponse } from "next/server";
import { ErroValidacao } from "../../../lib/concorrentes/tipos";
import { fetchSeguro } from "../../../lib/fotos/seguranca";
import { fotoDoML, lerAnuncioML, medidasDoAnuncio } from "../../../lib/anuncioML";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET ?foto=<endereço da foto no mlstatic.com>: devolve os bytes (o navegador não pode baixar direto por causa do CORS). */
export async function GET(req: Request) {
  const alvo = fotoDoML(new URL(req.url).searchParams.get("foto"));
  if (!alvo) return NextResponse.json({ erro: "Foto inválida: só aceito imagens do Mercado Livre (mlstatic.com)." }, { status: 400 });
  try {
    const r = await fetchSeguro(alvo, { maxBytes: 6_000_000, timeoutMs: 12000, headers: { accept: "image/jpeg,image/png,image/webp,*/*;q=0.5", "accept-encoding": "identity" } });
    if (r.status < 200 || r.status >= 300) return NextResponse.json({ erro: `O Mercado Livre respondeu HTTP ${r.status} ao baixar a foto.` }, { status: 502 });
    if (r.truncado) return NextResponse.json({ erro: "Foto grande demais." }, { status: 413 });
    const c = r.corpo;
    const tipo = c.slice(0, 3).toString("hex") === "ffd8ff" ? "image/jpeg" : c.slice(0, 4).toString("hex") === "89504e47" ? "image/png" : c.slice(0, 4).toString() === "RIFF" && c.slice(8, 12).toString() === "WEBP" ? "image/webp" : "";
    if (!tipo) return NextResponse.json({ erro: "O arquivo baixado não é uma foto JPG, PNG ou WebP." }, { status: 415 });
    return new NextResponse(new Uint8Array(c), { headers: { "Content-Type": tipo, "Cache-Control": "private, max-age=600" } });
  } catch (e: any) {
    return NextResponse.json({ erro: "Não consegui baixar a foto: " + (e?.message || e) }, { status: 502 });
  }
}

export async function POST(req: Request) {
  let corpo: any;
  try { corpo = await req.json(); } catch { return NextResponse.json({ erro: "Pedido inválido." }, { status: 400 }); }

  if (corpo?.acao === "ler") {
    try {
      const anuncio = await lerAnuncioML(corpo.url);
      return NextResponse.json({ anuncio, medidas: medidasDoAnuncio(anuncio.atributos) });
    } catch (e: any) {
      const invalido = e instanceof ErroValidacao;
      return NextResponse.json({ erro: e?.message || "Não consegui ler o anúncio.", bloqueio: !invalido }, { status: invalido ? 400 : 502 });
    }
  }

  return NextResponse.json({ erro: "Ação desconhecida." }, { status: 400 });
}
