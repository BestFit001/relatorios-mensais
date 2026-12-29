"use client";
// Formulário de criar/editar um agente do robozinho: nome, prompt (o que ele faz todo dia) e links (Instagram, marketplace, anúncio).
import React, { useState } from "react";
import { MAX_LINKS, MAX_NOME, MAX_PROMPT, type Agente, type AreaAgente } from "../../lib/agentes";

export interface DadosAgente { area: AreaAgente; nome: string; prompt: string; links: { url: string; rotulo: string }[]; ativo: boolean }
const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-500";

export default function AgenteForm({ inicial, podeMarketing = false, areaPadrao = "inicio", onSalvar, onCancelar }: { inicial?: Agente; podeMarketing?: boolean; areaPadrao?: AreaAgente; onSalvar: (d: DadosAgente) => Promise<string | null>; onCancelar: () => void }) {
  const [area, setArea] = useState<AreaAgente>(inicial?.area || areaPadrao);
  const [nome, setNome] = useState(inicial?.nome || "");
  const [prompt, setPrompt] = useState(inicial?.prompt || "");
  const [links, setLinks] = useState<{ url: string; rotulo: string }[]>(inicial?.links.map((l) => ({ url: l.url, rotulo: l.rotulo })) || []);
  const [ativo, setAtivo] = useState(inicial?.ativo ?? true);
  const [erro, setErro] = useState(""); const [salvando, setSalvando] = useState(false);
  const mudar = (i: number, p: Partial<{ url: string; rotulo: string }>) => setLinks((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <form data-agente-form className="space-y-2.5 text-xs text-slate-300" onSubmit={async (e) => {
      e.preventDefault(); setErro(""); setSalvando(true);
      const r = await onSalvar({ area: podeMarketing ? area : "inicio", nome, prompt, links: links.filter((l) => l.url.trim()), ativo });
      setSalvando(false); if (r) setErro(r);
    }}>
      {(podeMarketing || area === "marketing") && (
        <label className="block space-y-1"><span className="font-bold text-slate-200">Onde aparece o relatório</span>
          <select data-agente-area value={area} onChange={(e) => setArea(e.target.value as AreaAgente)} className={campo}>
            <option value="inicio">Início — análise dos meus canais</option>
            <option value="marketing">Marketing — postagens e redes sociais</option>
          </select></label>
      )}
      <label className="block space-y-1"><span className="font-bold text-slate-200">Nome do agente</span>
        <input data-agente-nome value={nome} maxLength={MAX_NOME} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Revisor das postagens" className={campo} /></label>
      <label className="block space-y-1"><span className="font-bold text-slate-200">O que ele faz todo dia (prompt)</span>
        <textarea data-agente-prompt rows={5} value={prompt} maxLength={MAX_PROMPT} onChange={(e) => setPrompt(e.target.value)} className={campo + " resize-y"}
          placeholder={"Ex.: Todo dia, analise as postagens da semana e sugira melhorias na imagem e na legenda. Compare o estilo com os perfis dos links e traga 3 ideias novas de post. Como parâmetro, informe quantos posts temos por dia."} />
        <span className="block text-[10px] text-slate-500">{prompt.length}/{MAX_PROMPT} · o agente também pode consultar os números de vendas dos seus canais, se o prompt pedir.</span></label>
      <div className="space-y-1.5">
        <span className="font-bold text-slate-200">Links para acompanhar <span className="font-normal text-slate-500">(opcional, até {MAX_LINKS})</span></span>
        {links.map((l, i) => (
          <div key={i} className="flex gap-1.5 items-center" data-agente-link>
            <input value={l.url} onChange={(e) => mudar(i, { url: e.target.value })} placeholder="https://instagram.com/…, anúncio ou canal" className={campo + " flex-1"} data-agente-link-url />
            <input value={l.rotulo} maxLength={60} onChange={(e) => mudar(i, { rotulo: e.target.value })} placeholder="Apelido" className={campo + " w-24"} />
            <button type="button" aria-label="Remover link" onClick={() => setLinks((x) => x.filter((_, k) => k !== i))} className="text-rose-300 hover:text-rose-200 px-1 cursor-pointer">✕</button>
          </div>
        ))}
        {links.length < MAX_LINKS && <button type="button" data-agente-add-link onClick={() => setLinks((x) => [...x, { url: "", rotulo: "" }])} className="text-cyan-300 hover:text-white cursor-pointer">+ Adicionar link</button>}
        <p className="text-[10px] text-slate-500">Aceitos: Instagram, TikTok, Mercado Livre, Shopee, Amazon, Magalu, Shein e lojas parceiras. Se o site bloquear a leitura automática, depois você cola o texto da página.</p>
      </div>
      <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Rodar todo dia (07:30)</label>
      {erro && <p data-agente-erro className="text-rose-300">{erro}</p>}
      <div className="flex gap-2">
        <button type="submit" data-agente-salvar disabled={salvando} className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold cursor-pointer">{salvando ? "Salvando…" : inicial ? "Salvar alterações" : "Criar agente"}</button>
        <button type="button" onClick={onCancelar} className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white cursor-pointer">Cancelar</button>
      </div>
    </form>
  );
}
