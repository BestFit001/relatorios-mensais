"use client";
// Robozinho que aparece de tempos em tempos no canto da tela avisando o analista das tarefas pendentes
// (atrasadas, que vencem hoje, amanhã ou nos próximos dias). Desenhado em SVG e animado com CSS (acena, pisca, flutua).
// Regras das tarefas: lib/tarefasVencidas.ts e lib/roboTarefas.ts. Liga/desliga e intervalo: Área do gestor > Tarefas e configurações.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { buscarTudo } from "../../lib/buscarTudo";
import { supabase } from "../../lib/supabase";
import { agoraSP, type Conclusao } from "../../lib/tarefas";
import { tarefasTravando, type Adiamento } from "../../lib/tarefasVencidas";
import { CORES, type AvatarId, type HumorRobo } from "../../lib/roboAvatar";
import { PersonagemCabeca, PersonagemSvg } from "./RoboAvatares";
import { useAvatarRobo } from "./avatarRobo";
import { falaDoRobo, humorDe, tarefasPendentes, type TarefaPendente } from "../../lib/roboTarefas";
import { nomeDeExibicao } from "../../lib/nomesBase";

export const CAMPO_ROBO_ATIVO = "robo_tarefas_ativo";          // config_regras_tiny: coluna "1" (ligado) ou "0"
export const CAMPO_ROBO_IA = "robo_ia_ativo";                 // config_regras_tiny: "0" desliga o assistente com IA
export const CAMPO_ROBO_INTERVALO = "robo_tarefas_intervalo";  // minutos entre uma aparição e outra
export const INTERVALO_PADRAO_MIN = 45;
export const EVENTO_ROBO_TESTAR = "bestfit-robo-testar";
export const EVENTO_ROBO_ABRIR = "bestfit-robo-abrir";
export const EVENTO_ROBO_PAINEL = "bestfit-robo-painel-aberto";   // o painel de conversa abriu: o lembrete automático sai da frente
const VERIFICA_MS = 30000;          // de quanto em quanto tempo olha se já é hora de aparecer
const PRIMEIRA_VEZ_MS = 15000;      // depois de abrir o app, espera um pouco antes da 1ª aparição
const FALA_MS = 22000;              // quanto tempo o robô fica na tela
const CHAVE_ULTIMA = (email: string) => `robo_tarefas_ultima_${email}`;

const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};

export { CORES };
export type { HumorRobo };

/** O robô: cabeça redonda, antena que brilha, olhos que piscam. Feliz: sorri e acena. Pensativo: olha para cima, boca de lado e balõezinhos de pensamento. */
export function RoboSvg({ humor = "feliz", acenando = true, largura = 96, avatar, correndo = false }: { humor?: HumorRobo; acenando?: boolean; largura?: number; avatar?: AvatarId; correndo?: boolean }) {
  const escolhido = useAvatarRobo(), qual = avatar ?? escolhido;
  if (qual !== "robo") return <PersonagemSvg avatar={qual} humor={humor} acenando={acenando} largura={largura} correndo={correndo} />;
  return <RoboClassico humor={humor} acenando={acenando} largura={largura} correndo={correndo} />;
}

