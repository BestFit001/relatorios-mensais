"use client";
// Informações gerenciais > Quadro: lousa no padrão Best Fit com a situação de cada produto (estoque, saídas, GMV, afiliados, projeção de esgotamento).
// Os dados vêm de /api/quadro: calculados uma vez por dia (e quando alguém pede "Atualizar agora"). O robô leva a pessoa direto para cá.
import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "../../components/Navbar";
import type { ConfigQuadro, Quadro } from "../../../lib/quadro";
import Lousa from "./Lousa";
import ConfigQuadroPainel from "./Config";

const emailLogado = (): string => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };

export default function QuadroPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [quadro, setQuadro] = useState<Quadro | null>(null);
  const [podeConfigurar, setPodeConfigurar] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [atualizando, setAtualizando] = useState(false);
  const [mostrarConfig, setMostrarConfig] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroConfig, setErroConfig] = useState("");

  const aplicar = (j: any) => { setQuadro(j.quadro as Quadro); setPodeConfigurar(!!j.podeConfigurar); if (j.guardado === false) setAviso("O Quadro foi calculado, mas não consegui guardá-lo: o próximo acesso vai recalcular."); };

  const carregar = useCallback(async (e: string) => {
    setCarregando(true); setErro("");
    try {
      const r = await fetch(`/api/quadro?email=${encodeURIComponent(e)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.quadro) setErro(String(j?.erro || "Não consegui carregar o Quadro agora."));
      else aplicar(j);
    } catch { setErro("Sem conexão com o servidor. Tente de novo."); }
    finally { setCarregando(false); }
  }, []);

  useEffect(() => {
    const e = emailLogado();
    if (!e) { router.push("/login"); return; }
    setEmail(e); carregar(e);
    if (new URLSearchParams(window.location.search).get("config") === "1") setMostrarConfig(true);
  }, [router, carregar]);

  const chamar = async (corpo: any): Promise<any | null> => {
    const r = await fetch("/api/quadro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, ...corpo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j?.erro || "Não consegui fazer isso agora."));
    return j;
  };
  const atualizar = async () => {
    setAtualizando(true); setAviso(""); setErro("");
    try { const j = await chamar({ acao: "atualizar" }); aplicar(j); if (j.aviso) setAviso(j.aviso); }
    catch (e: any) { setErro(e.message); }
    finally { setAtualizando(false); }
  };
  const salvarConfig = async (c: ConfigQuadro) => {
    setSalvando(true); setErroConfig("");
    try { const j = await chamar({ acao: "salvar_config", config: c }); aplicar(j); setAviso("Avisos salvos e Quadro recalculado."); }
    catch (e: any) { setErroConfig(e.message); }
    finally { setSalvando(false); }
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Informações gerenciais · Quadro</h1>
            <p className="text-sm font-medium text-slate-400">Estoque, saídas, GMV e afiliados de cada produto, com a projeção de quando o estoque acaba. Atualizado todo dia.</p>
          </div>
          <Navbar />
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-5">
          <button type="button" data-quadro-atualizar onClick={atualizar} disabled={atualizando || carregando} className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-indigo-500 text-xs font-black text-white disabled:opacity-50 cursor-pointer">{atualizando ? "Atualizando…" : "🔄 Atualizar agora"}</button>
          {podeConfigurar && <button type="button" data-quadro-abrir-config onClick={() => setMostrarConfig((m) => !m)} className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-indigo-500 text-xs font-black text-white cursor-pointer">🤖 Avisos do robô {mostrarConfig ? "▲" : "▼"}</button>}
          {aviso && <span data-quadro-mensagem className="text-xs text-amber-300">{aviso}</span>}
        </div>

        {mostrarConfig && podeConfigurar && quadro && <ConfigQuadroPainel config={quadro.config} onSalvar={salvarConfig} salvando={salvando} erro={erroConfig} />}

        {carregando && !quadro && <p data-quadro-carregando className="text-sm text-slate-400 py-16 text-center">Montando o Quadro com os dados mais recentes… (pode levar alguns segundos)</p>}
        {erro && <p data-quadro-erro className="text-sm text-rose-300 border border-rose-900/60 bg-rose-950/30 rounded-xl p-4">{erro}</p>}
        {quadro && <Lousa quadro={quadro} />}
      </div>
    </div>
  );
}
