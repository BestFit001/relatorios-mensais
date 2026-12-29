"use client";
import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import Navbar from "../components/Navbar";
import { MAX_NOME, nomeDoEmailPadrao, nomePersonalizado, salvarNome, useNomes } from "../../lib/nomes";
import { ROTAS_DISPONIVEIS, SECOES_MENU, ROTA_INICIO, nomeDaRota } from "../../lib/rotasMenu";
import { FUNCOES, acessoTotal, funcaoDe, nomeDaFuncao, perfilDaFuncao, type Funcao } from "../../lib/perfis";
import { FUNCOES_EDITAVEIS, diferencaDoPadrao, paginasDeFabrica, resumoPersonalizacao, type ConfigFuncoes, type FuncaoEditavel } from "../../lib/funcoes";
import Paginacao from "../components/Paginacao";
import { usePaginacao } from "../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { AGENDAS, agendasDoUsuario, nomeDaAgenda, redefinirSenha } from "../../lib/agendaAcesso";

const rotasDisponiveis = ROTAS_DISPONIVEIS;

/** Grade de permissões agrupada como o menu lateral (Início, Dashboard, Marketing, Relatórios...). */
function GradePermissoes({ selecionadas, onToggle, compacto = false, ocultas = [] }: { selecionadas: string[]; onToggle: (id: string) => void; compacto?: boolean; ocultas?: string[] }) {
  const soltas = SECOES_MENU.filter((s) => !s.submenu).flatMap((s) => s.rotas).filter((r) => !ocultas.includes(r.id));
  const grupos = [
    { titulo: "Geral", itens: soltas },
    ...SECOES_MENU.filter((s) => s.submenu).map((s) => ({ titulo: s.titulo, itens: s.rotas.filter((r) => !ocultas.includes(r.id) && !r.somenteAdmin) })).filter((g) => g.itens.length > 0),
  ];
  const conhecidas = new Set<string>([ROTA_INICIO.id, ...ROTAS_DISPONIVEIS.map((r) => r.id)]);
  const antigas = selecionadas.filter((id) => !conhecidas.has(id) && !ocultas.includes(id));   // acessos gravados no passado que não existem mais
  const caixa = compacto
    ? "flex items-center gap-1.5 cursor-pointer text-[10px] font-semibold bg-slate-950 px-2 py-1.5 rounded border border-slate-700"
    : "flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-200 bg-slate-900 px-3 py-2 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors";
  const tituloGrupo = "text-[10px] font-black text-indigo-300 uppercase tracking-wider mb-1.5";
  return (
    <div className="space-y-3" data-grade-permissoes>
      {grupos.map((g) => (
        <div key={g.titulo} data-grupo={g.titulo}>
          <p className={tituloGrupo}>{g.titulo}</p>
          <div className={compacto ? "flex flex-wrap gap-2" : "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5"}>
            {g.titulo === "Geral" && (
              <label className={caixa + " opacity-70 cursor-default"} title="O Início aparece para todos os usuários logados">
                <input type="checkbox" checked disabled data-rota="/inicio" className="accent-indigo-600" />
                <span className="truncate">{ROTA_INICIO.nome} <span className="text-slate-500 font-normal">(todos)</span></span>
              </label>
            )}
            {g.itens.map((rota) => (
              <label key={rota.id} className={caixa}>
                <input type="checkbox" data-rota={rota.id} checked={selecionadas.includes(rota.id)} onChange={() => onToggle(rota.id)} className="accent-indigo-600" />
                <span className="truncate">{rota.nome}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
      {antigas.length > 0 && (
        <div data-grupo="antigos">
          <p className={tituloGrupo + " !text-amber-300"}>Acessos antigos (já não existem no menu)</p>
          <div className="flex flex-wrap gap-2">
            {antigas.map((id) => (
              <label key={id} className={caixa}>
                <input type="checkbox" data-rota={id} checked onChange={() => onToggle(id)} className="accent-amber-500" />
                <span className="truncate">{id}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Configurações do painel: liga/desliga o aviso "Aba em construção, deseja continuar?" por página (tabela abas_em_construcao). */
function ConfigAbasConstrucao() {
  const [ativas, setAtivas] = useState<Set<string>>(new Set());
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("abas_em_construcao").select("rota, ativo");
      if (error) setErro("Não consegui ler as configurações (a migration 20261112180000_abas_em_construcao.sql já foi executada no Supabase?): " + error.message);
      else setAtivas(new Set((data || []).filter((r: any) => r.ativo).map((r: any) => String(r.rota))));
      setCarregado(true);
    })();
  }, []);

  const alternar = async (rota: string) => {
    const novo = !ativas.has(rota);
    setSalvando(rota); setErro("");
    const { error } = await supabase.from("abas_em_construcao").upsert({ rota, ativo: novo, atualizado_em: new Date().toISOString() }, { onConflict: "rota" });
    if (error) setErro("Erro ao salvar: " + error.message);
    else setAtivas((a) => { const n = new Set(a); if (novo) n.add(rota); else n.delete(rota); return n; });
    setSalvando(null);
  };

  const grupos = SECOES_MENU.map((s) => ({ titulo: s.titulo, itens: s.rotas.filter((r) => r.id !== "/admin" && r.id !== "/analise-mercado" && !r.somenteAdmin) })).filter((g) => g.itens.length > 0);
  return (
    <div data-config-construcao>
      {erro && <p className="text-xs text-rose-300 mb-3">{erro}</p>}
      {!carregado ? <p className="text-xs text-slate-500">Carregando…</p> : (
        <div className="space-y-3">
          {grupos.map((g) => (
            <div key={g.titulo}>
              <p className="text-[10px] font-black text-amber-300 uppercase tracking-wider mb-1.5">{g.titulo}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {g.itens.map((r) => (
                  <label key={r.id} className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-200 bg-slate-900 px-3 py-2 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors">
                    <input type="checkbox" data-construcao={r.id} checked={ativas.has(r.id)} disabled={salvando === r.id} onChange={() => alternar(r.id)} className="accent-amber-500" />
                    <span className="truncate">{r.nome}</span>
                    {ativas.has(r.id) && <span className="ml-auto text-[9px] text-amber-300 font-bold uppercase">🚧 em construção</span>}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Seção do painel com botão Ocultar/Mostrar: fechada, sobra só o título. A escolha fica guardada neste navegador. */
function Secao({ id, titulo, descricao, iniciaAberta = true, children }: { id: string; titulo: string; descricao?: React.ReactNode; iniciaAberta?: boolean; children: React.ReactNode }) {
  const [aberta, setAberta] = useState(iniciaAberta);
  useEffect(() => {
    try { const v = localStorage.getItem("admin_secao_" + id); if (v === "1" || v === "0") setAberta(v === "1"); } catch { /* sem storage: usa o padrão */ }
  }, [id]);
  const alternar = () => {
    const n = !aberta; setAberta(n);
    try { localStorage.setItem("admin_secao_" + id, n ? "1" : "0"); } catch { /* ok */ }
  };
  return (
    <section className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-xl mb-6" data-secao={id} data-aberta={aberta ? "1" : "0"}>
      <div className="flex items-center justify-between gap-3 px-6 py-4">
        <h2 className="text-lg font-bold text-white">{titulo}</h2>
        <button type="button" data-secao-alternar={id} aria-expanded={aberta} onClick={alternar}
          className="shrink-0 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold py-1.5 px-3 rounded-lg cursor-pointer">
          {aberta ? "Ocultar" : "Mostrar"}
        </button>
      </div>
      {aberta && (
        <div className="px-6 pb-6">
          {descricao && <p className="text-xs text-slate-400 mb-4">{descricao}</p>}
          {children}
        </div>
      )}
    </section>
  );
}

const COR_NIVEL: Record<string, string> = {
  admin: "bg-indigo-950/60 text-indigo-300 border border-indigo-900/50",
  admin_area: "bg-indigo-950/60 text-indigo-300 border border-indigo-900/50",
  analista: "bg-emerald-950/50 text-emerald-300 border border-emerald-900/50",
  marketing: "bg-fuchsia-950/50 text-fuchsia-300 border border-fuchsia-900/50",
  consultivo: "bg-sky-950/60 text-sky-300 border border-sky-900/50",
  geral: "bg-slate-800 text-slate-300 border border-slate-700",
};
const APELIDO_FUNCAO = (perfil: string) => nomeDaFuncao(perfil) + (perfil === "admin" ? " Geral" : perfil === "geral" || perfil === "compras" ? " (antigo)" : "");

type Padroes = Record<FuncaoEditavel, string[]>;
const PADROES_FABRICA: Padroes = { analista: paginasDeFabrica("analista"), marketing: paginasDeFabrica("marketing"), consultivo: paginasDeFabrica("consultivo") };

/** Função + agendas + áreas: usado ao criar e ao editar (lápis) um usuário. */
function PainelNivel({ perfil, onPerfil, agendas, onAgendas, paginas, onPaginas, padroes, antigo }: { perfil: string; onPerfil: (v: string) => void; agendas: string[]; onAgendas: (v: string[]) => void; paginas: string[]; onPaginas: (v: string[]) => void; padroes: Padroes; antigo?: boolean }) {
  const total = acessoTotal(perfil);
  const geral = perfil === "admin";
  const funcao = funcaoDe(perfil);
  const info = FUNCOES.find((f) => f.valor === funcao);
  const padrao = funcao === "admin" ? [] : padroes[funcao as FuncaoEditavel];
  const dif = funcao === "admin" ? { extras: [], removidos: [] } : diferencaDoPadrao(padrao, paginas.filter((id) => id !== "/agenda" && id !== "/admin"));
  const alternarAgenda = (c: string) => onAgendas(agendas.includes(c) ? agendas.filter((x) => x !== c) : [...agendas, c]);
  const alternarPagina = (id: string) => onPaginas(paginas.includes(id) ? paginas.filter((x) => x !== id) : [...paginas, id]);
  return (
    <div className="space-y-4" data-painel-nivel>
      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4 items-start">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400">Função
            <select data-nivel value={funcao} onChange={(e) => onPerfil(perfilDaFuncao(e.target.value as Funcao, false))} className="mt-1 w-full border border-slate-600 rounded-lg p-2 bg-slate-950 text-white text-xs outline-none cursor-pointer focus:border-indigo-500">
              {FUNCOES.map((f) => <option key={f.valor} value={f.valor}>{f.nome}</option>)}
            </select>
          </label>
          {funcao === "admin" && (
            <label className="mt-2 flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer" data-admin-geral>
              <input type="checkbox" checked={geral} onChange={(e) => onPerfil(e.target.checked ? "admin" : "admin_area")} className="accent-indigo-600 mt-0.5" />
              <span>Admin Geral<span className="block text-[10px] text-slate-500">Painel Admin, custo da colaboradora e painel geral das agendas.</span></span>
            </label>
          )}
        </div>
        <div className="text-[11px] text-slate-500 md:pt-6 space-y-1">
          <p>{info?.descricao}</p>
          {antigo && <p className="text-amber-300" data-perfil-antigo>Este usuário ainda está com o perfil antigo. Ao salvar, ele passa a ser Consultivo.</p>}
        </div>
      </div>

      <div data-agendas-usuario>
        <p className="text-[10px] font-black text-indigo-300 uppercase tracking-wider mb-1.5">Agendas que este usuário pode abrir</p>
        <div className="flex flex-wrap gap-2">
          {AGENDAS.map((a) => (
            <label key={a.chave} className={"flex items-center gap-2 text-xs font-semibold bg-slate-950 px-3 py-2 rounded-lg border border-slate-700 " + (geral ? "opacity-70 cursor-default" : "cursor-pointer hover:border-slate-500")}>
              <input type="checkbox" data-agenda={a.chave} checked={geral || agendas.includes(a.chave)} disabled={geral} onChange={() => alternarAgenda(a.chave)} className="accent-indigo-600" />
              {a.nome}
            </label>
          ))}
        </div>
        <p className="text-[10px] text-slate-500 mt-1.5">{geral ? "O Admin Geral enxerga as 3 agendas." : "Cada agenda só abre para quem estiver marcado aqui (e com a senha da agenda, pedida a cada 30 dias)."}</p>
      </div>

      {total ? (
        <p className="text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2" data-todas-abas>
          {geral ? "Acesso a todas as abas, incluindo o Painel Admin." : "Acesso a todas as abas, exceto o Painel Admin."}
        </p>
      ) : (
        <div>
          <p className="text-[10px] font-black text-indigo-300 uppercase tracking-wider mb-1.5">Áreas permitidas</p>
          <p data-personalizacao className="text-[11px] mb-2 text-slate-400">
            <span className={dif.extras.length || dif.removidos.length ? "text-amber-300 font-bold" : "text-emerald-300 font-bold"}>{resumoPersonalizacao(dif)}</span>
            {dif.extras.length > 0 && <> · a mais: {dif.extras.map(nomeDaRota).join(", ")}</>}
            {dif.removidos.length > 0 && <> · a menos: {dif.removidos.map(nomeDaRota).join(", ")}</>}
            {(dif.extras.length > 0 || dif.removidos.length > 0) && <button type="button" data-voltar-padrao onClick={() => onPaginas(padrao)} className="ml-2 text-indigo-400 hover:text-indigo-300 font-bold cursor-pointer">Voltar ao padrão da função</button>}
          </p>
          <GradePermissoes compacto selecionadas={paginas} onToggle={alternarPagina} ocultas={["/agenda", "/admin"]} />
          <div className="flex gap-3 mt-2">
            <button type="button" onClick={() => onPaginas(["/", ...ROTAS_DISPONIVEIS.map((r) => r.id).filter((id) => id !== "/admin" && id !== "/agenda" && id !== "/")])} className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold uppercase cursor-pointer">Marcar todas</button>
            <button type="button" onClick={() => onPaginas(["/"])} className="text-[10px] text-slate-500 hover:text-slate-400 font-bold uppercase cursor-pointer">Limpar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Abas gravadas conforme o nível: Admin Geral = todas; Admin de Área = todas menos /admin; demais = as marcadas (+ /agenda se tiver agenda). */
function paginasDoNivel(perfil: string, marcadas: string[], agendas: string[]): string[] {
  const todas = ROTAS_DISPONIVEIS.map((r) => r.id);
  if (perfil === "admin") return todas;
  if (perfil === "admin_area") return todas.filter((id) => id !== "/admin");
  const base = marcadas.filter((id) => id !== "/agenda" && id !== "/admin");
  return agendas.length > 0 ? [...base, "/agenda"] : base;
}


/** Abas padrão de cada função (Analista, Marketing, Consultivo). Salvar recalcula as abas de quem está nessa função, mantendo o que cada um tem a mais ou a menos. */
function PadroesFuncoes({ emailAdmin, padroes, usuarios, aoSalvar }: { emailAdmin: string; padroes: Padroes; usuarios: any[]; aoSalvar: () => void }) {
  const [rascunho, setRascunho] = useState<Padroes>(padroes);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState("");
  useEffect(() => { setRascunho(padroes); }, [padroes]);
  const alternar = (f: FuncaoEditavel, id: string) => setRascunho((r) => ({ ...r, [f]: r[f].includes(id) ? r[f].filter((x) => x !== id) : [...r[f], id] }));
  const salvar = async (f: FuncaoEditavel) => {
    setSalvando(f);
    try {
      const r = await fetch("/api/funcoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: emailAdmin, acao: "padrao", funcao: f, paginas: rascunho[f] }) });
      const j = await r.json().catch(() => ({}));
      setMsg((m) => ({ ...m, [f]: r.ok ? `✅ Padrão salvo. ${j.atualizados ?? 0} usuário(s) atualizado(s).${j.aviso ? " " + j.aviso : ""}` : "❌ " + (j.erro || "Não consegui salvar.") }));
      if (r.ok) aoSalvar();
    } catch { setMsg((m) => ({ ...m, [f]: "❌ Sem conexão. Tente de novo." })); }
    setSalvando("");
  };
  return (
    <div className="space-y-6" data-padroes-funcoes>
      {FUNCOES_EDITAVEIS.map((f) => {
        const info = FUNCOES.find((x) => x.valor === f)!;
        const qtd = usuarios.filter((u) => u.perfil === f).length;
        const mudou = JSON.stringify([...rascunho[f]].sort()) !== JSON.stringify([...padroes[f]].sort());
        return (
          <div key={f} data-padrao-funcao={f} className="bg-slate-950 p-5 rounded-xl border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-sm font-black text-white">{info.nome}</p><p className="text-[11px] text-slate-400">{info.descricao} · {qtd} usuário(s) nesta função</p></div>
              <button type="button" data-salvar-padrao={f} disabled={salvando === f || !mudou || rascunho[f].length === 0} onClick={() => salvar(f)}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white px-4 py-2 rounded-lg font-bold text-[11px] uppercase cursor-pointer">{salvando === f ? "Salvando…" : "Salvar padrão"}</button>
            </div>
            <GradePermissoes compacto selecionadas={rascunho[f]} onToggle={(id) => alternar(f, id)} ocultas={["/agenda", "/admin"]} />
            {msg[f] && <p data-padrao-msg={f} className="text-[11px] font-bold text-slate-200">{msg[f]}</p>}
          </div>
        );
      })}
      <p className="text-[10px] text-slate-500">Ao salvar, quem está nesta função passa a ter exatamente estas abas, e quem tem abas a mais ou a menos (marcado no lápis de cada usuário) mantém essa diferença. O Admin sempre tem todas as abas.</p>
    </div>
  );
}

export default function AdminPage() {
  useNomes();
  const router = useRouter();
  const [liberado, setLiberado] = useState(false);
  const [email, setEmail] = useState("");
  const [souMaster, setSouMaster] = useState<boolean | null>(null);   // null = ainda conferindo
  const [convite, setConvite] = useState<{ email: string; link: string; mensagem: string; expira_em: string } | null>(null);
  const [copiado, setCopiado] = useState("");
  const [avisoAcesso, setAvisoAcesso] = useState("");
  const [perfil, setPerfil] = useState("consultivo");
  const [padroes, setPadroes] = useState<Padroes>(PADROES_FABRICA);
  const [cfgFuncoes, setCfgFuncoes] = useState<ConfigFuncoes | null>(null);
  const [emailAdmin, setEmailAdmin] = useState("");
  const [perfilOriginal, setPerfilOriginal] = useState("");
  const [agendasNovo, setAgendasNovo] = useState<string[]>([]);
  const [paginasSelecionadas, setPaginasSelecionadas] = useState<string[]>(["/"]);

  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const pagUsuarios = usePaginacao("admin_usuarios", 10);

  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [novoPerfil, setNovoPerfil] = useState("");
  const [novoNome, setNovoNome] = useState("");
  const [editandoPaginas, setEditandoPaginas] = useState<string[]>([]);
  const [editandoAgendas, setEditandoAgendas] = useState<string[]>([]);
  const [avisoSenha, setAvisoSenha] = useState("");

  const [tamanhoDb, setTamanhoDb] = useState({ mb: 0, percentual: 0 });
  const limiteDbMb = 500;

  const carregarUsuariosEStatus = async () => {
    let carregou = false;
    try {
      const r = await fetch("/api/usuarios", { cache: "no-store" });
      if (r.ok) { const j = await r.json(); setUsuarios(j.usuarios || []); setSouMaster(true); carregou = true; }
      else if (r.status === 403) setSouMaster(false);
    } catch { /* cai na leitura simples abaixo */ }
    if (!carregou) {
      const { data: usersData, error } = await supabase.from('usuarios_permissoes').select('id, email, perfil, paginas_permitidas, agendas');
      if (usersData) setUsuarios(usersData);
      if (error) console.error("Erro ao carregar utilizadores:", error.message);
    }

    const { data: dbSizeData, error: dbError } = await supabase.rpc('obter_tamanho_db');
    if (dbSizeData !== null && !dbError) {
      const mb = Number(dbSizeData);
      const percentual = (mb / limiteDbMb) * 100;
      setTamanhoDb({ mb, percentual });
    }
  };

  // Só o Admin Geral entra aqui (Admin de Área e os demais voltam para o Início)
  useEffect(() => {
    let u: any = null;
    try { u = JSON.parse(localStorage.getItem("usuario_logado") || "null"); } catch { u = null; }
    if (!u?.email) { router.push("/login"); return; }
    if (u.perfil !== "admin") { router.push("/inicio"); return; }
    setLiberado(true);
    setEmailAdmin(String(u.email).trim().toLowerCase());
    carregarUsuariosEStatus();
    carregarFuncoes(String(u.email).trim().toLowerCase());
  }, [router]);

  const carregarFuncoes = async (e: string) => {
    try {
      const r = await fetch(`/api/funcoes?email=${encodeURIComponent(e)}`, { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json();
      if (j?.padroes) setPadroes({ analista: j.padroes.analista || PADROES_FABRICA.analista, marketing: j.padroes.marketing || PADROES_FABRICA.marketing, consultivo: j.padroes.consultivo || PADROES_FABRICA.consultivo });
      if (j?.config) setCfgFuncoes(j.config);
    } catch { /* fica com o padrão de fábrica */ }
  };
  const gravarPersonalizacao = async (alvo: string, perfilGravado: string, paginas: string[]): Promise<string> => {
    try {
      const r = await fetch("/api/funcoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: emailAdmin, acao: "usuario", alvo, perfil: perfilGravado, paginas }) });
      if (!r.ok) return ((await r.json().catch(() => ({})))?.erro as string) || "erro ao guardar a personalização";
      await carregarFuncoes(emailAdmin);
      return "";
    } catch { return "sem conexão ao guardar a personalização"; }
  };

  /** Trocou a função: as abas passam a ser as do padrão da nova função (o Admin ajusta a partir daí). */
  const abasAoTrocar = (atual: string, valor: string, abasAtuais: string[]): string[] => {
    const f = funcaoDe(valor);
    if (f === funcaoDe(atual) || f === "admin") return abasAtuais.length ? abasAtuais : ["/"];
    const p = padroes[f as FuncaoEditavel];
    return p.length ? p : ["/"];
  };
  const handlePerfilChange = (valor: string) => {
    setPaginasSelecionadas((p) => abasAoTrocar(perfil, valor, p));
    setPerfil(valor);
  };
  const trocarPerfilEdicao = (valor: string) => {
    setEditandoPaginas((p) => abasAoTrocar(novoPerfil, valor, p));
    setNovoPerfil(valor);
  };

  const chamarUsuarios = async (corpo: any): Promise<{ ok: boolean; erro?: string; dados?: any }> => {
    try {
      const r = await fetch("/api/usuarios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, dados: j } : { ok: false, erro: j.erro || "Não consegui agora. Tente de novo." };
    } catch { return { ok: false, erro: "Sem conexão. Tente de novo." }; }
  };

  const copiar = async (texto: string, chave: string) => {
    try { await navigator.clipboard.writeText(texto); setCopiado(chave); setTimeout(() => setCopiado(""), 2500); } catch { setCopiado(""); alert("Não consegui copiar. Selecione o texto e copie manualmente."); }
  };

  const gerarLink = async (u: any) => {
    const r = await chamarUsuarios({ acao: "link", id: u.id });
    if (!r.ok) return alert(r.erro);
    setConvite({ email: u.email, ...r.dados.convite });
    carregarUsuariosEStatus();
  };

  const mudarAcesso = async (u: any, acao: "desativar" | "reativar") => {
    if (acao === "desativar" && !confirm(`Desativar o acesso de ${u.email}? A pessoa deixa de conseguir entrar (você pode reativar depois).`)) return;
    const r = await chamarUsuarios({ acao, id: u.id });
    setAvisoAcesso(r.ok ? (acao === "desativar" ? `✅ Acesso de ${u.email} desativado.` : `✅ Acesso de ${u.email} reativado.`) : (r.erro || ""));
    carregarUsuariosEStatus();
  };

  const cadastrarUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    const agendas = perfil === "admin" ? [] : agendasNovo;
    const paginas = paginasDoNivel(perfil, paginasSelecionadas, agendas);
    if (paginas.length === 0) return alert("Selecione pelo menos uma área de acesso.");

    setLoading(true);
    const emailNovo = email.trim().toLowerCase();
    const r = await chamarUsuarios({ acao: "criar", email: emailNovo, perfil, paginas, agendas });
    if (!r.ok) {
      alert("Erro ao cadastrar utilizador: " + r.erro);
    } else {
      const falhaPers = await gravarPersonalizacao(emailNovo, perfil, paginas);
      setConvite({ email: emailNovo, ...r.dados.convite });
      setAvisoAcesso("✅ Usuário cadastrado. Envie o link abaixo para ele criar a senha." + (falhaPers ? " (Não consegui guardar o que ele tem a mais ou a menos que a função: " + falhaPers + ")" : ""));
      setEmail("");
      setPaginasSelecionadas(["/"]);
      setAgendasNovo([]);
      setPerfil("consultivo");
      carregarUsuariosEStatus();
    }
    setLoading(false);
  };

  const excluirUsuario = async (id: string, emailUser: string) => {
    if (!confirm(`Tem certeza que deseja excluir o utilizador ${emailUser}?`)) return;

    const r = await chamarUsuarios({ acao: "excluir", id });
    if (!r.ok) alert("Erro ao excluir: " + r.erro);
    else {
      alert("🗑️ Utilizador removido com sucesso!");
      carregarUsuariosEStatus();
    }
  };

  const iniciarEdicao = (u: any) => {
    setEditandoId(u.id);
    setNovoNome(nomePersonalizado(u.email) || "");
    setPerfilOriginal(u.perfil || "");
    setNovoPerfil(u.perfil === "geral" || u.perfil === "compras" || !u.perfil ? "consultivo" : u.perfil);
    setEditandoPaginas(u.paginas_permitidas || []);
    setEditandoAgendas(Array.isArray(u.agendas) ? u.agendas : []);
    setAvisoSenha("");
  };

  const salvarEdicao = async (id: string) => {
    const agendas = novoPerfil === "admin" ? [] : editandoAgendas;
    const paginas = paginasDoNivel(novoPerfil, editandoPaginas, agendas);
    if (paginas.length === 0) return alert("O utilizador precisa de acesso a pelo menos uma área.");

    const r = await chamarUsuarios({ acao: "editar", id, perfil: novoPerfil, paginas, agendas });

    if (!r.ok) alert("Erro ao atualizar: " + r.erro);
    else {
      const emailEditado = usuarios.find((u) => u.id === id)?.email || "";
      const erroNome = emailEditado ? await salvarNome(emailEditado, novoNome) : null;
      const falhaPers = emailEditado ? await gravarPersonalizacao(emailEditado.trim().toLowerCase(), novoPerfil, paginas) : "";
      alert(erroNome ? "✅ Permissões atualizadas, mas não consegui salvar o nome: " + erroNome : "✅ Usuário atualizado com sucesso!" + (falhaPers ? "\n(Não consegui guardar o que ele tem a mais ou a menos que a função: " + falhaPers + ")" : ""));

      const logado = JSON.parse(localStorage.getItem("usuario_logado") || "{}");
      if (logado.id === id || logado.email === usuarios.find(u => u.id === id)?.email) {
        logado.paginas_permitidas = paginas;
        logado.perfil = novoPerfil;
        logado.agendas = agendas;
        localStorage.setItem("usuario_logado", JSON.stringify(logado));
      }

      setEditandoId(null);
      carregarUsuariosEStatus();
    }
  };

  const redefinirSenhaAgenda = async (emailUser: string) => {
    if (!confirm(`Redefinir a senha da agenda de ${emailUser}? Ele(a) cria uma nova no próximo acesso.`)) return;
    const falha = await redefinirSenha(emailUser.trim().toLowerCase());
    setAvisoSenha(falha || `✅ Senha da agenda de ${emailUser} redefinida: no próximo acesso será criada outra.`);
  };

  const resumoAgendas = (u: any) =>
    u.perfil === "admin" ? "Todas" : agendasDoUsuario(u.perfil, u.agendas).map(nomeDaAgenda).join(", ") || "—";

  if (!liberado) return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-sm">Carregando…</div>;

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-6xl mx-auto">

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Painel Administrativo</h1>
            <p className="text-sm font-medium text-slate-400">Gestão de Utilizadores e Monitorização do Sistema</p>
          </div>
          <Navbar />
        </div>

        {/* MONITORIZAÇÃO DB */}
        <Secao id="capacidade" titulo="☁️ Capacidade da Base de Dados" iniciaAberta={false}
          descricao={<>Limite alocado para o projeto Supabase: <strong className="text-slate-300">{limiteDbMb} MB</strong></>}>
          <div className="w-full md:max-w-md bg-slate-950 p-4 rounded-xl border border-slate-800">
            <div className="flex justify-between text-xs font-bold mb-2">
              <span className={`${tamanhoDb.percentual > 80 ? 'text-rose-400' : 'text-indigo-400'}`}>
                {tamanhoDb.mb.toFixed(2)} MB Utilizados
              </span>
              <span className="text-slate-300">{tamanhoDb.percentual.toFixed(2)}%</span>
            </div>
            <div className="w-full bg-slate-900 h-2.5 rounded-full overflow-hidden border border-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-1000 ${tamanhoDb.percentual > 85 ? 'bg-rose-500' : tamanhoDb.percentual > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.min(tamanhoDb.percentual, 100)}%` }}
              ></div>
            </div>
          </div>
        </Secao>

        {/* CONFIGURAÇÕES */}
        <Secao id="construcao" titulo="⚙️ Configurações — Aviso de aba em construção" iniciaAberta={false}
          descricao={<>As abas marcadas abrem com o fundo embaçado e a pergunta <strong className="text-slate-200">“Aba em construção, deseja continuar?”</strong> (Sim libera a página; Não volta ao Início). A mudança vale na hora, para todos os usuários.</>}>
          <ConfigAbasConstrucao />
        </Secao>

        {/* CADASTRO DE NOVO UTILIZADOR */}
        {souMaster === false && (
          <p data-aviso-sem-master className="mb-6 text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-xl p-4">Só o usuário master cadastra, edita e remove acessos. Aqui você vê a lista e ajusta as funções e abas padrão.</p>
        )}
        {souMaster && (
        <Secao id="cadastro" titulo="Cadastrar Novo Utilizador" iniciaAberta={false}>
          <form onSubmit={cadastrarUsuario} className="grid grid-cols-1 md:grid-cols-2 gap-4" data-form-cadastro>
            <input
              type="email"
              placeholder="utilizador@usebestfit.com.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="border border-slate-700 rounded-xl p-3 bg-slate-950 text-white text-xs outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-slate-400 self-center leading-relaxed">Ao criar, o sistema gera um <strong className="text-slate-200">link de convite</strong> (vale 7 dias). A pessoa abre o link, cria a própria senha e entra.</p>

            <div className="md:col-span-2 bg-slate-950 p-5 rounded-xl border border-slate-800">
              <PainelNivel perfil={perfil} onPerfil={handlePerfilChange} agendas={agendasNovo} onAgendas={setAgendasNovo} paginas={paginasSelecionadas} onPaginas={setPaginasSelecionadas} padroes={padroes} />
            </div>

            <div className="md:col-span-2 flex justify-end mt-2">
              <button
                type="submit"
                disabled={loading}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md"
              >
                {loading ? "A cadastrar..." : "+ Criar usuário e gerar link"}
              </button>
            </div>
          </form>
        </Secao>
        )}

        {convite && (
          <div data-convite className="mb-6 bg-emerald-950/30 border border-emerald-800/60 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-emerald-200 font-semibold">Link de acesso de <span data-convite-email>{convite.email}</span> (vale até {new Date(convite.expira_em).toLocaleDateString("pt-BR")}, uso único). Enviar este link por WhatsApp ou e-mail; um link novo cancela o anterior.</p>
              <button type="button" onClick={() => setConvite(null)} aria-label="Fechar" className="text-slate-400 hover:text-white cursor-pointer text-xs">✕</button>
            </div>
            <input readOnly value={convite.link} data-convite-link onFocus={(e) => e.currentTarget.select()} className="w-full border border-slate-700 rounded-lg p-2 bg-slate-950 text-slate-200 text-[11px] font-mono" />
            <div className="flex flex-wrap gap-2">
              <button type="button" data-copiar-link onClick={() => copiar(convite.link, "link")} className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg font-bold text-[11px] cursor-pointer">{copiado === "link" ? "Link copiado ✓" : "Copiar link"}</button>
              <button type="button" data-copiar-mensagem onClick={() => copiar(convite.mensagem, "msg")} className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg font-bold text-[11px] cursor-pointer">{copiado === "msg" ? "Mensagem copiada ✓" : "Copiar mensagem pronta"}</button>
            </div>
          </div>
        )}
        {avisoAcesso && <p data-aviso-acesso className="mb-4 text-xs font-bold text-emerald-300">{avisoAcesso}</p>}

        {/* TABELA DE UTILIZADORES */}
        <Secao id="usuarios" titulo="Utilizadores Registados e Permissões">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse" data-tabela-usuarios>
              <thead className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="p-4">Usuário</th>
                  <th className="p-4 w-48">Função</th>
                  <th className="p-4">Agendas</th>
                  {souMaster && <th className="p-4 w-40">Acesso</th>}
                  <th className="p-4 text-center w-44">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {usuarios.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500 italic">Nenhum utilizador registado.</td>
                  </tr>
                ) : (
                  usuarios.slice(paginar(usuarios.length, pagUsuarios.pagina, pagUsuarios.tamanho).inicio, paginar(usuarios.length, pagUsuarios.pagina, pagUsuarios.tamanho).fim).map((u) => {
                    const isEditing = editandoId === u.id;

                    return (
                      <React.Fragment key={u.id}>
                        <tr data-usuario={u.email} className={"transition-colors " + (isEditing ? "bg-slate-800/40" : "hover:bg-slate-800/40")}>
                          <td className="p-4 align-top">
                            {nomePersonalizado(u.email) && <div className="font-semibold text-white" data-nome-usuario>{nomePersonalizado(u.email)}</div>}
                            <div className={nomePersonalizado(u.email) ? "text-[11px] text-slate-400" : "font-semibold text-slate-200"}>{u.email}</div>
                          </td>
                          <td className="p-4 align-top">
                            <span data-nivel-usuario className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap ${COR_NIVEL[u.perfil] || COR_NIVEL.geral}`}>
                              {APELIDO_FUNCAO(u.perfil)}
                            </span>
                            {funcaoDe(u.perfil) !== "admin" && <p data-personalizacao-usuario className="text-[10px] text-slate-500 mt-1">{resumoPersonalizacao(cfgFuncoes?.personalizados?.[String(u.email || "").toLowerCase()])}</p>}
                          </td>
                          <td className="p-4 align-top text-slate-300" data-agendas-resumo>{resumoAgendas(u)}</td>
                          {souMaster && (
                            <td className="p-4 align-top" data-situacao-acesso={u.situacao}>
                              <span className={"px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap " + (u.situacao === "ativo" ? "bg-emerald-950/60 text-emerald-300" : u.situacao === "convidado" ? "bg-amber-950/60 text-amber-300" : u.situacao === "desativado" ? "bg-slate-800 text-slate-400" : "bg-rose-950/50 text-rose-300")}>
                                {u.master ? "Master" : u.situacao === "ativo" ? "Ativo" : u.situacao === "convidado" ? "Link enviado" : u.situacao === "desativado" ? "Desativado" : "Sem acesso: gere o link"}
                              </span>
                            </td>
                          )}
                          <td className="p-4 text-center align-top">
                            {isEditing ? (
                              <span className="text-[10px] text-slate-500">editando…</span>
                            ) : (
                              souMaster ? (
                              <div className="flex items-center justify-center gap-2">
                                <button data-gerar-link onClick={() => gerarLink(u)} title={u.situacao === "ativo" ? "Gerar link para redefinir a senha" : "Gerar link de acesso"} className="bg-slate-800 hover:bg-emerald-950/60 text-slate-300 hover:text-emerald-300 border border-slate-700 p-2 rounded-lg cursor-pointer transition-all">🔗</button>
                                {!u.master && (u.situacao === "desativado"
                                  ? <button data-reativar onClick={() => mudarAcesso(u, "reativar")} title="Reativar acesso" className="bg-slate-800 hover:bg-emerald-950/60 text-slate-300 border border-slate-700 p-2 rounded-lg cursor-pointer transition-all">▶️</button>
                                  : <button data-desativar onClick={() => mudarAcesso(u, "desativar")} title="Desativar acesso" className="bg-slate-800 hover:bg-amber-950/60 text-slate-300 border border-slate-700 p-2 rounded-lg cursor-pointer transition-all">⏸️</button>)}
                                <button data-editar-usuario onClick={() => iniciarEdicao(u)} title="Editar nome e permissões" className="bg-slate-800 hover:bg-indigo-950/60 text-slate-300 hover:text-indigo-400 border border-slate-700 hover:border-indigo-900/50 p-2 rounded-lg cursor-pointer transition-all">
                                  ✏️
                                </button>
                                {!u.master && <button data-excluir-usuario onClick={() => excluirUsuario(u.id, u.email)} title="Excluir Utilizador" className="bg-rose-950/40 hover:bg-rose-900/60 text-rose-400 border border-rose-900/50 p-2 rounded-lg cursor-pointer transition-all">
                                  🗑️
                                </button>}
                              </div>
                              ) : <span className="text-[10px] text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                        {isEditing && (
                          <tr data-edicao-usuario>
                            <td colSpan={5} className="p-5 bg-slate-950/70 border-b border-slate-800">
                              <div className="space-y-4 max-w-4xl">
                                <label className="block text-[11px] font-semibold text-slate-400 max-w-sm">Nome do usuário
                                  <input type="text" value={novoNome} onChange={(e) => setNovoNome(e.target.value)} maxLength={MAX_NOME} data-editar-nome
                                    placeholder={nomeDoEmailPadrao(u.email)}
                                    className="mt-1 w-full border border-slate-600 rounded-lg p-1.5 bg-slate-950 text-white text-xs font-normal outline-none focus:border-indigo-500" />
                                  <span className="block text-[10px] text-slate-500 font-normal mt-1">Aparece no chat, no Início, no Ranking e nas tarefas. Em branco, usa o nome do e-mail ({u.email}).</span>
                                </label>
                                <PainelNivel perfil={novoPerfil} onPerfil={trocarPerfilEdicao} agendas={editandoAgendas} onAgendas={setEditandoAgendas} paginas={editandoPaginas} onPaginas={setEditandoPaginas} padroes={padroes} antigo={perfilOriginal === "geral" || perfilOriginal === "compras"} />
                                {novoPerfil !== "admin" && editandoAgendas.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                                    <button type="button" data-redefinir-senha-agenda onClick={() => redefinirSenhaAgenda(u.email)} className="text-rose-400 hover:text-rose-300 font-bold cursor-pointer">Redefinir senha da agenda</button>
                                    <span className="text-slate-500">use se a pessoa esqueceu a senha: ela cria outra no próximo acesso</span>
                                  </div>
                                )}
                                {avisoSenha && <p data-aviso-senha className="text-[11px] font-bold text-emerald-300">{avisoSenha}</p>}
                                <div className="flex gap-2 pt-1">
                                  <button data-salvar-usuario onClick={() => salvarEdicao(u.id)} className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-bold text-[11px] uppercase cursor-pointer transition-all shadow-sm">Salvar</button>
                                  <button onClick={() => setEditandoId(null)} className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg font-bold text-[11px] uppercase cursor-pointer transition-all">Cancelar</button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Paginacao total={usuarios.length} pagina={pagUsuarios.pagina} tamanho={pagUsuarios.tamanho} onPagina={pagUsuarios.setPagina} onTamanho={pagUsuarios.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="usuários" />
        </Secao>

        {/* PADRÃO DE ABAS POR FUNÇÃO */}
        <Secao id="funcoes" titulo="Funções e abas padrão" iniciaAberta={false}
          descricao="Defina o que cada função enxerga. No lápis de cada usuário dá para liberar abas a mais ou tirar abas, e o robô de cada pessoa se comporta conforme a função dela.">
          <PadroesFuncoes emailAdmin={emailAdmin} padroes={padroes} usuarios={usuarios} aoSalvar={() => { carregarFuncoes(emailAdmin); carregarUsuariosEStatus(); }} />
        </Secao>

      </div>
    </div>
  );
}
