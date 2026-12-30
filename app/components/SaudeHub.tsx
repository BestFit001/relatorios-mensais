"use client";
// Saúde do Hub (Área do gestor): quando cada fonte de dados foi atualizada, como foram as rotinas automáticas, validade da conexão com o Tiny e erros recentes.
// Os dados vêm de /api/saude (só administradores). Todas as listas têm paginação (10, 20, 50 ou todos).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { textoIdade, type CronSaude, type ErroRegistrado, type ItemSaude, type Situacao, type TokenSaude } from "../../lib/saudeHub";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";

interface Dados { geradoEm: string; fontes: ItemSaude[]; crons: CronSaude[]; tokens: TokenSaude[]; erros: ErroRegistrado[]; contagem: { ok: number; atencao: number; atrasado: number; semDado: number } }

const ROTULO: Record<Situacao, string> = { ok: "Em dia", atencao: "Atenção", atrasado: "Atrasado", sem_dado: "Sem dados" };
const COR: Record<Situacao, string> = {
  ok: "bg-emerald-900/50 text-emerald-300 border-emerald-700/60",
  atencao: "bg-amber-900/50 text-amber-300 border-amber-700/60",
  atrasado: "bg-rose-900/50 text-rose-300 border-rose-700/60",
  sem_dado: "bg-slate-800 text-slate-400 border-slate-700",
};
const Selo = ({ s }: { s: Situacao }) => <span data-selo={s} className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${COR[s]}`}>{ROTULO[s]}</span>;
const dataHora = (iso: string | null) => (iso ? new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: iso.length === 10 ? undefined : "2-digit", minute: iso.length === 10 ? undefined : "2-digit", timeZone: "America/Sao_Paulo" }) : "—");

function Cartao({ rotulo, valor, tom, atual, onClick }: { rotulo: string; valor: number; tom: Situacao; atual: boolean; onClick: () => void }) {
  return (
    <button type="button" data-saude-cartao={tom} onClick={onClick} className={`text-left rounded-xl border px-4 py-3 cursor-pointer transition ${COR[tom]} ${atual ? "ring-2 ring-indigo-400" : "opacity-90 hover:opacity-100"}`}>
      <div className="text-2xl font-black leading-none">{valor}</div>
      <div className="text-[11px] mt-1 font-semibold">{rotulo}</div>
    </button>
  );
}

export default function SaudeHub() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [foco, setFoco] = useState<"todos" | Situacao>("todos");
  const [grupo, setGrupo] = useState("todos");
  const pagFontes = usePaginacao("saude_fontes", 20), pagCrons = usePaginacao("saude_crons", 10), pagErros = usePaginacao("saude_erros", 10);

  const carregar = useCallback(async (forcar = false) => {
    setCarregando(true); setErro("");
    try {
      const r = await fetch(`/api/saude${forcar ? "?atualizar=1" : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || "Falha ao carregar.");
      setDados(j);
    } catch (e: any) { setErro(String(e?.message || "Falha ao carregar.")); }
    setCarregando(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const grupos = useMemo(() => Array.from(new Set((dados?.fontes || []).map((f) => f.grupo))), [dados]);
  const passa = (s: Situacao) => foco === "todos" || s === foco;
  const fontes = useMemo(() => (dados?.fontes || []).filter((f) => passa(f.situacao) && (grupo === "todos" || f.grupo === grupo)), [dados, foco, grupo]); // eslint-disable-line react-hooks/exhaustive-deps
  const crons = useMemo(() => (dados?.crons || []).filter((c) => passa(c.situacao)), [dados, foco]); // eslint-disable-line react-hooks/exhaustive-deps
  const pf = paginar(fontes.length, pagFontes.pagina, pagFontes.tamanho), pc = paginar(crons.length, pagCrons.pagina, pagCrons.tamanho);
  const erros = dados?.erros || [];
  const pe = paginar(erros.length, pagErros.pagina, pagErros.tamanho);

  async function limpar() {
    if (!window.confirm("Esvaziar a lista de erros? Eles voltam a aparecer se acontecerem de novo.")) return;
    const r = await fetch("/api/erros", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "limpar" }) });
    if (r.ok) setDados((d) => (d ? { ...d, erros: [] } : d));
  }
  const filtrar = (s: "todos" | Situacao) => { setFoco((f) => (f === s ? "todos" : s)); pagFontes.voltarAoInicio(); pagCrons.voltarAoInicio(); };

  if (carregando && !dados) return <p className="text-sm text-slate-400" data-saude-carregando>Conferindo a saúde do Hub…</p>;
  if (erro && !dados) return <p className="text-sm text-rose-300" data-saude-erro>{erro}</p>;
  if (!dados) return null;
  const c = dados.contagem;

  return (
    <section className="space-y-5" data-secao="saude">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-indigo-300 mr-2">🩺 Saúde do Hub</h2>
        <button type="button" data-saude-atualizar disabled={carregando} onClick={() => carregar(true)} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50">{carregando ? "Atualizando…" : "Atualizar agora"}</button>
        <span className="text-[11px] text-slate-500" data-saude-geradoem>Conferido {textoIdade(dados.geradoEm)}</span>
        {erro && <span className="text-[11px] text-rose-300">{erro}</span>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Cartao rotulo="Em dia" valor={c.ok} tom="ok" atual={foco === "ok"} onClick={() => filtrar("ok")} />
        <Cartao rotulo="Pedem atenção" valor={c.atencao} tom="atencao" atual={foco === "atencao"} onClick={() => filtrar("atencao")} />
        <Cartao rotulo="Atrasados" valor={c.atrasado} tom="atrasado" atual={foco === "atrasado"} onClick={() => filtrar("atrasado")} />
        <Cartao rotulo="Sem dados ainda" valor={c.semDado} tom="sem_dado" atual={foco === "sem_dado"} onClick={() => filtrar("sem_dado")} />
      </div>
      {foco !== "todos" && <p className="text-[11px] text-slate-400">Mostrando só “{ROTULO[foco]}”. <button type="button" className="underline cursor-pointer text-indigo-300" onClick={() => filtrar("todos")}>Ver tudo</button></p>}

      {/* ---------- conexão com o Tiny ---------- */}
      <div className="space-y-2" data-saude-tokens>
        <h3 className="text-sm font-bold text-slate-200">Conexão com o Tiny</h3>
        <div className="grid md:grid-cols-2 gap-3">
          {dados.tokens.map((t) => (
            <div key={t.conta} data-saude-token={t.conta} className="bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-3 space-y-1">
              <div className="flex items-center justify-between gap-2"><b className="text-sm text-white">{t.nome}</b><Selo s={t.situacao} /></div>
              <p className="text-xs text-slate-400">{t.detalhe}</p>
              {t.renovacaoExp && <p className="text-[11px] text-slate-500">Renovação vale até {new Date(t.renovacaoExp).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* ---------- rotinas automáticas ---------- */}
      <div className="space-y-2" data-saude-crons>
        <h3 className="text-sm font-bold text-slate-200">Rotinas automáticas</h3>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-900 text-slate-400"><tr><th className="text-left px-3 py-2">Rotina</th><th className="text-left px-3 py-2">Última execução</th><th className="text-left px-3 py-2">Como foi</th><th className="px-3 py-2 text-right">Situação</th></tr></thead>
            <tbody>
              {crons.slice(pc.inicio, pc.fim).map((x) => (
                <tr key={x.id} data-saude-cron={x.id} className="border-t border-slate-800">
                  <td className="px-3 py-2 text-slate-200">{x.nome}</td>
                  <td className="px-3 py-2 text-slate-400">{x.ultima ? `${dataHora(x.ultima)} (${textoIdade(x.ultima)})` : "—"}</td>
                  <td className="px-3 py-2 text-slate-400">{x.detalhe}</td>
                  <td className="px-3 py-2 text-right"><Selo s={x.situacao} /></td>
                </tr>
              ))}
              {!crons.length && <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-500">Nada por aqui neste filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        <Paginacao total={crons.length} pagina={pagCrons.pagina} tamanho={pagCrons.tamanho} onPagina={pagCrons.setPagina} onTamanho={pagCrons.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="rotinas" />
      </div>

      {/* ---------- fontes de dados ---------- */}
      <div className="space-y-2" data-saude-fontes>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-bold text-slate-200">Fontes de dados</h3>
          <select data-saude-grupo value={grupo} onChange={(e) => { setGrupo(e.target.value); pagFontes.voltarAoInicio(); }} className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-xs text-white cursor-pointer">
            <option value="todos">Todos os grupos</option>
            {grupos.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-900 text-slate-400"><tr><th className="text-left px-3 py-2">Grupo</th><th className="text-left px-3 py-2">Fonte</th><th className="text-left px-3 py-2">Atualizada em</th><th className="text-left px-3 py-2">Esperado</th><th className="px-3 py-2 text-right">Situação</th></tr></thead>
            <tbody>
              {fontes.slice(pf.inicio, pf.fim).map((f) => (
                <tr key={f.id} data-saude-fonte={f.nome} className="border-t border-slate-800">
                  <td className="px-3 py-2 text-slate-500">{f.grupo}</td>
                  <td className="px-3 py-2 text-slate-200">{f.nome}</td>
                  <td className="px-3 py-2 text-slate-400">{f.ultima ? `${dataHora(f.ultima)} (${textoIdade(f.ultima)})` : "Sem dados"}</td>
                  <td className="px-3 py-2 text-slate-500">{f.esperadoHoras >= 48 ? `a cada ${Math.round(f.esperadoHoras / 24)} dias` : `a cada ${f.esperadoHoras} h`}</td>
                  <td className="px-3 py-2 text-right"><Selo s={f.situacao} /></td>
                </tr>
              ))}
              {!fontes.length && <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-500">Nada por aqui neste filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        <Paginacao total={fontes.length} pagina={pagFontes.pagina} tamanho={pagFontes.tamanho} onPagina={pagFontes.setPagina} onTamanho={pagFontes.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="fontes" />
      </div>

      {/* ---------- erros ---------- */}
      <div className="space-y-2" data-saude-erros>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-bold text-slate-200">Erros recentes</h3>
          {erros.length > 0 && <button type="button" data-saude-limpar onClick={limpar} className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer">Esvaziar lista</button>}
        </div>
        {!erros.length ? <p className="text-xs text-emerald-300" data-saude-sem-erros>Nenhum erro registrado. 🎉</p> : (<>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs">
              <thead className="bg-slate-900 text-slate-400"><tr><th className="text-left px-3 py-2">Onde</th><th className="text-left px-3 py-2">O que aconteceu</th><th className="text-left px-3 py-2">Vezes</th><th className="text-left px-3 py-2">Última vez</th></tr></thead>
              <tbody>
                {erros.slice(pe.inicio, pe.fim).map((e) => (
                  <tr key={e.id} data-saude-erro-linha className="border-t border-slate-800 align-top">
                    <td className="px-3 py-2 text-slate-300 whitespace-nowrap"><span className="text-slate-500">{e.origem === "servidor" ? "Servidor" : "Tela"}</span> {e.caminho}</td>
                    <td className="px-3 py-2 text-slate-200 break-words max-w-[28rem]">{e.mensagem}{e.digest && <span className="text-slate-500"> · {e.digest}</span>}</td>
                    <td className="px-3 py-2 text-slate-400">{e.n}</td>
                    <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{dataHora(e.ultima)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Paginacao total={erros.length} pagina={pagErros.pagina} tamanho={pagErros.tamanho} onPagina={pagErros.setPagina} onTamanho={pagErros.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="erros" />
        </>)}
      </div>
    </section>
  );
}
