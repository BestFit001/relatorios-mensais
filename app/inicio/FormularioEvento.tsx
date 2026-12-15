"use client";
// Formulário do calendário da tela inicial: novo evento, novas férias (início e fim) ou edição/exclusão de um deles.
import React, { useEffect, useRef, useState } from "react";
import { diasDoPeriodo, validarEvento, type EventoCal } from "../../lib/eventosCalendario";

const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";
const rotulo = "text-[10px] font-bold uppercase text-slate-500 space-y-1 block";

export default function FormularioEvento({ inicial, admin, pessoas, salvando, erroServidor, onSalvar, onCancelar, onExcluir }: {
  inicial: EventoCal; admin: boolean; pessoas: { email: string; nome: string }[]; salvando: boolean; erroServidor?: string;
  onSalvar: (e: EventoCal) => void; onCancelar: () => void; onExcluir?: () => void;
}) {
  const [f, setF] = useState<EventoCal>(inicial);
  const [erros, setErros] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const editando = !!inicial.id;
  const ferias = f.tipo === "ferias";
  useEffect(() => { formRef.current?.querySelector<HTMLInputElement>("[data-f-titulo], [data-f-inicio]")?.focus(); }, []);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !salvando) onCancelar(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [salvando, onCancelar]);
  const set = <K extends keyof EventoCal>(k: K, v: EventoCal[K]) => setF((x) => ({ ...x, [k]: v }));
  // mudou o início e o fim ficou antes: leva o fim junto
  const mudarInicio = (v: string) => setF((x) => ({ ...x, data_inicio: v, data_fim: !x.data_fim || x.data_fim < v ? v : x.data_fim }));
  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const ps = validarEvento(f); setErros(ps);
    if (!ps.length) onSalvar(f);
  }
  const dias = f.data_inicio && f.data_fim && f.data_fim >= f.data_inicio ? diasDoPeriodo(f) : 0;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center overflow-y-auto p-4" data-formulario-evento role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !salvando) onCancelar(); }}>
      <form ref={formRef} noValidate onSubmit={enviar} className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-black text-white">{editando ? (ferias ? "Editar férias" : "Editar evento") : ferias ? "🏖️ Registrar férias" : "🗓️ Novo evento"}</h3>
          <button type="button" onClick={onCancelar} disabled={salvando} aria-label="Fechar" className="text-slate-400 hover:text-white cursor-pointer">✕</button>
        </div>
        {!editando && (
          <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 w-fit">
            {(["evento", "ferias"] as const).map((t) => (
              <button key={t} type="button" data-f-tipo={t} onClick={() => set("tipo", t)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${f.tipo === t ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"}`}>{t === "evento" ? "Evento" : "Férias"}</button>
            ))}
          </div>
        )}
        {admin ? (
          <label className={rotulo}>Pessoa
            <select data-f-pessoa value={f.email} onChange={(e) => set("email", e.target.value)} className={campo}>
              {pessoas.map((p) => <option key={p.email} value={p.email}>{p.nome}</option>)}
            </select>
          </label>
        ) : (
          <p className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-900/60 rounded-lg px-3 py-2">
            {ferias ? "As férias aparecem no calendário de toda a equipe." : "O evento aparece só para você e os administradores."}
          </p>
        )}
        {!ferias && (
          <label className={rotulo}>Título
            <input data-f-titulo value={f.titulo} onChange={(e) => set("titulo", e.target.value)} placeholder="Ex.: Reunião com a Shopee" maxLength={120} className={campo} />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className={rotulo}>{ferias ? "Primeiro dia das férias" : "Data"}
            <input data-f-inicio type="date" value={f.data_inicio} onChange={(e) => mudarInicio(e.target.value)} className={campo} />
          </label>
          <label className={rotulo}>{ferias ? "Último dia das férias" : "Até (opcional)"}
            <input data-f-fim type="date" value={f.data_fim} min={f.data_inicio || undefined} onChange={(e) => set("data_fim", e.target.value)} className={campo} />
          </label>
        </div>
        {ferias && dias > 0 && <p data-f-dias className="text-xs text-amber-300">{dias} dia(s) corridos de férias.</p>}
        {!ferias && (
          <label className={rotulo}>Hora (opcional)
            <input data-f-hora type="time" value={(f.hora || "").slice(0, 5)} onChange={(e) => set("hora", e.target.value || null)} className={campo} />
          </label>
        )}
        <label className={rotulo}>{ferias ? "Observação (opcional)" : "Descrição (opcional)"}
          <textarea data-f-descricao value={f.descricao || ""} onChange={(e) => set("descricao", e.target.value)} rows={3} maxLength={1000} placeholder={ferias ? "Ex.: volto dia 5; fulano cobre meus canais" : ""} className={campo} />
        </label>
        {(erros.length > 0 || erroServidor) && (
          <ul data-f-erros className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2 space-y-0.5 list-disc list-inside">
            {erros.map((e) => <li key={e}>{e}</li>)}{erroServidor && <li>{erroServidor}</li>}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>{onExcluir && <button type="button" data-f-excluir onClick={onExcluir} disabled={salvando} className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-950/80 text-rose-300 hover:bg-rose-900 cursor-pointer disabled:opacity-40">Excluir</button>}</div>
          <div className="flex gap-2">
            <button type="button" onClick={onCancelar} disabled={salvando} className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer">Cancelar</button>
            <button type="submit" data-f-salvar disabled={salvando} className="px-5 py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer disabled:opacity-40">{salvando ? "Salvando…" : "Salvar"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
