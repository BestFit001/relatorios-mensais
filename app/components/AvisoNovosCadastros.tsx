"use client";
// Aviso de novos cadastros pendentes, em qualquer tela: quando entram SKUs novos em "Novos cadastros" toca UM sonzinho curto e
// mostra um cartão com o total de pendentes. Conforme a equipe cadastra, o número diminui sozinho, sem novo som.
// Só avisa de novo se entrarem produtos novos. Quem recebe: administradores e quem tem a aba Novos cadastros (/produtos) liberada.
import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { buscarTudo } from "../../lib/buscarTudo";
import { acessoTotal } from "../../lib/perfis";
import { decidirAviso, lerVistos } from "../../lib/novosCadastros";
import { prepararSom, tocarCadastro } from "../../lib/som";

const INTERVALO_MS = 20000;
const CHAVE = (email: string) => `novos_cadastros_vistos_${email}`;

const lerUsuario = (): { email: string; perfil: string; paginas: string[] } | null => {
  try {
    const u = JSON.parse(localStorage.getItem("usuario_logado") || "null");
    if (!u || !u.email) return null;
    return { email: String(u.email).trim().toLowerCase(), perfil: String(u.perfil || ""), paginas: Array.isArray(u.paginas_permitidas) ? u.paginas_permitidas : [] };
  } catch { return null; }
};

export default function AvisoNovosCadastros() {
  const router = useRouter();
  const pathname = usePathname();
  const [pendentes, setPendentes] = useState(0);
  const [novos, setNovos] = useState(0);          // quantos entraram desde o último "fechar"
  const [aberto, setAberto] = useState(false);
  const caminhoRef = useRef(pathname);
  caminhoRef.current = pathname;

  useEffect(() => {
    let vivo = true;
    let ocupado = false;
    const liberar = () => prepararSom();
    window.addEventListener("pointerdown", liberar);
    window.addEventListener("keydown", liberar);

    const verificar = async () => {
      const u = lerUsuario();
      if (!u || ocupado || (caminhoRef.current === "/login" || caminhoRef.current === "/definir-senha")) { if (!u && vivo) { setAberto(false); setPendentes(0); } return; }
      if (!(acessoTotal(u.perfil) || u.paginas.includes("/produtos"))) return;
      ocupado = true;
      try {
        const linhas = await buscarTudo("produtos_pendentes", "id,sku");
        if (!vivo) return;
        const skus = linhas.map((l: any) => String(l.sku || "").trim()).filter(Boolean);
        const d = decidirAviso(skus, lerVistos(localStorage.getItem(CHAVE(u.email))));
        try { localStorage.setItem(CHAVE(u.email), JSON.stringify(d.guardar)); } catch { /* sem armazenamento: avisa de novo na próxima volta */ }
        setPendentes(d.guardar.length);
        if (d.guardar.length === 0) { setAberto(false); setNovos(0); return; }
        if (d.avisar) {
          setNovos((n) => n + d.novos.length);
          setAberto(true);
          tocarCadastro();
          try {
            if (document.hidden && "Notification" in window && Notification.permission === "granted") {
              const n = new Notification("📝 Novos cadastros pendentes", { body: `${d.novos.length} novo(s) · ${d.guardar.length} pendente(s) no total`, tag: "novos-cadastros", icon: "/favicon.ico" });
              n.onclick = () => { window.focus(); n.close(); };
            }
          } catch { /* sem notificação do sistema: fica o cartão */ }
        }
      } catch { /* sem rede ou sem tabela: tenta na próxima */ }
      finally { ocupado = false; }
    };

    verificar();
    const i = setInterval(verificar, INTERVALO_MS);
    const volta = () => { if (!document.hidden) verificar(); };
    document.addEventListener("visibilitychange", volta);
    window.addEventListener("bestfit-cadastros-alterados", verificar);
    return () => {
      vivo = false; clearInterval(i);
      window.removeEventListener("pointerdown", liberar); window.removeEventListener("keydown", liberar);
      document.removeEventListener("visibilitychange", volta); window.removeEventListener("bestfit-cadastros-alterados", verificar);
    };
  }, []);

  if (!aberto || pendentes === 0 || (pathname === "/login" || pathname === "/definir-senha")) return null;
  return (
    <div role="status" data-aviso-cadastros className="fixed bottom-4 left-4 z-[9000] w-72 rounded-2xl border border-amber-700/60 bg-slate-900 shadow-2xl p-4">
      <div className="flex items-start gap-3">
        <span className="text-2xl" aria-hidden>📝</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-white">{pendentes} {pendentes === 1 ? "cadastro pendente" : "cadastros pendentes"}</p>
          <p className="text-[11px] text-slate-400" data-aviso-novos>{novos > 0 ? `${novos} ${novos === 1 ? "novo chegou" : "novos chegaram"} em Novos cadastros.` : "Aguardando cadastro."} O número diminui conforme você cadastra.</p>
          <button type="button" data-abrir-cadastros onClick={() => { setNovos(0); setAberto(false); router.push("/produtos"); }} className="mt-2 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer">Abrir Novos cadastros</button>
        </div>
        <button type="button" data-fechar-aviso-cadastros aria-label="Fechar aviso" onClick={() => { setAberto(false); setNovos(0); }} className="text-slate-500 hover:text-white text-sm cursor-pointer">✕</button>
      </div>
    </div>
  );
}
