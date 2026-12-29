"use client";
// Início > Agentes e Marketing > Redes Sociais > Agentes: relatório diário de cada agente do robozinho (parâmetros, análise, sugestões para as postagens,
// novas ideias, links lidos). Criar e editar agentes é no painel do robô (🤖 Agentes).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { Agente, AreaAgente, RelatorioAgente, SituacaoLink } from "../../lib/agentes";
import { acaoAgente, listarAgentes, relatoriosDoAgente, type Midia } from "../../lib/agentesCliente";
import ListaPaginada from "./ListaPaginada";
import { EVENTO_ROBO_ABRIR } from "./RoboTarefas";

const card = "rounded-2xl border border-slate-800 bg-slate-900 p-4";
const titulo = "text-xs font-black uppercase tracking-wider text-slate-400 mb-2";
const ROTULO_SITUACAO: Record<SituacaoLink, { t: string; c: string }> = {
  lido: { t: "lido hoje", c: "bg-emerald-500/20 text-emerald-300" },
  colado: { t: "texto colado", c: "bg-sky-500/20 text-sky-300" },
  bloqueado: { t: "site bloqueou", c: "bg-amber-500/20 text-amber-300" },
  erro: { t: "não abriu", c: "bg-rose-500/20 text-rose-300" },
};
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

