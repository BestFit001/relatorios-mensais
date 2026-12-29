// Gestão de usuários: SÓ o master (Felipe) lista, cadastra, edita, desativa e exclui. O cadastro cria o acesso no Supabase Auth e devolve
// o link de convite (7 dias) para a pessoa criar a própria senha.
import { NextResponse } from "next/server";
import { supabase } from "../../../lib/supabase";
import { emailDaSessao, clienteAdmin, esquecerCadastro } from "../../../lib/authServidor";
import { ehMaster, emailMaster } from "../../../lib/master";
import { emailValido, normalizarEmail, textoConvite, VALIDADE_CONVITE_DIAS } from "../../../lib/acesso";
import { garantirUsuarioAuth, gerarConvite, listarUsuariosAuth } from "../../../lib/convitesServidor";
import { mesmaOrigem } from "../../../lib/concorrentes/servidor";

export const dynamic = "force-dynamic";
const resp = (corpo: any, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
const PERFIS = ["admin", "admin_area", "analista", "marketing", "consultivo"];
const COLUNAS = "id, email, perfil, paginas_permitidas, agendas";

const listaTexto = (v: any, max = 80): string[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length <= 120) ? v : null;

const linkCompleto = (req: Request, caminho: string) => (req.headers.get("origin") || new URL(req.url).origin) + caminho;

async function entregarConvite(req: Request, userId: string, nome: string) {
  const { caminho, expira_em } = await gerarConvite(userId);
  const link = linkCompleto(req, caminho);
  return { link, expira_em, mensagem: textoConvite(nome, link, VALIDADE_CONVITE_DIAS) };
}

export async function GET(req: Request) {
  if (!ehMaster(emailDaSessao(req))) return resp({ erro: "Só o usuário master gerencia acessos." }, 403);
  try {
    const [{ data, error }, auth] = await Promise.all([supabase.from("usuarios_permissoes").select(COLUNAS).order("email"), listarUsuariosAuth()]);
    if (error) return resp({ erro: error.message }, 500);
    const porEmail = new Map(auth.map((u) => [u.email, u]));
    const agora = Date.now();
    const usuarios = (data || []).map((u: any) => {
      const a = porEmail.get(normalizarEmail(u.email));
      return {
        ...u,
        master: ehMaster(u.email),
        situacao: !a ? "sem_acesso" : a.banned_until && Date.parse(a.banned_until) > agora ? "desativado" : a.app_metadata?.senha_definida || a.last_sign_in_at ? "ativo" : "convidado",
        ultimoAcesso: a?.last_sign_in_at || null,
      };
    });
    return resp({ master: emailMaster(), usuarios });
  } catch (e: any) { return resp({ erro: e?.message || "Falha ao listar." }, 500); }
}

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return resp({ erro: "Origem não permitida." }, 403);
  if (!ehMaster(emailDaSessao(req))) return resp({ erro: "Só o usuário master gerencia acessos." }, 403);
  let c: any; try { c = await req.json(); } catch { return resp({ erro: "Pedido inválido." }, 400); }
  try {
    const acao = String(c?.acao || "");

    if (acao === "criar") {
      const email = normalizarEmail(c.email);
      if (!emailValido(email)) return resp({ erro: "E-mail inválido." }, 400);
      if (!PERFIS.includes(c.perfil)) return resp({ erro: "Função inválida." }, 400);
      const paginas = listaTexto(c.paginas), agendas = listaTexto(c.agendas, 40);
      if (!paginas || paginas.length === 0) return resp({ erro: "Selecione pelo menos uma área de acesso." }, 400);
      const { data: ja } = await supabase.from("usuarios_permissoes").select("id").ilike("email", email).limit(1);
      if (ja && ja.length) return resp({ erro: "Esse e-mail já está cadastrado. Use \"Gerar novo link\" na lista." }, 409);
      const a = await garantirUsuarioAuth(email);
      const { data: novo, error } = await supabase.from("usuarios_permissoes").insert({ id: crypto.randomUUID(), email, perfil: c.perfil, paginas_permitidas: paginas, agendas: agendas || [] }).select(COLUNAS).single();
      if (error) return resp({ erro: "Não consegui cadastrar: " + error.message }, 500);
      esquecerCadastro(email);
      return resp({ ok: true, usuario: novo, convite: await entregarConvite(req, a.id, String(c.nome || "")) });
    }

    // as demais ações mexem num usuário que já existe
    const { data: alvo } = await supabase.from("usuarios_permissoes").select(COLUNAS).eq("id", String(c.id || "")).maybeSingle();
    if (!alvo) return resp({ erro: "Usuário não encontrado." }, 404);
    const emailAlvo = normalizarEmail((alvo as any).email), alvoMaster = ehMaster(emailAlvo);

    if (acao === "editar") {
      if (!PERFIS.includes(c.perfil)) return resp({ erro: "Função inválida." }, 400);
      if (alvoMaster && c.perfil !== "admin") return resp({ erro: "O master precisa continuar como Admin Geral." }, 400);
      const paginas = listaTexto(c.paginas), agendas = listaTexto(c.agendas, 40);
      if (!paginas || paginas.length === 0) return resp({ erro: "O usuário precisa de acesso a pelo menos uma área." }, 400);
      const { error } = await supabase.from("usuarios_permissoes").update({ perfil: c.perfil, paginas_permitidas: paginas, agendas: agendas || [] }).eq("id", (alvo as any).id);
      if (error) return resp({ erro: "Não consegui salvar: " + error.message }, 500);
      return resp({ ok: true });
    }

    if (acao === "link") {   // novo link: serve para primeiro acesso, esqueci a senha e migração dos usuários antigos
      const a = await garantirUsuarioAuth(emailAlvo);
      return resp({ ok: true, convite: await entregarConvite(req, a.id, "") });
    }

    if (acao === "desativar" || acao === "reativar") {
      if (alvoMaster) return resp({ erro: "O master não pode ser desativado." }, 400);
      const a = await garantirUsuarioAuth(emailAlvo);
      const { error } = await clienteAdmin().auth.admin.updateUserById(a.id, { ban_duration: acao === "desativar" ? "876000h" : "none" });
      if (error) return resp({ erro: error.message }, 500);
      return resp({ ok: true });
    }

    if (acao === "excluir") {
      if (alvoMaster) return resp({ erro: "O master não pode ser excluído." }, 400);
      const { error } = await supabase.from("usuarios_permissoes").delete().eq("id", (alvo as any).id);
      if (error) return resp({ erro: "Não consegui excluir: " + error.message }, 500);
      esquecerCadastro(emailAlvo);
      const a = (await listarUsuariosAuth()).find((u) => u.email === emailAlvo);
      if (a) await clienteAdmin().auth.admin.deleteUser(a.id);
      return resp({ ok: true });
    }

    return resp({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) { return resp({ erro: e?.message || "Falha na operação." }, 500); }
}
