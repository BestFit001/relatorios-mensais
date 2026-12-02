"use client";
// Mantém as permissões do usuário em dia sem precisar sair e entrar: relê do banco ao abrir o sistema, ao voltar para a aba,
// ao trocar de página, a cada minuto e quando a pessoa clica em "Atualizar permissões" no menu.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { atualizarSessao, EVENTO_PEDIR_ATUALIZACAO, EVENTO_SESSAO_ATUALIZADA } from "../../lib/sessaoUsuario";

const INTERVALO_MS = 60000;
const MIN_ENTRE_LEITURAS_MS = 10000;

export default function SessaoSync() {
  const pathname = usePathname();
  const [aviso, setAviso] = useState<{ texto: string; recarregar: boolean } | null>(null);
  const ultima = useRef(0);
  const lendo = useRef(false);
  const timerAviso = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const mostrar = (texto: string, recarregar: boolean) => {
    setAviso({ texto, recarregar });
    clearTimeout(timerAviso.current);
    timerAviso.current = setTimeout(() => setAviso(null), recarregar ? 15000 : 4000);
  };

  const ler = useCallback(async (manual: boolean) => {
    if (lendo.current) return;
    if (!manual && Date.now() - ultima.current < MIN_ENTRE_LEITURAS_MS) return;
    lendo.current = true; ultima.current = Date.now();
    const r = await atualizarSessao(supabase);
    lendo.current = false;
    if (r.situacao === "mudou") {
      window.dispatchEvent(new Event(EVENTO_SESSAO_ATUALIZADA));
      mostrar("Suas permissões foram atualizadas. O menu já está novo; recarregue a página para aplicar nesta tela.", true);
    } else if (manual) {
      mostrar(r.situacao === "erro" ? "Não consegui atualizar agora. Confira a conexão e tente de novo." : r.situacao === "sem-sessao" ? "Entre no sistema para atualizar." : "Suas permissões já estão atualizadas.", false);
    }
  }, []);

  useEffect(() => { if (pathname !== "/login") ler(false); }, [pathname, ler]);

  useEffect(() => {
    const aoVoltar = () => { if (document.visibilityState === "visible") ler(false); };
    const aoPedir = () => ler(true);
    const id = setInterval(() => { if (document.visibilityState === "visible") ler(false); }, INTERVALO_MS);
    window.addEventListener("focus", aoVoltar);
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener(EVENTO_PEDIR_ATUALIZACAO, aoPedir);
    return () => {
      clearInterval(id);
      clearTimeout(timerAviso.current);
      window.removeEventListener("focus", aoVoltar);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener(EVENTO_PEDIR_ATUALIZACAO, aoPedir);
    };
  }, [ler]);

  if (!aviso) return null;
  return (
    <div role="status" data-sessao-aviso className="fixed bottom-4 right-4 z-[9999] max-w-sm bg-slate-900 border border-indigo-500/60 text-slate-100 text-xs rounded-xl shadow-2xl p-4 flex items-start gap-3">
      <span className="leading-relaxed">{aviso.texto}</span>
      {aviso.recarregar && <button type="button" data-sessao-recarregar onClick={() => window.location.reload()} className="shrink-0 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg px-3 py-1.5 cursor-pointer">Recarregar</button>}
      <button type="button" aria-label="Fechar aviso" onClick={() => setAviso(null)} className="shrink-0 text-slate-400 hover:text-white cursor-pointer">✕</button>
    </div>
  );
}