function RoboClassico({ humor, acenando, largura, correndo }: { humor: HumorRobo; acenando: boolean; largura: number; correndo?: boolean }) {
  const c = CORES[humor];
  const pensa = humor === "pensativo";
  return (
    <svg data-robo-svg data-robo-humor={humor} viewBox="0 0 120 150" width={largura} height={(largura * 150) / 120} role="img" aria-label="Robozinho de tarefas" className={correndo ? "pers-corre" : "robo-flutua"}>
      {/* sombra no chão */}
      <ellipse cx="60" cy="144" rx="26" ry="4" fill="#000" opacity="0.25" className="robo-sombra" />
      {/* antena */}
      <line x1="60" y1="22" x2="60" y2="10" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
      <circle cx="60" cy="8" r="5.5" fill={c.corpo} className="robo-antena" />
      <circle cx="60" cy="8" r="2" fill={c.brilho} />
      {/* braço parado (direita da tela) */}
      <g className="pers-braco pers-braco-d" style={{ transformOrigin: "99px 80px", transformBox: "view-box" as any }}>
        <rect x="95" y="78" width="9" height="28" rx="4.5" fill="#cbd5e1" transform="rotate(-8 99 80)" />
        <circle cx="102" cy="108" r="6" fill="#e2e8f0" />
      </g>
      {/* corpo */}
      <rect x="34" y="72" width="52" height="46" rx="14" fill="#e2e8f0" />
      <rect x="34" y="72" width="52" height="46" rx="14" fill="none" stroke="#94a3b8" strokeWidth="2" />
      <rect x="46" y="84" width="28" height="18" rx="6" fill="#0f172a" />
      <circle cx="54" cy="93" r="3" fill={c.corpo} className="robo-luz" />
      <circle cx="62" cy="93" r="3" fill={c.brilho} className="robo-luz robo-luz2" />
      <circle cx="70" cy="93" r="3" fill={c.corpo} className="robo-luz robo-luz3" />
      <rect x="48" y="108" width="24" height="3" rx="1.5" fill="#94a3b8" />
      {/* pernas */}
      <g className="pers-perna pers-perna-e" style={{ transformOrigin: "49px 116px", transformBox: "view-box" as any }}>
        <rect x="44" y="116" width="10" height="16" rx="5" fill="#94a3b8" />
        <ellipse cx="49" cy="133" rx="9" ry="5" fill="#64748b" />
      </g>
      <g className="pers-perna pers-perna-d" style={{ transformOrigin: "71px 116px", transformBox: "view-box" as any }}>
        <rect x="66" y="116" width="10" height="16" rx="5" fill="#94a3b8" />
        <ellipse cx="71" cy="133" rx="9" ry="5" fill="#64748b" />
      </g>
      {/* cabeça */}
      <rect x="24" y="22" width="72" height="54" rx="22" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="2" />
      <rect x="32" y="32" width="56" height="34" rx="15" fill="#0f172a" />
      <g className="robo-olhos">
        <ellipse cx="48" cy="48" rx="6.5" ry="8" fill={c.olho} />
        <ellipse cx="72" cy="48" rx="6.5" ry="8" fill={c.olho} />
        {/* feliz: olha para frente; pensativo: olha para cima e para o lado */}
        <circle cx={pensa ? 51 : 49.5} cy={pensa ? 43.5 : 46} r="2.4" fill={c.corpo} />
        <circle cx={pensa ? 75 : 73.5} cy={pensa ? 43.5 : 46} r="2.4" fill={c.corpo} />
      </g>
      {pensa
        ? <path d="M53 61 Q58 59 62 61 T69 60" fill="none" stroke={c.olho} strokeWidth="2.4" strokeLinecap="round" />
        : <path d="M52 58 Q60 66 68 58" fill="none" stroke={c.olho} strokeWidth="2.4" strokeLinecap="round" />}
      {/* bochechas */}
      <circle cx="37" cy="58" r="3" fill={c.corpo} opacity="0.55" />
      <circle cx="83" cy="58" r="3" fill={c.corpo} opacity="0.55" />
      {/* orelhas */}
      <rect x="17" y="40" width="7" height="16" rx="3.5" fill="#94a3b8" />
      <rect x="96" y="40" width="7" height="16" rx="3.5" fill="#94a3b8" />
      {/* balõezinhos de pensamento (só pensativo) */}
      {pensa && (<g fill={c.brilho}>
        <circle cx="100" cy="24" r="2" className="robo-pensa" />
        <circle cx="107" cy="16" r="3" className="robo-pensa robo-pensa2" />
        <circle cx="114" cy="6" r="4" className="robo-pensa robo-pensa3" />
      </g>)}
      {/* braço que acena (só feliz; ombro em 30,82); correndo: braço solto que balança */}
      {correndo ? (
        <g className="pers-braco pers-braco-e" style={{ transformOrigin: "30px 82px", transformBox: "view-box" as any }}>
          <rect x="18" y="76" width="9" height="30" rx="4.5" fill="#cbd5e1" transform="rotate(8 22 80)" />
          <circle cx="21" cy="108" r="6" fill="#e2e8f0" />
        </g>
      ) : (
      <g className={acenando && !pensa ? "robo-braco-acena" : ""} style={{ transformOrigin: "30px 82px", transformBox: "view-box" as any }}>
        <rect x="18" y={pensa ? 76 : 52} width="9" height={pensa ? 30 : 32} rx="4.5" fill="#cbd5e1" transform={pensa ? "rotate(8 22 80)" : undefined} />
        {!pensa && (<>
          <circle cx="22.5" cy="50" r="7" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
          <rect x="19" y="43" width="2.6" height="6" rx="1.3" fill="#94a3b8" />
          <rect x="22.2" y="42" width="2.6" height="7" rx="1.3" fill="#94a3b8" />
          <rect x="25.4" y="43" width="2.6" height="6" rx="1.3" fill="#94a3b8" />
        </>)}
        {pensa && <circle cx="21" cy="108" r="6" fill="#e2e8f0" />}
      </g>)}
    </svg>
  );
}

