// O robô muda conforme a FUNÇÃO da pessoa (Admin, Analista, Marketing, Consultivo): quais ferramentas ele tem e como ele se apresenta.
// Só lógica (sem rede nem tela): as ferramentas que precisam do banco ou da internet rodam em lib/roboIA.ts / lib/roboMarketingServidor.ts.
//  - Analista: os canais atribuídos a ele.
//  - Consultivo: como o Analista, mas o negócio todo.
//  - Marketing: o negócio todo (vendas, estoque do Tiny, giro, marcas, datas), sem dados de pessoas; cria ideias de posts com apoio da internet.
//  - Admin: tudo.
import type { Funcao } from "./perfis";
import type { ItemQuadro, Quadro } from "./quadro";
import { marcasEmTemporada, mesesAteTemporada, type MarcaSazonal } from "./sazonalidade";
import type { DataComercial } from "./datasComerciais";
// Não importar valores de ./datasComerciais aqui: esse módulo carrega o pacote xlsx, que não existe no servidor publicado (derruba as rotas do robô e dos agentes).
const utcDia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const diasEntre = (de: string, ate: string) => Math.round((utcDia(ate) - utcDia(de)) / 86400000);

const num = (n: any, c = 2) => { const f = 10 ** c; return Math.round((Number.isFinite(Number(n)) ? Number(n) : 0) * f) / f; };

// ---------------- ferramentas extras ----------------
export const FERRAMENTA_WEB = { type: "web_search_20250305", name: "web_search", max_uses: 4 } as const;
const PERIODO = {
  inicio: { type: "string", description: "Primeiro dia, AAAA-MM-DD" },
  fim: { type: "string", description: "Último dia, AAAA-MM-DD" },
};

export const FORMATOS_POST = ["feed", "quadrado", "vertical"] as const;
export const TIPOS_POST = ["imagem", "carrossel", "video", "reels", "story"] as const;
export type TipoPost = (typeof TIPOS_POST)[number];

export const FERRAMENTAS_EXTRAS = [
  {
    name: "painel_produtos",
    description: "Painel diário de produtos do negócio todo (todos os canais e marcas): estoque atual lido do Tiny pela API, saídas em 7/30/60/90 dias, GMV, giro (unidades por dia e saídas dos últimos 30 dias ÷ estoque), cobertura em dias, previsão de esgotamento, vendas de afiliados e alertas (vendendo e sem estoque, estoque acabando, parado, vendendo acima do normal). Use para: mais vendidos, produtos com mais giro, estoque disponível para divulgar, itens parados.",
    input_schema: {
      type: "object",
      properties: {
        ordenar_por: { type: "string", enum: ["saidas30", "saidas7", "gmv30", "giro", "estoque", "cobertura"], description: "saidas30 = mais unidades nos últimos 30 dias (padrão); giro = saídas30 ÷ estoque; cobertura = menos dias de estoque primeiro" },
        marca: { type: "string", description: "Opcional: só uma marca (ex.: Speedo)" },
        alerta: { type: "string", enum: ["zerado", "acabando", "parado", "em_alta"], description: "Opcional: só itens com este alerta" },
        estoque_minimo: { type: "integer", description: "Opcional: só itens com pelo menos X unidades em estoque (útil para escolher o que divulgar)" },
        quantidade: { type: "integer", description: "Quantos itens listar (1 a 20, padrão 10)" },
      },
    },
  },
  {
    name: "ranking_marcas",
    description: "Marcas que mais venderam num período (unidades, faturamento e participação), com o item líder de cada uma. Use para 'qual marca vende mais'.",
    input_schema: {
      type: "object",
      properties: { ...PERIODO, ordenar_por: { type: "string", enum: ["faturamento", "unidades"], description: "Padrão: faturamento" }, quantidade: { type: "integer", description: "1 a 20, padrão 10" } },
      required: ["inicio", "fim"],
    },
  },
  {
    name: "datas_proximas",
    description: "Datas comerciais e sazonais dos próximos dias (calendário comercial do app) e as marcas que estão em temporada agora ou entram em breve (ex.: Speedo no verão e no inverno). Use para planejar posts e campanhas.",
    input_schema: { type: "object", properties: { dias: { type: "integer", description: "Janela à frente, em dias (7 a 120, padrão 45)" } } },
  },
  {
    name: "posts_da_semana",
    description: "Postagens e ideias que o time de Marketing já cadastrou (dia, formato, legenda): use para não repetir assunto e combinar com o que já está planejado.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "preparar_post",
    description: "Entrega à pessoa um CARTÃO de post pronto (imagem, carrossel, vídeo, reels ou story) com ideia, frase da arte, legenda, hashtags e roteiro dos slides/cenas, e um botão que abre o IA Posts já preenchido para gerar a imagem. Chame uma vez por post proposto, DEPOIS de consultar os dados. Não repita o conteúdo do cartão na resposta: comente em 1 ou 2 frases e explique o porquê pelos dados.",
    input_schema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: [...TIPOS_POST] },
        formato: { type: "string", enum: [...FORMATOS_POST], description: "feed = 4:5, quadrado = 1:1, vertical = 9:16 (reels e story)" },
        titulo: { type: "string", description: "Nome curto da ideia" },
        ideia: { type: "string", description: "Briefing da imagem em português: cena, produto, clima, cores, enquadramento. Não cite marcas de terceiros nem copie posts de outras contas." },
        frase: { type: "string", description: "Texto curto que vai escrito na arte (opcional, até 160 caracteres)" },
        legenda: { type: "string", description: "Legenda pronta para publicar, no tom da Best Fit" },
        hashtags: { type: "array", items: { type: "string" }, description: "Até 15 hashtags, sem #" },
        roteiro: { type: "array", description: "Carrossel: um item por slide. Vídeo/reels/story: um item por cena.", items: { type: "object", properties: { titulo: { type: "string" }, descricao: { type: "string" } }, required: ["titulo"] } },
        motivo_dados: { type: "string", description: "Por que esta ideia: os números (vendas, estoque, marca, data) ou a tendência que a sustentam" },
        referencias: { type: "array", description: "Páginas da internet que inspiraram a ideia (só as que a busca realmente trouxe)", items: { type: "object", properties: { titulo: { type: "string" }, url: { type: "string" } }, required: ["titulo"] } },
        produtos: { type: "array", items: { type: "string" }, description: "SKUs EXATOS dos produtos que aparecem no post (até 4), como vieram das ferramentas: é com eles que o app busca as fotos no Tiny para gerar a imagem" },
      },
      required: ["tipo", "formato", "titulo", "ideia", "legenda"],
    },
  },
] as const;

