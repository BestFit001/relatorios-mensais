"use client";
// "Nova tarefa para mim" (aba Início > Tarefas): a pessoa coloca uma tarefa só para si — fixa (com data) ou cíclica (diária, semanal, mensal).
import React, { useEffect, useRef, useState } from "react";
import { FORM_TAREFA_PROPRIA_VAZIO, NOME_DIA, validarTarefaPropria, type FormTarefaPropria } from "../../lib/tarefasPessoais";

const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";
const rotulo = "text-[10px] font-bold uppercase text-slate-500 space-y-1 block";

export default function FormularioMinhaTarefa({ inicial, editando, salvando, erroServidor, onSalvar, onCancelar }: {
  inicial?: FormTarefaPropria; editando: boolean; salvando: boolean; erroServidor?: string;
  onSalvar: (f: FormTarefaPropria) => void; onCancelar: () => void;
}) {
  const [f, setF] = useState<FormTarefaPropria>(inicial || FORM_TAREFA_PROPRIA_VAZIO);
  const [erros, setErros] = useState<string[]>([]);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLInputElement>("[data-mt-titulo]")?.focus(); }, []);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !salvando) onCancelar(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [salvando, onCancelar]);
  const set = <K extends keyof FormTarefaPropria>(k: K, v: FormTarefaPropria[K]) => setF((x) => ({ ...x, [k]: v }));
  const enviar = (e: React.FormEvent) => { e.preventDefault(); const ps = validarTarefaPropria(f); setErros(ps); if (!ps.length) onSalvar(f); };
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center overflow-y-auto p-4" data-formulario-minha-tarefa role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !salvando) onCancelar(); }}>
      <form ref={ref} noValidate onSubmit={enviar} className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-black text-white">{editando ? "✏️ Editar minha tarefa" : "➕ Nova tarefa para mim"}</h3>
          <button type="button" onClick={onCancelar} disabled={salvando} aria-label="Fechar" className="text-slate-400 hover:text-white cursor-pointer">✕</button>
        </div>
        <p className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-900/60 rounded-lg px-3 py-2">Essa tarefa é só sua: você a conclui ou exclui quando quiser, e o administrador também a enxerga.</p>
        <label className={rotulo}>Título
          <input data-mt-titulo value={f.titulo} onChange={(e) => set("titulo", e.target.value)} maxLength={140} placeholder="Ex.: Conferir preços da Shopee" className={campo} />
        </label>
        <label className={rotulo}>Descrição (opcional)
          <textarea data-mt-descricao value={f.descricao} onChange={(e) => set("descricao", e.target.value)} rows={3} maxLength={1000} className={campo + " resize-y"} />
        </label>
        <div>
          <span className={rotulo}>Tipo da tarefa</span>
          <div className="flex bg-slate-950 border border-slate-700 rounded-lg p-1 w-fit mt-1">
            {([["prazo", "📅 Fixa (com data)"], ["ciclica", "🔁 Cíclica (renova sozinha)"]] as const).map(([k, nome]) => (
              <button key={k} type="button" data-mt-tipo={k} onClick={() => set("tipo", k)} className={`px-4 py-2 rounded-md text-[11px] font-bold cursor-pointer ${f.tipo === k ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`}>{nome}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={rotulo}>Prioridade
            <select data-mt-prioridade value={f.prioridade} onChange={(e) => set("prioridade", e.target.value as FormTarefaPropria["prioridade"])} className={campo + " cursor-pointer"}>
              <option>Alta</option><option>Média</option><option>Baixa</option>
            </select>
          </label>
          {f.tipo === "prazo" ? (
            <label className={rotulo}>Data de entrega
              <input data-mt-data type="date" value={f.data_entrega} onChange={(e) => set("data_entrega", e.target.value)} className={campo} />
            </label>
          ) : (
            <label className={rotulo}>Repetir
              <select data-mt-ciclo value={f.ciclo} onChange={(e) => set("ciclo", e.target.value as FormTarefaPropria["ciclo"])} className={campo + " cursor-pointer"}>
                <option value="diaria">Todo dia útil</option><option value="semanal">Toda semana</option><option value="mensal">Todo mês (1º dia útil)</option>
              </select>
            </label>
          )}
          {f.tipo === "ciclica" && f.ciclo === "semanal" && (
            <label className={rotulo}>Renova toda
              <select data-mt-dia value={f.ciclo_dia_semana} onChange={(e) => set("ciclo_dia_semana", Number(e.target.value))} className={campo + " cursor-pointer"}>
                {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{NOME_DIA(d)}</option>)}
              </select>
            </label>
          )}
          <label className={rotulo}>Horário limite (opcional)
            <input data-mt-hora type="time" value={f.hora_entrega} onChange={(e) => set("hora_entrega", e.target.value)} className={campo} />
          </label>
        </div>
        {f.hora_entrega && (
          <div className="flex items-end gap-2">
            <label className={rotulo + " flex-1"}>Avisar antes do horário
              <input data-mt-aviso type="number" min={1} step="any" value={f.avisoValor} onChange={(e) => set("avisoValor", e.target.value)} className={campo} />
            </label>
            <select data-mt-aviso-un value={f.avisoUnidade} onChange={(e) => set("avisoUnidade", e.target.value as FormTarefaPropria["avisoUnidade"])} className={campo + " !w-auto cursor-pointer"}>
              <option value="1">minutos</option><option value="60">horas</option><option value="1440">dias</option>
            </select>
          </div>
        )}
        {f.tipo === "ciclica" && <p className="text-[10px] text-slate-500">Volta como pendente nos dias úteis (segunda a sexta, sem feriados) e fica de folga no fim de semana e nos feriados.</p>}
        {(erros.length > 0 || erroServidor) && (
          <ul data-mt-erros className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">
            {erros.map((e) => <li key={e}>{e}</li>)}{erroServidor && <li>{erroServidor}</li>}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancelar} disabled={salvando} className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">Cancelar</button>
          <button type="submit" data-mt-salvar disabled={salvando} className="px-5 py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer disabled:opacity-40">{salvando ? "Salvando…" : editando ? "Salvar" : "Criar tarefa"}</button>
        </div>
      </form>
    </div>
  );
}
