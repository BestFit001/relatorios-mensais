"use client";
// Cantinho da tela com o que está rodando agora (planilha, fotos, imagens, envio ao Tiny): o que é, há quanto tempo e, quando dá, quanto falta.
import { useEffect, useState } from "react";
import { fecharTarefa, useTarefas, type Tarefa } from "../../lib/tarefasEmAndamento";

const duracao = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, "0")}s`; };

function Linha({ t, agora }: { t: Tarefa; agora: number }) {
  const fim = t.fim ?? agora; const gasto = fim - t.inicio;
  const pct = t.total ? Math.min(100, Math.round(((t.feito || 0) / t.total) * 100)) : null;
  const falta = t.estado === "rodando" && t.total && (t.feito || 0) > 0 ? ((gasto / (t.feito as number)) * (t.total - (t.feito as number))) : null;
  const demorando = t.estado === "rodando" && gasto > 30000;
  return (
    <div data-tarefa={t.id} data-estado={t.estado} className="px-3 py-2.5 border-t border-slate-800 first:border-t-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 w-4 text-center">
          {t.estado === "rodando" ? <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-purple-400 border-t-transparent animate-spin" /> : t.estado === "ok" ? <span className="text-emerald-400">✓</span> : <span className="text-rose-400">!</span>}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex justify-between gap-2 text-xs font-bold text-slate-100"><span className="truncate">{t.rotulo}</span><span className="font-mono font-normal text-slate-400 shrink-0">{duracao(gasto)}</span></div>
          {t.detalhe && <div className={`text-[11px] mt-0.5 break-words ${t.estado === "erro" ? "text-rose-300" : "text-slate-400"}`}>{t.detalhe}</div>}
          {t.estado === "rodando" && (
            <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={pct ?? undefined}>
              {pct === null ? <div className="h-full w-1/3 rounded-full bg-purple-500 painel-tarefas-vai" /> : <div className="h-full rounded-full bg-purple-500 transition-all" style={{ width: `${pct}%` }} />}
            </div>
          )}
          {t.estado === "rodando" && (pct !== null || demorando) && (
            <div className="text-[10px] text-slate-500 mt-1">
              {pct !== null && `${t.feito || 0} de ${t.total}`}{falta !== null && ` · faltam ~${duracao(falta)}`}
              {demorando && <span className="block text-amber-300">Está demorando, mas continua trabalhando. Não feche nem atualize a página.</span>}
            </div>
          )}
        </div>
        {t.estado === "erro" && <button type="button" onClick={() => fecharTarefa(t.id)} aria-label="Fechar" className="text-slate-500 hover:text-slate-200 text-xs cursor-pointer">✕</button>}
      </div>
    </div>
  );
}

export default function PainelTarefas() {
  const tarefas = useTarefas();
  const [aberto, setAberto] = useState(true);
  const [agora, setAgora] = useState(() => Date.now());
  const rodando = tarefas.filter((t) => t.estado === "rodando").length;

  useEffect(() => { if (!tarefas.some((t) => t.estado === "rodando")) return; const i = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(i); }, [tarefas]);
  // enquanto algo roda, o navegador pergunta antes de fechar/recarregar a aba (perderia o trabalho)
  useEffect(() => {
    if (!rodando) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f);
  }, [rodando]);

  if (!tarefas.length) return null;
  return (
    <div data-painel-tarefas className="fixed bottom-24 right-6 z-40 w-72 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-700 bg-slate-900/95 shadow-2xl backdrop-blur text-slate-100">
      <style>{`@keyframes painel-tarefas-vai{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}.painel-tarefas-vai{animation:painel-tarefas-vai 1.2s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.painel-tarefas-vai{animation:none;width:100%}}`}</style>
      <button type="button" onClick={() => setAberto((a) => !a)} aria-expanded={aberto} data-painel-tarefas-alternar
        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold cursor-pointer text-left">
        {rodando ? <span className="inline-block w-3 h-3 rounded-full border-2 border-purple-400 border-t-transparent animate-spin" /> : <span className="text-emerald-400">✓</span>}
        <span className="flex-1">{rodando ? `${rodando} em andamento` : "Concluído"}</span>
        <span className="text-slate-500">{aberto ? "▾" : "▴"}</span>
      </button>
      {aberto && <div className="max-h-72 overflow-y-auto border-t border-slate-800">{tarefas.map((t) => <Linha key={t.id} t={t} agora={agora} />)}</div>}
    </div>
  );
}
