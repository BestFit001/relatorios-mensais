"use client";
import React, { useState, useEffect } from "react";
import { supabase } from "../../lib/supabase";
import { useRouter } from "next/navigation";
import Navbar from "../components/Navbar";
import PostagensSemana from "./PostagensSemana";
import CalendarioMarketing from "./CalendarioMarketing";
import IAPosts from "./IAPosts";
import TreinamentoIA from "./TreinamentoIA";
import { funcaoDe } from "../../lib/perfis";
import AgentesRelatorios from "../components/AgentesRelatorios";

// Tabelas que guardam arquivos no Storage (postagens da semana e ideias para postagens)
const TABELAS_COM_ARQUIVO = ["marketing_postagens", "marketing_ideias"] as const;
type SubAba = "postagens" | "ideias" | "ia" | "treino" | "agentes" | "calendario" | "gerencia";
const SUB_ABAS: { id: SubAba; nome: string }[] = [
  { id: "postagens", nome: "📅 Postagens da Semana" },
  { id: "ideias", nome: "💡 Ideias para postagens" },
  { id: "ia", nome: "✨ IA Posts" },
  { id: "treino", nome: "🎓 Treinamento IA" },
  { id: "agentes", nome: "🤖 Agentes" },
  { id: "calendario", nome: "🗓️ Calendário" },
  { id: "gerencia", nome: "🧹 Gerência" },
];

