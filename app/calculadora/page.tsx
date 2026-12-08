"use client";
import React, { useState, useEffect, useMemo } from "react";
import { supabase } from "../../lib/supabase";
import { useRouter } from "next/navigation";
import Navbar from "../components/Navbar";
import * as XLSX from "xlsx";
import { lerArquivoComoLinhas } from "../../lib/lerArquivo";
import { carregarPaiManual } from "../../lib/skuPaiDb";
import { acharPdvIdeal, type ParametrosFaixa } from "../../lib/pdvIdeal";
import { paiDoSku, normalizarSkuPai, custoDoPai, type RegraCustoPai } from "../../lib/skuPai";
import { escolherRegraPorPreco, inicioDaFaixa } from "../../lib/faixaTarifa";
import { avaliarPdv, lerTabelaPdv, lerTolerancia, normalizarSku, pisoDoPdv, regraMaisRigida, textoDoAviso, type RegraPdv } from "../../lib/pdvMarcas";
import { indiceDaLetra } from "../../lib/cobertura";
import PrecificacaoPorMarca, { useCfgMarcas } from "../components/PrecificacaoPorMarca";
import { aplicarMarca, listarMarcas } from "../../lib/precificacaoMarcas";
import { regrasTarifacaoDoCanal, canaisDerivadosParaCalculadora } from "../../lib/canalBase";

const matrizFretes = [
  { atePeso: 0.3, faixas: { "78.99": 8.15, "99.99": 12.95, "119.99": 14.95, "149.99": 16.95, "199.99": 19.05, "200": 21.65 } },
  { atePeso: 0.5, faixas: { "78.99": 8.25, "99.99": 13.85, "119.99": 16.15, "149.99": 18.15, "199.99": 20.45, "200": 23.25 } },
  { atePeso: 1.0, faixas: { "78.99": 8.45, "99.99": 14.45, "119.99": 16.85, "149.99": 19.05, "199.99": 21.35, "200": 24.45 } },
  { atePeso: 1.5, faixas: { "78.99": 8.65, "99.99": 14.75, "119.99": 17.15, "149.99": 19.45, "199.99": 21.75, "200": 25.45 } },
  { atePeso: 2.0, faixas: { "78.99": 8.75, "99.99": 15.05, "119.99": 17.65, "149.99": 19.85, "199.99": 22.25, "200": 25.55 } },
  { atePeso: 3.0, faixas: { "78.99": 9.15, "99.99": 16.45, "119.99": 19.15, "149.99": 21.65, "199.99": 24.35, "200": 27.05 } },
  { atePeso: 4.0, faixas: { "78.99": 9.75, "99.99": 17.85, "119.99": 20.75, "149.99": 23.35, "199.99": 26.35, "200": 29.25 } },
  { atePeso: 5.0, faixas: { "78.99": 10.25, "99.99": 19.75, "119.99": 22.85, "149.99": 26.05, "199.99": 29.25, "200": 32.45 } },
  { atePeso: 6.0, faixas: { "78.99": 10.35, "99.99": 25.95, "119.99": 29.15, "149.99": 33.35, "199.99": 36.45, "200": 40.85 } },
  { atePeso: 7.0, faixas: { "78.99": 10.45, "99.99": 27.55, "119.99": 31.65, "149.99": 36.75, "199.99": 40.85, "200": 45.25 } },
];

function calcularFreteML(pdv: number, pesoReal: number, altura: number, largura: number, comprimento: number): number {
  if (pdv < 79.00) return 0.00;
  const pesoVolumetrico = (altura * largura * comprimento) / 6000;
  const pesoConsiderado = Math.max(pesoReal, pesoVolumetrico);
  let linhaFrete = matrizFretes.find(m => pesoConsiderado <= m.atePeso);
  if (!linhaFrete) linhaFrete = matrizFretes[matrizFretes.length - 1];

  let valorFrete = 0;
  if (pdv < 79) valorFrete = linhaFrete.faixas["78.99"];
  else if (pdv < 100) valorFrete = linhaFrete.faixas["99.99"];
  else if (pdv < 120) valorFrete = linhaFrete.faixas["119.99"];
  else if (pdv < 150) valorFrete = linhaFrete.faixas["149.99"];
  else if (pdv < 200) valorFrete = linhaFrete.faixas["199.99"];
  else valorFrete = linhaFrete.faixas["200"];
  return valorFrete || 0;
}

function skuValido(sku: string): boolean {
  const limpo = normalizarSku(sku);
  return limpo.length >= 10;
}

function parsePorcentagem(valor: any): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") return (valor > 0 && valor < 1) ? valor * 100 : valor;
  let s = String(valor).replace(/%/g, "").trim().replace(",", ".");
  const num = parseFloat(s);
  if (isNaN(num)) return 0;
  return (num > 0 && num < 1) ? num * 100 : num;
}

