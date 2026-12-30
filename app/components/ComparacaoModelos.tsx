"use client";
// Tela comparativa dos Novos Cadastros: aparece ANTES de gerar a planilha do Tiny. Para cada produto pai mostra o produto novo
// ao lado do produto base (o produto parecido do Tiny) e pergunta "é esse modelo?". Só depois disso o app monta título, medidas
// e descrição — quase tudo sem IA; a IA (Claude) só entra, se marcada, para escrever/ajustar a descrição.

import React, { useMemo, useState } from "react";
import { LIMITE_TITULO } from "../../lib/adaptarModelo";
import { acharModeloPorSku, compararProdutoModelo } from "../../lib/comparacaoModelos";
import { modeloParecido, rankearModelos } from "../../lib/padroesAnuncios";
import AnuncioReferenciaPai from "./AnuncioReferenciaPai";

export interface ModeloResumo {
  id: string; titulo: string; marca?: string | null; sku?: string | null; categoria?: string | null;
  altura?: any; largura?: any; comprimento?: any; peso?: any;
}
export interface PaiParaComparar { chave: string; nome: string; marca: string; variacoes: number }
export interface EscolhaTela {
  modeloId: string | null; titulo: string; usarIA: boolean;
  /** SKU do produto base no Tiny: na criação, a categoria e o que o cadastro não preencheu são lidos dele ao vivo */
  modeloSku?: string;
  /** anúncio do Mercado Livre (já lido) que serve de fonte para a IA escrever a descrição; ausente = sem anúncio de referência */
  linkAnuncio?: string;
  /** texto da página do anúncio colado pelo usuário (quando o servidor não consegue ler o link); a IA usa isto no lugar da leitura do link */
  textoAnuncio?: string;
  /** fotos desse anúncio escolhidas como base das imagens (só no navegador; o servidor não as recebe) */
  fotosAnuncio?: string[];
}

interface Estado { decisao: "sim" | "nao"; modeloId: string; titulo: string; tituloEditado: boolean; usarIA: boolean; skuBusca: string; msgBusca: string; linkAnuncio: string; textoAnuncio: string; fotosAnuncio: string[] }

const medidas = (m: ModeloResumo) => {
  const n = (v: any) => (v === null || v === undefined || v === "" ? "?" : String(v));
  return `${n(m.altura)}×${n(m.largura)}×${n(m.comprimento)} cm · ${n(m.peso)} kg`;
};

export interface RespostaBuscaTiny { modelo?: ModeloResumo; candidatos?: { id: number; sku: string; nome: string }[]; erro?: string }

const txtSku = (v: any) => String(v ?? "").trim();

