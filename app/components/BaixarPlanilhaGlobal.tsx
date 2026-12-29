"use client";
// Botão fixo "Baixar planilha" em todas as telas de análise: exporta o que está na tela (cada tabela vira uma aba, com todas as páginas das listas).
// Só aparece quando a tela tem alguma tabela com dados. Telas de cadastro/configuração ficam de fora (lista abaixo).
import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { EVENTO_ABAS_EXTRAS, baixarPlanilhaDaTela, tabelasDaTela, temAbasExtras } from "../../lib/planilhaDaTela";

const SEM_BOTAO = ["/login", "/admin", "/upload", "/agenda", "/gerador-imagens", "/correcao-anuncios", "/padronizacao", "/marketing", "/mapa-best", "/mapa-gca", "/calculadora", "/sugestoes"];

export default function BaixarPlanilhaGlobal() {
  const caminho = usePathname() || "";
  const [temDados, setTemDados] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [aviso, setAviso] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const escondido = SEM_BOTAO.some((p) => caminho === p || caminho.startsWith(p + "/"));

  const conferir = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { try { setTemDados(tabelasDaTela().length > 0 || temAbasExtras()); } catch { setTemDados(false); } }, 400);
  }, []);

  useEffect(() => {
    if (escondido) { setTemDados(false); return; }
    conferir();
    const obs = new MutationObserver(conferir);
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener(EVENTO_ABAS_EXTRAS, conferir);
    return () => { window.removeEventListener(EVENTO_ABAS_EXTRAS, conferir); obs.disconnect(); if (timer.current) clearTimeout(timer.current); };
  }, [caminho, escondido, conferir]);

  if (escondido || !temDados) return null;

  const baixar = async () => {
    setBaixando(true); setAviso("");
    try {
      const titulo = document.querySelector("h1")?.textContent || caminho.replace(/\//g, " ");
      const n = await baixarPlanilhaDaTela(titulo);
      setAviso(n ? `Planilha baixada (${n} ${n === 1 ? "aba" : "abas"})` : "Não há tabela com dados nesta tela.");
    } catch (e: any) {
      setAviso(`Não consegui gerar a planilha: ${e?.message || e}`);
    } finally {
      setBaixando(false);
      setTimeout(() => setAviso(""), 4000);
    }
  };

  // Ícone redondo na coluna de botões da direita (chat embaixo, robô no meio, planilha em cima). O texto aparece ao passar o mouse.
  return (
    <div className="fixed bottom-[148px] right-6 z-[8900] flex items-center gap-2 print:hidden" data-sem-planilha data-baixar-planilha-global>
      {aviso && <p data-baixar-planilha-aviso className="text-[11px] font-semibold bg-slate-900 text-slate-100 border border-slate-700 rounded-lg px-3 py-1.5 shadow-xl max-w-[260px]">{aviso}</p>}
      <button type="button" data-baixar-planilha onClick={baixar} disabled={baixando}
        aria-label="Baixar planilha desta tela" title="Baixar planilha: exporta em .xlsx os dados desta tela (cada tabela vira uma aba, com todas as páginas das listas)"
        className="group relative w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-xl shadow-emerald-900/40 cursor-pointer flex items-center justify-center">
        {baixando ? (
          <span className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden />
        ) : (
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5" />
            <path d="M8.5 11.5h7M8.5 14h3" opacity="0.5" />
            <path d="M14.5 15v4m0 0-1.8-1.8m1.8 1.8 1.8-1.8" />
          </svg>
        )}
        <span className="pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-100 opacity-0 group-hover:opacity-100 transition-opacity">Baixar planilha</span>
      </button>
    </div>
  );
}