const SO_NEGOCIO_TODO = new Set(["painel_produtos", "ranking_marcas", "datas_proximas"]);
const SO_MARKETING = new Set(["posts_da_semana", "preparar_post"]);

/** Funções cujo robô pode criar posts e buscar tendências na internet. */
export const criaPosts = (f: Funcao) => f === "marketing" || f === "admin";

/** Nomes de ferramentas que a função pode usar (a rota confere de novo na hora de executar). */
export function ferramentaPermitida(nome: string, funcao: Funcao, negocioTodo: boolean): boolean {
  if (SO_NEGOCIO_TODO.has(nome)) return negocioTodo;
  if (SO_MARKETING.has(nome)) return criaPosts(funcao);
  return true;
}

/** Lista de ferramentas enviada à IA para esta função: as de dados e apresentação, mais as extras que ela pode usar (e a busca na internet, no Marketing). */
export function ferramentasDaFuncao(base: readonly any[], funcao: Funcao, negocioTodo: boolean, comWeb = true): any[] {
  const extras = FERRAMENTAS_EXTRAS.filter((t) => ferramentaPermitida(t.name, funcao, negocioTodo));
  return [...base, ...extras, ...(criaPosts(funcao) && comWeb ? [FERRAMENTA_WEB] : [])];
}

