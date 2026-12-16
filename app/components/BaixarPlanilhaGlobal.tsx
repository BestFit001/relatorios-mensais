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

  return (
    <div className="fixed bottom-5 right-24 z-[8900] flex flex-col items-end gap-2 print:hidden" data-sem-planilha data-baixar-planilha-global>
      {aviso && <p data-baixar-planilha-aviso className="text-[11px] font-semibold bg-slate-900 text-slate-100 border border-slate-700 rounded-lg px-3 py-1.5 shadow-xl">{aviso}</p>}
      <button type="button" data-baixar-planilha onClick={baixar} disabled={baixando}
        title="Baixa em planilha (.xlsx) os dados desta tela: cada tabela vira uma aba, com todas as páginas das listas"
        className="h-11 px-4 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shadow-xl cursor-pointer flex items-center gap-2">
        <span aria-hidden>⬇</span>{baixando ? "Gerando…" : "Baixar planilha"}
      </button>
    </div>
  );
}
