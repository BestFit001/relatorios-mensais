"use client";
// Área do gestor > Entregas > "Visitar colaboradores": o gestor escolhe quem recebe a visita do robô, define o gênero
// de cada pessoa (a frase muda: masculina ou feminina) e clica no botão. O robô anda pela tela de quem estiver com o Hub aberto
// (em até ~20 segundos) e fala a frase. As frases podem ser editadas aqui. Lista com paginação (10, 20, 50 ou todos).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { nomeDeExibicao, useNomes } from "../../lib/nomes";
import { nomeDoNivel } from "../../lib/perfis";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { EVENTO_ROBO_VISITA_PREVIA, FALA_PADRAO_F, FALA_PADRAO_M, MAX_FALA, type Genero } from "../../lib/roboVisita";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";

type Pessoa = { email: string; perfil: string };
const CHAVE_SELECAO = "robo_visita_selecao";
const quando = (ms: number) => new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export default function RoboVisitaGestor() {
  useNomes();
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set());
  const [generos, setGeneros] = useState<Record<string, Genero>>({});
  const [falaM, setFalaM] = useState(FALA_PADRAO_M);
  const [falaF, setFalaF] = useState(FALA_PADRAO_F);
  const [ultima, setUltima] = useState<{ em: number; total: number; viram: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const pag = usePaginacao("robo_visita", 10);

  const carregarConfig = useCallback(async () => {
    try {
      const r = await fetch("/api/robo-visita?acao=config", { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) return;
      if (j.falas?.m) setFalaM(j.falas.m);
      if (j.falas?.f) setFalaF(j.falas.f);
      setGeneros((g) => ({ ...(j.generos || {}), ...g }));
      setUltima(j.ultima || null);
    } catch { /* sem rede: fica com as frases padrão */ }
  }, []);

  useEffect(() => {
    supabase.from("usuarios_permissoes").select("email,perfil").order("email").then(({ data }) => {
      setPessoas(((data as any[]) || []).map((u) => ({ email: String(u.email || "").trim().toLowerCase(), perfil: String(u.perfil || "") })).filter((u) => u.email));
      setCarregado(true);
    });
    try { const s = JSON.parse(localStorage.getItem(CHAVE_SELECAO) || "[]"); if (Array.isArray(s)) setEscolhidos(new Set(s.map(String))); } catch { /* sem seleção guardada */ }
    carregarConfig();
  }, [carregarConfig]);

  const guardarSelecao = (s: Set<string>) => { setEscolhidos(s); try { localStorage.setItem(CHAVE_SELECAO, JSON.stringify([...s])); } catch { /* ok */ } };
  const alternar = (email: string) => { const s = new Set(escolhidos); s.has(email) ? s.delete(email) : s.add(email); guardarSelecao(s); };

  const lista = useMemo(() => [...pessoas].sort((a, b) => nomeDeExibicao(a.email).localeCompare(nomeDeExibicao(b.email), "pt-BR")), [pessoas]);
  const p = paginar(lista.length, pag.pagina, pag.tamanho);
  const marcados = lista.filter((x) => escolhidos.has(x.email));
  const semGenero = marcados.filter((x) => !generos[x.email]);
  const frase = (email: string) => (generos[email] === "f" ? falaF : generos[email] === "m" ? falaM : "");

  const corpo = (acao: "salvar" | "disparar") => JSON.stringify({
    acao, falas: { m: falaM, f: falaF },
    destinos: (acao === "disparar" ? marcados : lista).filter((x) => generos[x.email]).map((x) => ({ email: x.email, genero: generos[x.email] })),
  });
  const enviar = async (acao: "salvar" | "disparar") => {
    setEnviando(true); setMsg(null);
    try {
      const r = await fetch("/api/robo-visita", { method: "POST", headers: { "Content-Type": "application/json" }, body: corpo(acao) });
      const j = await r.json().catch(() => null);
      if (!r.ok) { setMsg({ ok: false, texto: j?.erro || "Não consegui concluir. Tente de novo." }); }
      else if (acao === "salvar") { setMsg({ ok: true, texto: "Frases e gêneros salvos." }); }
      else { setMsg({ ok: true, texto: `O robô saiu para visitar ${j.total} colaborador${j.total === 1 ? "" : "es"}. Quem estiver com o Hub aberto vê em até 20 segundos.` }); carregarConfig(); }
    } catch { setMsg({ ok: false, texto: "Sem conexão. Tente de novo." }); }
    setEnviando(false);
  };

  const campo = "w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-500";
  const todosNaPagina = lista.slice(p.inicio, p.fim);
  return (
    <div data-robo-visita-gestor>
      <h3 className="text-xs font-black text-cyan-300 uppercase tracking-wider mb-1">🚶 Visitar colaboradores</h3>
      <p className="text-[10px] text-slate-500 mb-3">
        O robô anda pela tela de quem você escolher e fala a frase abaixo (uma para o gênero masculino e outra para o feminino). Defina o gênero de cada pessoa na lista.
        Aparece uma vez para quem estiver com o Hub aberto, em até 20 segundos, e só vale por 10 minutos: quem abrir o Hub depois disso não vê.
      </p>

      <div className="grid md:grid-cols-2 gap-3 mb-4">
        <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">Frase masculina
          <input data-visita-fala-m value={falaM} maxLength={MAX_FALA} onChange={(e) => setFalaM(e.target.value)} className={campo + " normal-case font-normal"} />
        </label>
        <label className="text-[10px] font-bold uppercase text-slate-500 space-y-1 block">Frase feminina
          <input data-visita-fala-f value={falaF} maxLength={MAX_FALA} onChange={(e) => setFalaF(e.target.value)} className={campo + " normal-case font-normal"} />
        </label>
      </div>

      <div className="rounded-xl border border-slate-800 overflow-hidden">
        <table className="w-full" data-visita-tabela>
          <thead className="bg-slate-900"><tr>
            <th className="px-3 py-2 w-10"></th>
            <th className="px-3 py-2 text-left text-[10px] font-bold uppercase text-slate-500">Colaborador</th>
            <th className="px-3 py-2 text-left text-[10px] font-bold uppercase text-slate-500">Gênero</th>
            <th className="px-3 py-2 text-left text-[10px] font-bold uppercase text-slate-500 hidden md:table-cell">O robô vai falar</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-800">
            {todosNaPagina.map((x) => (
              <tr key={x.email} data-visita-linha={x.email}>
                <td className="px-3 py-2"><input data-visita-marcar type="checkbox" checked={escolhidos.has(x.email)} onChange={() => alternar(x.email)} aria-label={`Visitar ${nomeDeExibicao(x.email)}`} /></td>
                <td className="px-3 py-2"><p className="text-sm font-semibold text-white">{nomeDeExibicao(x.email)}</p><p className="text-[10px] text-slate-500">{x.email} · {nomeDoNivel(x.perfil)}</p></td>
                <td className="px-3 py-2">
                  <select data-visita-genero value={generos[x.email] || ""} onChange={(e) => { const v = e.target.value; setGeneros((g) => { const n = { ...g }; if (v === "m" || v === "f") n[x.email] = v; else delete n[x.email]; return n; }); }}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-cyan-500 cursor-pointer">
                    <option value="">Definir…</option><option value="f">Feminino</option><option value="m">Masculino</option>
                  </select>
                </td>
                <td className="px-3 py-2 text-xs text-slate-400 hidden md:table-cell" data-visita-previa-linha>{frase(x.email) || "—"}</td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-xs text-slate-500">{carregado ? "Nenhum colaborador cadastrado." : "Carregando…"}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-2">
        <Paginacao total={lista.length} pagina={p.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="colaboradores"
          inicio={<span className="flex items-center gap-2 text-[11px]">
            <button type="button" data-visita-todos onClick={() => guardarSelecao(new Set(lista.map((x) => x.email)))} className="text-cyan-300 hover:text-white cursor-pointer">Marcar todos</button>
            <span className="text-slate-700">|</span>
            <button type="button" data-visita-nenhum onClick={() => guardarSelecao(new Set())} className="text-cyan-300 hover:text-white cursor-pointer">Limpar</button>
          </span>} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" data-visita-disparar disabled={enviando || !marcados.length || semGenero.length > 0} onClick={() => enviar("disparar")}
          className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold py-2 px-5 rounded-lg text-xs cursor-pointer">
          🚶 Visitar colaboradores ({marcados.length})
        </button>
        <button type="button" data-visita-salvar disabled={enviando} onClick={() => enviar("salvar")}
          className="rounded-lg border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold px-3 py-2 cursor-pointer disabled:opacity-40">Salvar frases e gêneros</button>
        <span className="text-[11px] text-slate-500">Ver na minha tela:</span>
        <button type="button" data-visita-previa-m onClick={() => window.dispatchEvent(new CustomEvent(EVENTO_ROBO_VISITA_PREVIA, { detail: { fala: falaM } }))}
          className="rounded-lg border border-cyan-800 text-cyan-300 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">masculina</button>
        <button type="button" data-visita-previa-f onClick={() => window.dispatchEvent(new CustomEvent(EVENTO_ROBO_VISITA_PREVIA, { detail: { fala: falaF } }))}
          className="rounded-lg border border-cyan-800 text-cyan-300 hover:text-white text-[11px] px-2.5 py-1.5 cursor-pointer">feminina</button>
      </div>
      {semGenero.length > 0 && <p data-visita-aviso-genero className="text-[11px] text-amber-300 mt-2">Defina o gênero de {semGenero.length === 1 ? "1 pessoa marcada" : `${semGenero.length} pessoas marcadas`} para poder visitar: {semGenero.slice(0, 4).map((x) => nomeDeExibicao(x.email).split(" ")[0]).join(", ")}{semGenero.length > 4 ? "…" : ""}.</p>}
      {msg && <p data-visita-msg className={`text-[11px] mt-2 ${msg.ok ? "text-emerald-300" : "text-rose-300"}`}>{msg.texto}</p>}
      {ultima && <p data-visita-ultima className="text-[10px] text-slate-500 mt-2">Última visita: {quando(ultima.em)} · {ultima.total} colaborador{ultima.total === 1 ? "" : "es"} · {ultima.viram} já viram o robô.</p>}
    </div>
  );
}