// ---------------- painel de produtos (Quadro) ----------------
export interface FiltroPainel { ordenarPor?: string; marca?: string; alerta?: string; estoqueMinimo?: number; quantidade?: number }
const giro30 = (i: ItemQuadro) => (i.estoque > 0 ? num(i.saidas30 / i.estoque, 2) : null);
const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function painelProdutos(q: Quadro, f: FiltroPainel) {
  const ordem = ["saidas30", "saidas7", "gmv30", "giro", "estoque", "cobertura"].includes(String(f.ordenarPor)) ? String(f.ordenarPor) : "saidas30";
  const marca = f.marca ? semAcento(f.marca) : "";
  const minimo = Math.max(0, Math.round(Number(f.estoqueMinimo) || 0));
  let itens = q.itens.filter((i) => (!marca || semAcento(i.marca) === marca) && (!f.alerta || i.alertas.includes(f.alerta as any)) && i.estoque >= minimo);
  if (ordem === "giro") itens = itens.filter((i) => i.estoque > 0 && i.saidas30 > 0);
  if (ordem === "cobertura") itens = itens.filter((i) => i.coberturaDias !== null && i.saidas30 > 0);
  const chave: Record<string, (i: ItemQuadro) => number> = {
    saidas30: (i) => i.saidas30, saidas7: (i) => i.saidas7, gmv30: (i) => i.gmv30, giro: (i) => i.saidas30 / Math.max(1, i.estoque), estoque: (i) => i.estoque, cobertura: (i) => -(i.coberturaDias ?? 9999),
  };
  itens = [...itens].sort((a, b) => chave[ordem](b) - chave[ordem](a)).slice(0, Math.min(20, Math.max(1, Math.round(Number(f.quantidade) || 10))));
  return {
    dia: q.dia, estoqueLidoEm: q.estoqueLidoEm, estoqueRecente: q.estoqueRecente, ordenadoPor: ordem, resumoGeral: q.resumo,
    itens: itens.map((i) => ({
      sku: i.sku, produto: i.produto, marca: i.marca, estoque: i.estoque,
      saidas7: i.saidas7, saidas30: i.saidas30, saidas60: i.saidas60, saidas90: i.saidas90, gmv30: num(i.gmv30),
      giroUnidadesPorDia: num(i.mediaDia), giro30SobreEstoque: giro30(i), coberturaDias: i.coberturaDias === null ? null : num(i.coberturaDias, 0), esgotaEm: i.esgotaEm,
      afiliados: i.afiliado, canais: i.canais, alertas: i.alertas,
    })),
  };
}

// ---------------- datas e sazonalidade ----------------
export function datasProximas(datas: DataComercial[], sazonal: MarcaSazonal[], hoje: string, dias = 45) {
  const janela = Math.min(120, Math.max(7, Math.round(Number(dias) || 45)));
  const mes = Number(hoje.slice(5, 7));
  // só o calendário comercial compartilhado: as ações estratégicas de cada analista são dele (responsavel preenchido) e ficam de fora
  const comuns = datas.filter((d) => !d.responsavel && (d.data_fim || d.data) >= hoje && diasEntre(hoje, d.data) <= janela)
    .sort((a, b) => a.data.localeCompare(b.data)).slice(0, 40);
  return {
    hoje, janelaDias: janela,
    datas: comuns.map((d) => ({ data: d.data, dataFim: d.data_fim || null, nome: d.nome, tipo: d.tipo, canais: d.canais, status: d.status, emDias: Math.max(0, diasEntre(hoje, d.data)), observacao: String(d.observacao || "").slice(0, 120) })),
    marcasEmTemporadaAgora: marcasEmTemporada(sazonal, mes),
    proximasTemporadas: sazonal.map((m) => ({ marca: m.marca, prox: mesesAteTemporada(m, mes) })).filter((x) => x.prox && x.prox.meses > 0 && x.prox.meses <= 3).map((x) => ({ marca: x.marca, temporada: x.prox!.temporada, emMeses: x.prox!.meses })),
  };
}

