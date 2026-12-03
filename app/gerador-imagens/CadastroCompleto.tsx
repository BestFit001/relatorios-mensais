"use client";
// Cadastro completo de um produto do catálogo (Padronização IA): tudo o que a planilha do Tiny trouxe (dados, SEO, medidas, descrição) e as variações.
import { useState } from "react";
import type { CadastroTiny } from "../../lib/produtosImagens";

const GRUPOS: { titulo: string; campos: string[] }[] = [
  { titulo: "Identificação", campos: ["Código (SKU)", "Descrição", "Tipo do produto", "Marca", "Categoria", "Unidade", "Situação", "Garantia"] },
  { titulo: "Fiscal e preço", campos: ["Classificação fiscal", "Origem", "Preço", "Preço promocional", "Preço de custo", "GTIN/EAN", "GTIN/EAN tributável", "CEST", "Valor IPI fixo", "EX TIPI", "Markup"] },
  { titulo: "Medidas e peso", campos: ["Peso líquido (Kg)", "Peso bruto (Kg)", "Formato embalagem", "Altura embalagem", "Largura embalagem", "Comprimento embalagem", "Diâmetro embalagem"] },
  { titulo: "SEO e anúncio", campos: ["Slug", "Título SEO", "Descrição SEO", "Palavras chave SEO", "Link do vídeo"] },
];
const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** "Cor:Azul||Tamanho:U||" -> { Cor: "Azul", Tamanho: "U" } */
export function lerGrade(v: any): Record<string, string> {
  const o: Record<string, string> = {};
  String(v ?? "").split("||").forEach((p) => { const i = p.indexOf(":"); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  return o;
}
const val = (l: Record<string, any>, nome: string) => { const k = Object.keys(l).find((x) => norm(x) === norm(nome)); return k === undefined ? "" : String(l[k]); };
const texto = (v: string) => v.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").trim();

export default function CadastroCompleto({ cadastro }: { cadastro: CadastroTiny | null }) {
  const [todas, setTodas] = useState(false);
  if (!cadastro) return <p className="text-xs text-gray-400" data-gi-cadastro-vazio>Este produto ainda não tem o cadastro completo. Ele chega sozinho quando você gera a planilha do Tiny em Novos Cadastros (ou reimportando a planilha acima).</p>;
  const { pai, variacoes } = cadastro;
  const usados = new Set<string>();
  const grupos = GRUPOS.map((g) => ({ ...g, itens: g.campos.map((c) => { const v = val(pai, c); if (v) usados.add(norm(c)); return [c, v] as const; }).filter(([, v]) => v) }));
  const compl = val(pai, "Descrição complementar"); if (compl) usados.add(norm("Descrição complementar"));
  const grade = variacoes.map((v) => lerGrade(val(v, "Variações")));
  const colunasGrade = Array.from(new Set(grade.flatMap((g) => Object.keys(g))));
  const resto = Object.entries(pai).filter(([k]) => !usados.has(norm(k)));

  return (
    <div className="space-y-4 text-xs" data-gi-cadastro>
      <div className="grid md:grid-cols-2 gap-4">
        {grupos.filter((g) => g.itens.length).map((g) => (
          <div key={g.titulo} className="border border-gray-800 rounded-lg p-3">
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">{g.titulo}</p>
            <dl className="space-y-1">
              {g.itens.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-gray-500 w-40 shrink-0">{k}</dt><dd className="text-gray-100 break-words min-w-0" data-gi-cad-campo={k}>{v}</dd></div>)}
            </dl>
          </div>
        ))}
      </div>
      {compl && (
        <div className="border border-gray-800 rounded-lg p-3">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Descrição complementar</p>
          <p className="text-gray-200 whitespace-pre-wrap max-h-64 overflow-y-auto" data-gi-cad-complementar>{texto(compl)}</p>
        </div>
      )}
      <div className="border border-gray-800 rounded-lg p-3">
        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Variações ({variacoes.length})</p>
        {variacoes.length === 0 ? <p className="text-gray-500">Produto simples, sem variações.</p> : (
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left">
              <thead className="text-gray-500 uppercase"><tr><th className="py-1 pr-3">SKU</th><th className="pr-3">Descrição</th>{colunasGrade.map((c) => <th key={c} className="pr-3">{c}</th>)}<th className="pr-3">Preço</th><th className="pr-3">GTIN/EAN</th><th>NCM</th></tr></thead>
              <tbody className="divide-y divide-gray-800">
                {variacoes.map((v, i) => (
                  <tr key={i} data-gi-cad-variacao={val(v, "Código (SKU)")}>
                    <td className="py-1 pr-3 font-mono text-gray-200">{val(v, "Código (SKU)")}</td><td className="pr-3 text-gray-300">{val(v, "Descrição")}</td>
                    {colunasGrade.map((c) => <td key={c} className="pr-3 text-gray-300">{grade[i][c] || "—"}</td>)}
                    <td className="pr-3 text-gray-300">{val(v, "Preço") || "—"}</td><td className="pr-3 font-mono text-gray-400">{val(v, "GTIN/EAN") || "—"}</td><td className="text-gray-400">{val(v, "Classificação fiscal") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {resto.length > 0 && (
        <div>
          <button type="button" data-gi-cad-todas onClick={() => setTodas(!todas)} className="text-purple-300 hover:text-purple-200 cursor-pointer">{todas ? "Esconder" : "Ver"} as demais colunas do Tiny ({resto.length})</button>
          {todas && <dl className="mt-2 grid md:grid-cols-2 gap-x-6 gap-y-1 border border-gray-800 rounded-lg p-3">{resto.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-gray-500 w-44 shrink-0">{k}</dt><dd className="text-gray-100 break-words min-w-0">{String(v)}</dd></div>)}</dl>}
        </div>
      )}
    </div>
  );
}
