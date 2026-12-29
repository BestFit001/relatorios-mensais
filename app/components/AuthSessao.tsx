"use client";
// Mantém o cookie da sessão em dia e manda para o login quem não tem sessão real (ou perdeu o acesso).
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { ehRotaPublica, gravarCookie } from "../../lib/authCliente";

export default function AuthSessao() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let vivo = true;
    const publica = ehRotaPublica(pathname || "");
    supabase.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      gravarCookie(data.session);
      if (!data.session) {   // sem sessão real, a cópia guardada no navegador não vale nada: apaga e manda para o login
        try { localStorage.removeItem("usuario_logado"); } catch { /* ignora */ }
        if (!publica) router.replace("/login");
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((evento, session) => {
      gravarCookie(session);
      if (evento === "PASSWORD_RECOVERY" && !window.location.pathname.startsWith("/definir-senha")) { router.replace("/definir-senha?recuperar=1"); return; }
      if (evento === "SIGNED_OUT" && !ehRotaPublica(window.location.pathname)) {
        try { localStorage.removeItem("usuario_logado"); } catch { /* ignora */ }
        router.replace("/login");
      }
    });
    return () => { vivo = false; sub.subscription.unsubscribe(); };
  }, [pathname, router]);

  return null;
}