/** Só a cabeça do robô (ícone do botão do assistente). */
export function RoboCabeca({ humor = "feliz", tamanho = 32, avatar }: { humor?: HumorRobo; tamanho?: number; avatar?: AvatarId }) {
  const escolhido = useAvatarRobo(), qual = avatar ?? escolhido;
  if (qual !== "robo") return <PersonagemCabeca avatar={qual} humor={humor} tamanho={tamanho} />;
  const c = CORES[humor];
  return (
    <svg viewBox="14 0 92 80" width={tamanho} height={(tamanho * 80) / 92} aria-hidden>
      <line x1="60" y1="22" x2="60" y2="10" stroke="#cbd5e1" strokeWidth="3" strokeLinecap="round" />
      <circle cx="60" cy="8" r="5.5" fill={c.brilho} className="robo-antena" />
      <rect x="17" y="40" width="7" height="16" rx="3.5" fill="#cbd5e1" />
      <rect x="96" y="40" width="7" height="16" rx="3.5" fill="#cbd5e1" />
      <rect x="24" y="22" width="72" height="54" rx="22" fill="#f8fafc" />
      <rect x="32" y="32" width="56" height="34" rx="15" fill="#0f172a" />
      <g className="robo-olhos">
        <ellipse cx="48" cy="48" rx="6.5" ry="8" fill={c.olho} />
        <ellipse cx="72" cy="48" rx="6.5" ry="8" fill={c.olho} />
        <circle cx="49.5" cy="46" r="2.4" fill={c.corpo} />
        <circle cx="73.5" cy="46" r="2.4" fill={c.corpo} />
      </g>
      <path d="M52 58 Q60 66 68 58" fill="none" stroke={c.olho} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export const ESTILO_ROBO = `
@keyframes robo-flutua { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
@keyframes robo-acena { 0%,100% { transform: rotate(0deg) } 25% { transform: rotate(-28deg) } 50% { transform: rotate(8deg) } 75% { transform: rotate(-24deg) } }
@keyframes robo-pisca { 0%,92%,100% { transform: scaleY(1) } 95% { transform: scaleY(0.08) } }
@keyframes robo-pulsa { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
@keyframes robo-pensa { 0%,100% { opacity: .25 } 50% { opacity: 1 } }
@keyframes robo-entra { from { transform: translateX(140%) } to { transform: translateX(0) } }
@keyframes robo-balao { from { opacity: 0; transform: translateY(8px) scale(.92) } to { opacity: 1; transform: translateY(0) scale(1) } }
@keyframes robo-sombra { 0%,100% { transform: scaleX(1); opacity:.25 } 50% { transform: scaleX(.8); opacity:.15 } }
.robo-flutua { animation: robo-flutua 2.6s ease-in-out infinite; overflow: visible }
.robo-braco-acena { animation: robo-acena 1.1s ease-in-out infinite }
.robo-rabo { animation: robo-acena 1.3s ease-in-out infinite }
.robo-olhos { transform-origin: 60px 48px; transform-box: view-box; animation: robo-pisca 4s infinite }
.robo-antena { animation: robo-pulsa 1.2s ease-in-out infinite }
.robo-luz { animation: robo-pulsa 1.4s ease-in-out infinite }
.robo-pensa { animation: robo-pensa 1.8s ease-in-out infinite } .robo-pensa2 { animation-delay: .3s } .robo-pensa3 { animation-delay: .6s }
.robo-luz2 { animation-delay: .25s } .robo-luz3 { animation-delay: .5s }
.robo-sombra { transform-origin: 60px 144px; transform-box: view-box; animation: robo-sombra 2.6s ease-in-out infinite }
.robo-entra { animation: robo-entra .6s cubic-bezier(.2,1.2,.4,1) both }
.robo-balao { animation: robo-balao .35s ease-out .5s both }
@media (prefers-reduced-motion: reduce) {
  .robo-flutua,.robo-braco-acena,.robo-rabo,.robo-olhos,.robo-antena,.robo-luz,.robo-pensa,.robo-sombra,.robo-entra,.robo-balao { animation: none !important }
}`;

export default function RoboTarefas() {
  const router = useRouter();
  const pathname = usePathname();
  const [visivel, setVisivel] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [fala, setFala] = useState("");
  const [humor, setHumor] = useState<HumorRobo>("feliz");
  const [qtd, setQtd] = useState(0);
  const emCursoRef = useRef(false);
  const timerFechar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abertoEm = useRef(Date.now());
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  const fechar = useCallback((adiarMin?: number) => {
    if (timerFechar.current) { clearTimeout(timerFechar.current); timerFechar.current = null; }
    setSaindo(true);
    setTimeout(() => { setVisivel(false); setSaindo(false); emCursoRef.current = false; }, 400);
    const e = lerEmail();
    if (e && adiarMin) { try { localStorage.setItem(CHAVE_ULTIMA(e), String(Date.now() + adiarMin * 60000)); } catch { /* ignora */ } }
  }, []);

  /** Lê as tarefas do usuário logado e, se houver pendência, mostra o robô. `forcar` ignora liga/desliga e intervalo (botão de teste). */
  const tentar = useCallback(async (forcar = false) => {
    if (emCursoRef.current) return;
    const email = lerEmail();
    if (!email || (pathRef.current === "/login" || pathRef.current === "/definir-senha")) return;
    if (!forcar && document.visibilityState !== "visible") return;
    if (!forcar && document.querySelector("[data-robo-assistente-painel]")) return;   // a conversa está aberta: não interrompe
    if (document.querySelector("[data-popup-alerta], [data-bloqueio-tarefa-vencida]")) return;   // não atropela o pop-up de alerta nem a trava de tarefa vencida
    emCursoRef.current = true;
    try {
      let ativo = true;
      let intervaloMin = INTERVALO_PADRAO_MIN;
      try {
        const { data } = await supabase.from("config_regras_tiny").select("campo, coluna").in("campo", [CAMPO_ROBO_ATIVO, CAMPO_ROBO_INTERVALO]);
        (data || []).forEach((r: any) => {
          if (r.campo === CAMPO_ROBO_ATIVO) ativo = String(r.coluna) !== "0";
          if (r.campo === CAMPO_ROBO_INTERVALO && Number(r.coluna) >= 5) intervaloMin = Math.min(480, Number(r.coluna));
        });
      } catch { /* sem config: usa o padrão */ }
      if (!forcar) {
        if (!ativo) { emCursoRef.current = false; return; }
        let proxima = 0;
        try { proxima = Number(localStorage.getItem(CHAVE_ULTIMA(email)) || 0); } catch { /* ignora */ }
        // "ultima" guarda a hora em que o robô pode voltar (agora + intervalo, ou mais, se a pessoa dispensou)
        if (proxima && Date.now() < proxima) { emCursoRef.current = false; return; }
      }
      const [tarefas, conclusoes, adiamentos] = await Promise.all([
        buscarTudo("home_tarefas", "*"), buscarTudo("home_tarefas_conclusoes", "*"), buscarTudo("home_tarefas_adiamentos", "*").catch(() => [] as any[]),
      ]);
      const agora = new Date();
      // tarefa vencida de prazo já trava o app inteiro: o robô não repete o recado em cima do painel
      if (!forcar && tarefasTravando(tarefas as any[], email, conclusoes as Conclusao[], adiamentos as Adiamento[], agora).length) { emCursoRef.current = false; return; }
      const pend: TarefaPendente[] = tarefasPendentes(tarefas as any[], email, conclusoes as Conclusao[], adiamentos as Adiamento[], agora);
      if (!pend.length) {
        if (!forcar) { try { localStorage.setItem(CHAVE_ULTIMA(email), String(Date.now() + intervaloMin * 60000)); } catch { /* ignora */ } emCursoRef.current = false; return; }
      }
      const nome = nomeDeExibicao(email).split(" ")[0] || "";
      setFala(falaDoRobo(pend, Math.floor(Math.random() * 3), Math.random() < 0.4 ? nome : ""));
      setHumor(pend.length ? humorDe(pend[0].urgencia) : "feliz");
      setQtd(pend.length);
      setSaindo(false);
      setVisivel(true);
      // volta daqui a "intervalo" (mais devagar quando só há tarefas ainda longe do prazo)
      const fator = pend.length && (pend[0].urgencia === "atrasada" || pend[0].urgencia === "hoje") ? 1 : 2;
      try { localStorage.setItem(CHAVE_ULTIMA(email), String(Date.now() + intervaloMin * fator * 60000)); } catch { /* ignora */ }
      if (timerFechar.current) clearTimeout(timerFechar.current);
      timerFechar.current = setTimeout(() => fechar(), FALA_MS);
    } catch {
      emCursoRef.current = false;
    }
  }, [fechar]);

  useEffect(() => {
    const primeira = setTimeout(() => { tentar(); }, PRIMEIRA_VEZ_MS);
    const i = setInterval(() => { tentar(); }, VERIFICA_MS);
    const teste = () => { tentar(true); };
    window.addEventListener(EVENTO_ROBO_TESTAR, teste);
    const painel = () => { if (emCursoRef.current) fechar(); };
    window.addEventListener(EVENTO_ROBO_PAINEL, painel);
    return () => { clearTimeout(primeira); clearInterval(i); window.removeEventListener(EVENTO_ROBO_TESTAR, teste); window.removeEventListener(EVENTO_ROBO_PAINEL, painel); if (timerFechar.current) clearTimeout(timerFechar.current); };
  }, [tentar, fechar]);

  if (!visivel || (pathname === "/login" || pathname === "/definir-senha")) return null;
  const c = CORES[humor];
  return (
    <>
      <style>{ESTILO_ROBO}</style>
      <div data-robo-tarefas data-humor={humor} role="status" aria-live="polite"
        className={`fixed bottom-3 right-24 z-[9500] flex items-end gap-1 pointer-events-none ${saindo ? "opacity-0 translate-x-24 transition-all duration-300" : "robo-entra"}`}>
        <div data-robo-balao className="robo-balao pointer-events-auto relative mb-16 max-w-[260px] rounded-2xl rounded-br-sm border bg-slate-900 p-3 shadow-2xl"
          style={{ borderColor: c.corpo }}>
          <div className="text-[9px] font-black uppercase tracking-wider mb-1" style={{ color: c.corpo }}>
            {c.rotulo}
          </div>
          <p data-robo-fala className="text-xs text-slate-100 leading-snug">{fala}</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {qtd > 0 && (
              <button type="button" data-robo-ver onClick={() => { fechar(); router.push("/inicio"); }}
                className="flex-1 rounded-lg text-[11px] font-bold py-1.5 text-slate-950 cursor-pointer" style={{ background: c.corpo }}>Ver tarefas</button>
            )}
            <button type="button" data-robo-conversar onClick={() => { fechar(); window.dispatchEvent(new Event(EVENTO_ROBO_ABRIR)); }}
              className="rounded-lg border border-slate-700 text-slate-300 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">Conversar</button>
            <button type="button" data-robo-depois onClick={() => fechar(90)}
              className="rounded-lg border border-slate-700 text-slate-400 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">Mais tarde</button>
          </div>
          <button type="button" data-robo-fechar aria-label="Fechar" onClick={() => fechar()} className="absolute top-1 right-1.5 text-slate-500 hover:text-white text-xs cursor-pointer">✕</button>
        </div>
        <div className="pointer-events-none"><RoboSvg humor={humor} acenando /></div>
      </div>
    </>
  );
}