const formatarMoeda = (valor: number) =>
  "R$ " + (Number(valor) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface LinhaReversa {
  sku: string; anuncio: string; pdv: number | null; custo: number | null; comissaoPct: number | null; valorComissao: number | null;
  tarifaFixa: number | null; frete: number | null; imposto: number | null; rebate: number; lucro: number | null; margem: number | null; obs: string;
  pdvTabela: number | null; pdvMinimo: number | null; abaixoPdv: boolean;
}
interface ResultadoReversa {
  nomeArquivo: string; canal: string; linhas: LinhaReversa[]; total: number; calculados: number; semCusto: number; semPreco: number; prejuizo: number;
  margemMedia: number; comRegra: number; abaixoPdv: number;
}

export default function CalculadoraPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [modoCalculo, setModoCalculo] = useState<"pdv_ideal" | "reversa" | "custo_ideal">("pdv_ideal");

  const [skuBusca, setSkuBusca] = useState("");
  const [marcaFiltro, setMarcaFiltro] = useState("");
  const [margemAlvo, setMargemAlvo] = useState("30");
  const [precoFixo, setPrecoFixo] = useState("60.00");
  const [precoAlvoCustoIdeal, setPrecoAlvoCustoIdeal] = useState("100.00");
  const [margemCustoIdeal, setMargemCustoIdeal] = useState("20");

  // Estado para armazenar o valor de rebate inserido por canal
  const [rebatesCanais, setRebatesCanais] = useState<{ [key: string]: string }>({});

  const [produtoEncontrado, setProdutoEncontrado] = useState<any>(null);
  const [custosMap, setCustosMap] = useState<Map<string, any>>(new Map());
  
  const [mapeamentoMl1, setMapeamentoMl1] = useState<Map<string, any[]>>(new Map());
  const [mapeamentoMl2, setMapeamentoMl2] = useState<Map<string, any[]>>(new Map());
  
  const [canaisConfig, setCanaisConfig] = useState<string[]>([]);
  const [regrasTarifacao, setRegrasTarifacao] = useState<any[]>([]);
  const [canaisSelecionados, setCanaisSelecionados] = useState<string[]>([]);

  const [subAba, setSubAba] = useState<"calculadora" | "lote" | "pdv">("calculadora");
  // PDV das marcas (compliance de preço): por SKU, o PDV permitido e quantos % pode ficar abaixo
  const [pdvMarcas, setPdvMarcas] = useState<Map<string, RegraPdv & { skuOriginal?: string; arquivo?: string }>>(new Map());
  const [formPdv, setFormPdv] = useState({ linha: "2", colSku: "A", colPdv: "B", tol: "", marca: "" });
  const [processandoPdv, setProcessandoPdv] = useState(false);
  const [avisoPdvUp, setAvisoPdvUp] = useState<{ tipo: "ok" | "erro" | "info"; linhas: string[] } | null>(null);
  const [buscaPdv, setBuscaPdv] = useState("");
  // SKU pai (informação central do app: 5 primeiros dígitos + ajustes manuais do Mapa de Cadastros)
  const [paiManual, setPaiManual] = useState<Map<string, string>>(new Map());
  const [regraCustoPai, setRegraCustoPai] = useState<RegraCustoPai>("maior");
  const [mapaMlb, setMapaMlb] = useState<Map<string, any>>(new Map());   // anúncio (MLB) -> comissão e medidas
  // Margem reversa em lote (planilha de anúncios com o preço de venda)
  const [canalReversa, setCanalReversa] = useState("Mercado Livre 1 Clássico");
  const [filtroRev, setFiltroRev] = useState<"todos" | "prejuizo" | "pendentes" | "abaixo_pdv">("todos");
  const [processandoRev, setProcessandoRev] = useState(false);
  const [erroRev, setErroRev] = useState("");
  const [resultadoRev, setResultadoRev] = useState<ResultadoReversa | null>(null);
  // correção de custo (lápis) do produto buscado
  const [editandoCusto, setEditandoCusto] = useState(false);
  const [custoEdit, setCustoEdit] = useState("");
  const [salvandoCusto, setSalvandoCusto] = useState(false);
  const [avisoCusto, setAvisoCusto] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  // Precificação em lote (planilha de SKUs)
  const [custosTodos, setCustosTodos] = useState<Map<string, any>>(new Map());
  const [canalLote, setCanalLote] = useState("Mercado Livre 1 Clássico");
  const [margemLote, setMargemLote] = useState("30");
  // Amazon na fórmula do Mercado Livre Premium: o ML compara os preços dos dois canais, então o PDV da Amazon sai do mesmo cálculo do ML
  const [amazonComoMl, setAmazonComoMl] = useState(false);
  const [contaMlEspelho, setContaMlEspelho] = useState("Mercado Livre 1 Premium");
  const ehAmazonLote = /amazon/i.test(canalLote);
  const espelharMl = ehAmazonLote && amazonComoMl;
  const canalCalculoLote = espelharMl ? contaMlEspelho : canalLote;
  const [processandoLote, setProcessandoLote] = useState(false);
  const [resultadoLote, setResultadoLote] = useState<{ nomeArquivo: string; canal: string; margem: number; linhas: any[][]; total: number; calculados: number; semCusto: number; inviaveis: number; comRegra: number; porMarca: number; forasMarca: number; marcaAtiva: boolean; alertas: { sku: string; pdv: number; minimo: number; falta: number }[] } | null>(null);
  const [erroLote, setErroLote] = useState("");
  const [cfgMarcas, setCfgMarcas] = useCfgMarcas("calculadora_lote");
  const marcasLista = useMemo(() => listarMarcas(Array.from(custosTodos.values())), [custosTodos]);

  // SKU pai -> SKUs filhos (base de custos + anúncios). O pai segue a mesma regra do Mapa de Cadastros (5 dígitos + ajustes manuais).
  const filhosPorPai = useMemo(() => {
    const grupos = new Map<string, Set<string>>();
    const add = (k: string) => {
      if (!k) return;
      const pai = paiDoSku(k, paiManual);
      if (!pai) return;
      const g = grupos.get(pai); if (g) g.add(k); else grupos.set(pai, new Set([k]));
    };
    custosMap.forEach((_v, k) => add(k));
    mapeamentoMl1.forEach((_v, k) => add(k));
    mapeamentoMl2.forEach((_v, k) => add(k));
    const out = new Map<string, string[]>();
    grupos.forEach((set, pai) => out.set(pai, Array.from(set).sort()));
    return out;
  }, [custosMap, mapeamentoMl1, mapeamentoMl2, paiManual]);

  // Anúncios de um SKU; para a chave de um pai ("pai:12345") junta os anúncios de todos os filhos.
  const anunciosDe = (mapa: Map<string, any[]>, chave: string): any[] => {
    if (chave.startsWith("pai:")) {
      const filhos = filhosPorPai.get(chave.slice(4)) || [];
      return filhos.flatMap((f) => mapa.get(f) || []);
    }
    return mapa.get(chave) || [];
  };

  // O texto digitado/na planilha é um SKU ou um SKU pai? Devolve a chave de cálculo e o custo (do SKU, ou do pai pela regra escolhida).
  const resolverCodigo = (texto: any): { tipo: "sku" | "pai"; chave: string; custo: number; filhos: string[]; custosFilhos: number[]; naBase: boolean } | null => {
    const k = normalizarSku(texto);
    if (!k) return null;
    if (k.length < 10) {
      const pai = normalizarSkuPai(texto);
      const filhos = filhosPorPai.get(pai);
      if (filhos && filhos.length > 0) {
        const custosFilhos = filhos.map((f) => Number(custosTodos.get(f)?.custo_unitario || 0));
        return { tipo: "pai", chave: "pai:" + pai, custo: custoDoPai(custosFilhos, regraCustoPai), filhos, custosFilhos, naBase: true };
      }
    }
    const info = custosTodos.get(k);
    return { tipo: "sku", chave: k, custo: info ? Number(info.custo_unitario || 0) : 0, filhos: [], custosFilhos: [], naBase: Boolean(info) };
  };

  // Regra de PDV da marca para um SKU (ou, no SKU pai, a mais rígida entre os filhos que têm regra)
  const regraPdvDe = (chave: string): RegraPdv | null => {
    if (!chave || pdvMarcas.size === 0) return null;
    if (chave.startsWith("pai:")) return regraMaisRigida((filhosPorPai.get(chave.slice(4)) || []).map((f) => pdvMarcas.get(f)));
    return pdvMarcas.get(chave) || null;
  };

  // trocou a regra do custo do pai: atualiza o produto que está na tela
  useEffect(() => {
    setProdutoEncontrado((p: any) => (p?.isPai ? { ...p, custo_unitario: custoDoPai(p.custosFilhos || [], regraCustoPai) } : p));
  }, [regraCustoPai]);

  useEffect(() => {
    const usuarioLogado = localStorage.getItem("usuario_logado");
    if (!usuarioLogado) {
      router.push("/login");
      return;
    }

    const listaNomesCanais = [
      "Mercado Livre 1 Clássico", 
      "Mercado Livre 1 Premium", 
      "Mercado Livre 2 Clássico", 
      "Mercado Livre 2 Premium", 
      "Amazon", "Shopee", "Magalu", "Netshoes", "Shein", "TikTok Shop", "Centauro", "Site"
    ];
    setCanaisConfig(listaNomesCanais);
    // Contas da GCA e canais novos cadastrados em Regras também entram na lista (você marca quais quer ver)
    supabase.from("config_regras_canais").select("canal").order("id").then(({ data }) => {
      const extras = canaisDerivadosParaCalculadora((data || []).map((r: any) => String(r.canal || "")));
      if (extras.length) setCanaisConfig((atual) => [...atual, ...extras.filter((e) => !atual.includes(e))]);
    });

    const canaisSalvosDoUsuario = localStorage.getItem(`canais_selecionados_${usuarioLogado}`);
    if (canaisSalvosDoUsuario) {
      try {
        const parsed = JSON.parse(canaisSalvosDoUsuario);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCanaisSelecionados(parsed);
        } else {
          setCanaisSelecionados(listaNomesCanais);
        }
      } catch (e) {
        setCanaisSelecionados(listaNomesCanais);
      }
    } else {
      setCanaisSelecionados(listaNomesCanais);
    }

    try { const f = JSON.parse(localStorage.getItem("bestfit_calc_pdv_form") || "null"); if (f && typeof f === "object") setFormPdv((a) => ({ ...a, ...f })); } catch { /* sem form lembrado */ }
    carregarBasesEmTempoReal();
  }, []);

  const salvarCanaisDoUsuario = (novosCanais: string[]) => {
    setCanaisSelecionados(novosCanais);
    const usuarioLogado = localStorage.getItem("usuario_logado");
    if (usuarioLogado) {
      localStorage.setItem(`canais_selecionados_${usuarioLogado}`, JSON.stringify(novosCanais));
    }
  };

  const carregarPdvMarcas = async () => {
    const todas: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("pdv_marcas").select("*").range(from, from + 999);
      if (!data || data.length === 0) break;
      todas.push(...data);
      if (data.length < 1000) break;
    }
    setPdvMarcas(new Map(todas.map((r: any) => [String(r.sku), { sku: String(r.sku), pdv: Number(r.pdv), tolerancia: Number(r.tolerancia_pct) || 0, marca: r.marca, skuOriginal: r.sku_original, arquivo: r.arquivo }])));
  };

  const carregarBasesEmTempoReal = async () => {
    setLoading(true);

    let allCustos: any[] = [];
    let from = 0;
    const step = 1000;
    let keep = true;
    while (keep) {
      const { data } = await supabase.from("tabela_custos_skus").select("*").range(from, from + step - 1);
      if (data && data.length > 0) {
        allCustos = [...allCustos, ...data];
        from += step;
        if (data.length < step) keep = false;
      } else keep = false;
    }

    const mapaCustos = new Map();
    allCustos.forEach((c: any) => {
      const k = normalizarSku(c.sku);
      if (k && k.length >= 10) mapaCustos.set(k, c);
    });
    setCustosMap(mapaCustos);

    const mapaTodos = new Map();
    allCustos.forEach((c: any) => {
      const k = normalizarSku(c.sku);
      if (k) mapaTodos.set(k, c);
    });
    setCustosTodos(mapaTodos);

    let allMlRegras: any[] = [];
    from = 0;
    keep = true;
    while (keep) {
      const { data } = await supabase.from("ml_anuncios_regras").select("*").range(from, from + step - 1);
      if (data && data.length > 0) {
        allMlRegras = [...allMlRegras, ...data];
        from += step;
        if (data.length < step) keep = false;
      } else keep = false;
    }

    const mapaMl1 = new Map();
    const mapaMl2 = new Map();
    const porMlb = new Map<string, any>();
    allMlRegras.forEach((m: any) => {
      const id = String(m.mlb || m.anuncio || "").trim().toUpperCase();
      if (!id) return;
      porMlb.set(id, {
        sku: String(m.sku || "").trim(),
        comissao: parsePorcentagem(m.comissao), peso_real: Number(m.peso_real || 2.0), altura: Number(m.altura || 10),
        largura: Number(m.largura || 10), comprimento: Number(m.comprimento || 10),
      });
    });
    setMapaMlb(porMlb);

    allMlRegras.forEach((m: any) => {
      const k = skuValido(m.sku) ? normalizarSku(m.sku) : "";
      if (k) {
        const comissaoVal = parsePorcentagem(m.comissao);
        const info = {
          comissao: comissaoVal,
          peso_real: Number(m.peso_real || 2.0),
          altura: Number(m.altura || 10),
          largura: Number(m.largura || 10),
          comprimento: Number(m.comprimento || 10)
        };

        const canalConta = m.canal || (m.id % 2 === 0 ? "Mercado Livre 2" : "Mercado Livre 1");

        if (canalConta === "Mercado Livre 2") {
          if (!mapaMl2.has(k)) mapaMl2.set(k, []);
          mapaMl2.get(k).push(info);
        } else {
          if (!mapaMl1.has(k)) mapaMl1.set(k, []);
          mapaMl1.get(k).push(info);
        }
      }
    });

    setMapeamentoMl1(mapaMl1);
    setMapeamentoMl2(mapaMl2);

    setPaiManual(await carregarPaiManual());
    await carregarPdvMarcas();

    const { data: tarifacaoData } = await supabase.from("config_regras_tarifacao").select("*");
    if (tarifacaoData) {
      setRegrasTarifacao(tarifacaoData);
    }

    setLoading(false);
  };

  const handleBuscarProduto = () => {
    const key = normalizarSku(skuBusca);
    setEditandoCusto(false); setAvisoCusto(null);
    // SKU pai (menos de 10 dígitos): precifica o grupo todo, com o custo escolhido (maior, média ou menor) e os anúncios de todos os filhos
    if (key && key.length < 10) {
      const cod = resolverCodigo(skuBusca);
      if (cod?.tipo === "pai") {
        const pai = cod.chave.slice(4);
        const primeiro = custosTodos.get(cod.filhos.find((f) => custosTodos.has(f)) || "");
        setProdutoEncontrado({
          sku: pai, isPai: true, pai, chave: cod.chave, filhos: cod.filhos, custosFilhos: cod.custosFilhos,
          produto: `SKU pai ${pai} — ${cod.filhos.length} SKU(s) filho(s)`,
          marca: primeiro?.marca || marcaFiltro || "BEST FIT",
          custo_unitario: cod.custo,
        });
        return;
      }
      alert("Digite um SKU com pelo menos 10 dígitos ou um SKU pai que exista na base (ex.: 20345).");
      return;
    }
    if (!key || key.length < 10) {
      alert("Digite um SKU válido com pelo menos 10 dígitos, ou o SKU pai.");
      return;
    }
    const match = custosMap.get(key);
    if (match) {
      setProdutoEncontrado(match);
    } else {
      setProdutoEncontrado({
        sku: skuBusca.trim(),
        produto: "Produto Base (Manual)",
        marca: marcaFiltro || "BEST FIT",
        custo_unitario: 25.88
      });
    }
  };

  // o produto buscado existe na base de custos (tem id)?  Se não, é só uma simulação com custo padrão.
  const produtoNaBase = Boolean(produtoEncontrado?.id);

  const abrirEdicaoCusto = () => {
    if (!produtoEncontrado) return;
    setCustoEdit(Number(produtoEncontrado.custo_unitario || 0).toFixed(2).replace(".", ","));
    setAvisoCusto(null);
    setEditandoCusto(true);
  };

  const salvarCustoProduto = async () => {
    if (!produtoEncontrado?.id) return;
    const novo = parseNumero(custoEdit);
    if (!(novo > 0)) { setAvisoCusto({ tipo: "erro", texto: "Informe um custo válido (maior que zero)." }); return; }
    setSalvandoCusto(true);
    const antigo = Number(produtoEncontrado.custo_unitario || 0);
    const { error } = await supabase.from("tabela_custos_skus").update({ custo_unitario: novo }).eq("id", produtoEncontrado.id);
    setSalvandoCusto(false);
    if (error) { setAvisoCusto({ tipo: "erro", texto: "Não consegui salvar o custo: " + error.message }); return; }
    // a base passa a ter o custo novo (calculadora, lote e demais telas leem esta tabela)
    const atualizado = { ...produtoEncontrado, custo_unitario: novo };
    const key = normalizarSku(produtoEncontrado.sku);
    setCustosMap((m) => (m.has(key) ? new Map(m).set(key, atualizado) : m));
    setCustosTodos((m) => new Map(m).set(key, atualizado));
    setProdutoEncontrado(atualizado);
    setResultadoLote(null);
    setEditandoCusto(false);
    setAvisoCusto({ tipo: "ok", texto: `Custo atualizado na base: ${formatarMoeda(antigo)} → ${formatarMoeda(novo)}.` });
  };

  const toggleCanalSelecao = (canalNome: string) => {
    let atualizados = [];
    if (canaisSelecionados.includes(canalNome)) {
      atualizados = canaisSelecionados.filter((c) => c !== canalNome);
    } else {
      atualizados = [...canaisSelecionados, canalNome];
    }
    salvarCanaisDoUsuario(atualizados);
  };

  const selecionarTodosCanais = (selecionar: boolean) => {
    if (selecionar) {
      salvarCanaisDoUsuario(canaisConfig);
    } else {
      salvarCanaisDoUsuario([]);
    }
  };

  // regra do próprio nome; senão a do canal de mesmo nome-base (TikTok GCA usa a do TikTok Shop) — lib/canalBase.ts
  const regrasDoCanalNome = (canalNome: string) => regrasTarifacaoDoCanal(regrasTarifacao, canalNome);

  // início de cada faixa de preço da tabela de tarifação do canal (usado para achar o menor preço que fecha a margem)
  const iniciosDeFaixa = (canalNome: string): number[] =>
    regrasDoCanalNome(canalNome).map((r) => inicioDaFaixa(r.faixa_preco)).filter((n) => Number.isFinite(n) && n >= 0);

  // Regra que vale para o preço: a da faixa que começa mais perto sem passar dele (ver lib/tarifacao.ts)
  const obterRegraCanalDaTabela = (canalNome: string, precoReferencia: number) => {
    const cLower = canalNome.toLowerCase();
    const regrasDoCanal = regrasDoCanalNome(canalNome);
    if (regrasDoCanal.length === 0) return { comissao: cLower.includes("premium") ? 19 : 14, tarifa_fixa: 0, frete: 0 };
    return escolherRegraPorPreco(regrasDoCanal, precoReferencia) || regrasDoCanal[0];
  };

  // Cálculo do PDV ideal de UM canal para UM SKU (mesma regra usada nos cards e na planilha em lote)
  const calcularPdvIdealCanal = (canalNome: string, skuKey: string, custoProduto: number, margemPct: number, valRebate: number) => {
    const impostoPercent = 0.09;
    const cLower = canalNome.toLowerCase();
    const anunciosSku = anunciosDe(cLower.includes("mercado livre 2") ? mapeamentoMl2 : mapeamentoMl1, skuKey);
    let comissaoPct = 0.14;
    let temMlbEncontrado = false;
    let refAnuncio: any = null;

    if (cLower.includes("mercado livre")) {
      if (cLower.includes("clássico")) {
        const matchClassico = anunciosSku.find((a: any) => a.comissao > 0 && a.comissao <= 14);
        if (matchClassico) { comissaoPct = matchClassico.comissao / 100; refAnuncio = matchClassico; temMlbEncontrado = true; }
        else { comissaoPct = 0.14; refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null; }
      } else if (cLower.includes("premium")) {
        const matchPremium = anunciosSku.find((a: any) => a.comissao > 14);
        if (matchPremium) { comissaoPct = matchPremium.comissao / 100; refAnuncio = matchPremium; temMlbEncontrado = true; }
        else { comissaoPct = 0.19; refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null; }
      }
    } else {
      refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null;
    }

    const pesoReal = refAnuncio && Number(refAnuncio.peso_real) > 0 ? Number(refAnuncio.peso_real) : 2.0;
    const altura = refAnuncio && Number(refAnuncio.altura) > 0 ? Number(refAnuncio.altura) : 10;
    const largura = refAnuncio && Number(refAnuncio.largura) > 0 ? Number(refAnuncio.largura) : 10;
    const comprimento = refAnuncio && Number(refAnuncio.comprimento) > 0 ? Number(refAnuncio.comprimento) : 10;

    // MENOR preço que fecha a margem alvo, olhando todas as faixas de tarifa/frete do canal (ver lib/pdvIdeal.ts)
    const ehMl = cLower.includes("mercado livre");
    const paramsEm = (preco: number): ParametrosFaixa => {
      if (ehMl) return { comissaoPct, tarifaFixa: preco < 79.00 ? 6.50 : 0.00, frete: calcularFreteML(preco, pesoReal, altura, largura, comprimento) };
      const regra = obterRegraCanalDaTabela(canalNome, preco);
      return { comissaoPct: Number(regra.comissao || 14) / 100, tarifaFixa: Number(regra.tarifa_fixa || 0), frete: Number(regra.frete || 0) };
    };
    const achado = acharPdvIdeal({
      pontos: ehMl ? [0, 79, 100, 120, 150, 200] : iniciosDeFaixa(canalNome),
      paramsEm, custoProduto, rebate: valRebate, margemPct, imposto: impostoPercent,
    });
    const pdvCalculado = achado.pdv;
    const inviavel = achado.inviavel;
    comissaoPct = achado.params.comissaoPct;
    const tarifaFixaFinal = achado.params.tarifaFixa;
    const freteFinal = achado.params.frete;

    const valorComissao = pdvCalculado * comissaoPct;
    const valorImposto = pdvCalculado * impostoPercent;
    const lucroLiquidoBase = pdvCalculado - (custoProduto + valorComissao + tarifaFixaFinal + freteFinal + valorImposto);
    const lucroLiquido = lucroLiquidoBase + valRebate;
    const margemFinal = pdvCalculado > 0 ? (lucroLiquido / pdvCalculado) * 100 : 0;

    return {
      pdv: pdvCalculado, comissaoPct, valorComissao, tarifaFixa: tarifaFixaFinal, frete: freteFinal, valorImposto,
      lucroLiquido, margemFinal, inviavel,
      temMlb: cLower.includes("mercado livre") ? (temMlbEncontrado || anunciosSku.length > 0) : true,
    };
  };

  // Planilha de SKUs (coluna A) -> mesma regra da calculadora no canal escolhido -> planilha SKU | PDV para baixar
  const handleUploadLote = async (file: File) => {
    setErroLote("");
    setResultadoLote(null);
    let margem = parseNumero(margemLote);
    // com "marcas sem regra ficam de fora" a margem padrão não é usada: só vale a de cada marca
    const soMarcas = cfgMarcas.ativo && cfgMarcas.semRegra === "excluir";
    const margemPadraoOk = margemLote.trim() !== "" && margem >= 0 && margem < 100;
    if (!margemPadraoOk && !soMarcas) { setErroLote("Informe uma margem válida (entre 0 e 99,9%) antes de subir a planilha."); return; }
    if (!margemPadraoOk) margem = 0;
    if (cfgMarcas.ativo && cfgMarcas.regras.length === 0 && soMarcas) { setErroLote("Adicione ao menos uma marca (ou deixe as demais usarem a margem padrão)."); return; }
    if (!canalLote) { setErroLote("Selecione o canal."); return; }
    setProcessandoLote(true);
    try {
      const linhasArquivo = await lerArquivoComoLinhas(file);
      const valRebate = parseNumero(rebatesCanais[canalCalculoLote] || "0");
      const saida: any[][] = [["SKU", "PDV", "PDV de tabela da marca", "PDV mínimo permitido", "Alerta PDV"]];
      let total = 0, calculados = 0, semCusto = 0, inviaveis = 0, comRegra = 0, porMarca = 0, forasMarca = 0;
      const extras: [string, number | ""][] = [];   // marca e lucro aplicado de cada linha da saída (mesma ordem)
      const alertas: { sku: string; pdv: number; minimo: number; falta: number }[] = [];

      linhasArquivo.forEach((linha, idx) => {
        const bruto = linha[0];
        const texto = String(bruto ?? "").trim();
        if (!texto) return;
        if (idx === 0 && !/\d/.test(texto)) return;   // cabeçalho ("SKU", "Código"...)
        total++;
        const cod = resolverCodigo(texto);
        const custo = cod ? cod.custo : 0;
        // marca do SKU (no SKU pai, a primeira marca preenchida entre os filhos)
        const marcaDoSku = !cod ? "" : cod.chave.startsWith("pai:")
          ? (cod.filhos.map((f) => String(custosTodos.get(f)?.marca ?? "").trim()).find(Boolean) || "")
          : String(custosTodos.get(cod.chave)?.marca ?? "").trim();
        const ap = aplicarMarca(cfgMarcas, marcaDoSku, margem);
        if (ap.fora) {
          forasMarca++;
          saida.push([texto, "marca sem lucro definido"]); extras.push([marcaDoSku, ""]);
          return;
        }
        if (!cod || !(custo > 0)) {
          semCusto++;
          saida.push([texto, "sem custo na base"]); extras.push([marcaDoSku, ap.margemPct]);
          return;
        }
        const r = calcularPdvIdealCanal(canalCalculoLote, cod.chave, custo, ap.margemPct, valRebate);
        if (r.inviavel || !(r.pdv > 0)) {
          inviaveis++;
          saida.push([texto, "margem inviável para o canal"]); extras.push([marcaDoSku, ap.margemPct]);
          return;
        }
        if (ap.daMarca) porMarca++;
        calculados++;
        const pdvFinal = Math.round(r.pdv * 100) / 100;
        const av = avaliarPdv(pdvFinal, regraPdvDe(cod.chave));
        if (av) { comRegra++; if (av.abaixo) alertas.push({ sku: texto, pdv: pdvFinal, minimo: av.minimo, falta: av.falta }); }
        saida.push([texto, pdvFinal, av ? av.pdvTabela : "", av ? av.minimo : "", textoDoAviso(av)]); extras.push([marcaDoSku, ap.margemPct]);
      });

      if (total === 0) { setErroLote("Não encontrei SKUs na coluna A da planilha."); return; }
      const base = file.name.replace(/\.[^.]+$/, "");
      // sem nenhum SKU com regra de PDV a planilha continua só SKU + PDV (mesmo formato de sempre)
      const larg = comRegra > 0 ? 5 : 2;
      const marcaAtiva = cfgMarcas.ativo;
      // com a precificação por marca ligada, a marca e o lucro aplicado vão nas duas últimas colunas
      const linhasFinais = saida.map((l, i) => {
        const base2 = Array.from({ length: larg }, (_, c) => l[c] ?? "");
        if (!marcaAtiva) return base2;
        return i === 0 ? [...base2, "Marca", "Lucro aplicado (%)"] : [...base2, ...extras[i - 1]];
      });
      setResultadoLote({ nomeArquivo: base, canal: espelharMl ? `${canalLote} com a fórmula do ${contaMlEspelho}` : canalLote, margem, linhas: linhasFinais, total, calculados, semCusto, inviaveis, comRegra, porMarca, forasMarca, marcaAtiva, alertas });
    } catch (e: any) {
      setErroLote("Não consegui ler a planilha: " + (e?.message || e));
    } finally {
      setProcessandoLote(false);
    }
  };

  // ---- PDV das marcas: upload (SKU, PDV permitido, % que pode ficar abaixo) ----
  const subirPdvMarcas = async (file: File) => {
    const f = formPdv;
    const iSku = indiceDaLetra(f.colSku), iPdv = indiceDaLetra(f.colPdv);
    const tol = lerTolerancia(f.tol);   // o % abaixo é digitado aqui e vale para todos os SKUs da planilha
    const linhaInicial = parseInt(f.linha, 10);
    if (iSku < 0 || iPdv < 0) return setAvisoPdvUp({ tipo: "erro", linhas: ["Informe as letras das colunas do SKU e do PDV permitido (ex.: A, B)."] });
    if (!f.tol.trim() || tol === null) return setAvisoPdvUp({ tipo: "erro", linhas: ["Digite quantos % o preço pode ficar abaixo do PDV (ex.: 5). Se não pode ficar abaixo, digite 0."] });
    if (!(linhaInicial >= 1)) return setAvisoPdvUp({ tipo: "erro", linhas: ["A linha inicial deve ser 1 ou mais (use 2 se a primeira linha for o cabeçalho)."] });
    setProcessandoPdv(true); setAvisoPdvUp(null);
    try { localStorage.setItem("bestfit_calc_pdv_form", JSON.stringify(f)); } catch { /* sem localStorage: só não lembra */ }
    try {
      const linhas = await lerArquivoComoLinhas(file);
      const r = lerTabelaPdv(linhas, { linhaInicial, colSku: iSku, colPdv: iPdv, colTol: -1, toleranciaPadrao: tol });
      if (r.regras.length === 0) {
        const ex = linhas.slice(Math.max(0, linhaInicial - 1), linhaInicial + 2).map((l) => `SKU “${String(l[iSku] ?? "").trim()}”, PDV “${String(l[iPdv] ?? "").trim()}”`);
        setAvisoPdvUp({ tipo: "info", linhas: ["Nenhum SKU com PDV válido encontrado.", `Primeiras linhas lidas: ${ex.join(" | ") || "(vazio)"}. Confira as colunas e a linha inicial.`] });
        return;
      }
      const marca = f.marca.trim() || null;
      const novos = r.regras.filter((x) => !pdvMarcas.has(x.sku)).length;
      const lote = r.regras.map((x) => ({ sku: x.sku, sku_original: x.skuOriginal, marca, pdv: x.pdv, tolerancia_pct: x.tolerancia, arquivo: file.name, atualizado_em: new Date().toISOString() }));
      for (let i = 0; i < lote.length; i += 500) {
        const { error } = await supabase.from("pdv_marcas").upsert(lote.slice(i, i + 500), { onConflict: "sku" });
        if (error) throw new Error(error.message);
      }
      await carregarPdvMarcas();
      setResultadoLote(null); setResultadoRev(null);   // dependem das regras de PDV
      const det: string[] = [];
      det.push(`Preço mínimo = PDV menos ${tol.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% para todos os SKUs desta planilha.`);
      if (r.semSku) det.push(`${r.semSku} linha(s) sem SKU (ignoradas).`);
      if (r.pdvInvalido) det.push(`${r.pdvInvalido} linha(s) com PDV inválido (ignoradas).`);
      if (r.repetidos) det.push(`${r.repetidos} SKU(s) repetido(s) na planilha: valeu a última linha.`);
      setAvisoPdvUp({ tipo: r.pdvInvalido ? "info" : "ok", linhas: [`${r.regras.length} SKU(s) com PDV guardados (${novos} novo(s), ${r.regras.length - novos} atualizado(s)).`, ...det] });
    } catch (e: any) {
      setAvisoPdvUp({ tipo: "erro", linhas: ["Não consegui processar a planilha: " + (e?.message || e)] });
    } finally {
      setProcessandoPdv(false);
    }
  };

  const removerPdv = async (sku: string) => {
    const { error } = await supabase.from("pdv_marcas").delete().eq("sku", sku);
    if (error) return setAvisoPdvUp({ tipo: "erro", linhas: ["Não consegui remover: " + error.message] });
    await carregarPdvMarcas(); setResultadoLote(null); setResultadoRev(null);
  };

  const apagarTodosPdv = async () => {
    if (pdvMarcas.size === 0) return;
    if (!confirm(`Apagar os ${pdvMarcas.size} PDVs de marcas cadastrados? A calculadora deixa de avisar sobre eles.`)) return;
    const { error } = await supabase.from("pdv_marcas").delete().neq("id", 0);
    if (error) return setAvisoPdvUp({ tipo: "erro", linhas: ["Não consegui apagar: " + error.message] });
    await carregarPdvMarcas(); setResultadoLote(null); setResultadoRev(null);
    setAvisoPdvUp({ tipo: "ok", linhas: ["🗑️ PDVs das marcas apagados."] });
  };

  const baixarPdvMarcas = () => {
    const linhas = Array.from(pdvMarcas.values());
    if (linhas.length === 0) return;
    const ws = XLSX.utils.aoa_to_sheet([["SKU", "Marca", "PDV permitido", "% pode ficar abaixo", "PDV mínimo permitido"],
      ...linhas.map((r) => [r.skuOriginal || r.sku, r.marca || "", r.pdv, r.tolerancia / 100, pisoDoPdv(r.pdv, r.tolerancia)])]);
    for (let i = 1; i <= linhas.length; i++) {
      const a = ws[XLSX.utils.encode_cell({ r: i, c: 0 })]; if (a) { a.t = "s"; a.v = String(a.v); }
      for (const c of [2, 4]) { const b = ws[XLSX.utils.encode_cell({ r: i, c })]; if (b && b.t === "n") b.z = "0.00"; }
      const t = ws[XLSX.utils.encode_cell({ r: i, c: 3 })]; if (t && t.t === "n") t.z = "0.0%";
    }
    ws["!cols"] = [{ wch: 20 }, { wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 20 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "PDV das marcas");
    XLSX.writeFile(wb, `pdv_das_marcas_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const baixarResultadoLote = () => {
    if (!resultadoLote) return;
    const ws = XLSX.utils.aoa_to_sheet(resultadoLote.linhas);
    // SKU como texto e PDV com duas casas
    for (let r = 1; r < resultadoLote.linhas.length; r++) {
      const a = ws[XLSX.utils.encode_cell({ r, c: 0 })];
      if (a) { a.t = "s"; a.v = String(a.v); }
      for (const c of [1, 2, 3]) { const b = ws[XLSX.utils.encode_cell({ r, c })]; if (b && b.t === "n") b.z = "0.00"; }
    }
    ws["!cols"] = [{ wch: 20 }, { wch: 28 }, { wch: 22 }, { wch: 22 }, { wch: 38 }, { wch: 22 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "PDV");
    const canalArq = resultadoLote.canal.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_");
    XLSX.writeFile(wb, `${resultadoLote.nomeArquivo}_PDV_${canalArq}_margem${String(resultadoLote.margem).replace(".", ",")}.xlsx`);
  };

  // Margem de UM anúncio num canal, dado o preço de venda. Anúncio (MLB) conhecido no Mercado Livre usa a comissão e as medidas dele.
  const calcularMargemReversa = (canalNome: string, chave: string, custo: number, pdv: number, valRebate: number, mlbInfo: any | null) => {
    const imposto = 0.09;
    const cLower = canalNome.toLowerCase();
    let comissaoPct = 0.14, tarifaFixa = 0, frete = 0;
    if (cLower.includes("mercado livre")) {
      const anuncios = chave ? anunciosDe(cLower.includes("mercado livre 2") ? mapeamentoMl2 : mapeamentoMl1, chave) : [];
      const premium = cLower.includes("premium");
      let ref: any = null;
      if (mlbInfo) {
        ref = mlbInfo;
        comissaoPct = mlbInfo.comissao > 0 ? mlbInfo.comissao / 100 : (premium ? 0.19 : 0.14);
      } else {
        const m = premium ? anuncios.find((a: any) => a.comissao > 14) : anuncios.find((a: any) => a.comissao > 0 && a.comissao <= 14);
        comissaoPct = m ? m.comissao / 100 : (premium ? 0.19 : 0.14);
        ref = m || anuncios[0] || null;
      }
      const peso = ref && Number(ref.peso_real) > 0 ? Number(ref.peso_real) : 2.0;
      const alt = ref && Number(ref.altura) > 0 ? Number(ref.altura) : 10;
      const larg = ref && Number(ref.largura) > 0 ? Number(ref.largura) : 10;
      const comp = ref && Number(ref.comprimento) > 0 ? Number(ref.comprimento) : 10;
      tarifaFixa = pdv < 79.0 ? 6.5 : 0;
      frete = calcularFreteML(pdv, peso, alt, larg, comp);
    } else {
      const regra = obterRegraCanalDaTabela(canalNome, pdv);
      comissaoPct = Number(regra.comissao || 14) / 100;
      tarifaFixa = Number(regra.tarifa_fixa || 0);
      frete = Number(regra.frete || 0);
    }
    const valorComissao = pdv * comissaoPct;
    const valorImposto = pdv * imposto;
    const lucro = pdv - (custo + valorComissao + tarifaFixa + frete + valorImposto) + valRebate;
    return { comissaoPct: comissaoPct * 100, valorComissao, tarifaFixa, frete, valorImposto, lucro, margem: pdv > 0 ? (lucro / pdv) * 100 : 0 };
  };

  // Planilha com os anúncios e o preço de venda -> margem de cada anúncio no canal escolhido
  const handleUploadReversa = async (file: File) => {
    setErroRev(""); setResultadoRev(null); setFiltroRev("todos");
    if (!canalReversa) { setErroRev("Selecione o canal."); return; }
    setProcessandoRev(true);
    try {
      const arq = await lerArquivoComoLinhas(file);
      if (!arq || arq.length === 0) { setErroRev("A planilha está vazia."); return; }
      const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const cab = (arq[0] || []).map(norm);
      const iPreco = cab.findIndex((h) => /preco|pdv|valor de venda|price/.test(h));
      const iMlb = cab.findIndex((h) => /mlb|anuncio|item ?id|id do item/.test(h));
      const iSkuC = cab.findIndex((h) => /^(sku|codigo|cod\b|referencia|ref\b|sku pai)/.test(h) || h === "pai");
      const temCab = iPreco >= 0 || iMlb >= 0 || iSkuC >= 0;
      let iSku = iSkuC, iPrecoF = iPreco;
      let inicio = 1;
      if (temCab) {
        if (iPrecoF < 0) { setErroRev("Não achei a coluna do preço de venda (cabeçalho com \"Preço\", \"PDV\" ou \"Valor de venda\")."); return; }
        if (iSku < 0 && iMlb < 0) { setErroRev("Não achei a coluna do SKU nem a do anúncio (cabeçalho \"SKU\" ou \"MLB\")."); return; }
      } else {
        iSku = 0; iPrecoF = 1; inicio = /\d/.test(String((arq[0] || [])[1] ?? "")) ? 0 : 1;   // sem cabeçalho: A = SKU/MLB, B = preço
      }
      const valRebate = parseNumero(rebatesCanais[canalReversa] || "0");
      const txt = (v: any) => String(v ?? "").trim();
      const linhas: LinhaReversa[] = [];
      let total = 0, calculados = 0, semCusto = 0, semPreco = 0, prejuizo = 0, somaMargem = 0, comRegra = 0, abaixoPdv = 0;

      for (let i = inicio; i < arq.length; i++) {
        const l = arq[i] || [];
        let skuTxt = iSku >= 0 ? txt(l[iSku]) : "";
        const rawMlb = iMlb >= 0 ? txt(l[iMlb]) : "";
        let mlb = (rawMlb.toUpperCase().match(/MLB\d+/) || [""])[0];
        if (!mlb && /^MLB\d+$/i.test(skuTxt)) { mlb = skuTxt.toUpperCase(); skuTxt = ""; }
        if (!skuTxt && !mlb) continue;
        total++;
        const pdv = parseNumero(l[iPrecoF]);
        const info = mlb ? mapaMlb.get(mlb) : undefined;
        if (!skuTxt && info?.sku) skuTxt = info.sku;
        const cod = skuTxt ? resolverCodigo(skuTxt) : null;
        const custo = cod && cod.custo > 0 ? cod.custo : 0;
        // compliance de PDV: vale mesmo sem custo, pois só depende do preço da planilha
        const av = pdv > 0 && cod ? avaliarPdv(pdv, regraPdvDe(cod.chave)) : null;
        if (av) { comRegra++; if (av.abaixo) abaixoPdv++; }
        const base: LinhaReversa = { sku: skuTxt, anuncio: mlb, pdv: pdv > 0 ? pdv : null, custo: custo > 0 ? custo : null, comissaoPct: null, valorComissao: null, tarifaFixa: null, frete: null, imposto: null, rebate: valRebate, lucro: null, margem: null, obs: "",
          pdvTabela: av ? av.pdvTabela : null, pdvMinimo: av ? av.minimo : null, abaixoPdv: !!av?.abaixo };
        if (!(pdv > 0)) { semPreco++; linhas.push({ ...base, obs: "sem preço" }); continue; }
        if (!(custo > 0)) { semCusto++; linhas.push({ ...base, obs: skuTxt ? (cod?.tipo === "pai" ? "pai sem custo nos filhos" : "sem custo na base") : "anúncio sem SKU na base" }); continue; }
        const r = calcularMargemReversa(canalReversa, cod!.chave, custo, pdv, valRebate, info || null);
        calculados++; somaMargem += r.margem; if (r.margem < 0) prejuizo++;
        const obs = [cod!.tipo === "pai" ? `custo do pai (${regraCustoPai})` : "", mlb && !info ? "MLB fora da base: regra do canal" : ""].filter(Boolean).join("; ");
        linhas.push({ ...base, comissaoPct: r.comissaoPct, valorComissao: r.valorComissao, tarifaFixa: r.tarifaFixa, frete: r.frete, imposto: r.valorImposto, lucro: r.lucro, margem: r.margem, obs });
      }
      if (total === 0) { setErroRev("Não encontrei anúncios/SKUs na planilha."); return; }
      setResultadoRev({ nomeArquivo: file.name.replace(/\.[^.]+$/, ""), canal: canalReversa, linhas, total, calculados, semCusto, semPreco, prejuizo, margemMedia: calculados > 0 ? somaMargem / calculados : 0, comRegra, abaixoPdv });
    } catch (e: any) {
      setErroRev("Não consegui ler a planilha: " + (e?.message || e));
    } finally {
      setProcessandoRev(false);
    }
  };

  const baixarResultadoReversa = () => {
    if (!resultadoRev) return;
    const comPdv = resultadoRev.comRegra > 0;   // colunas de compliance só quando algum SKU da planilha tem PDV de marca
    type Col = { t: string; v: (l: LinhaReversa) => any; f?: "txt" | "money" | "pct"; w: number };
    const colunas: Col[] = [
      { t: "Anúncio (MLB)", v: (l) => l.anuncio, f: "txt", w: 16 }, { t: "SKU", v: (l) => l.sku, f: "txt", w: 18 },
      { t: "Preço de venda", v: (l) => l.pdv, f: "money", w: 14 }, { t: "Margem de lucro %", v: (l) => (l.margem === null ? null : l.margem / 100), f: "pct", w: 16 },
      { t: "Lucro R$", v: (l) => l.lucro, f: "money", w: 11 }, { t: "Custo", v: (l) => l.custo, f: "money", w: 10 },
      { t: "Comissão %", v: (l) => (l.comissaoPct === null ? null : l.comissaoPct / 100), f: "pct", w: 11 }, { t: "Comissão R$", v: (l) => l.valorComissao, f: "money", w: 12 },
      { t: "Tarifa fixa", v: (l) => l.tarifaFixa, f: "money", w: 11 }, { t: "Frete", v: (l) => l.frete, f: "money", w: 9 },
      { t: "Imposto 9%", v: (l) => l.imposto, f: "money", w: 11 }, { t: "Rebate", v: (l) => l.rebate || null, f: "money", w: 9 },
      ...(comPdv ? [
        { t: "PDV de tabela da marca", v: (l: LinhaReversa) => l.pdvTabela, f: "money" as const, w: 22 },
        { t: "PDV mínimo permitido", v: (l: LinhaReversa) => l.pdvMinimo, f: "money" as const, w: 20 },
        { t: "Alerta PDV", v: (l: LinhaReversa) => (l.pdvMinimo === null ? "" : l.abaixoPdv ? `ABAIXO do PDV mínimo (faltam R$ ${((l.pdvMinimo - (l.pdv || 0))).toFixed(2).replace(".", ",")})` : "OK"), w: 38 },
      ] : []),
      { t: "Observação", v: (l) => l.obs, w: 32 },
    ];
    const dados = resultadoRev.linhas.map((l) => colunas.map((c) => c.v(l)));
    const ws = XLSX.utils.aoa_to_sheet([colunas.map((c) => c.t), ...dados]);
    for (let r = 1; r <= dados.length; r++) {
      colunas.forEach((c, ci) => {
        const cel = ws[XLSX.utils.encode_cell({ r, c: ci })];
        if (!cel) return;
        if (c.f === "txt") { cel.t = "s"; cel.v = String(cel.v); }
        else if (c.f === "money" && cel.t === "n") cel.z = "0.00";
        else if (c.f === "pct" && cel.t === "n") cel.z = "0.0%";
      });
    }
    ws["!cols"] = colunas.map((c) => ({ wch: c.w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Margem");
    XLSX.writeFile(wb, `${resultadoRev.nomeArquivo}_margem_${resultadoRev.canal.replace(/[^a-zA-Z0-9]+/g, "_")}.xlsx`);
  };

  const calcularResultadosCanais = () => {
    if (!produtoEncontrado) return [];

    const impostoPercent = 0.09;
    const skuKey = produtoEncontrado.chave || normalizarSku(produtoEncontrado.sku);

    const anunciosMl1 = anunciosDe(mapeamentoMl1, skuKey);
    const anunciosMl2 = anunciosDe(mapeamentoMl2, skuKey);

    return canaisConfig
      .filter((canalNome) => canaisSelecionados.includes(canalNome))
      .map((canalNome) => {
        const cLower = canalNome.toLowerCase();
        let comissaoPct = 0.14;
        let temMlbEncontrado = false;
        let anunciosSku = cLower.includes("mercado livre 2") ? anunciosMl2 : anunciosMl1;

        let refAnuncio = null;

        if (cLower.includes("mercado livre")) {
          if (cLower.includes("clássico")) {
            const matchClassico = anunciosSku.find((a: any) => a.comissao > 0 && a.comissao <= 14);
            if (matchClassico) {
              comissaoPct = matchClassico.comissao / 100;
              refAnuncio = matchClassico;
              temMlbEncontrado = true;
            } else {
              comissaoPct = 0.14;
              refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null;
            }
          } else if (cLower.includes("premium")) {
            const matchPremium = anunciosSku.find((a: any) => a.comissao > 14);
            if (matchPremium) {
              comissaoPct = matchPremium.comissao / 100;
              refAnuncio = matchPremium;
              temMlbEncontrado = true;
            } else {
              comissaoPct = 0.19;
              refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null;
            }
          }
        } else {
          refAnuncio = anunciosSku.length > 0 ? anunciosSku[0] : null;
        }

        const pesoReal = refAnuncio && Number(refAnuncio.peso_real) > 0 ? Number(refAnuncio.peso_real) : 2.0;
        const altura = refAnuncio && Number(refAnuncio.altura) > 0 ? Number(refAnuncio.altura) : 10;
        const largura = refAnuncio && Number(refAnuncio.largura) > 0 ? Number(refAnuncio.largura) : 10;
        const comprimento = refAnuncio && Number(refAnuncio.comprimento) > 0 ? Number(refAnuncio.comprimento) : 10;

        // Valor de rebate adicionado manualmente pelo usuário para este canal
        const valRebate = parseNumero(rebatesCanais[canalNome] || "0");

        if (modoCalculo === "pdv_ideal") {
          const custoProduto = Number(produtoEncontrado.custo_unitario || 25.88);
          const r = calcularPdvIdealCanal(canalNome, skuKey, custoProduto, parseFloat(margemAlvo), valRebate);
          return {
            canal: canalNome,
            pdv: r.pdv,
            custoProduto,
            comissaoPct: r.comissaoPct * 100,
            valorComissao: r.valorComissao,
            tarifaFixa: r.tarifaFixa,
            frete: r.frete,
            valorImposto: r.valorImposto,
            lucroLiquido: r.lucroLiquido,
            margemFinal: r.margemFinal,
            rebate: valRebate,
            custoIdealCalculado: null,
            temMlb: r.temMlb
          };
        } else if (modoCalculo === "reversa") {
          const custoProduto = Number(produtoEncontrado.custo_unitario || 25.88);
          const pdvBase = parseNumero(precoFixo);

          let tarifaFixaFinal = 0;
          let freteFinal = 0;

          if (cLower.includes("mercado livre")) {
            tarifaFixaFinal = pdvBase < 79.00 ? 6.50 : 0.00;
            freteFinal = calcularFreteML(pdvBase, pesoReal, altura, largura, comprimento);
          } else {
            const regraTabela = obterRegraCanalDaTabela(canalNome, pdvBase);
            comissaoPct = Number(regraTabela.comissao || 14) / 100;
            tarifaFixaFinal = Number(regraTabela.tarifa_fixa || 0);
            freteFinal = Number(regraTabela.frete || 0);
          }

          const valorComissao = pdvBase * comissaoPct;
          const valorImposto = pdvBase * impostoPercent;
          
          // O rebate soma-se ao lucro líquido
          const lucroLiquidoBase = pdvBase - (custoProduto + valorComissao + tarifaFixaFinal + freteFinal + valorImposto);
          const lucroLiquido = lucroLiquidoBase + valRebate;
          const margemFinal = pdvBase > 0 ? (lucroLiquido / pdvBase) * 100 : 0;

          return {
            canal: canalNome,
            pdv: pdvBase,
            custoProduto,
            comissaoPct: comissaoPct * 100,
            valorComissao,
            tarifaFixa: tarifaFixaFinal,
            frete: freteFinal,
            valorImposto,
            lucroLiquido,
            margemFinal,
            rebate: valRebate,
            custoIdealCalculado: null,
            temMlb: cLower.includes("mercado livre") ? (temMlbEncontrado || anunciosSku.length > 0) : true
          };
        } else {
          const pdvAlvo = parseNumero(precoAlvoCustoIdeal);
          const margemDesejadaDec = parseNumero(margemCustoIdeal) / 100;

          let tarifaFixaFinal = 0;
          let freteFinal = 0;

          if (cLower.includes("mercado livre")) {
            tarifaFixaFinal = pdvAlvo < 79.00 ? 6.50 : 0.00;
            freteFinal = calcularFreteML(pdvAlvo, pesoReal, altura, largura, comprimento);
          } else {
            const regraTabela = obterRegraCanalDaTabela(canalNome, pdvAlvo);
            comissaoPct = Number(regraTabela.comissao || 14) / 100;
            tarifaFixaFinal = Number(regraTabela.tarifa_fixa || 0);
            freteFinal = Number(regraTabela.frete || 0);
          }

          const valorComissao = pdvAlvo * comissaoPct;
          const valorImposto = pdvAlvo * impostoPercent;

          const termoMultiplicador = 1 - (comissaoPct + impostoPercent + margemDesejadaDec);
          // O rebate ajuda a suportar um custo ideal maior
          let custoIdealCalculado = (pdvAlvo * termoMultiplicador) - tarifaFixaFinal - freteFinal + valRebate;

          const lucroLiquidoIdealBase = pdvAlvo - (custoIdealCalculado > 0 ? custoIdealCalculado : 0 + valorComissao + tarifaFixaFinal + freteFinal + valorImposto);
          const lucroLiquidoIdeal = lucroLiquidoIdealBase + valRebate;
          const margemFinalIdeal = pdvAlvo > 0 ? (lucroLiquidoIdeal / pdvAlvo) * 100 : 0;

          return {
            canal: canalNome,
            pdv: pdvAlvo,
            custoProduto: custoIdealCalculado > 0 ? custoIdealCalculado : 0,
            comissaoPct: comissaoPct * 100,
            valorComissao,
            tarifaFixa: tarifaFixaFinal,
            frete: freteFinal,
            valorImposto,
            lucroLiquido: lucroLiquidoIdeal,
            margemFinal: margemFinalIdeal,
            rebate: valRebate,
            custoIdealCalculado: custoIdealCalculado > 0 ? custoIdealCalculado : 0,
            temMlb: cLower.includes("mercado livre") ? (temMlbEncontrado || anunciosSku.length > 0) : true
          };
        }
      });
  };

  function parseNumero(valor: any): number {
    if (valor === null || valor === undefined || valor === "") return 0;
    if (typeof valor === "number") return valor;
    let s = String(valor).replace(/R\$/g, "").replace(/\s/g, "").trim();
    if (s.includes(",") && s.includes(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else if (s.includes(",")) {
      s = s.replace(",", ".");
    }
    const num = parseFloat(s);
    return isNaN(num) ? 0 : num;
  }

  // regra de PDV da marca do produto buscado + aviso por canal (preço abaixo do mínimo)
  const regraPdvProduto = produtoEncontrado ? regraPdvDe(produtoEncontrado.chave || normalizarSku(produtoEncontrado.sku)) : null;
  const resultadosCanais = calcularResultadosCanais().map((res) => {
    const avisoPdv = avaliarPdv(res.pdv, regraPdvProduto);
    // no PDV ideal / preço fixo: quanto sobra de margem se o preço praticado for o mínimo permitido
    const margemNoMinimo = avisoPdv?.abaixo && modoCalculo !== "custo_ideal"
      ? calcularMargemReversa(res.canal, produtoEncontrado.chave || normalizarSku(produtoEncontrado.sku), res.custoProduto, avisoPdv.minimo, res.rebate, null).margem : null;
    return { ...res, avisoPdv, margemNoMinimo };
  });
  const canaisAbaixoPdv = resultadosCanais.filter((r) => r.avisoPdv?.abaixo).map((r) => r.canal);

  const seletorRegraPai = (
    <label className="flex items-center gap-2 text-[11px] text-slate-400">
      <span className="font-bold uppercase text-[10px]">Custo do SKU pai =</span>
      <select value={regraCustoPai} onChange={(e) => { setRegraCustoPai(e.target.value as RegraCustoPai); setResultadoLote(null); setResultadoRev(null); }} data-regra-custo-pai
        className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-200 outline-none cursor-pointer">
        <option value="maior">maior custo dos filhos</option>
        <option value="media">custo médio dos filhos</option>
        <option value="menor">menor custo dos filhos</option>
      </select>
    </label>
  );

  const linhasRevVisiveis = (resultadoRev?.linhas || []).filter((l) =>
    filtroRev === "todos" ? true : filtroRev === "prejuizo" ? (l.margem !== null && l.margem < 0) : filtroRev === "abaixo_pdv" ? l.abaixoPdv : l.margem === null);

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-8 text-slate-100 font-sans">
      <div className="max-w-[98%] mx-auto space-y-6">
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">Calculadora de Precificação & Margens</h1>
            <p className="text-sm font-medium text-slate-400">Precificação com peso volumétrico e rebate manual por canal</p>
          </div>
          <Navbar />
        </div>

        <div className="flex flex-wrap gap-2 bg-slate-900 p-1.5 rounded-2xl border border-slate-800 w-fit" data-subabas-calc>
          <button data-subaba="calculadora" onClick={() => setSubAba("calculadora")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${subAba === "calculadora" ? "bg-indigo-600 text-white shadow-lg" : "text-slate-400 hover:text-white"}`}>
            🧮 Calculadora
          </button>
          <button data-subaba="lote" onClick={() => setSubAba("lote")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${subAba === "lote" ? "bg-indigo-600 text-white shadow-lg" : "text-slate-400 hover:text-white"}`}>
            📑 Precificação em lote
          </button>
          <button data-subaba="pdv" onClick={() => setSubAba("pdv")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${subAba === "pdv" ? "bg-indigo-600 text-white shadow-lg" : "text-slate-400 hover:text-white"}`}>
            🏷️ PDV das marcas{pdvMarcas.size > 0 ? ` (${pdvMarcas.size})` : ""}
          </button>
        </div>

        {subAba === "calculadora" && (
          <>
        <div className="flex flex-wrap gap-2 bg-slate-900 p-1.5 rounded-2xl border border-slate-800 w-fit">
          <button
            onClick={() => setModoCalculo("pdv_ideal")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${
              modoCalculo === "pdv_ideal" ? "bg-purple-600 text-white shadow-lg" : "text-slate-400 hover:text-white"
            }`}
          >
            Achar PDV Ideal (Margem Alvo)
          </button>
          <button
            onClick={() => setModoCalculo("reversa")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${
              modoCalculo === "reversa" ? "bg-purple-600 text-white shadow-lg" : "text-slate-400 hover:text-white"
            }`}
          >
            Margem Reversa (Preço Fixo)
          </button>
          <button
            onClick={() => setModoCalculo("custo_ideal")}
            className={`px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all ${
              modoCalculo === "custo_ideal" ? "bg-purple-600 text-white shadow-lg" : "text-slate-400 hover:text-white"
            }`}
          >
            Custo Ideal (Margem Desejada)
          </button>
        </div>

        <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">SKU ou SKU pai (5 dígitos):</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={skuBusca}
                  onChange={(e) => setSkuBusca(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleBuscarProduto()}
                  placeholder="Ex: 20345042233 ou 20345"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs font-mono text-white outline-none focus:border-purple-500"
                />
                <button
                  type="button"
                  onClick={handleBuscarProduto}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 rounded-xl text-xs uppercase cursor-pointer"
                >
                  Buscar
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Marca:</label>
              <input
                type="text"
                value={marcaFiltro}
                onChange={(e) => setMarcaFiltro(e.target.value)}
                placeholder="Ex: BEST FIT"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs font-mono text-white outline-none"
              />
            </div>

            {modoCalculo === "pdv_ideal" && (
              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold text-amber-400 uppercase mb-1">Margem Alvo (%):</label>
                <input
                  type="number"
                  value={margemAlvo}
                  onChange={(e) => setMargemAlvo(e.target.value)}
                  className="w-full bg-slate-950 border border-amber-600/50 rounded-xl p-2.5 text-xs font-mono text-amber-300 font-bold outline-none"
                />
              </div>
            )}

            {modoCalculo === "reversa" && (
              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold text-purple-400 uppercase mb-1">Preço Fixo Global (R$):</label>
                <input
                  type="number"
                  step="0.01"
                  value={precoFixo}
                  onChange={(e) => setPrecoFixo(e.target.value)}
                  className="w-full bg-slate-950 border border-purple-600/50 rounded-xl p-2.5 text-xs font-mono text-purple-300 font-bold outline-none"
                />
              </div>
            )}

            {modoCalculo === "custo_ideal" && (
              <>
                <div>
                  <label className="block text-[10px] font-bold text-cyan-400 uppercase mb-1">Preço de Venda Alvo (R$):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={precoAlvoCustoIdeal}
                    onChange={(e) => setPrecoAlvoCustoIdeal(e.target.value)}
                    className="w-full bg-slate-950 border border-cyan-600/50 rounded-xl p-2.5 text-xs font-mono text-cyan-300 font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-emerald-400 uppercase mb-1">Lucro / Margem Desejada (%):</label>
                  <input
                    type="number"
                    value={margemCustoIdeal}
                    onChange={(e) => setMargemCustoIdeal(e.target.value)}
                    className="w-full bg-slate-950 border border-emerald-600/50 rounded-xl p-2.5 text-xs font-mono text-emerald-300 font-bold outline-none"
                  />
                </div>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Canais Visíveis na Precificação:</span>
              <div className="flex gap-3 text-xs">
                <button type="button" onClick={() => selecionarTodosCanais(true)} className="text-purple-400 hover:underline cursor-pointer">
                  Marcar Todos
                </button>
                <span className="text-slate-600">|</span>
                <button type="button" onClick={() => selecionarTodosCanais(false)} className="text-slate-400 hover:underline cursor-pointer">
                  Desmarcar Todos
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {canaisConfig.map((canalNome, i) => {
                const ativo = canaisSelecionados.includes(canalNome);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => toggleCanalSelecao(canalNome)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                      ativo
                        ? "bg-purple-600/30 text-purple-300 border-purple-500/60 shadow-sm"
                        : "bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300"
                    }`}
                  >
                    {ativo ? "✓ " : "+ "} {canalNome}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {modoCalculo === "reversa" && (
          <div className="bg-slate-900/90 p-6 rounded-2xl border border-purple-500/30 shadow-xl space-y-4" data-reversa-lote>
            <div>
              <h2 className="text-sm font-black text-white">📤 Margem de todos os anúncios (planilha)</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Suba uma planilha com o <strong>SKU</strong> (ou SKU pai) e/ou o <strong>anúncio (MLB)</strong> e o <strong>preço de venda</strong> de cada anúncio. Reconheço as colunas pelo cabeçalho
                (&quot;SKU&quot;, &quot;MLB&quot;, &quot;Preço&quot;); sem cabeçalho, a coluna A é o SKU/MLB e a B o preço. No Mercado Livre, anúncio cadastrado usa a comissão e as medidas dele; fora disso vale a regra do canal.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-[10px] font-bold text-sky-400 uppercase mb-1">Canal:</label>
                <select value={canalReversa} onChange={(e) => { setCanalReversa(e.target.value); setResultadoRev(null); }} data-reversa-canal
                  className="w-full bg-slate-950 border border-sky-600/50 rounded-xl p-2.5 text-xs font-bold text-sky-300 outline-none cursor-pointer">
                  {canaisConfig.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Planilha de anúncios (xlsx, xls, csv...):</label>
                <input type="file" data-reversa-arquivo disabled={processandoRev || loading}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadReversa(f); e.target.value = ""; }}
                  className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-purple-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer" />
              </div>
              <div>{seletorRegraPai}</div>
            </div>
            {parseNumero(rebatesCanais[canalReversa] || "0") > 0 && (
              <p className="text-[11px] text-purple-300">Rebate de R$ {parseNumero(rebatesCanais[canalReversa]).toFixed(2)} informado em {canalReversa} será somado ao lucro de cada anúncio.</p>
            )}
            {processandoRev && <p className="text-xs text-slate-400">Calculando...</p>}
            {erroRev && <p className="text-xs font-bold text-rose-400" data-reversa-erro>{erroRev}</p>}
            {resultadoRev && (
              <div className="space-y-3" data-reversa-resultado>
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-300 space-y-0.5">
                    <p><strong className="text-white">{resultadoRev.total}</strong> anúncio(s) lidos · <strong className="text-emerald-400">{resultadoRev.calculados}</strong> com margem calculada em {resultadoRev.canal}
                      {resultadoRev.calculados > 0 && <> · margem média <strong className="text-emerald-400">{resultadoRev.margemMedia.toFixed(1)}%</strong></>}</p>
                    {resultadoRev.prejuizo > 0 && <p className="text-rose-400"><strong>{resultadoRev.prejuizo}</strong> com margem negativa (prejuízo)</p>}
                    {resultadoRev.semCusto > 0 && <p className="text-amber-400"><strong>{resultadoRev.semCusto}</strong> sem custo na base</p>}
                    {resultadoRev.semPreco > 0 && <p className="text-amber-400"><strong>{resultadoRev.semPreco}</strong> sem preço de venda</p>}
                    {resultadoRev.abaixoPdv > 0 && <p className="text-rose-300 font-bold" data-reversa-abaixo-pdv>⚠️ <strong>{resultadoRev.abaixoPdv}</strong> anúncio(s) abaixo do PDV mínimo da marca (de {resultadoRev.comRegra} com PDV cadastrado)</p>}
                    {resultadoRev.abaixoPdv === 0 && resultadoRev.comRegra > 0 && <p className="text-emerald-400">✓ {resultadoRev.comRegra} anúncio(s) com PDV de marca, todos respeitando o mínimo</p>}
                  </div>
                  <button type="button" onClick={baixarResultadoReversa} data-reversa-baixar
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-5 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow">
                    ⬇️ Baixar planilha com as margens
                  </button>
                </div>
                <div className="flex gap-2 text-[11px]">
                  {([["todos", "Todos"], ["prejuizo", "Só prejuízo"], ["abaixo_pdv", "Abaixo do PDV mínimo"], ["pendentes", "Pendentes (sem custo/preço)"]] as const).map(([k, t]) => (
                    <button key={k} type="button" onClick={() => setFiltroRev(k)} data-filtro-rev={k}
                      className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${filtroRev === k ? "bg-purple-600/30 text-purple-200 border-purple-500/60" : "bg-slate-950 text-slate-400 border-slate-800"}`}>{t}</button>
                  ))}
                  <span className="text-slate-500 self-center">{linhasRevVisiveis.length > 200 ? "mostrando 200 na tela (a planilha leva todos)" : `${linhasRevVisiveis.length} linha(s)`}</span>
                </div>
                <div className="overflow-x-auto border border-slate-800 rounded-xl max-h-[420px] overflow-y-auto">
                  <table className="w-full text-[11px] font-mono">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[9px] sticky top-0">
                      <tr>{["Anúncio", "SKU", "Preço", "Margem", "Lucro", "Custo", "Comissão", "Tarifa", "Frete", "Imposto", "PDV mínimo", "Obs."].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {linhasRevVisiveis.slice(0, 200).map((l, i) => (
                        <tr key={i} data-linha-rev data-abaixo-pdv={l.abaixoPdv ? "1" : undefined} className={l.abaixoPdv ? "text-slate-300 bg-rose-950/40" : "text-slate-300"}>
                          <td className="px-2 py-1.5 text-sky-300">{l.anuncio || "—"}</td>
                          <td className="px-2 py-1.5">{l.sku || "—"}</td>
                          <td className="px-2 py-1.5">{l.pdv === null ? "—" : formatarMoeda(l.pdv)}</td>
                          <td className={`px-2 py-1.5 font-black ${l.margem !== null && l.margem < 0 ? "text-rose-400" : "text-emerald-400"}`} data-margem-rev>{l.margem === null ? "—" : `${l.margem.toFixed(2)}%`}</td>
                          <td className={`px-2 py-1.5 font-bold ${l.lucro !== null && l.lucro < 0 ? "text-rose-400" : "text-emerald-400"}`}>{l.lucro === null ? "—" : formatarMoeda(l.lucro)}</td>
                          <td className="px-2 py-1.5 text-rose-300">{l.custo === null ? "—" : formatarMoeda(l.custo)}</td>
                          <td className="px-2 py-1.5">{l.comissaoPct === null ? "—" : `${l.comissaoPct.toFixed(1)}%`}</td>
                          <td className="px-2 py-1.5">{l.tarifaFixa === null ? "—" : formatarMoeda(l.tarifaFixa)}</td>
                          <td className="px-2 py-1.5">{l.frete === null ? "—" : formatarMoeda(l.frete)}</td>
                          <td className="px-2 py-1.5">{l.imposto === null ? "—" : formatarMoeda(l.imposto)}</td>
                          <td className="px-2 py-1.5" data-pdv-minimo-rev>
                            {l.pdvMinimo === null ? "—" : l.abaixoPdv
                              ? <span className="text-rose-300 font-bold" title={`PDV da marca ${formatarMoeda(l.pdvTabela || 0)}`}>⚠️ {formatarMoeda(l.pdvMinimo)}</span>
                              : <span className="text-slate-400" title={`PDV da marca ${formatarMoeda(l.pdvTabela || 0)}`}>{formatarMoeda(l.pdvMinimo)} ✓</span>}
                          </td>
                          <td className="px-2 py-1.5 text-amber-300">{l.obs}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {produtoEncontrado && (
          <div className="bg-slate-900/90 p-5 rounded-2xl border border-slate-800 shadow-xl flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="block text-[9px] font-bold text-slate-500 uppercase">SKU</span>
              <span className="text-xs font-mono font-bold text-indigo-400">{produtoEncontrado.sku}</span>
            </div>
            <div>
              <span className="block text-[9px] font-bold text-slate-500 uppercase">Nome do Produto</span>
              <span className="text-xs font-bold text-white">{produtoEncontrado.produto}</span>
            </div>
            <div>
              <span className="block text-[9px] font-bold text-slate-500 uppercase">Marca</span>
              <span className="text-xs font-bold text-slate-300">{produtoEncontrado.marca}</span>
            </div>
            <div>
              <span className="block text-[9px] font-bold text-slate-500 uppercase">Custo Base Atual (CMV)</span>
              {editandoCusto ? (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <input
                    type="text" inputMode="decimal" autoFocus value={custoEdit} data-custo-calc-input
                    onChange={(e) => setCustoEdit(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") salvarCustoProduto(); if (e.key === "Escape") setEditandoCusto(false); }}
                    className="w-24 bg-slate-950 border border-indigo-500/60 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white outline-none"
                  />
                  <button type="button" onClick={salvarCustoProduto} disabled={salvandoCusto} data-custo-calc-salvar
                    className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">{salvandoCusto ? "..." : "Salvar"}</button>
                  <button type="button" onClick={() => setEditandoCusto(false)} disabled={salvandoCusto}
                    className="bg-slate-800 text-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer">✕</button>
                </div>
              ) : (
                <span className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-rose-400" data-custo-calc-valor>{formatarMoeda(produtoEncontrado.custo_unitario)}</span>
                  {produtoNaBase && !produtoEncontrado.isPai && (
                    <button type="button" onClick={abrirEdicaoCusto} data-editar-custo-calc title="Corrigir o custo deste produto na base"
                      className="text-sm leading-none cursor-pointer hover:scale-110 transition-transform">✏️</button>
                  )}
                </span>
              )}
            </div>
            <div className="bg-emerald-950/40 border border-emerald-900/50 px-3 py-1.5 rounded-xl">
              <span className="block text-[9px] font-bold text-emerald-400 uppercase">Status do Item</span>
              <span className="text-xs font-bold text-emerald-300">LINHA NORMAL (Ativo)</span>
            </div>
            {regraPdvProduto && (
              <div className={`basis-full rounded-xl border px-3 py-2 text-[11px] ${canaisAbaixoPdv.length > 0 ? "border-rose-600/60 bg-rose-950/40 text-rose-200" : "border-sky-900/50 bg-sky-950/20 text-sky-200"}`} data-pdv-marca-produto>
                <strong>PDV da marca:</strong> {formatarMoeda(regraPdvProduto.pdv)} · pode ficar até {regraPdvProduto.tolerancia.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% abaixo · <strong>mínimo {formatarMoeda(pisoDoPdv(regraPdvProduto.pdv, regraPdvProduto.tolerancia))}</strong>
                {canaisAbaixoPdv.length > 0 && <> · <strong className="text-rose-300">⚠️ abaixo do mínimo em: {canaisAbaixoPdv.join(", ")}</strong></>}
                {produtoEncontrado.isPai && <> (SKU pai: vale a regra mais rígida entre os filhos)</>}
              </div>
            )}
            {produtoEncontrado.isPai && (
              <div className="basis-full flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3" data-produto-pai>
                <p className="text-[11px] text-slate-400">
                  Precificando pelo <strong className="text-indigo-300">SKU pai</strong>: {(produtoEncontrado.custosFilhos || []).filter((c: number) => c > 0).length} de {(produtoEncontrado.filhos || []).length} filhos têm custo
                  {(produtoEncontrado.custosFilhos || []).some((c: number) => c > 0) && (
                    <> (menor {formatarMoeda(custoDoPai(produtoEncontrado.custosFilhos, "menor"))} · média {formatarMoeda(custoDoPai(produtoEncontrado.custosFilhos, "media"))} · maior {formatarMoeda(custoDoPai(produtoEncontrado.custosFilhos, "maior"))})</>
                  )}. Os anúncios de todos os filhos são considerados.
                </p>
                {seletorRegraPai}
              </div>
            )}
            {!produtoNaBase && !produtoEncontrado.isPai && (
              <p className="basis-full text-[11px] text-amber-400" data-sku-fora-base>SKU fora da base de custos: o cálculo usa um custo padrão só para simular. Cadastre o SKU em Uploads &gt; Custos por SKU para corrigir o custo.</p>
            )}
            {avisoCusto && (
              <p className={`basis-full text-[11px] font-bold ${avisoCusto.tipo === "ok" ? "text-emerald-400" : "text-rose-400"}`} data-aviso-custo>{avisoCusto.tipo === "ok" ? "✅ " : "⚠️ "}{avisoCusto.texto}</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {resultadosCanais.map((res, idx) => (
            <div key={idx} className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-xl overflow-hidden flex flex-col justify-between">
              <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex justify-between items-center">
                <h3 className="text-sm font-bold text-white">{res.canal}</h3>
                <div className="flex items-center gap-2">
                  {res.canal.toLowerCase().includes("mercado livre") && (
                    <span className={`text-[9px] px-2 py-0.5 rounded font-bold ${res.temMlb ? "bg-emerald-950 text-emerald-400 border border-emerald-800" : "bg-amber-950 text-amber-400 border border-amber-800"}`}>
                      {res.temMlb ? "MLB Encontrado" : "Padrão (Sem MLB)"}
                    </span>
                  )}
                  <span className="text-[10px] font-mono bg-purple-950/60 text-purple-300 border border-purple-800/40 px-2 py-0.5 rounded">
                    Comissão: {res.comissaoPct.toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800/80">
                  <div>
                    <span className="block text-[10px] font-bold text-slate-400 uppercase">
                      {modoCalculo === "custo_ideal" ? "Custo Máximo (Ideal de Aquisição)" : (modoCalculo === "pdv_ideal" ? "Preço de Venda (PDV Ideal)" : "Preço de Venda (PDV)")}
                    </span>
                    <span className={`text-xl font-black font-mono mt-0.5 block ${modoCalculo === "custo_ideal" ? "text-cyan-400" : "text-emerald-400"}`}>
                      {modoCalculo === "custo_ideal" ? formatarMoeda(res.custoIdealCalculado || 0) : formatarMoeda(res.pdv)}
                    </span>
                  </div>
                </div>

                {res.avisoPdv && (res.avisoPdv.abaixo ? (
                  <div className="rounded-xl border border-rose-600/60 bg-rose-950/40 p-2.5 text-[11px] text-rose-200 space-y-0.5" data-alerta-pdv>
                    <p className="font-black text-rose-300">⚠️ Abaixo do PDV mínimo da marca</p>
                    <p>Mínimo permitido <strong>{formatarMoeda(res.avisoPdv.minimo)}</strong> (PDV {formatarMoeda(res.avisoPdv.pdvTabela)}, até {res.avisoPdv.tolerancia.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% abaixo). Faltam <strong>{formatarMoeda(res.avisoPdv.falta)}</strong>.</p>
                    {res.margemNoMinimo !== null && <p>Praticando o mínimo, a margem fica em <strong className={res.margemNoMinimo < 0 ? "text-rose-300" : "text-emerald-300"}>{res.margemNoMinimo.toFixed(2)}%</strong>.</p>}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-900/50 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] text-emerald-300" data-pdv-ok>✓ Respeita o PDV da marca (mínimo {formatarMoeda(res.avisoPdv.minimo)})</div>
                ))}

                {/* CAMPO DE REBATE MANUAL POR CANAL */}
                <div className="bg-purple-950/20 border border-purple-900/40 p-2.5 rounded-xl flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-purple-300 uppercase">Rebate / Subsídio (R$):</span>
                  <input
                    type="number"
                    step="0.01"
                    value={rebatesCanais[res.canal] || ""}
                    onChange={(e) => setRebatesCanais({ ...rebatesCanais, [res.canal]: e.target.value })}
                    placeholder="0.00"
                    className="w-24 bg-slate-950 border border-purple-700/60 rounded-lg p-1 text-xs font-mono font-bold text-purple-200 text-right outline-none"
                  />
                </div>

                <div className="space-y-1.5 text-xs font-mono text-slate-300 pt-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{modoCalculo === "custo_ideal" ? "Custo Ideal Calculado:" : "Custo Produto:"}</span>
                    <span className={modoCalculo === "custo_ideal" ? "text-cyan-400 font-bold" : "text-rose-400"}>
                      - {formatarMoeda(modoCalculo === "custo_ideal" ? (res.custoIdealCalculado || 0) : res.custoProduto)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Comissão ({res.comissaoPct.toFixed(1)}%):</span>
                    <span className="text-rose-400">- {formatarMoeda(res.valorComissao)}</span>
                  </div>
                  {res.tarifaFixa > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Tarifa Fixa:</span>
                      <span className="text-rose-400">- {formatarMoeda(res.tarifaFixa)}</span>
                    </div>
                  )}
                  {res.frete > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Frete:</span>
                      <span className="text-rose-400">- {formatarMoeda(res.frete)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Imposto (9%):</span>
                    <span className="text-rose-400">- {formatarMoeda(res.valorImposto)}</span>
                  </div>
                  {res.rebate > 0 && (
                    <div className="flex justify-between font-bold text-purple-400">
                      <span>Rebate Adicionado:</span>
                      <span>+ {formatarMoeda(res.rebate)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 bg-emerald-950/20 border-t border-emerald-900/30 flex justify-between items-center">
                <div>
                  <span className="block text-[9px] font-bold text-slate-400 uppercase">Lucro Líquido</span>
                  <span className="text-sm font-black text-emerald-400 font-mono">{formatarMoeda(res.lucroLiquido)}</span>
                </div>
                <div className="text-right">
                  <span className="block text-[9px] font-bold text-slate-400 uppercase">Margem Final</span>
                  <span className="text-sm font-black text-emerald-400 font-mono">{res.margemFinal.toFixed(2)}%</span>
                </div>
              </div>
            </div>
          ))}
        </div>

          </>
        )}

        {subAba === "lote" && (
        <div className="bg-slate-900/90 p-6 rounded-2xl border border-indigo-500/30 shadow-xl space-y-4" data-lote>
          <div>
            <h2 className="text-sm font-black text-white">📑 Precificação em lote (planilha de SKUs)</h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Suba uma planilha com os SKUs (ou SKUs pai) na <strong>coluna A</strong>, escolha o canal e a margem. A calculadora aplica a regra do canal (comissão, tarifa, frete e imposto de 9%)
              e devolve uma planilha com o SKU na coluna A e o <strong>PDV</strong> na coluna B. SKU sem custo na aba de custos recebe &quot;sem custo na base&quot;.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-[10px] font-bold text-sky-400 uppercase mb-1">Canal:</label>
              <select
                value={canalLote}
                onChange={(e) => { setCanalLote(e.target.value); setResultadoLote(null); }}
                data-lote-canal
                className="w-full bg-slate-950 border border-sky-600/50 rounded-xl p-2.5 text-xs font-bold text-sky-300 outline-none cursor-pointer"
              >
                {canaisConfig.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-amber-400 uppercase mb-1">Margem desejada (%):</label>
              <input
                type="number"
                value={margemLote}
                onChange={(e) => { setMargemLote(e.target.value); setResultadoLote(null); }}
                data-lote-margem
                className="w-full bg-slate-950 border border-amber-600/50 rounded-xl p-2.5 text-xs font-mono text-amber-300 font-bold outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Planilha de SKUs (xlsx, xls, csv...):</label>
              <input
                type="file"
                data-lote-arquivo
                disabled={processandoLote || loading}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadLote(f); e.target.value = ""; }}
                className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer"
              />
            </div>
          </div>
          {ehAmazonLote && (
            <div className="bg-slate-950 border border-orange-900/50 rounded-xl p-3 space-y-2" data-lote-amazon-ml>
              <label className="flex items-start gap-2 text-xs font-bold text-orange-300 cursor-pointer">
                <input type="checkbox" checked={amazonComoMl} onChange={(e) => { setAmazonComoMl(e.target.checked); setResultadoLote(null); }} data-lote-amazon-ml-check className="accent-orange-500 mt-0.5" />
                <span>Precificar Amazon com a fórmula do Mercado Livre Premium
                  <span className="block text-[11px] font-normal text-slate-400 mt-0.5">O Mercado Livre compara os preços dos dois canais. Com esta opção o PDV da Amazon sai idêntico ao que o ML Premium teria para o mesmo lucro: comissão do anúncio (ou 19%), tarifa fixa abaixo de R$ 79, frete por peso e medidas, imposto de 9% e rebate do ML, em vez da tabela de tarifação da Amazon.</span>
                </span>
              </label>
              {amazonComoMl && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                  <span className="font-bold uppercase text-[10px] text-slate-400">Copiar a fórmula de:</span>
                  <select value={contaMlEspelho} onChange={(e) => { setContaMlEspelho(e.target.value); setResultadoLote(null); }} data-lote-amazon-ml-conta className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-200 cursor-pointer">
                    <option value="Mercado Livre 1 Premium">Mercado Livre 1 Premium</option>
                    <option value="Mercado Livre 2 Premium">Mercado Livre 2 Premium</option>
                  </select>
                  <span className="text-orange-300">O lucro desejado abaixo vale como se fosse no ML.</span>
                </div>
              )}
            </div>
          )}
          <PrecificacaoPorMarca cfg={cfgMarcas} onChange={(c) => { setCfgMarcas(c); setResultadoLote(null); }} marcas={marcasLista} rotuloPadrao="a margem desejada acima" />
          <div>{seletorRegraPai}</div>
          {parseNumero(rebatesCanais[canalCalculoLote] || "0") > 0 && (
            <p className="text-[11px] text-purple-300">Rebate de R$ {parseNumero(rebatesCanais[canalCalculoLote]).toFixed(2)} informado em {canalCalculoLote} será considerado no cálculo.</p>
          )}
          {processandoLote && <p className="text-xs text-slate-400">Calculando...</p>}
          {erroLote && <p className="text-xs font-bold text-rose-400" data-lote-erro>{erroLote}</p>}
          {resultadoLote && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4" data-lote-resultado>
              <div className="text-xs text-slate-300 space-y-0.5">
                <p><strong className="text-white">{resultadoLote.total}</strong> SKU(s) lidos · <strong className="text-emerald-400">{resultadoLote.calculados}</strong> com PDV calculado ({resultadoLote.canal}, margem {resultadoLote.margem}%)</p>
                {resultadoLote.marcaAtiva && <p className="text-amber-300" data-lote-por-marca><strong>{resultadoLote.porMarca}</strong> SKU(s) com o lucro da marca{resultadoLote.forasMarca > 0 && <> · <strong>{resultadoLote.forasMarca}</strong> de marca sem lucro definido (ficaram de fora)</>}. A planilha traz a marca e o lucro aplicado nas duas últimas colunas.</p>}
                {resultadoLote.semCusto > 0 && <p className="text-amber-400"><strong>{resultadoLote.semCusto}</strong> sem custo na base</p>}
                {resultadoLote.inviaveis > 0 && <p className="text-rose-400"><strong>{resultadoLote.inviaveis}</strong> com margem inviável para o canal (comissão + imposto + margem ≥ 100%)</p>}
                {resultadoLote.alertas.length > 0 && <p className="text-rose-300 font-bold" data-lote-abaixo-pdv>⚠️ <strong>{resultadoLote.alertas.length}</strong> SKU(s) com PDV calculado abaixo do mínimo da marca (de {resultadoLote.comRegra} com PDV cadastrado). Estão marcados na coluna &quot;Alerta PDV&quot; da planilha.</p>}
                {resultadoLote.alertas.length === 0 && resultadoLote.comRegra > 0 && <p className="text-emerald-400">✓ {resultadoLote.comRegra} SKU(s) com PDV de marca, todos respeitando o mínimo</p>}
              </div>
              <button
                type="button"
                onClick={baixarResultadoLote}
                data-lote-baixar
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-5 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer shadow"
              >
                ⬇️ Baixar planilha ({resultadoLote.comRegra > 0 ? "SKU + PDV + alerta de PDV" : "SKU + PDV"})
              </button>
              {resultadoLote.alertas.length > 0 && (
                <div className="basis-full overflow-x-auto border border-rose-900/50 rounded-xl max-h-[240px] overflow-y-auto" data-lote-alertas>
                  <table className="w-full text-[11px] font-mono">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[9px] sticky top-0"><tr><th className="px-2 py-2 text-left">SKU</th><th className="px-2 py-2 text-left">PDV calculado</th><th className="px-2 py-2 text-left">PDV mínimo da marca</th><th className="px-2 py-2 text-left">Faltam</th></tr></thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {resultadoLote.alertas.slice(0, 100).map((a, i) => (
                        <tr key={i} className="text-slate-300 bg-rose-950/30"><td className="px-2 py-1.5">{a.sku}</td><td className="px-2 py-1.5">{formatarMoeda(a.pdv)}</td><td className="px-2 py-1.5 text-rose-300 font-bold">{formatarMoeda(a.minimo)}</td><td className="px-2 py-1.5">{formatarMoeda(a.falta)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        )}

        {subAba === "pdv" && (() => {
          const lista = Array.from(pdvMarcas.values()).filter((r) => { const t = buscaPdv.trim().toLowerCase(); return !t || r.sku.includes(t) || String(r.marca || "").toLowerCase().includes(t); });
          const campoCls = "w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
          return (
          <div className="space-y-6" data-pdv-marcas>
            <div className="bg-slate-900/90 p-6 rounded-2xl border border-indigo-500/30 shadow-xl space-y-4">
              <div>
                <h2 className="text-sm font-black text-white">🏷️ PDV das marcas (compliance de preço)</h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Suba uma planilha com o <strong>SKU</strong> e o <strong>PDV permitido</strong> e digite <strong>quantos % o preço pode ficar abaixo</strong> desse PDV. O preço mínimo é o PDV menos esse percentual.
                  O percentual digitado vale para todos os SKUs da planilha: para marcas com percentuais diferentes, suba uma planilha por percentual (pode filtrar as linhas no Excel).
                  A calculadora, a precificação em lote e a margem reversa avisam (na tela e nas planilhas) todo produto cujo preço fica abaixo do mínimo. Subir de novo o mesmo SKU atualiza a regra.
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-7 gap-3 items-end">
                <div><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Linha inicial</label>
                  <input type="number" min={1} value={formPdv.linha} onChange={(e) => setFormPdv({ ...formPdv, linha: e.target.value })} data-pdv-linha className={campoCls + " font-mono"} /></div>
                <div><label className="block text-[10px] font-bold text-amber-400 uppercase mb-1">Col. SKU</label>
                  <input type="text" maxLength={3} value={formPdv.colSku} onChange={(e) => setFormPdv({ ...formPdv, colSku: e.target.value.toUpperCase() })} data-pdv-col-sku className={campoCls + " font-mono text-center font-bold"} /></div>
                <div><label className="block text-[10px] font-bold text-amber-400 uppercase mb-1">Col. PDV permitido</label>
                  <input type="text" maxLength={3} value={formPdv.colPdv} onChange={(e) => setFormPdv({ ...formPdv, colPdv: e.target.value.toUpperCase() })} data-pdv-col-pdv className={campoCls + " font-mono text-center font-bold"} /></div>
                <div className="col-span-2"><label className="block text-[10px] font-bold text-amber-400 uppercase mb-1">% que pode ficar abaixo do PDV</label>
                  <input type="text" inputMode="decimal" value={formPdv.tol} onChange={(e) => setFormPdv({ ...formPdv, tol: e.target.value })} data-pdv-tol placeholder="ex.: 5" className={campoCls + " font-mono text-center font-bold"} /></div>
                <div className="col-span-2"><label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Marca (opcional)</label>
                  <input type="text" value={formPdv.marca} onChange={(e) => setFormPdv({ ...formPdv, marca: e.target.value })} data-pdv-marca maxLength={60} className={campoCls} /></div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Planilha de PDV (xlsx, xls, csv)</label>
                <input type="file" accept=".xlsx,.xls,.csv" disabled={processandoPdv || loading} data-pdv-arquivo
                  onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) subirPdvMarcas(a); }}
                  className="block w-full text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-indigo-600 file:text-white file:font-bold file:cursor-pointer cursor-pointer bg-slate-950 p-3 rounded-xl border border-slate-700" />
                {processandoPdv && <p className="text-xs text-slate-400 mt-2">Lendo a planilha e guardando os PDVs…</p>}
              </div>
              {avisoPdvUp && (
                <div data-pdv-aviso className={`p-3 rounded-xl border text-xs font-semibold flex items-start justify-between gap-3 ${avisoPdvUp.tipo === "erro" ? "border-rose-900/60 bg-rose-950/40 text-rose-300" : avisoPdvUp.tipo === "ok" ? "border-emerald-900/60 bg-emerald-950/40 text-emerald-300" : "border-amber-900/60 bg-amber-950/40 text-amber-300"}`}>
                  <div className="space-y-1">{avisoPdvUp.linhas.map((l, i) => <p key={i} className={i === 0 ? "" : "font-medium opacity-90"}>{l}</p>)}</div>
                  <button type="button" onClick={() => setAvisoPdvUp(null)} className="opacity-70 hover:opacity-100 cursor-pointer">✕</button>
                </div>
              )}
            </div>

            <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-black text-white">SKUs com PDV cadastrado <span className="text-slate-400 font-mono" data-pdv-total>({pdvMarcas.size})</span></h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="text" value={buscaPdv} onChange={(e) => setBuscaPdv(e.target.value)} placeholder="🔍 SKU ou marca" data-pdv-busca className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none w-52" />
                  <button type="button" onClick={baixarPdvMarcas} disabled={pdvMarcas.size === 0} data-pdv-baixar className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-4 py-2 rounded-xl text-xs uppercase cursor-pointer">⬇️ Baixar lista</button>
                  <button type="button" onClick={apagarTodosPdv} disabled={pdvMarcas.size === 0} data-pdv-apagar className="bg-rose-950/60 text-rose-400 border border-rose-900/50 text-[11px] font-bold py-2 px-3 rounded-xl cursor-pointer disabled:opacity-40">🗑️ Apagar todos</button>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[420px] overflow-y-auto">
                <table className="w-full text-left text-xs whitespace-nowrap" data-pdv-tabela>
                  <thead className="bg-slate-950 sticky top-0 text-slate-400 font-bold uppercase text-[10px]">
                    <tr><th className="p-3">SKU</th><th className="p-3">Marca</th><th className="p-3 text-right">PDV permitido</th><th className="p-3 text-right">% abaixo</th><th className="p-3 text-right">PDV mínimo</th><th className="p-3">Arquivo</th><th className="p-3"></th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {lista.slice(0, 200).map((r) => (
                      <tr key={r.sku} className="hover:bg-slate-800/40" data-pdv-linha-sku={r.sku}>
                        <td className="p-3 font-mono text-indigo-300">{r.skuOriginal || r.sku}</td>
                        <td className="p-3 text-slate-300">{r.marca}</td>
                        <td className="p-3 text-right font-mono">{formatarMoeda(r.pdv)}</td>
                        <td className="p-3 text-right font-mono">{r.tolerancia.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-300">{formatarMoeda(pisoDoPdv(r.pdv, r.tolerancia))}</td>
                        <td className="p-3 text-slate-500">{r.arquivo}</td>
                        <td className="p-3"><button type="button" onClick={() => removerPdv(r.sku)} title="Remover este SKU" className="text-rose-400 hover:text-rose-300 cursor-pointer" data-pdv-remover>✕</button></td>
                      </tr>
                    ))}
                    {lista.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-slate-500">{pdvMarcas.size === 0 ? "Nenhum PDV cadastrado ainda. Suba a planilha acima." : "Nada encontrado."}</td></tr>}
                  </tbody>
                </table>
              </div>
              {lista.length > 200 && <p className="text-[11px] text-slate-500">Mostrando os 200 primeiros de {lista.length}. Use a busca ou baixe a lista completa.</p>}
            </div>
          </div>
          );
        })()}

      </div>
    </div>
  );
}