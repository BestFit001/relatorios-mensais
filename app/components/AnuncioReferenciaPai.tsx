"use client";
// Bloco "Anúncio de referência (Mercado Livre)" de cada produto pai na tela de comparação dos Novos Cadastros.
// O usuário cola o link do anúncio de um concorrente; o servidor lê o anúncio (rota /api/anuncio-ml) e, ao confirmar, a IA escreve a descrição
// do produto no padrão Best Fit usando o anúncio só como fonte de fatos. Aqui também se decide se as fotos do anúncio servem de base para as imagens.
import { useState } from "react";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { MAX_FOTOS } from "../../lib/imagensAnuncio";
import type { AnuncioML } from "../../lib/anuncioML";

const reais = (n: number | null) => (n == null ? "" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
export const fotoDoAnuncio = (u: string) => `/api/anuncio-ml?foto=${encodeURIComponent(u)}`;

export default function AnuncioReferenciaPai({ id, iaConfigurada, aoMudar }: {
  /** identifica o produto pai (guarda o tamanho de página por tela) */
  id: string;
  iaConfigurada: boolean;
  /** `link` só vem preenchido depois que o anúncio foi lido com sucesso; `fotos` = fotos escolhidas como base (vazio = nenhuma) */
  aoMudar: (v: { link: string; fotos: string[] }) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");
  const [anuncio, setAnuncio] = useState<AnuncioML | null>(null);
  const [usarFotos, setUsarFotos] = useState<boolean | null>(null);
  const [escolhidas, setEscolhidas] = useState<string[]>([]);
  const pagFotos = usePaginacao("comparacao_ml_fotos", 10);

  async function ler() {
    if (!texto.trim() || lendo) return;
    setLendo(true); setErro(""); setUsarFotos(null); setEscolhidas([]); setAnuncio(null); aoMudar({ link: "", fotos: [] });
    try {
      const r = await fetch("/api/anuncio-ml", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "ler", url: texto.trim() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.erro || `Erro ${r.status}`);
      setAnuncio(j.anuncio); pagFotos.voltarAoInicio(); aoMudar({ link: j.anuncio.url, fotos: [] });
    } catch (e: any) { setErro(e?.message || String(e)); }
    setLendo(false);
  }
  function limpar() { setTexto(""); setAnuncio(null); setErro(""); setUsarFotos(null); setEscolhidas([]); aoMudar({ link: "", fotos: [] }); }

  function escolher(sim: boolean) {
    setUsarFotos(sim);
    const lista = sim && anuncio ? anuncio.fotos.slice(0, MAX_FOTOS) : [];
    setEscolhidas(lista); aoMudar({ link: anuncio?.url || "", fotos: lista });
  }
  function alternar(u: string) {
    const nova = escolhidas.includes(u) ? escolhidas.filter((x) => x !== u) : escolhidas.length >= MAX_FOTOS ? escolhidas : [...escolhidas, u];
    setEscolhidas(nova); aoMudar({ link: anuncio?.url || "", fotos: nova });
  }

  const botao = "px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
  const pf = anuncio ? paginar(anuncio.fotos.length, pagFotos.pagina, pagFotos.tamanho) : null;

  if (!aberto && !anuncio) {
    return <button type="button" data-ml-abrir onClick={() => setAberto(true)} className="text-xs text-purple-300 hover:text-purple-200 underline underline-offset-2 cursor-pointer text-left">🔗 Usar um anúncio do Mercado Livre como referência da descrição</button>;
  }

  return (
    <div className="border border-purple-900/60 bg-purple-950/10 rounded-lg p-3 space-y-2" data-ml-bloco>
      <p className="text-xs font-semibold text-purple-300">🔗 Anúncio de referência (Mercado Livre)</p>
      {!iaConfigurada && <p className="text-xs text-amber-300">A IA não está configurada (ANTHROPIC_API_KEY): o link será lido, mas a descrição não poderá ser escrita a partir dele.</p>}
      <div className="flex flex-col sm:flex-row gap-2">
        <input type="url" data-ml-link value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ler(); } }}
          placeholder="https://produto.mercadolivre.com.br/MLB-5633095397-..." className="flex-1 bg-[#1b1f38] text-sm text-white px-3 py-2 rounded-lg border border-gray-700 focus:border-purple-500 outline-none" />
        <button type="button" data-ml-ler onClick={ler} disabled={lendo || !texto.trim()} className={`${botao} bg-purple-600 hover:bg-purple-500 text-white`}>{lendo ? "Lendo anúncio..." : anuncio ? "Ler de novo" : "Ler anúncio"}</button>
        <button type="button" data-ml-remover onClick={() => { limpar(); setAberto(false); }} className={`${botao} bg-gray-700 hover:bg-gray-600 text-white`}>Remover</button>
      </div>
      {erro && <p data-ml-erro className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2">{erro}</p>}

      {anuncio && (
        <div className="space-y-2" data-ml-anuncio>
          <div className="bg-[#1b1f38] border border-gray-700 rounded-lg p-3 flex gap-3">
            {anuncio.fotos[0] && /* eslint-disable-next-line @next/next/no-img-element */ <img src={fotoDoAnuncio(anuncio.fotos[0])} alt="" className="w-16 h-16 object-cover rounded-md bg-black/30 shrink-0" />}
            <div className="min-w-0 text-xs text-gray-300 space-y-0.5">
              <p className="text-sm font-semibold text-white">{anuncio.titulo}</p>
              <p>{[anuncio.marca && `Marca: ${anuncio.marca}`, anuncio.preco != null && reais(anuncio.preco), anuncio.mlb_id].filter(Boolean).join(" · ")}</p>
              <p className="text-gray-400">{anuncio.atributos.length} item(ns) na ficha técnica · {anuncio.fotos.length} foto(s) · {anuncio.descricao ? `descrição com ${anuncio.descricao.length} caracteres` : "sem descrição"}</p>
              {anuncio.fonte === "pagina" && <p className="text-amber-300">Li pela página do anúncio (a API do Mercado Livre não respondeu): pode haver menos detalhes.</p>}
              <p data-ml-resumo className="text-emerald-300">✓ Ao confirmar, a IA escreve a descrição deste produto com os dados do anúncio, no padrão da Best Fit (sem copiar frases). Título, SEO, medidas e categoria seguem como definido acima.</p>
            </div>
          </div>

          {anuncio.fotos.length > 0 && (
            <div className="border border-gray-700 rounded-lg p-3 space-y-2" data-ml-fotos>
              <p className="text-sm text-white font-medium">Quer usar as fotos deste anúncio como base para as suas imagens?</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" data-ml-fotos-sim onClick={() => escolher(true)} className={`${botao} ${usarFotos === true ? "bg-purple-600 text-white" : "bg-gray-700 hover:bg-gray-600 text-white"}`}>Sim, escolher fotos</button>
                <button type="button" data-ml-fotos-nao onClick={() => escolher(false)} className={`${botao} ${usarFotos === false ? "bg-purple-600 text-white" : "bg-gray-700 hover:bg-gray-600 text-white"}`}>Não usar</button>
              </div>
              {usarFotos === true && pf && (
                <div className="space-y-2">
                  <p className="text-xs text-amber-300">As fotos são do vendedor concorrente e podem ter direitos autorais (o Mercado Livre remove anúncios por isso). Elas entram só como foto de partida no Gerador de Imagens; use como base de edição e não publique a foto original.</p>
                  <p data-ml-contagem className="text-xs text-gray-400">{escolhidas.length} de {anuncio.fotos.length} selecionada(s) (até {MAX_FOTOS}). Elas são guardadas no produto quando o cadastro for criado.</p>
                  <Paginacao total={anuncio.fotos.length} pagina={pagFotos.pagina} tamanho={pagFotos.tamanho} onPagina={pagFotos.setPagina} onTamanho={pagFotos.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="fotos" />
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {anuncio.fotos.slice(pf.inicio, pf.fim).map((u) => (
                      <label key={u} data-ml-foto className={`relative cursor-pointer rounded-md overflow-hidden border-2 ${escolhidas.includes(u) ? "border-purple-500" : "border-gray-700 opacity-60"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={fotoDoAnuncio(u)} alt="" className="w-full aspect-square object-cover bg-black/30" />
                        <input type="checkbox" className="absolute top-1 left-1 w-4 h-4 accent-purple-500" checked={escolhidas.includes(u)} onChange={() => alternar(u)} />
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