// Redes Sociais é gerenciada por todos os usuários com acesso à página (não há restrição só para administradores).
export default function MarketingPage() {
  const router = useRouter();
  const [subAba, setSubAba] = useState<SubAba>("postagens");
  const [emailUsuario, setEmailUsuario] = useState("");
  const [agenteInicial, setAgenteInicial] = useState("");
  const [podeTreinar, setPodeTreinar] = useState(false);   // só Admin e Marketing treinam a IA

  // Estados da Gerência e Armazenamento
  const [dataInicioLimpeza, setDataInicioLimpeza] = useState("");
  const [dataFimLimpeza, setDataFimLimpeza] = useState("");
  const [limpando, setLimpando] = useState(false);
  const [tamanhoStorageMb, setTamanhoStorageMb] = useState<number>(0);
  const [totalItensBase, setTotalItensBase] = useState<number>(0);

  const limiteStorageMb = 500;

  useEffect(() => {
    const usuarioLogado = localStorage.getItem("usuario_logado");
    if (!usuarioLogado) {
      router.push("/login");
      return;
    }
    try { const q = new URLSearchParams(window.location.search); if (q.get("aba") === "ia") setSubAba("ia"); if (q.get("aba") === "treino") setSubAba("treino"); if (q.get("aba") === "agentes") { setSubAba("agentes"); setAgenteInicial(String(q.get("agente") || "").replace(/[^a-z0-9]/gi, "").slice(0, 30)); } } catch { /* sem query */ }
    try { const u = JSON.parse(usuarioLogado); setEmailUsuario(String(u.email || "").trim().toLowerCase()); const f = funcaoDe(u.perfil); setPodeTreinar(f === "admin" || f === "marketing"); } catch { /* sessão antiga */ }
  }, []);

  // Contagem de arquivos e uso do Storage (aba Gerência)
  const atualizarTotais = async () => {
    let total = 0;
    for (const tabela of TABELAS_COM_ARQUIVO) {
      const { count } = await supabase.from(tabela).select("id", { count: "exact", head: true });
      total += count || 0;
    }
    setTotalItensBase(total);
    calcularUsoArmazenamento();
  };
  useEffect(() => { if (subAba === "gerencia") atualizarTotais(); }, [subAba]);

  const calcularUsoArmazenamento = async () => {
    try {
      const { data, error } = await supabase.storage.from("anexos").list("evidencias", {
        limit: 1000,
        offset: 0,
      });

      if (!error && data) {
        let bytesTotais = 0;
        data.forEach((file: any) => {
          bytesTotais += file.metadata?.size || 0;
        });
        setTamanhoStorageMb(bytesTotais / (1024 * 1024));
      }
    } catch (err) {
      console.error("Erro ao calcular armazenamento:", err);
    }
  };

  const caminhoNoStorage = (url?: string | null) => {
    const partes = String(url || "").split("/anexos/");
    return partes.length > 1 ? decodeURIComponent(partes[1]) : null;
  };

  const limparDadosPorPeriodo = async () => {
    if (!dataInicioLimpeza || !dataFimLimpeza) {
      alert("Selecione a data inicial e a data final para a limpeza.");
      return;
    }

    if (!confirm(`Tem certeza que deseja apagar os registos (postagens e ideias) entre ${dataInicioLimpeza} e ${dataFimLimpeza}?`)) return;

    setLimpando(true);
    try {
      let removidos = 0;
      for (const tabela of TABELAS_COM_ARQUIVO) {
        const { data: itens, error: errBusca } = await supabase
          .from(tabela)
          .select("id, url_arquivo")
          .gte("created_at", `${dataInicioLimpeza}T00:00:00`)
          .lte("created_at", `${dataFimLimpeza}T23:59:59`);
        if (errBusca) throw errBusca;
        if (!itens || itens.length === 0) continue;

        const caminhos = itens.map((i: any) => caminhoNoStorage(i.url_arquivo)).filter(Boolean) as string[];
        if (caminhos.length > 0) await supabase.storage.from("anexos").remove(caminhos);

        const { error: errDelete } = await supabase.from(tabela).delete().in("id", itens.map((i: any) => i.id));
        if (errDelete) throw errDelete;
        removidos += itens.length;
      }

      if (removidos === 0) {
        alert("Nenhum registo encontrado neste período.");
      } else {
        alert(`🗑️ Limpeza concluída! ${removidos} registos foram removidos.`);
        setDataInicioLimpeza("");
        setDataFimLimpeza("");
      }
      atualizarTotais();
    } catch (err: any) {
      alert("Erro ao limpar dados: " + err.message);
    }
    setLimpando(false);
  };

  const limparTudoDaBase = async () => {
    if (!confirm("⚠️ ATENÇÃO: Deseja apagar ABSOLUTAMENTE TODAS as postagens, ideias e ficheiros cadastrados na base de marketing?")) return;

    setLimpando(true);
    try {
      const { data: listaFicheiros } = await supabase.storage.from("anexos").list("evidencias", { limit: 1000 });
      if (listaFicheiros && listaFicheiros.length > 0) {
        const caminhos = listaFicheiros.map(f => `evidencias/${f.name}`);
        await supabase.storage.from("anexos").remove(caminhos);
      }

      for (const tabela of TABELAS_COM_ARQUIVO) {
        const { error } = await supabase.from(tabela).delete().not("id", "is", null);
        if (error) throw error;
      }

      alert("🗑️ Toda a base de marketing e ficheiros foram limpos com sucesso!");
      atualizarTotais();
    } catch (err: any) {
      alert("Erro ao limpar base: " + err.message);
    }
    setLimpando(false);
  };

  const percentualUso = Math.min((tamanhoStorageMb / limiteStorageMb) * 100, 100);
  const mbDisponiveis = Math.max(limiteStorageMb - tamanhoStorageMb, 0);

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto space-y-6">

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Redes Sociais</h1>
            <p className="text-sm font-medium text-slate-400">Postagens, ideias, calendário com notas e tarefas — todos com acesso à página podem gerenciar</p>
          </div>
          <Navbar />
        </div>

        <div className="flex gap-3 flex-wrap bg-slate-900 p-3 rounded-2xl border border-slate-800" data-subabas-marketing>
          {SUB_ABAS.filter((a) => a.id !== "treino" || podeTreinar).map((a) => (
            <button
              key={a.id}
              data-subaba={a.id}
              onClick={() => setSubAba(a.id)}
              className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all shadow-md ${
                subAba === a.id ? "bg-purple-600 text-white" : "bg-slate-950 text-slate-400 border border-slate-800"
              }`}
            >
              {a.nome}
            </button>
          ))}
        </div>

        {subAba === "postagens" && <PostagensSemana key="postagens" tabela="marketing_postagens" emailUsuario={emailUsuario} />}
        {subAba === "ideias" && <PostagensSemana key="ideias" tabela="marketing_ideias" emailUsuario={emailUsuario} />}
        {subAba === "ia" && <IAPosts emailUsuario={emailUsuario} />}
        {subAba === "treino" && podeTreinar && <TreinamentoIA key="treino" emailUsuario={emailUsuario} />}
        {subAba === "agentes" && emailUsuario && <AgentesRelatorios key="agentes" area="marketing" emailUsuario={emailUsuario} agenteInicial={agenteInicial} />}
        {subAba === "calendario" && <CalendarioMarketing emailUsuario={emailUsuario} />}

        {subAba === "gerencia" && (
          <div className="space-y-6 max-w-2xl mx-auto">
            <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4">
              <h2 className="text-lg font-bold text-white uppercase tracking-wider flex items-center justify-between">
                <span>📊 Uso de Armazenamento</span>
                <span className="text-sm font-mono text-purple-400">{percentualUso.toFixed(1)}% utilizado</span>
              </h2>
              
              <div className="bg-slate-950 p-5 rounded-xl border border-slate-800 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center text-xs border-b border-slate-800 pb-3">
                  <div>
                    <span className="block text-[10px] text-slate-500 uppercase font-bold">Usado</span>
                    <span className="font-mono font-bold text-indigo-400">{tamanhoStorageMb.toFixed(2)} MB</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500 uppercase font-bold">Disponível</span>
                    <span className="font-mono font-bold text-emerald-400">{mbDisponiveis.toFixed(2)} MB</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500 uppercase font-bold">Total Limite</span>
                    <span className="font-mono font-bold text-slate-300">{limiteStorageMb} MB</span>
                  </div>
                </div>

                <div className="w-full bg-slate-900 h-3 rounded-full overflow-hidden border border-slate-800">
                  <div 
                    className={`h-full rounded-full transition-all duration-1000 ${percentualUso > 85 ? 'bg-rose-500' : percentualUso > 60 ? 'bg-amber-500' : 'bg-purple-600'}`} 
                    style={{ width: `${percentualUso}%` }}
                  ></div>
                </div>
                
                <div className="flex justify-between items-center text-[11px] text-slate-400 pt-1">
                  <span>{totalItensBase} ficheiro(s) guardado(s) na base (postagens e ideias)</span>
                  <span className="font-mono">{percentualUso.toFixed(2)}% de {limiteStorageMb} MB</span>
                </div>
              </div>
            </div>

            <div className="bg-slate-900/90 p-8 rounded-2xl border border-slate-800 shadow-xl space-y-6">
              <div>
                <h2 className="text-lg font-bold text-white uppercase tracking-wider">🧹 Gerência de Armazenamento</h2>
                <p className="text-xs text-slate-400 mt-1">Apague registos por período ou limpe de uma só vez toda a base de postagens e ideias. Notas e tarefas do calendário não são apagadas.</p>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950 p-6 rounded-xl border border-slate-800">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Inicial:</label>
                    <input
                      type="date"
                      value={dataInicioLimpeza}
                      onChange={(e) => setDataInicioLimpeza(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Final:</label>
                    <input
                      type="date"
                      value={dataFimLimpeza}
                      onChange={(e) => setDataFimLimpeza(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-xs text-white outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center pt-2 gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={limparDadosPorPeriodo}
                    disabled={limpando}
                    className="bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800 font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all shadow-lg"
                  >
                    {limpando ? "A limpar..." : "🗑️ Apagar Período Selecionado"}
                  </button>

                  <button
                    type="button"
                    onClick={limparTudoDaBase}
                    disabled={limpando}
                    className="bg-rose-700 hover:bg-rose-600 text-white font-bold py-3 px-6 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all shadow-lg"
                  >
                    {limpando ? "A limpar..." : "🚨 Apagar TUDO da Base"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
