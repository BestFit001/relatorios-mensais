"use client";
// Aviso do robô sobre o Quadro (Informações gerenciais): "Tem produto vendendo e estoque acabando" / "Tem produto parado e não rendendo".
// Só aparece para quem o gestor escolheu (config do Quadro); o balão tem "Ver mais" (abre o Quadro), "Mais tarde" e fechar.
// Cede a vez ao lembrete de tarefas, à conversa aberta e aos pop-ups de alerta.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CORES, ESTILO_ROBO, EVENTO_ROBO_PAINEL, RoboSvg } from "./RoboTarefas";
import type { AvisoQuadro } from "../../lib/quadro";

export const ROTA_QUADRO = "/informacoes/quadro";
const PRIMEIRA_VEZ_MS = 20000;
const VERIFICA_MS = 30000;          // tenta mostrar o aviso já buscado (cede a vez a outros balões)
const BUSCA_MS = 30 * 60000;        // busca de novo no servidor
const ADIAR_MIN = 120;
const chaveVisto = (e: string) => `robo_quadro_visto_${e}`;      // assinatura do aviso já tratado (fechou ou abriu)
const chaveAdiado = (e: string) => `robo_quadro_adiado_${e}`;    // hora em que pode voltar

const lerEmail = (): string => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };

export default function RoboQuadro() {
  const router = useRouter();
  const pathname = usePathname();
  const [aviso, setAviso] = useState<AvisoQuadro | null>(null);
  const [visivel, setVisivel] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const avisoRef = useRef<AvisoQuadro | null>(null);
  const buscandoRef = useRef(false);
  const ultimaBuscaRef = useRef(0);
  const pathRef = useRef(pathname); pathRef.current = pathname;

  const sair = useCallback((marcarVisto: boolean, adiarMin = 0) => {
    const e = lerEmail(); const a = avisoRef.current;
    if (e && a && marcarVisto) { try { localStorage.setItem(chaveVisto(e), a.assinatura); } catch { /* ignora */ } }
    if (e && adiarMin) { try { localStorage.setItem(chaveAdiado(e), String(Date.now() + adiarMin * 60000)); } catch { /* ignora */ } }
    setSaindo(true);
    setTimeout(() => { setVisivel(false); setSaindo(false); }, 400);
  }, []);

  const buscar = useCallback(async () => {
    const e = lerEmail();
    if (!e || buscandoRef.current || pathRef.current === "/login") return;
    buscandoRef.current = true; ultimaBuscaRef.current = Date.now();
    try {
      const r = await fetch(`/api/quadro?email=${encodeURIComponent(e)}&modo=resumo`, { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json().catch(() => ({}));
      const a: AvisoQuadro | null = j?.aviso && typeof j.aviso.fala === "string" ? j.aviso : null;
      avisoRef.current = a; setAviso(a);
    } catch { /* sem rede: tenta depois */ }
    finally { buscandoRef.current = false; }
  }, []);

  const tentarMostrar = useCallback(() => {
    const e = lerEmail(); const a = avisoRef.current;
    if (!e || !a || pathRef.current === "/login" || pathRef.current === ROTA_QUADRO) return;
    if (document.visibilityState !== "visible") return;
    try {
      if (localStorage.getItem(chaveVisto(e)) === a.assinatura) return;
      if (Date.now() < Number(localStorage.getItem(chaveAdiado(e)) || 0)) return;
    } catch { /* sem storage: mostra */ }
    if (document.querySelector("[data-robo-tarefas], [data-robo-assistente-painel], [data-popup-alerta], [data-bloqueio-tarefa-vencida]")) return;
    setSaindo(false); setVisivel(true);
  }, []);

  useEffect(() => {
    const primeira = setTimeout(async () => { await buscar(); tentarMostrar(); }, PRIMEIRA_VEZ_MS);
    const i = setInterval(async () => {
      if (Date.now() - ultimaBuscaRef.current > BUSCA_MS) await buscar();
      tentarMostrar();
    }, VERIFICA_MS);
    const painel = () => { setVisivel(false); };
    window.addEventListener(EVENTO_ROBO_PAINEL, painel);
    return () => { clearTimeout(primeira); clearInterval(i); window.removeEventListener(EVENTO_ROBO_PAINEL, painel); };
  }, [buscar, tentarMostrar]);

  if (!visivel || !aviso || pathname === "/login") return null;
  const c = CORES[aviso.humor];
  return (
    <>
      <style>{ESTILO_ROBO}</style>
      <div data-robo-quadro data-humor={aviso.humor} role="status" aria-live="polite"
        className={`fixed bottom-3 right-24 z-[9490] flex items-end gap-1 pointer-events-none ${saindo ? "opacity-0 translate-x-24 transition-all duration-300" : "robo-entra"}`}>
        <div className="robo-balao pointer-events-auto relative mb-16 max-w-[280px] rounded-2xl rounded-br-sm border bg-slate-900 p-3 shadow-2xl" style={{ borderColor: c.corpo }}>
          <div className="text-[9px] font-black uppercase tracking-wider mb-1" style={{ color: c.corpo }}>Quadro de produtos</div>
          <p data-robo-quadro-fala className="text-xs text-slate-100 leading-snug">{aviso.fala}</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" data-robo-quadro-ver onClick={() => { sair(true); router.push(ROTA_QUADRO); }} className="flex-1 rounded-lg text-[11px] font-bold py-1.5 text-slate-950 cursor-pointer" style={{ background: c.corpo }}>Ver mais</button>
            <button type="button" data-robo-quadro-depois onClick={() => sair(false, ADIAR_MIN)} className="rounded-lg border border-slate-700 text-slate-400 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">Mais tarde</button>
          </div>
          <button type="button" data-robo-quadro-fechar aria-label="Fechar" onClick={() => sair(true)} className="absolute top-1 right-1.5 text-slate-500 hover:text-white text-xs cursor-pointer">✕</button>
        </div>
        <div className="pointer-events-none"><RoboSvg humor={aviso.humor} acenando /></div>
      </div>
    </>
  );
}
