"use client";
// Robozinho que "visita" a tela do colaborador: entra andando pela direita, para no meio, fala a frase que o gestor definiu
// (masculina ou feminina) e segue andando até sair pela esquerda. Dispara quando o gestor clica em "Visitar colaboradores"
// (Área do gestor > Entregas). Só roda para quem o gestor escolheu; cada pessoa vê uma vez por visita.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { EVENTO_ROBO_VISITA_PREVIA } from "../../lib/roboVisita";
import { CORES } from "../../lib/roboAvatar";
import { ESTILO_ROBO, RoboSvg } from "./RoboTarefas";

const VERIFICA_MS = 20000;     // de quanto em quanto tempo pergunta ao servidor se há visita
const PRIMEIRA_MS = 4000;      // depois de abrir o app
const ENTRADA_MS = 5500, FALA_MS = 12000, SAIDA_MS = 5500;
type Fase = "fora" | "entrando" | "falando" | "saindo";

const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};

const ESTILO_VISITA = `
@keyframes visita-entra { from { transform: translateX(105vw) } to { transform: translateX(calc(50vw - 48px)) } }
@keyframes visita-sai { from { transform: translateX(calc(50vw - 48px)) } to { transform: translateX(-160px) } }
@keyframes visita-passo { 0%,100% { transform: translateY(0) rotate(-3deg) } 50% { transform: translateY(-8px) rotate(3deg) } }
.visita-entrando { animation: visita-entra ${ENTRADA_MS}ms linear forwards }
.visita-saindo { animation: visita-sai ${SAIDA_MS}ms linear forwards }
.visita-parado { transform: translateX(calc(50vw - 48px)) }
.visita-andando { animation: visita-passo .42s ease-in-out infinite; transform-origin: 50% 100% }
@media (prefers-reduced-motion: reduce) { .visita-entrando,.visita-saindo,.visita-andando { animation: none !important } }`;

export default function RoboVisita() {
  const pathname = usePathname();
  const router = useRouter();
  const [fase, setFase] = useState<Fase>("fora");
  const [fala, setFala] = useState("");
  const [semAndar, setSemAndar] = useState(false);
  const emCurso = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const naTela = pathname !== "/login" && pathname !== "/definir-senha";

  const limpar = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const depois = (ms: number, f: () => void) => { timers.current.push(setTimeout(f, ms)); };

  const terminar = useCallback(() => { limpar(); setFase("fora"); emCurso.current = false; }, []);
  const sair = useCallback(() => {
    limpar();
    if (semAndar) { terminar(); return; }
    setFase("saindo"); depois(SAIDA_MS, terminar);
  }, [semAndar, terminar]);

  const tocar = useCallback((texto: string) => {
    if (emCurso.current) return;
    emCurso.current = true; limpar();
    const parado = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setSemAndar(!!parado); setFala(texto);
    if (parado) { setFase("falando"); depois(FALA_MS, terminar); return; }
    setFase("entrando");
    depois(ENTRADA_MS, () => { setFase("falando"); depois(FALA_MS, () => { setFase("saindo"); depois(SAIDA_MS, terminar); }); });
  }, [terminar]);

  const checar = useCallback(async () => {
    if (emCurso.current || !naTela || !lerEmail() || document.visibilityState !== "visible") return;
    try {
      const r = await fetch("/api/robo-visita", { cache: "no-store" });
      if (!r.ok) return;
      const v = (await r.json().catch(() => null))?.visita;
      if (!v?.id || !v?.fala) return;
      // marca como vista ANTES de tocar: outra aba ou outro computador da mesma pessoa não repete
      const m = await fetch("/api/robo-visita", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "vista", id: v.id }) });
      if (!m.ok || !(await m.json().catch(() => null))?.primeira) return;
      tocar(String(v.fala));
    } catch { /* sem rede: tenta na próxima */ }
  }, [naTela, tocar]);

  useEffect(() => {
    const primeira = setTimeout(() => { checar(); }, PRIMEIRA_MS);
    const i = setInterval(() => { checar(); }, VERIFICA_MS);
    const volta = () => { if (document.visibilityState === "visible") checar(); };
    document.addEventListener("visibilitychange", volta);
    const previa = (e: Event) => { const f = String((e as CustomEvent)?.detail?.fala || "").slice(0, 120); if (f) tocar(f); };
    window.addEventListener(EVENTO_ROBO_VISITA_PREVIA, previa);
    return () => { clearTimeout(primeira); clearInterval(i); document.removeEventListener("visibilitychange", volta); window.removeEventListener(EVENTO_ROBO_VISITA_PREVIA, previa); limpar(); };
  }, [checar, tocar]);

  if (fase === "fora" || !naTela) return null;
  const c = CORES.feliz;
  const andando = fase === "entrando" || fase === "saindo";
  const posicao = semAndar ? "" : fase === "entrando" ? "visita-entrando" : fase === "saindo" ? "visita-saindo" : "visita-parado";
  return (
    <>
      <style>{ESTILO_ROBO}{ESTILO_VISITA}</style>
      <div data-robo-visita data-robo-visita-fase={fase} role="status" aria-live="polite"
        className={`fixed bottom-3 z-[9600] pointer-events-none ${semAndar ? "right-6" : "left-0"}`}>
        <div className={posicao} style={{ width: 96, position: "relative" }}>
          {fase === "falando" && (
            <div data-robo-visita-balao className="robo-balao pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-full mb-1 w-[250px] max-w-[88vw] rounded-2xl border bg-slate-900 p-3 shadow-2xl"
              style={{ borderColor: c.corpo }}>
              <p data-robo-visita-fala className="text-sm text-slate-100 leading-snug font-semibold pr-4">{fala}</p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button type="button" data-robo-visita-tarefas onClick={() => { sair(); router.push("/inicio"); }}
                  className="flex-1 rounded-lg text-[11px] font-bold py-1.5 text-slate-950 cursor-pointer" style={{ background: c.corpo }}>Ver minhas tarefas</button>
                <button type="button" data-robo-visita-depois onClick={sair}
                  className="rounded-lg border border-slate-700 text-slate-300 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">Tchau</button>
              </div>
              <button type="button" data-robo-visita-fechar aria-label="Fechar" onClick={sair} className="absolute top-1 right-1.5 text-slate-500 hover:text-white text-xs cursor-pointer">✕</button>
            </div>
          )}
          {/* andando para a esquerda: o robô fica de costas viradas (espelhado); parado ele olha para a frente e acena */}
          <div className={andando ? "visita-andando" : ""}>
            <div style={{ transform: andando ? "scaleX(-1)" : undefined }}><RoboSvg humor="feliz" acenando={fase === "falando"} /></div>
          </div>
        </div>
      </div>
    </>
  );
}