export default function AgentesRelatorios({ emailUsuario, area, agenteInicial }: { emailUsuario: string; area: AreaAgente; agenteInicial?: string }) {
  const [agentes, setAgentes] = useState<Agente[]>([]);
  const [admin, setAdmin] = useState(false);
  const [limite, setLimite] = useState(3);
  const [todos, setTodos] = useState(false);
  const [id, setId] = useState(agenteInicial || "");
  const [relatorios, setRelatorios] = useState<RelatorioAgente[]>([]);
  const [midias, setMidias] = useState<Record<string, Midia>>({});
  const [agente, setAgente] = useState<Agente | null>(null);
  const [dia, setDia] = useState("");
  const [erro, setErro] = useState(""); const [aviso, setAviso] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [rodando, setRodando] = useState(false);
  const [colando, setColando] = useState<{ url: string; texto: string } | null>(null);
  const [limiteTxt, setLimiteTxt] = useState("3");

  const carregarLista = useCallback(async () => {
    if (!emailUsuario) return;
    const r = await listarAgentes(emailUsuario, todos);
    if (r.erro) { setErro(r.erro); setCarregando(false); return; }
    setErro(""); const daArea = (r.agentes || []).filter((a) => a.area === area); setAgentes(daArea); setAdmin(!!r.admin); setLimite(r.limite || 3); setLimiteTxt(String(r.limite || 3));
    setId((atual) => (daArea.some((a) => a.id === atual) ? atual : daArea[0]?.id || ""));
    setCarregando(false);
  }, [emailUsuario, todos, area]);
  useEffect(() => { carregarLista(); }, [carregarLista]);

  const carregarRelatorios = useCallback(async () => {
    if (!id || !emailUsuario) { setRelatorios([]); setAgente(null); return; }
    const r = await relatoriosDoAgente(emailUsuario, id);
    if (r.erro) { setErro(r.erro); return; }
    setAgente(r.agente || null); setRelatorios(r.relatorios || []); setMidias(r.midias || {});
    setDia((d) => ((r.relatorios || []).some((x) => x.dia === d) ? d : (r.relatorios || [])[0]?.dia || ""));
  }, [id, emailUsuario]);
  useEffect(() => { carregarRelatorios(); }, [carregarRelatorios]);

  const rel = useMemo(() => relatorios.find((r) => r.dia === dia) || null, [relatorios, dia]);

  const rodar = async () => {
    if (!agente) return;
    setRodando(true); setErro(""); setAviso("");
    const r = await acaoAgente(emailUsuario, { acao: "executar", id: agente.id });
    setRodando(false);
    if (r.erro) setErro(r.erro); else { setAviso("Relatório de hoje pronto."); await carregarRelatorios(); await carregarLista(); }
  };
  const colar = async () => {
    if (!agente || !colando) return;
    const r = await acaoAgente(emailUsuario, { acao: "colar", id: agente.id, url: colando.url, colado: colando.texto });
    if (r.erro) setErro(r.erro); else { setColando(null); setAviso("Texto salvo. Ele será usado quando o site bloquear a leitura (na próxima execução)."); await carregarRelatorios(); }
  };
  const salvarLimite = async () => {
    const r = await acaoAgente(emailUsuario, { acao: "limite", limite: Number(limiteTxt) });
    if (r.erro) setErro(r.erro); else { setLimite(r.limite); setAviso("Limite atualizado."); }
  };

  return (
    <div className="space-y-4" data-agentes-marketing data-agentes-area={area}>
      <div className={card + " flex flex-wrap items-end gap-3"}>
        <label className="text-xs text-slate-300 space-y-1 block min-w-[220px]">Agente
          <select data-ag-seletor value={id} onChange={(e) => { setId(e.target.value); setAviso(""); }} className="block w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white">
            {!agentes.length && <option value="">Nenhum agente</option>}
            {agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}{todos ? ` · ${a.dono}` : ""}</option>)}
          </select>
        </label>
        <button type="button" data-ag-rodar disabled={!agente || rodando} onClick={rodar} className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer">{rodando ? "Rodando… (até 1 min)" : "Rodar agora"}</button>
        <button type="button" onClick={() => window.dispatchEvent(new Event(EVENTO_ROBO_ABRIR))} className="px-3.5 py-2 rounded-lg border border-slate-700 text-slate-200 hover:border-cyan-500 text-xs font-bold cursor-pointer">🤖 Criar ou editar agentes no robô</button>
        {admin && <label className="text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver agentes de todos</label>}
        {admin && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-300">Limite por pessoa
            <input data-ag-limite type="number" min={1} max={50} value={limiteTxt} onChange={(e) => setLimiteTxt(e.target.value)} className="w-14 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white" />
            <button type="button" onClick={salvarLimite} disabled={Number(limiteTxt) === limite} className="px-2.5 py-1.5 rounded-lg border border-slate-700 hover:border-cyan-500 disabled:opacity-40 text-xs font-bold cursor-pointer">Salvar</button>
          </span>
        )}
      </div>
      {erro && <p data-ag-erro className="text-xs text-amber-300">{erro}</p>}
      {aviso && <p data-ag-aviso className="text-xs text-emerald-300">{aviso}</p>}

      {carregando ? <p className="text-xs text-slate-500">Carregando…</p> : !agentes.length ? (
        <div data-ag-vazio className={card + " text-sm text-slate-300"}>Você ainda não tem agentes {area === "marketing" ? "de Marketing" : "de análise"}. Abra o robozinho, toque em <b>🤖 Agentes</b> e crie o primeiro: escreva o que ele deve fazer todo dia{area === "marketing" ? " (marque \"Marketing\" em onde aparece o relatório)" : ""} e, se quiser, cole links de Instagram, marketplace ou anúncio.</div>
      ) : (
        <div className="grid lg:grid-cols-[260px_1fr] gap-4 items-start">
          <div className={card} data-ag-historico>
            <h3 className={titulo}>Relatórios diários</h3>
            <ListaPaginada itens={relatorios} id="agentes_historico" padrao={10} rotulo="relatórios" vazio={<p className="text-xs text-slate-500">Ainda sem relatório. Toque em “Rodar agora” ou espere a execução das 07:30.</p>}>
              {(r) => (
                <button type="button" data-ag-dia={r.dia} onClick={() => setDia(r.dia)} className={`w-full text-left rounded-lg px-3 py-2 text-xs border cursor-pointer ${r.dia === dia ? "bg-purple-600/30 border-purple-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"}`}>
                  <b>{dataBr(r.dia)}</b><span className="block text-[10px] text-slate-500 truncate">{r.resumo}</span>
                </button>
              )}
            </ListaPaginada>
          </div>

          {rel ? (
            <div className="space-y-4 min-w-0" data-ag-relatorio>
              <div className={card}>
                <h3 className={titulo}>Resumo de {dataBr(rel.dia)}</h3>
                <p data-ag-resumo className="text-sm text-slate-100 whitespace-pre-wrap">{rel.resumo}</p>
              </div>
              {rel.parametros.length > 0 && (
                <div className={card} data-ag-parametros>
                  <h3 className={titulo}>Parâmetros do dia</h3>
                  <ListaPaginada itens={rel.parametros} id="agentes_parametros" padrao={10} rotulo="parâmetros">
                    {(p) => (
                      <div className="flex flex-wrap items-baseline gap-x-3 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs">
                        <span className="font-bold text-slate-300">{p.rotulo}</span><span className="font-black text-white text-sm">{p.valor}</span>
                        {p.observacao && <span className="text-slate-500">{p.observacao}</span>}
                      </div>
                    )}
                  </ListaPaginada>
                </div>
              )}
              {rel.analise && <div className={card}><h3 className={titulo}>Análise</h3><p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">{rel.analise}</p></div>}
              {rel.sugestoesPosts.length > 0 && (
                <div className={card} data-ag-sugestoes>
                  <h3 className={titulo}>Sugestões para as postagens</h3>
                  <ListaPaginada itens={rel.sugestoesPosts} id="agentes_sugestoes" padrao={10} rotulo="sugestões">
                    {(s) => { const m = midias[s.postId]; return (
                      <div data-ag-sugestao className="flex gap-3 rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs">
                        {m?.url && m.tipo !== "video" ? <img src={m.url} alt="" loading="lazy" className="w-20 h-20 object-cover rounded-lg shrink-0" /> : <div className="w-20 h-20 rounded-lg bg-slate-800 shrink-0 flex items-center justify-center text-slate-500 text-[10px]">{m?.tipo === "video" ? "vídeo" : "sem prévia"}</div>}
                        <div className="min-w-0 space-y-1.5">
                          <p className="text-[10px] text-slate-500">{m?.dia ? m.dia + " · " : ""}post {s.postId}</p>
                          {s.imagem && <p><b className="text-purple-300">Imagem:</b> {s.imagem}</p>}
                          {s.legenda && <p className="whitespace-pre-wrap"><b className="text-purple-300">Legenda:</b> {s.legenda}</p>}
                        </div>
                      </div>); }}
                  </ListaPaginada>
                </div>
              )}
              {rel.ideias.length > 0 && (
                <div className={card} data-ag-ideias>
                  <h3 className={titulo}>Novas ideias</h3>
                  <ListaPaginada itens={rel.ideias} id="agentes_ideias" padrao={10} rotulo="ideias">
                    {(d) => <div className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs"><b className="text-white">💡 {d.titulo}</b>{d.descricao && <p className="text-slate-300 mt-0.5 whitespace-pre-wrap">{d.descricao}</p>}</div>}
                  </ListaPaginada>
                </div>
              )}
              {rel.proximosPassos.length > 0 && (
                <div className={card}><h3 className={titulo}>Próximos passos</h3>
                  <ListaPaginada itens={rel.proximosPassos} id="agentes_passos" padrao={10} rotulo="passos">{(t) => <p className="text-xs text-slate-200">✅ {t}</p>}</ListaPaginada></div>
              )}
              {rel.links.length > 0 && (
                <div className={card} data-ag-links>
                  <h3 className={titulo}>Links acompanhados</h3>
                  <ListaPaginada itens={rel.links} id="agentes_links" padrao={10} rotulo="links">
                    {(l) => { const s = ROTULO_SITUACAO[l.situacao]; return (
                      <div data-ag-link className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${s.c}`}>{s.t}</span><span className="font-bold text-slate-200">{l.rotulo}</span><a href={l.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:text-sky-200 truncate max-w-full">{l.url}</a></div>
                        {l.nota && <p className="text-slate-500">{l.nota}</p>}
                        {colando?.url === l.url ? (
                          <div className="space-y-1.5">
                            <textarea data-ag-colar-texto rows={5} maxLength={6000} value={colando.texto} onChange={(e) => setColando({ url: l.url, texto: e.target.value })} placeholder="Abra o link no seu navegador, copie o texto (bio, legendas, título, preço, estoque…) e cole aqui." className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                            <div className="flex gap-2"><button type="button" data-ag-colar-salvar onClick={colar} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer">Salvar texto</button><button type="button" onClick={() => setColando(null)} className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 cursor-pointer">Cancelar</button></div>
                          </div>
                        ) : (
                          <button type="button" data-ag-colar onClick={() => setColando({ url: l.url, texto: agente?.links.find((x) => x.url === l.url)?.colado || "" })} className="text-indigo-300 hover:text-white cursor-pointer">{l.situacao === "lido" ? "Colar texto extra" : "Colar o texto deste link"}</button>
                        )}
                      </div>); }}
                  </ListaPaginada>
                </div>
              )}
            </div>
          ) : (
            <div className={card + " text-xs text-slate-400"}>Selecione um relatório ao lado, ou toque em “Rodar agora” para gerar o de hoje.</div>
          )}
        </div>
      )}
    </div>
  );
}
