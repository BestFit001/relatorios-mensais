"use client";
// Robozinho que "visita" a tela do colaborador: entra andando pela direita, para no meio, fala a frase que o gestor definiu
// (masculina ou feminina) e segue andando até sair pela esquerda. Dispara quando o gestor clica em "Visitar colaboradores"
// (Área do gestor > Entregas). Só roda para quem o gestor escolheu; cada pessoa vê uma vez por visita.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { EVENTO_ROBO_VISITA_PREVIA } from "../../lib/roboVisita";
import { CORES } from "../../lib/roboAvatar";
import { ESTILO_ROBO, RoboSvg } from "./RoboTarefas";
import { BruxaVoando, ESTILO_PERSONAGEM } from "./RoboAvatares";
import { useAvatarRobo } from "./avatarRobo";

const VERIFICA_MS = 20000;     // de quanto em quanto tempo pergunta ao servidor se há visita
const PRIMEIRA_MS = 4000;      // depois de abrir o app
const ENTRADA_MS = 5500, FALA_MS = 12000, SAIDA_MS = 4500;
type Fase = "fora" | "entrando" | "falando" | "saindo";

const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};

const ESTILO_VISITA = `
@keyframes visita-entra { from { transform: translateX(105vw) } to { transform: translateX(calc(50vw - var(--w) / 2)) } }
@keyframes visita-sai { from { transform: translateX(calc(50vw - var(--w) / 2)) } to { transform: translateX(calc(-1 * var(--w) - 60px)) } }
.visita-entrando { animation: visita-entra ${ENTRADA_MS}ms cubic-bezier(.3,.55,.45,1) forwards }
.visita-saindo { animation: visita-sai ${SAIDA_MS}ms cubic-bezier(.4,0,.8,.8) forwards }
.visita-parado { transform: translateX(calc(50vw - var(--w) / 2)) }
/* corrida: quica a cada passada (.2s), balança de um lado para o outro a cada passo completo (.4s) e se inclina para a frente */
@keyframes visita-quica { 0%,100% { transform: translateY(0) scale(1.05,.95) } 50% { transform: translateY(-10px) scale(.97,1.04) } }
@keyframes visita-balanca { 0%,100% { transform: rotate(-2.6deg) } 50% { transform: rotate(2.6deg) } }
@keyframes visita-pulinho { 0% { transform: translateY(0) scale(1.08,.92) } 40% { transform: translateY(-16px) scale(.96,1.05) } 100% { transform: translateY(0) scale(1,1) } }
.visita-quica { animation: visita-quica .2s cubic-bezier(.3,.6,.6,1) infinite; transform-origin: 50% 100% }
.visita-balanca { animation: visita-balanca .4s ease-in-out infinite; transform-origin: 50% 100% }
.visita-chegou { animation: visita-pulinho .55s ease-out; transform-origin: 50% 100% }
@keyframes visita-poeira { 0% { transform: translate(0,0) scale(.4); opacity: 0 } 15% { opacity: .7 } 100% { transform: translate(48px,-8px) scale(1.6); opacity: 0 } }
@keyframes visita-vento { 0% { transform: translateX(0); opacity: 0 } 20% { opacity: .9 } 100% { transform: translateX(38px); opacity: 0 } }
.visita-poeira { position: absolute; right: -4px; bottom: 2px; border-radius: 9999px; background: rgba(203,213,225,.55); animation: visita-poeira .6s ease-out infinite }
.visita-vento { position: absolute; right: -10px; height: 2px; width: 26px; border-radius: 2px; background: linear-gradient(to left, transparent, rgba(186,230,253,.85)); animation: visita-vento .5s linear infinite }
/* bruxa: desce em curva voando, ondula no ar e sobe embora; dá para ver o voo porque X e Y têm curvas diferentes */
@keyframes voa-y-entra { from { transform: translateY(-170px) } to { transform: translateY(0) } }
@keyframes voa-y-sai { from { transform: translateY(0) } to { transform: translateY(-200px) } }
@keyframes voa-onda { 0%,100% { transform: translateY(-9px) } 50% { transform: translateY(9px) } }
.voa-y-entra { animation: voa-y-entra ${ENTRADA_MS}ms cubic-bezier(.25,.6,.3,1) forwards }
.voa-y-sai { animation: voa-y-sai ${SAIDA_MS}ms cubic-bezier(.5,0,.9,.6) forwards }
.voa-onda { animation: voa-onda 1.7s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .visita-entrando,.visita-saindo,.visita-quica,.visita-balanca,.visita-chegou,.visita-poeira,.visita-vento,.voa-y-entra,.voa-y-sai,.voa-onda { animation: none !important } }`;

export default function RoboVisita() {
  const pathname = usePathname();
  const router = useRouter();
  const avatar = useAvatarRobo();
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
  const voa = avatar === "bruxa";
  const L = voa ? 190 : 96;
  const andando = !semAndar && (fase === "entrando" || fase === "saindo");
  const posicao = semAndar ? "" : fase === "entrando" ? "visita-entrando" : fase === "saindo" ? "visita-saindo" : "visita-parado";
  const atrasos = ["0s", ".2s", ".4s"];
  return (
    <>
      <style>{ESTILO_ROBO}{ESTILO_PERSONAGEM}{ESTILO_VISITA}</style>
      <div data-robo-visita data-robo-visita-fase={fase} data-robo-visita-tipo={voa ? "voo" : "corrida"} role="status" aria-live="polite"
        className={`fixed z-[9600] pointer-events-none ${semAndar ? "right-6" : "left-0"}`} style={{ bottom: voa && !semAndar ? 110 : 12 }}>
        <div className={posicao} style={{ width: L, position: "relative", ["--w" as any]: `${L}px` }}>
          {fase === "falando" && (
            <div data-robo-visita-balao className="robo-balao pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-full mb-1 w-[250px] max-w-[88vw] rounded-2xl border bg-slate-900 p-3 shadow-2xl"
              style={{ borderColor: c.corpo, zIndex: 2 }}>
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
          {voa ? (
            <div className={fase === "entrando" && !semAndar ? "voa-y-entra" : fase === "saindo" && !semAndar ? "voa-y-sai" : ""}>
              <div className={andando ? "voa-onda" : ""}><BruxaVoando largura={L} pairando={fase === "falando" || semAndar} /></div>
            </div>
          ) : (<>
            {/* corre para a esquerda: inclina o corpo para a frente, quica a cada passada, balança de lado e levanta poeira atrás */}
            {andando && (<>
              {[0, 1, 2].map((i) => <span key={"p" + i} className="visita-poeira" style={{ width: 9 + i * 3, height: 9 + i * 3, animationDelay: atrasos[i] }} />)}
              {[0, 1, 2].map((i) => <span key={"v" + i} className="visita-vento" style={{ bottom: 30 + i * 26, animationDelay: atrasos[(i + 1) % 3] }} />)}
            </>)}
            <div style={{ transform: andando ? "rotate(-9deg)" : "none", transformOrigin: "50% 100%", transition: "transform .35s ease" }}>
              <div className={andando ? "visita-quica" : fase === "falando" && !semAndar ? "visita-chegou" : ""}>
                <div className={andando ? "visita-balanca" : ""}><RoboSvg humor="feliz" acenando={fase === "falando"} correndo={andando} /></div>
              </div>
            </div>
          </>)}
        </div>
      </div>
    </>
  );
}
