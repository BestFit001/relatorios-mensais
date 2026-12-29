"use client";
// Lista com paginação e seletor de itens por página (10, 20, 50 ou todos), lembrando a escolha por tela (id).
import React from "react";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";

export default function ListaPaginada<T>({ itens, id, padrao = 10, rotulo = "itens", vazio, children }: { itens: T[]; id: string; padrao?: number; rotulo?: string; vazio?: React.ReactNode; children: (item: T, indice: number) => React.ReactNode }) {
  const pag = usePaginacao(id, padrao);
  const p = paginar(itens.length, pag.pagina, pag.tamanho);
  if (!itens.length) return <>{vazio ?? null}</>;
  return (
    <div className="space-y-2" data-lista-paginada={id}>
      {itens.slice(p.inicio, p.fim).map((x, k) => <React.Fragment key={p.inicio + k}>{children(x, p.inicio + k)}</React.Fragment>)}
      <Paginacao total={itens.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo={rotulo} />
    </div>
  );
}
