"use client";
// Configuração do robozinho de tarefas (Área do gestor > Tarefas e configurações): liga/desliga, de quanto em quanto tempo ele aparece
// e um botão para ver o robô agora. Grava em config_regras_tiny (campos robo_tarefas_ativo e robo_tarefas_intervalo).
import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { CAMPO_ROBO_ATIVO, CAMPO_ROBO_IA, CAMPO_ROBO_INTERVALO, EVENTO_ROBO_TESTAR, INTERVALO_PADRAO_MIN, RoboSvg } from "./RoboTarefas";

const OPCOES = [15, 30, 45, 60, 90, 120];

export default function RoboTarefasConfig() {
  const [ativo, setAtivo] = useState(true);
  const [intervalo, setIntervalo] = useState(INTERVALO_PADRAO_MIN);
  const [iaAtiva, setIaAtiva] = useState(true);
  const [iaConfigurada, setIaConfigurada] = useState<boolean | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    supabase.from("config_regras_tiny").select("campo, coluna").in("campo", [CAMPO_ROBO_ATIVO, CAMPO_ROBO_INTERVALO, CAMPO_ROBO_IA]).then(({ data }) => {
      (data || []).forEach((r: any) => {
        if (r.campo === CAMPO_ROBO_ATIVO) setAtivo(String(r.coluna) !== "0");
        if (r.campo === CAMPO_ROBO_INTERVALO && Number(r.coluna) >= 5) setIntervalo(Number(r.coluna));
        if (r.campo === CAMPO_ROBO_IA) setIaAtiva(String(r.coluna) !== "0");
      });
    });
    fetch("/api/ia-status").then((r) => r.json()).then((j) => setIaConfigurada(!!j?.configurada)).catch(() => setIaConfigurada(null));
  }, []);

  const salvar = async (campo: string, valor: string) => {
    const { error } = await supabase.from("config_regras_tiny").upsert({ campo, coluna: valor }, { onConflict: "campo" });
    setMsg(error ? "Não consegui salvar: " + error.message : "Salvo.");
    setTimeout(() => setMsg(""), 2500);
  };

  return (
    <div data-robo-config className="mt-5 pt-4 border-t border-slate-800">
      <div className="flex items-start gap-4">
        <div className="shrink-0"><RoboSvg humor="feliz" acenando={ativo} largura={64} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-black text-cyan-300 uppercase tracking-wider mb-1">🤖 Robozinho de tarefas</h3>
          <p className="text-[10px] text-slate-500 mb-3">
            De tempos em tempos o robô aparece no canto da tela de cada analista lembrando, com jeitinho, das tarefas dele que vencem hoje, amanhã, nos próximos 3 dias ou que ainda estão abertas. Ele fica feliz quando está tudo no prazo e pensativo quando uma tarefa já passou da data, sempre em tom gentil: não cobra, não compara pessoas e não mostra quantas tarefas cada um tem atrasadas.
            Quem não tem pendência não é incomodado, e ele não aparece enquanto o painel de tarefa vencida estiver travando o app.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input data-robo-ativo type="checkbox" checked={ativo} onChange={(e) => { setAtivo(e.target.checked); salvar(CAMPO_ROBO_ATIVO, e.target.checked ? "1" : "0"); }} />
              Robô ligado
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              Aparece a cada
              <select data-robo-intervalo value={intervalo} disabled={!ativo}
                onChange={(e) => { const v = Number(e.target.value); setIntervalo(v); salvar(CAMPO_ROBO_INTERVALO, String(v)); }}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-cyan-500 disabled:opacity-40">
                {(OPCOES.includes(intervalo) ? OPCOES : [...OPCOES, intervalo].sort((a, b) => a - b)).map((m) => (
                  <option key={m} value={m}>{m < 60 ? `${m} minutos` : m === 60 ? "1 hora" : m % 60 === 0 ? `${m / 60} horas` : `${m} minutos`}</option>
                ))}
              </select>
            </label>
            <button type="button" data-robo-testar onClick={() => window.dispatchEvent(new Event(EVENTO_ROBO_TESTAR))}
              className="rounded-lg border border-cyan-700 text-cyan-300 hover:text-white text-[11px] font-bold px-3 py-1.5 cursor-pointer">Ver o robô agora</button>
            {msg && <span data-robo-msg className="text-[11px] text-slate-400">{msg}</span>}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-800/70">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input data-robo-ia-ativa type="checkbox" checked={iaAtiva} onChange={(e) => { setIaAtiva(e.target.checked); salvar(CAMPO_ROBO_IA, e.target.checked ? "1" : "0"); }} />
              Assistente com IA ligado (botão do robô acima do chat)
            </label>
            <p className="text-[10px] text-slate-500 mt-1">
              Cada analista pergunta sobre os números dos próprios canais (faturamento, crescimento, itens que mais venderam, tarefas e cadastros) e recebe uma vez por semana uma mensagem de parabéns com o que fez. Quem tem acesso total consulta todos os canais.
            </p>
            {iaConfigurada === false && <p data-robo-ia-sem-chave className="text-[11px] text-amber-300 mt-1">A chave da IA ainda não está configurada no servidor (variável ANTHROPIC_API_KEY no Vercel), então o assistente não responde.</p>}
          </div>
          <p className="text-[10px] text-slate-600 mt-2">Quando o analista clica em “Mais tarde”, o robô só volta depois de 1h30. O botão acima mostra o robô com as suas próprias tarefas.</p>
        </div>
      </div>
    </div>
  );
}
