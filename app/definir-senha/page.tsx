"use client";
// Página do link de convite: a pessoa vê o e-mail dela, cria a senha e já entra no sistema.
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { entrar, finalizarEntrada } from "../../lib/authCliente";
import { supabase } from "../../lib/supabase";
import { SENHA_MIN, validarSenhaNova } from "../../lib/acesso";

function Formulario() {
  const params = useSearchParams();
  const router = useRouter();
  const u = params.get("u") || "", t = params.get("t") || "";
  const [estado, setEstado] = useState<"conferindo" | "pronto" | "invalido">("conferindo");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const convite = !!(u && t);   // sem u/t: veio do link de recuperação enviado por e-mail pelo Supabase

  useEffect(() => {
    let vivo = true;
    if (!convite) {
      // o supabase-js lê o link (#access_token…) sozinho e cria a sessão de recuperação
      const achou = (sess: any) => { if (vivo && sess?.user?.email) { setEmail(String(sess.user.email).toLowerCase()); setEstado("pronto"); } };
      supabase.auth.getSession().then(({ data }) => achou(data.session));
      const { data: sub } = supabase.auth.onAuthStateChange((_ev, sess) => achou(sess));
      const limite = setTimeout(() => { if (vivo) setEstado((e) => { if (e === "conferindo") { setErro("Link inválido ou vencido. Peça um novo link ao administrador."); return "invalido"; } return e; }); }, 6000);
      return () => { vivo = false; clearTimeout(limite); sub.subscription.unsubscribe(); };
    }
    (async () => {
      try {
        const r = await fetch("/api/acesso/definir-senha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ u, t }) });
        const j = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (r.ok && j.email) { setEmail(j.email); setEstado("pronto"); } else { setErro(j.erro || "Link inválido. Peça um novo link ao administrador."); setEstado("invalido"); }
      } catch { if (vivo) { setErro("Não consegui conferir o link agora. Confira a conexão e recarregue a página."); setEstado("invalido"); } }
    })();
    return () => { vivo = false; };
  }, [u, t, convite]);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro("");
    const ruim = validarSenhaNova(senha, email);
    if (ruim) { setErro(ruim); return; }
    if (senha !== confirmar) { setErro("As duas senhas não são iguais."); return; }
    setSalvando(true);
    try {
      if (!convite) {   // recuperação por e-mail: troca a senha da própria sessão
        const { error } = await supabase.auth.updateUser({ password: senha });
        if (error) { setErro("Não consegui salvar a senha. Peça um novo link."); setSalvando(false); return; }
        const { data } = await supabase.auth.getSession();
        const fin = data.session ? await finalizarEntrada(email, data.session) : { ok: false as const, erro: "Sessão expirada. Entre com a nova senha." };
        if (!fin.ok) { setErro(fin.erro); setSalvando(false); return; }
        router.push("/inicio"); return;
      }
      const r = await fetch("/api/acesso/definir-senha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ u, t, senha }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j.erro || "Não consegui salvar a senha. Tente de novo."); setSalvando(false); return; }
      const ent = await entrar(email, senha);
      if (!ent.ok) { setErro(ent.erro); setSalvando(false); return; }
      router.push("/inicio");
    } catch { setErro("Não consegui salvar agora. Confira a conexão e tente de novo."); setSalvando(false); }
  };

  const campo = "w-full border border-slate-700 rounded-lg px-3.5 py-2.5 bg-slate-950 text-white text-sm outline-none focus:border-indigo-500";
  return (
    <div className="login-raiz">
      <aside className="login-lado" aria-hidden="true">
        <div className="login-marca"><span className="login-logo">BF</span><span>Hub Best Fit</span></div>
        <div><p className="login-titulo">Seu acesso está pronto. Falta só criar a senha.</p></div>
        <p className="login-rodape">Uso interno da equipe Best Fit</p>
      </aside>
      <main className="login-form-lado">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-bold tracking-tight text-white">Criar senha</h1>
          {estado === "conferindo" && <p className="text-sm text-slate-400 mt-3" data-conferindo>Conferindo o link…</p>}
          {estado === "invalido" && (
            <div className="mt-6 space-y-4">
              <p role="alert" data-erro-convite className="text-sm text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-lg px-3 py-2.5">{erro}</p>
              <a href="/login" className="inline-block text-sm text-indigo-400 hover:text-indigo-300 underline">Ir para o login</a>
            </div>
          )}
          {estado === "pronto" && (
            <form onSubmit={salvar} className="space-y-4 mt-6">
              <p className="text-sm text-slate-400">Acesso de <strong className="text-slate-200" data-convite-email>{email}</strong>. Escolha uma senha de pelo menos {SENHA_MIN} caracteres, com letras e números.</p>
              <input type="email" value={email} readOnly autoComplete="username" hidden />
              <div>
                <label htmlFor="nova-senha" className="block text-xs font-semibold text-slate-300 mb-1.5">Nova senha</label>
                <input id="nova-senha" data-nova-senha type="password" value={senha} onChange={(e) => { setSenha(e.target.value); setErro(""); }} required autoComplete="new-password" autoFocus className={campo} />
              </div>
              <div>
                <label htmlFor="confirmar-senha" className="block text-xs font-semibold text-slate-300 mb-1.5">Repita a senha</label>
                <input id="confirmar-senha" data-confirmar-senha type="password" value={confirmar} onChange={(e) => { setConfirmar(e.target.value); setErro(""); }} required autoComplete="new-password" className={campo} />
              </div>
              {erro && <p role="alert" data-erro-senha className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/50 rounded-lg px-3 py-2">{erro}</p>}
              <button type="submit" disabled={salvando} data-salvar-senha className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm cursor-pointer shadow-sm">
                {salvando ? "Salvando…" : "Criar senha e entrar"}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export default function DefinirSenhaPage() {
  return <Suspense fallback={null}><Formulario /></Suspense>;
}
