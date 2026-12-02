// Sessão do usuário: o login grava a linha de usuarios_permissoes no navegador. Quando o administrador muda o perfil ou as páginas
// liberadas, essa cópia fica velha. Aqui está a releitura do banco, usada pelo SessaoSync (automática) e pelo botão "Atualizar".
export const EVENTO_SESSAO_ATUALIZADA = "usuario-atualizado";
export const EVENTO_PEDIR_ATUALIZACAO = "hub-atualizar-sessao";

const CAMPOS = ["perfil", "paginas_permitidas", "agendas"] as const;

/** Sessão guardada no navegador, sem a senha (ela não deve ficar no navegador). */
export function lerSessao(): any | null {
  try {
    const u = JSON.parse(localStorage.getItem("usuario_logado") || "null");
    return u && u.email ? u : null;
  } catch { return null; }
}

/** Grava a sessão sem o campo senha. */
export function gravarSessao(u: any) {
  const { senha: _senha, ...resto } = u || {};
  localStorage.setItem("usuario_logado", JSON.stringify(resto));
}

const igual = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export type ResultadoSessao = { situacao: "sem-sessao" | "erro" | "igual" | "mudou"; sessao?: any };

/** Lê as permissões atuais no banco e atualiza o que o navegador guardou. Em caso de erro de rede não mexe em nada. */
export async function atualizarSessao(supabase: any): Promise<ResultadoSessao> {
  const atual = lerSessao();
  if (!atual) return { situacao: "sem-sessao" };
  try {
    const { data, error } = await supabase.from("usuarios_permissoes").select("id, email, perfil, paginas_permitidas, agendas").eq("email", atual.email).limit(1);
    if (error || !Array.isArray(data)) return { situacao: "erro", sessao: atual };
    const novo = data[0];
    if (!novo) return { situacao: "igual", sessao: atual };   // usuário não encontrado: não derruba a sessão por conta própria
    const mudou = CAMPOS.some((c) => !igual(atual[c], novo[c]));
    const semSenha = "senha" in atual;
    if (!mudou && !semSenha) return { situacao: "igual", sessao: atual };
    const sessao = { ...atual, ...novo };
    gravarSessao(sessao);
    return { situacao: mudou ? "mudou" : "igual", sessao };
  } catch { return { situacao: "erro", sessao: atual }; }
}
