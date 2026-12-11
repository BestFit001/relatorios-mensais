"use client";
// Formulário para criar ou editar uma data comercial à mão (sem planilha). Só para administradores.
import React, { useEffect, useRef, useState } from "react";
import { STATUS, TIPOS, ehMarketplace, validarDataComercial, type DataComercial } from "../../lib/datasComerciais";

const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500";
const rotulo = "text-[10px] font-bold uppercase text-slate-500 space-y-1 block";

export default function FormularioData({ inicial, outras, canaisValidos, admin, donos, salvando, onSalvar, onCancelar, onExcluir }: {
  inicial: DataComercial; outras: DataComercial[]; canaisValidos: string[]; admin: boolean; donos: { email: string; nome: string }[]; salvando: boolean;
  onSalvar: (d: DataComercial) => void; onCancelar: () => void; onExcluir?: () => void;
}) {
  const [f, setF] = useState<DataComercial>(inicial);
  const [erros, setErros] = useState<string[]>([]);
  const primeiro = useRef<HTMLInputElement>(null);
  const editando = !!inicial.id;
  useEffect(() => { primeiro.current?.focus(); }, []);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !salvando) onCancelar(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [salvando, onCancelar]);
  const set = <K extends keyof DataComercial>(k: K, v: DataComercial[K]) => setF((x) => ({ ...x, [k]: v }));
  const alternar = (c: string) => set("canais", f.canais.includes(c) ? f.canais.filter((x) => x !== c) : canaisValidos.filter((x) => x === c || f.canais.includes(x)));
  const atalho = (lista: string[]) => set("canais", lista);
  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const limpo: DataComercial = { ...f, nome: f.nome.trim(), observacao: f.observacao.trim(), data_fim: f.data_fim && f.data_fim !== f.data ? f.data_fim : null };
    const ps = validarDataComercial(limpo, outras); setErros(ps); if (!ps.length) onSalvar(limpo);
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center overflow-y-auto p-4" data-formulario-data role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !salvando) onCancelar(); }}>
      <form onSubmit={enviar} className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 my-8">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-black text-white">{editando ? "Editar data comercial" : "Nova data comercial"}</h3>
          <button type="button" onClick={onCancelar} disabled={salvando} aria-label="Fechar" className="text-slate-400 hover:text-white cursor-pointer">✕</button>
        </div>
        {admin ? (
          <label className={rotulo}>Em qual calendário
            <select data-f-dono value={f.responsavel || ""} onChange={(e) => { const r = e.target.value || null; setF((x) => ({ ...x, responsavel: r, tipo: !editando && !x.nome ? (r ? "Ação estratégica" : "Data sazonal") : x.tipo })); }} className={campo}>
              <option value="">Calendário comercial (todos veem, conforme os canais)</option>
              {donos.map((d) => <option key={d.email} value={d.email}>Ação de {d.nome}: só {d.nome} e os administradores veem</option>)}
            </select>
          </label>
        ) : <p className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-900/60 rounded-lg px-3 py-2">Vai para o seu calendário: só você e os administradores veem.</p>}
        <div className="grid sm:grid-cols-3 gap-3">
          <label className={rotulo + " sm:col-span-3"}>Nome
            <input ref={primeiro} data-f-nome value={f.nome} onChange={(e) => set("nome", e.target.value)} placeholder={f.responsavel ? "Ex.: Coleta do FULL Amazon" : "Ex.: 9.9, Black Friday, Dia das Mães"} className={campo + " normal-case"} />
          </label>
          <label className={rotulo}>Data (início)<input data-f-data type="date" value={f.data} onChange={(e) => set("data", e.target.value)} className={campo} /></label>
          <label className={rotulo}>Data fim (opcional)<input data-f-fim type="date" value={f.data_fim || ""} min={f.data || undefined} onChange={(e) => set("data_fim", e.target.value || null)} className={campo} /></label>
          <label className={rotulo}>Status
            <select data-f-status value={f.status} onChange={(e) => set("status", e.target.value as DataComercial["status"])} className={campo}>{STATUS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
          </label>
          <label className={rotulo + " sm:col-span-3"}>Tipo
            <select data-f-tipo value={f.tipo} onChange={(e) => set("tipo", e.target.value as DataComercial["tipo"])} className={campo}>{TIPOS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          </label>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase text-slate-500 mr-2">Canais onde vale ({f.canais.length})</span>
            {([["Todos", canaisValidos], ["Marketplaces", canaisValidos.filter(ehMarketplace)], ["Limpar", []]] as [string, string[]][]).map(([nome, lista]) => (
              <button key={nome} type="button" data-f-atalho={nome} onClick={() => atalho(lista)} className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer">{nome}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5" data-f-canais>
            {canaisValidos.map((c) => (
              <label key={c} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${f.canais.includes(c) ? "bg-indigo-950/60 border-indigo-600 text-white" : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600"}`}>
                <input type="checkbox" data-f-canal={c} className="accent-indigo-500" checked={f.canais.includes(c)} onChange={() => alternar(c)} />{c}
              </label>
            ))}
          </div>
        </div>
        <label className={rotulo}>Observação (opcional)
          <textarea data-f-obs value={f.observacao} onChange={(e) => set("observacao", e.target.value)} rows={3} className={campo + " normal-case"} />
        </label>
        {erros.length > 0 && <ul data-f-erros className="text-xs text-red-300 bg-red-950/30 border border-red-900 rounded-lg p-3 space-y-0.5">{erros.map((e) => <li key={e}>• {e}</li>)}</ul>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="submit" data-f-salvar disabled={salvando} className="px-5 py-2 rounded-lg text-sm font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40">{salvando ? "Salvando…" : editando ? "Salvar alterações" : "Adicionar ao calendário"}</button>
          <button type="button" onClick={onCancelar} disabled={salvando} className="px-5 py-2 rounded-lg text-sm font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer">Cancelar</button>
          {editando && onExcluir && <button type="button" data-f-excluir onClick={onExcluir} disabled={salvando} className="ml-auto px-4 py-2 rounded-lg text-xs font-bold text-red-300 hover:bg-red-950/40 border border-red-900/60 cursor-pointer">🗑 Excluir esta data</button>}
        </div>
      </form>
    </div>
  );
}
