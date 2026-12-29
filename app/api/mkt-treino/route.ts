// Treinamento da IA do Marketing: padrões da marca e biblioteca de exemplos aprovados. Só Admin e Marketing.
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";
import { blocoTreino, limparPadroes, resumoTreino } from "../../../lib/mktTreino";
import { adicionarItem, editarItem, excluirItem, gravarPadroes, lerItens, lerPadroes, quemTreina } from "../../../lib/mktTreinoServidor";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const urlImagem = (c: string) => (c ? supabase.storage.from("anexos").getPublicUrl(c).data.publicUrl : "");

export async function GET(req: Request) {
  const email = await quemTreina(emailDaSessao(req));
  if (!email) return json({ erro: "O treinamento da IA é só para Marketing e Administradores." }, 403);
  try {
    const [padroes, itens] = await Promise.all([lerPadroes(), lerItens()]);
    return json({
      padroes, resumo: resumoTreino(padroes, itens),
      itens: itens.map((i) => ({ ...i, url: urlImagem(i.caminho) })),
      blocoImagem: blocoTreino(padroes, itens, { so: "imagem", exemplos: 4, evitar: 3, limite: 2500 }),
    });
  } catch (e: any) { return json({ erro: String(e?.message || e) }, 500); }
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return json({ erro: "origem não permitida" }, 403);
  let c: any; try { c = await req.json(); } catch { return json({ erro: "corpo inválido" }, 400); }
  const email = await quemTreina(emailDaSessao(req));
  if (!email) return json({ erro: "O treinamento da IA é só para Marketing e Administradores." }, 403);
  try {
    if (c.acao === "padroes") {
      const p = limparPadroes({ ...c.padroes, atualizadoPor: email, atualizadoEm: new Date().toISOString() });
      const erro = await gravarPadroes(p);
      return erro ? json({ erro: "Não consegui salvar: " + erro }, 500) : json({ ok: true, padroes: p });
    }
    if (c.acao === "adicionar") {
      const r = await adicionarItem(c.item, email);
      return r.ok ? json({ ok: true, item: { ...r.item, url: urlImagem(r.item.caminho) }, estiloLido: r.estiloLido }) : json({ erro: r.erro }, 400);
    }
    if (c.acao === "excluir") { const r = await excluirItem(String(c.id || "")); return r.ok ? json({ ok: true }) : json({ erro: r.erro }, 404); }
    if (c.acao === "editar") { const r = await editarItem(String(c.id || ""), c.campos); return r.ok ? json({ ok: true }) : json({ erro: r.erro }, 400); }
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e: any) { return json({ erro: String(e?.message || e) }, 500); }
}