// ---------------- cartão de post ----------------
export interface PostProposto {
  tipo: TipoPost; formato: (typeof FORMATOS_POST)[number]; titulo: string; ideia: string; frase: string; legenda: string; hashtags: string[];
  roteiro: { titulo: string; descricao: string }[]; motivo: string; referencias: { titulo: string; url: string }[]; produtos: string[];
}
const txt = (v: any, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** Confere o post que a IA montou (tamanhos, formatos e links) antes de virar cartão na tela. Devolve o erro para a IA corrigir. */
export function sanearPostProposto(i: any): { ok: true; post: PostProposto } | { ok: false; erro: string } {
  const o = i && typeof i === "object" ? i : {};
  const tipo = String(o.tipo || "") as TipoPost;
  if (!TIPOS_POST.includes(tipo)) return { ok: false, erro: `tipo inválido: use ${TIPOS_POST.join(", ")}.` };
  const formato = (FORMATOS_POST as readonly string[]).includes(String(o.formato)) ? (o.formato as PostProposto["formato"]) : tipo === "reels" || tipo === "story" || tipo === "video" ? "vertical" : "feed";
  const titulo = txt(o.titulo, 90), ideia = txt(o.ideia, 1200), legenda = txt(o.legenda, 2200);
  if (!titulo || !ideia) return { ok: false, erro: "Faltou o título ou a ideia (briefing da imagem) do post." };
  const hashtags = Array.from(new Set((Array.isArray(o.hashtags) ? o.hashtags : []).map((h: any) => txt(h, 40).replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean))).slice(0, 15) as string[];
  const roteiro = (Array.isArray(o.roteiro) ? o.roteiro : []).slice(0, 10).map((r: any) => ({ titulo: txt(r?.titulo, 80), descricao: txt(r?.descricao, 300) })).filter((r: any) => r.titulo);
  const referencias = (Array.isArray(o.referencias) ? o.referencias : []).slice(0, 5)
    .map((r: any) => ({ titulo: txt(r?.titulo, 100), url: /^https:\/\/[^\s]{3,300}$/.test(String(r?.url || "").trim()) ? String(r.url).trim() : "" })).filter((r: any) => r.titulo);
  const produtos = (Array.isArray(o.produtos) ? o.produtos : []).map((p: any) => txt(p, 40)).filter(Boolean).slice(0, 4) as string[];
  return { ok: true, post: { tipo, formato, titulo, ideia, frase: txt(o.frase, 160), legenda, hashtags, roteiro, motivo: txt(o.motivo_dados, 500), referencias, produtos } };
}

// ---------------- prompt por função ----------------
export function papelDaFuncao(f: Funcao): string {
  return f === "marketing" ? "do time de Marketing" : f === "consultivo" ? "do time consultivo" : f === "admin" ? "gestor(a)" : "analista de e-commerce";
}

export function secaoDaFuncao(f: Funcao, negocioTodo: boolean): string {
  const dados = negocioTodo
    ? "Você enxerga o negócio inteiro (todos os canais e marcas). Além das ferramentas de faturamento, use painel_produtos (estoque do Tiny, saídas, giro, cobertura e alertas por produto), ranking_marcas (marca que mais vende) e top_produtos com ordenar_por=unidades (mais unidades vendidas)."
    : "";
  if (f === "marketing") return `${dados}

Você é o robô do time de MARKETING. Seu trabalho é transformar números em ideias de conteúdo: o que está vendendo, o que tem estoque para divulgar, qual marca está em alta, que data comercial está chegando e o que está em tendência nas redes.
- Antes de sugerir post, consulte os dados: painel_produtos (priorize itens que vendem E têm estoque; não divulgue o que está zerado ou com estoque acabando sem avisar), ranking_marcas, datas_proximas e posts_da_semana (para não repetir assunto).
- Tendências: use a busca na internet (web_search) para tendências de conteúdo, hashtags, formatos e datas do momento no nicho fitness, natação, beachwear e lifestyle. Diga o que veio da busca e o que veio dos dados do app, sem misturar. O Instagram exige login e não dá para ler perfis fechados: se a busca não trouxer, diga que não achou em vez de inventar.
- Para cada post proposto, chame preparar_post (carrossel: um item de roteiro por slide; vídeo, reels e story: um item por cena). A imagem em si é gerada no IA Posts (Canva): o cartão tem o botão "Gerar imagem agora", que busca sozinho as fotos dos produtos no Tiny pelos SKUs que você informar em produtos e gera a arte, e outro botão para ajustar no IA Posts. Por isso, sempre informe em produtos os SKUs exatos (como vieram de painel_produtos ou top_produtos) dos itens do post. Você não gera imagem dentro do chat: quando pedirem para gerar, proponha o post com preparar_post e diga que é só clicar em "Gerar imagem agora". Siga sempre o TREINAMENTO DA MARCA, se houver.
- Nunca copie legenda, arte ou ideia de outra marca: use as tendências só como inspiração de formato e assunto. Não invente preço, desconto, prazo, estoque nem promoção: só o que veio das ferramentas ou da pessoa.
- Dados de pessoas (tarefas de colegas, KPI, variável, produtividade) não fazem parte do seu trabalho: não fale de pessoas.`;
  if (f === "consultivo") return `${dados}

Você acompanha a pessoa do time CONSULTIVO: ela olha o negócio todo, sem canais próprios. Dê visão geral e comparativos entre canais, marcas e períodos, destaque o que merece atenção (queda, alta, estoque acabando, itens parados) e sugira onde olhar no app.`;
  if (f === "admin") return `${dados}

Você ajuda a gestão: visão do negócio inteiro, comparativos entre canais, marcas e períodos, estoque e giro. Também pode propor ideias de posts com preparar_post e buscar tendências na internet quando pedirem.`;
  return "";
}
