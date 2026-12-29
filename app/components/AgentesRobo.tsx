"use client";
// Aba "Agentes" do painel do robô: cada pessoa cria os seus agentes (prompt + links), liga/desliga, roda na hora e abre o relatório
// em Marketing > Redes Sociais > Agentes.
import React, { useCallback, useEffect, useState } from "react";
import { NOME_AREA, type Agente } from "../../lib/agentes";
import { acaoAgente, listarAgentes } from "../../lib/agentesCliente";
import AgenteForm, { type DadosAgente } from "./AgenteForm";
import ListaPaginada from "./ListaPaginada";
import { funcaoDe } from "../../lib/perfis";

/** Time de Marketing não tem a tela Início: o relatório do agente dele nasce em Marketing. */
const areaPadraoDaFuncao = (): "inicio" | "marketing" => { try { return funcaoDe(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.perfil) === "marketing" ? "marketing" : "inicio"; } catch { return "inicio"; } };

export default function AgentesRobo({ email }: { email: string }) {
  const [agentes, setAgentes] = useState<Agente[]>([]);
  const [limite, setLimite] = useState(3);
  const [admin, setAdmin] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [form, setForm] = useState<null | "novo" | string>(null);
  const [rodando, setRodando] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");

  const carregar = useCallback(async () => {
    const r = await listarAgentes(email);
    if (r.erro) setErro(r.erro); else { setErro(""); setAgentes(r.agentes || []); setLimite(r.limite || 3); setAdmin(!!r.admin); setMarketing(!!r.marketing); }
    setCarregando(false);
  }, [email]);
  useEffect(() => { carregar(); }, [carregar]);

  const salvar = async (d: DadosAgente, id?: string): Promise<string | null> => {
    const r = await acaoAgente(email, id ? { acao: "editar", id, ...d } : { acao: "criar", ...d });
    if (r.erro) return r.erro;
    setForm(null); await carregar(); return null;
  };
  const executar = async (a: Agente) => {
    setRodando(a.id); setAviso(""); setErro("");
    const r = await acaoAgente(email, { acao: "executar", id: a.id });
    setRodando(null);
    if (r.erro) setErro(r.erro); else { setAviso(`Relatório de “${a.nome}” pronto.`); await carregar(); }
  };
  const ligar = async (a: Agente) => { const r = await acaoAgente(email, { acao: "ligar", id: a.id, ativo: !a.ativo }); if (r.erro) setErro(r.erro); else await carregar(); };
  const excluir = async (a: Agente) => {
    if (!window.confirm(`Excluir o agente “${a.nome}” e os relatórios dele?`)) return;
    const r = await acaoAgente(email, { acao: "excluir", id: a.id }); if (r.erro) setErro(r.erro); else await carregar();
  };
  const emEdicao = form && form !== "novo" ? agentes.find((a) => a.id === form) : undefined;

  return (
    <div data-agentes-robo className="flex-1 overflow-y-auto px-3 py-3 space-y-3 text-xs text-slate-200">
      {form ? (
        <div className="space-y-2">
          <p className="font-black text-white text-sm">{emEdicao ? "Editar agente" : "Novo agente"}</p>
          <AgenteForm inicial={emEdicao} podeMarketing={marketing} areaPadrao={marketing ? areaPadraoDaFuncao() : "inicio"} onSalvar={(d) => salvar(d, emEdicao?.id)} onCancelar={() => setForm(null)} />
        </div>
      ) : (
        <>
          <div className="rounded-2xl rounded-tl-sm bg-slate-800 px-3 py-2.5">
            <p>Crie um agente com um prompt do que ele deve fazer todo dia (e links de Instagram, marketplace ou anúncio). Ele roda às 07:30 e o relatório aparece na aba <b>Início › 🤖 Agentes</b> (análises dos seus canais){marketing ? <> ou em <b>Marketing › Redes Sociais › Agentes</b> (agentes de Marketing, com sugestões para as postagens)</> : null}.</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" data-agente-novo disabled={carregando || (!admin && agentes.length >= limite)} onClick={() => { setForm("novo"); setAviso(""); }} className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold cursor-pointer">+ Novo agente</button>
            <span className="text-[10px] text-slate-500">{admin ? `${agentes.length} agente(s)` : `${agentes.length} de ${limite} agentes`}</span>
          </div>
          {erro && <p data-agente-erro className="text-amber-300">{erro}</p>}
          {aviso && <p data-agente-aviso className="text-emerald-300">{aviso}</p>}
          {carregando ? <p className="text-slate-500">Carregando…</p> : (
            <ListaPaginada itens={agentes} id="agentes_robo" padrao={10} rotulo="agentes" vazio={<p data-agente-vazio className="text-slate-500">Você ainda não tem agentes.</p>}>
              {(a) => (
                <div data-agente-item={a.nome} className="rounded-xl border border-slate-700 bg-slate-950 p-2.5 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-black text-white text-[12px] truncate">{a.nome}</p>
                      <p className="text-[10px] text-slate-500">{NOME_AREA[a.area]} · {a.links.length} link(s) · {a.ultimoDia ? "último relatório: " + a.ultimoDia.split("-").reverse().join("/") : "ainda sem relatório"}</p>
                    </div>
                    <label className="flex items-center gap-1 text-[10px] cursor-pointer shrink-0"><input type="checkbox" data-agente-ligar checked={a.ativo} onChange={() => ligar(a)} /> diário</label>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{a.prompt}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" data-agente-rodar disabled={rodando !== null} onClick={() => executar(a)} className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer">{rodando === a.id ? "Rodando… (até 1 min)" : "Rodar agora"}</button>
                    <a data-agente-relatorio href={a.area === "marketing" ? `/marketing?aba=agentes&agente=${a.id}` : `/inicio?aba=agentes&agente=${a.id}`} className="px-2.5 py-1 rounded-lg border border-cyan-800 text-cyan-200 hover:text-white">Ver relatório</a>
                    <button type="button" onClick={() => { setForm(a.id); setAviso(""); }} className="px-2.5 py-1 rounded-lg border border-slate-700 text-slate-300 hover:text-white cursor-pointer">Editar</button>
                    <button type="button" onClick={() => excluir(a)} className="px-2.5 py-1 rounded-lg border border-rose-900 text-rose-300 hover:text-rose-200 cursor-pointer">Excluir</button>
                  </div>
                </div>
              )}
            </ListaPaginada>
          )}
        </>
      )}
    </div>
  );
}
