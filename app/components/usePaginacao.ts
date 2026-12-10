"use client";
// Estado de paginação das listas novas: tamanho da página (10, 20, 50 ou Todos) guardado neste navegador, por tela (id), e a página atual.
// Uso: const pag = usePaginacao("minha_tela"); const p = paginar(lista.length, pag.pagina, pag.tamanho); lista.slice(p.inicio, p.fim);
//      <Paginacao total={lista.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="..." />
import { useEffect, useState } from "react";
import { OPCOES_PAGINA } from "../../lib/cadastroCanais";

export function usePaginacao(id: string, padrao = 20) {
  const [tamanho, setTamanho] = useState(padrao);
  const [pagina, setPagina] = useState(1);
  useEffect(() => {
    try { const n = Number(localStorage.getItem("paginacao_" + id)); if (OPCOES_PAGINA.includes(n)) setTamanho(n); } catch { /* sem storage: usa o padrão */ }
  }, [id]);
  const mudarTamanho = (n: number) => { setTamanho(n); setPagina(1); try { localStorage.setItem("paginacao_" + id, String(n)); } catch { /* ok */ } };
  return { pagina, tamanho, setPagina, mudarTamanho, voltarAoInicio: () => setPagina(1) };
}