export default function ComparacaoModelos({ pais, modelos: modelosIniciais, iaConfigurada, linhas = [], modo = "cadastro", rotuloConfirmar, buscarNoTiny, onCancelar, onConfirmar }: {
  pais: PaiParaComparar[];
  modelos: ModeloResumo[];
  /** linhas novas do lote (ex.: "Xodo"), para separar linha e estampa no título */
  linhas?: string[];
  /** "cadastro" (Novos Cadastros): produto novo; "correcao" (Correção de anúncios): anúncio que já existe, só é alterado quando há modelo */
  modo?: "cadastro" | "correcao";
  /** false = a chave ANTHROPIC_API_KEY não está no Vercel: a opção de IA fica desligada */
  iaConfigurada: boolean;
  /** Texto do botão que confirma (padrão: "Gerar planilha do Tiny" / "Corrigir anúncios"). */
  rotuloConfirmar?: string;
  /** Puxa um produto do Tiny pela API (SKU, nome ou id) e o devolve já salvo no catálogo, pronto para servir de modelo. Sem isso o botão "Buscar no Tiny" não aparece. */
  buscarNoTiny?: (busca: { termo?: string; id?: number }) => Promise<RespostaBuscaTiny>;
  onCancelar: () => void;
  onConfirmar: (escolhas: Record<string, EscolhaTela>) => void;
}) {
  // modelos do catálogo + os que forem puxados do Tiny durante esta tela
  const [importados, setImportados] = useState<ModeloResumo[]>([]);
  const modelos = useMemo(() => [...modelosIniciais.filter((m) => !importados.some((i) => String(i.id) === String(m.id))), ...importados], [modelosIniciais, importados]);
  const [tiny, setTiny] = useState<Record<string, { ocupado: boolean; candidatos: { id: number; sku: string; nome: string }[] }>>({});
  const inicial = useMemo(() => {
    const r: Record<string, Estado> = {};
    for (const p of pais) {
      const parecido = modeloParecido(p.nome, p.marca, modelosIniciais, linhas);
      const modelo = parecido;
      // correção: se o anúncio é o PRÓPRIO modelo (mesmo SKU), o padrão é não mexer nele
      const ehOModelo = modo === "correcao" && modelosIniciais.some((m) => String(m.sku ?? "").trim() !== "" && String(m.sku).trim() === p.chave);
      const decisao: "sim" | "nao" = parecido && !ehOModelo ? "sim" : "nao";
      r[p.chave] = {
        decisao, modeloId: modelo ? String(modelo.id) : "",
        titulo: modelo ? compararProdutoModelo(p.nome, modelo.titulo, p.marca, linhas).titulo : p.nome,
        tituloEditado: false, usarIA: modo === "cadastro" && decisao === "nao" && iaConfigurada, skuBusca: "", msgBusca: "", linkAnuncio: "", textoAnuncio: "", fotosAnuncio: [],
      };
    }
    return r;
  }, [pais, modelosIniciais, iaConfigurada, linhas, modo]);
  const [estado, setEstado] = useState<Record<string, Estado>>(inicial);
  // o ranking de modelos de cada anúncio só depende do nome: calcula uma vez (a tela re-renderiza a cada alteração)
  const ranques = useMemo(() => {
    const r: Record<string, ReturnType<typeof rankearModelos>> = {};
    for (const p of pais) r[p.chave] = rankearModelos(p.nome, p.marca, modelos, linhas);
    return r;
  }, [pais, modelos, linhas]);

  const mudar = (chave: string, f: (e: Estado) => Estado) => setEstado((s) => ({ ...s, [chave]: f(s[chave]) }));
  const modeloDe = (id: string) => modelos.find((m) => String(m.id) === id) || null;

  /** Escolher um modelo na lista é "linkar" o produto a ele: passa a valer "É esse modelo" (título, categoria, medidas e peso do modelo). Para não usar, é só trocar para "Não é esse modelo". */
  const escolherModelo = (p: PaiParaComparar, id: string) =>
    mudar(p.chave, (e) => {
      const m = modeloDe(id);
      if (!m) return { ...e, modeloId: id };
      return {
        ...e, modeloId: id, decisao: "sim",
        usarIA: false, // com modelo bastam as trocas automáticas; a IA só entra se a pessoa marcar
        titulo: e.tituloEditado ? e.titulo : compararProdutoModelo(p.nome, m.titulo, p.marca, linhas).titulo,
      };
    });

  const decidir = (p: PaiParaComparar, decisao: "sim" | "nao") =>
    mudar(p.chave, (e) => {
      const m = modeloDe(e.modeloId);
      return {
        ...e, decisao,
        usarIA: modo === "cadastro" && iaConfigurada && decisao === "nao",   // sem modelo a IA é quem escreve a descrição; com modelo bastam as trocas automáticas
        titulo: e.tituloEditado ? e.titulo : decisao === "sim" && m ? compararProdutoModelo(p.nome, m.titulo, p.marca, linhas).titulo : p.nome,
      };
    });

  const buscarSku = (p: PaiParaComparar) => {
    const e = estado[p.chave];
    const achou = acharModeloPorSku(e.skuBusca, modelos);
    if (!achou) {
      mudar(p.chave, (x) => ({ ...x, msgBusca: e.skuBusca.trim() ? `Nenhum produto base salvo tem o SKU ${e.skuBusca.trim()}. Use “Buscar no Tiny” para puxá-lo.` : "Digite o SKU do modelo." }));
      return;
    }
    mudar(p.chave, (x) => ({
      ...x, decisao: "sim", modeloId: String(achou.id), usarIA: false, msgBusca: `Modelo encontrado: ${achou.titulo}`,
      titulo: x.tituloEditado ? x.titulo : compararProdutoModelo(p.nome, achou.titulo, p.marca, linhas).titulo,
    }));
  };

  /** Puxa o produto completo do Tiny pela API, grava no catálogo e o escolhe como modelo deste produto. */
  const buscarTiny = async (p: PaiParaComparar, busca?: { id?: number }) => {
    if (!buscarNoTiny) return;
    const e = estado[p.chave];
    const termo = e.skuBusca.trim();
    if (!busca?.id && !termo) { mudar(p.chave, (x) => ({ ...x, msgBusca: "Digite o SKU (ou parte do nome) do produto do Tiny." })); return; }
    setTiny((t) => ({ ...t, [p.chave]: { ocupado: true, candidatos: [] } }));
    mudar(p.chave, (x) => ({ ...x, msgBusca: "Buscando no Tiny…" }));
    let r: RespostaBuscaTiny;
    try { r = await buscarNoTiny(busca?.id ? { id: busca.id } : { termo }); } catch (err: any) { r = { erro: String(err?.message || err) }; }
    if (r.candidatos?.length) { setTiny((t) => ({ ...t, [p.chave]: { ocupado: false, candidatos: r.candidatos! } })); mudar(p.chave, (x) => ({ ...x, msgBusca: "Vários produtos do Tiny combinam: escolha um abaixo." })); return; }
    setTiny((t) => ({ ...t, [p.chave]: { ocupado: false, candidatos: [] } }));
    if (!r.modelo) { mudar(p.chave, (x) => ({ ...x, msgBusca: r.erro || "Não consegui puxar o produto do Tiny." })); return; }
    const m = r.modelo;
    setImportados((l) => [...l.filter((x) => String(x.id) !== String(m.id)), m]);
    mudar(p.chave, (x) => ({
      ...x, decisao: "sim", modeloId: String(m.id), usarIA: false, msgBusca: `Modelo encontrado no Tiny: ${m.titulo}`,
      titulo: x.tituloEditado ? x.titulo : compararProdutoModelo(p.nome, m.titulo, p.marca, linhas).titulo,
    }));
  };

  const confirmar = () => {
    const out: Record<string, EscolhaTela> = {};
    for (const p of pais) {
      const e = estado[p.chave];
      const sim = e.decisao === "sim" && !!modeloDe(e.modeloId);
      out[p.chave] = {
        modeloId: sim ? e.modeloId : null, ...(sim && txtSku(modeloDe(e.modeloId)?.sku) ? { modeloSku: txtSku(modeloDe(e.modeloId)?.sku) } : {}), titulo: sim ? e.titulo.trim() : "", usarIA: iaConfigurada && e.usarIA && (modo === "cadastro" || sim),
        ...(e.linkAnuncio || e.textoAnuncio ? { linkAnuncio: e.linkAnuncio, ...(e.textoAnuncio ? { textoAnuncio: e.textoAnuncio } : {}), ...(modo === "cadastro" ? { fotosAnuncio: e.fotosAnuncio } : {}) } : {}),
      };
    }
    onConfirmar(out);
  };

  const campo = "bg-[#1b1f38] text-sm text-white px-3 py-2 rounded-lg border border-gray-700 focus:border-purple-500 outline-none";

  return (
    <div data-comparacao className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center overflow-y-auto p-4">
      <div className="w-full max-w-5xl bg-[#0d0f18] border border-gray-700 rounded-2xl shadow-2xl my-6">
        <div className="p-5 border-b border-gray-800">
          <h2 className="text-xl font-bold text-white">{modo === "correcao" ? "Escolher o modelo de cada anúncio" : "Confirmar o modelo de cada produto"}</h2>
          <p className="text-xs text-gray-400 mt-1">
            {modo === "correcao"
              ? "Para cada anúncio da planilha, escolha com qual produto base do Tiny ele deve ser parecido: o app corrige o título (troca só a estampa), a descrição, o SEO, a categoria, as medidas e o peso com base nele. Em “Não é esse modelo” o anúncio não é alterado. "
              : null}
            {modo === "correcao" ? null : "Compare o produto novo com o produto base do Tiny."} Se for o mesmo modelo, o app só troca a estampa (e a capacidade, se mudar) no título,
            na descrição, no SEO e nas palavras-chave, e a categoria é lida do produto base direto no Tiny na hora do envio (o que você preencheu em Novos Cadastros vale sempre; medidas e peso em branco vêm dele). Se não for, a descrição sai genérica.
            {iaConfigurada
              ? " A IA (Claude, modelo mais barato) só é usada nas descrições marcadas abaixo."
              : " A IA não está configurada (falta a chave ANTHROPIC_API_KEY no Vercel): as descrições saem pelas regras automáticas."}
          </p>
        </div>

        <div className="p-5 space-y-4">
          {pais.map((p) => {
            const e = estado[p.chave];
            const ranque = ranques[p.chave] || [];
            const idsParecidos = new Set(ranque.map((r) => String(r.padrao.id)));
            const outros = modelos.filter((m) => !idsParecidos.has(String(m.id))).sort((a, b) => String(a.titulo).localeCompare(String(b.titulo)));
            const modelo = modeloDe(e.modeloId);
            const cmp = modelo ? compararProdutoModelo(p.nome, modelo.titulo, p.marca, linhas) : null;
            const nivel = modelo ? ranque.find((r) => String(r.padrao.id) === String(modelo.id))?.nivel : undefined;
            return (
              <div key={p.chave} data-comp-pai={p.chave} className="bg-[#131625] border border-gray-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 p-3">
                    <p className="text-xs text-emerald-300 font-semibold">{modo === "correcao" ? "Anúncio atual" : "Produto novo"} (SKU pai {p.chave}, {p.variacoes} variação(ões))</p>
                    <p data-comp-nome className="text-sm text-white mt-1">{p.nome}</p>
                    <p className="text-xs text-gray-400 mt-1">Marca: {p.marca}</p>
                  </div>
                  <div className="rounded-lg border border-purple-900/60 bg-purple-950/20 p-3">
                    <p className="text-xs text-purple-300 font-semibold">Produto base (Padronização)</p>
                    {modelos.length === 0 ? (
                      <p className="text-sm text-gray-400 mt-1">Nenhum modelo cadastrado na aba Padronização.</p>
                    ) : (
                      <select data-comp-modelo value={e.modeloId} onChange={(ev) => escolherModelo(p, ev.target.value)} className={`${campo} w-full mt-1`}>
                        {!e.modeloId && <option value="">Escolha um modelo…</option>}
                        {ranque.length > 0 && (
                          <optgroup label="Mais parecidos com o produto novo">
                            {ranque.map((r) => <option key={r.padrao.id} value={String(r.padrao.id)}>{r.padrao.titulo}{r.padrao.sku ? ` (SKU ${r.padrao.sku})` : ""}</option>)}
                          </optgroup>
                        )}
                        {outros.length > 0 && (
                          <optgroup label="Todos os modelos">
                            {outros.map((m) => <option key={m.id} value={String(m.id)}>{m.titulo}{m.sku ? ` (SKU ${m.sku})` : ""}</option>)}
                          </optgroup>
                        )}
                      </select>
                    )}
                    {modelo && (
                      <p data-comp-dados-modelo className="text-xs text-gray-400 mt-1">
                        Categoria (copiada do modelo, sem alteração): <span className="text-purple-200">{modelo.categoria || "sem categoria"}</span> · {medidas(modelo)}
                      </p>
                    )}
                    {modelo && e.decisao === "sim" && <p data-comp-medidas-saida className="text-xs text-emerald-300 mt-1">Vai para o Tiny: categoria, medidas e peso do modelo ({medidas(modelo)}), sem alteração.</p>}
                    {modelo && e.decisao !== "sim" && <p data-comp-medidas-aviso className="text-xs text-amber-300 mt-1">⚠️ “Não é esse modelo”: as medidas e o peso deste modelo NÃO serão usados. Para usar, troque para “É esse modelo”.</p>}
                    {modelo && nivel === "mesma-linha" && <p data-comp-nivel className="text-xs text-emerald-300 mt-1">Mesmo tipo de produto e mesma linha.</p>}
                    {modelo && nivel === "mesmo-tipo" && <p data-comp-nivel className="text-xs text-amber-300 mt-1">Mesmo tipo de produto, mas outra linha: confira se a categoria e as medidas servem.</p>}
                    {modelo && !nivel && <p data-comp-nivel className="text-xs text-amber-300 mt-1">Este modelo é de outro tipo de produto: confira a categoria e as medidas.</p>}
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-xs text-gray-400">
                    É esse modelo?
                    <select data-comp-decisao value={e.decisao} onChange={(ev) => decidir(p, ev.target.value as "sim" | "nao")} className={`${campo} block mt-1 min-w-[190px]`}>
                      <option value="sim" disabled={!e.modeloId}>É esse modelo</option>
                      <option value="nao">Não é esse modelo</option>
                    </select>
                  </label>
                  <label className="text-xs text-gray-400">
                    Ou procure o modelo pelo SKU
                    <span className="flex gap-2 mt-1">
                      <input data-comp-sku value={e.skuBusca} onChange={(ev) => mudar(p.chave, (x) => ({ ...x, skuBusca: ev.target.value, msgBusca: "" }))}
                        onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); buscarSku(p); } }}
                        placeholder="SKU do modelo" className={`${campo} w-40`} />
                      <button type="button" data-comp-buscar onClick={() => buscarSku(p)} className="bg-purple-700 hover:bg-purple-600 text-white text-xs font-semibold px-3 rounded-lg cursor-pointer">Buscar</button>
                      {buscarNoTiny && <button type="button" data-comp-buscar-tiny disabled={tiny[p.chave]?.ocupado} onClick={() => buscarTiny(p)} title="Puxa o produto completo do Tiny pela API (descrição, categoria, medidas, peso, NCM, variações) e usa como modelo" className="bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white text-xs font-semibold px-3 rounded-lg cursor-pointer whitespace-nowrap">{tiny[p.chave]?.ocupado ? "Buscando…" : "Buscar no Tiny (API)"}</button>}
                    </span>
                  </label>
                  {e.msgBusca && <p data-comp-msg-sku className={`text-xs ${e.msgBusca.startsWith("Modelo encontrado") ? "text-emerald-300" : "text-amber-300"}`}>{e.msgBusca}</p>}
                  {(tiny[p.chave]?.candidatos || []).length > 0 && (
                    <div data-comp-candidatos-tiny className="w-full flex flex-wrap gap-2">
                      {tiny[p.chave].candidatos.map((c) => <button key={c.id} type="button" onClick={() => buscarTiny(p, { id: c.id })} className="text-xs bg-[#1b1f38] border border-sky-800 hover:border-sky-500 text-gray-100 rounded-lg px-3 py-1.5 cursor-pointer text-left">{c.nome}{c.sku ? ` (SKU ${c.sku})` : ""}</button>)}
                    </div>
                  )}
                </div>

                {e.decisao === "sim" && cmp ? (
                  <div className="space-y-2">
                    <p data-comp-muda className="text-xs text-gray-300">
                      {cmp.estampaNova && (
                        <span data-comp-estampa className="block mb-1">
                          Estampa identificada: <b className="text-red-300">{cmp.estampaAntiga || "(nenhuma no modelo)"}</b> → <b className="text-emerald-300">{cmp.estampaNova}</b>. O resto do título é do modelo, sem mudar.
                        </span>
                      )}
                      {cmp.trocas.length === 0
                        ? "Mesmo nome do modelo: nada a trocar nos textos."
                        : <>Troca nos textos: {cmp.trocas.map((t, i) => <span key={i} className="mr-2"><b className="text-red-300">{t.de}</b> → <b className="text-emerald-300">{t.para || "(remover)"}</b></span>)}</>}
                    </p>
                    {cmp.capacidadeDiferente && (
                      <p data-comp-aviso-cap className="text-xs text-amber-300">⚠️ A capacidade do produto novo é diferente da do modelo. Se não for o mesmo produto, escolha “Não é esse modelo”.</p>
                    )}
                    <label className="text-xs text-gray-400 block">
                      Título que vai para o Tiny ({e.titulo.length}/{LIMITE_TITULO} caracteres)
                      <input data-comp-titulo value={e.titulo} onChange={(ev) => mudar(p.chave, (x) => ({ ...x, titulo: ev.target.value, tituloEditado: true }))} className={`${campo} w-full mt-1 ${e.titulo.length > LIMITE_TITULO ? "border-red-500" : ""}`} />
                    </label>
                    {e.titulo.length > LIMITE_TITULO && <p className="text-xs text-red-300">O título passa de {LIMITE_TITULO} caracteres; o marketplace pode cortar.</p>}
                  </div>
                ) : (
                  <p data-comp-generico className="text-xs text-gray-300">{modo === "correcao"
                    ? "Sem modelo: este anúncio não será alterado (sai na planilha exatamente como veio)."
                    : "Sem modelo de referência: o título fica como o nome do produto, a categoria fica em branco e as medidas vêm da aba Dimensões e Peso ou do cadastro (só se não houver nenhuma informação ficam as genéricas 20×20×20 cm e 0,5 kg). A descrição sai genérica."}</p>
                )}

                {(modo === "cadastro" || e.decisao === "sim") && <AnuncioReferenciaPai id={p.chave} iaConfigurada={iaConfigurada} semFotos={modo === "correcao"} aoMudar={(v) => mudar(p.chave, (x) => ({ ...x, linkAnuncio: v.link, textoAnuncio: v.texto || "", fotosAnuncio: v.fotos }))} />}

                {(modo === "cadastro" || e.decisao === "sim") && <label className={`flex items-center gap-2 text-xs ${iaConfigurada ? "text-gray-300" : "text-gray-600"}`}>
                  <input data-comp-ia type="checkbox" disabled={!iaConfigurada} checked={iaConfigurada && e.usarIA} onChange={(ev) => mudar(p.chave, (x) => ({ ...x, usarIA: ev.target.checked }))} className="accent-purple-600" />
                  {e.decisao === "sim" ? "Usar IA para reescrever a descrição (gasta tokens; sem isso só troca a estampa)" : "Usar IA para escrever a descrição genérica (gasta tokens; sem isso usa o texto padrão)"}
                </label>}
              </div>
            );
          })}
        </div>

        <div className="p-5 border-t border-gray-800 flex justify-end gap-3">
          <button type="button" data-comp-cancelar onClick={onCancelar} className="bg-gray-700 hover:bg-gray-600 text-white px-5 py-2 rounded-lg text-sm cursor-pointer">Cancelar</button>
          <button type="button" data-comp-confirmar onClick={confirmar} className="bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2 rounded-lg text-sm font-bold cursor-pointer">{rotuloConfirmar || (modo === "correcao" ? "Corrigir anúncios" : "Gerar planilha do Tiny")}</button>
        </div>
      </div>
    </div>
  );
}
