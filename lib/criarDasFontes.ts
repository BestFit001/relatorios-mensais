// Apresentação Time > "Criar apresentação nova com IA": a pessoa sobe 1 ou mais apresentações (PDF/PPTX) e a IA cria UMA apresentação nova.
//   - A ESTRUTURA e TODOS OS NÚMEROS vêm do banco do app (os mesmos cálculos de "Gerar apresentação do mês"), então já saem corrigidos.
//   - Os TEXTOS de análise (ações e estratégias, maior efeito, motivo do produto campeão, oportunidades, devoluções, próximos passos) são copiados das
//     apresentações enviadas, sem reescrever (só ortografia), sem duplicar, e com os números conferidos com o banco (divergências registradas).
//   - Slides que o app não gera (ex.: Marketing, Cadastros, Tendência) são mantidos como vieram, no lugar certo.
//   - O que não coube em nenhum campo não se perde: vai para um slide no fim, para a pessoa revisar.
// O trabalho é dividido em várias chamadas pequenas (um lote de canais por vez + uma geral), cada uma com resposta curta: sem limite de tokens, sem estourar o tempo.
// Sem servidor nem navegador: prompts, leitores e o montador são testáveis sozinhos.
import { duplicarSlide, novoBloco, novoId, type BlocoLista, type Slide } from "./apresentacao";
import type { EstrategiaIA, FatosMes, TextoCanalIA, TextosIA } from "./iaApresentacao";
import { extrairJson } from "./iaPosts";
import type { FonteParaIA } from "./juntarApresentacoes";

export const CANAIS_POR_LOTE = 2;
/** Separa a parte comum do pedido (fontes + fatos: igual em todas as chamadas, vai para o cache da IA) da tarefa daquela chamada. */
export const SEPARADOR_TAREFA = "\n#####TAREFA#####\n";
export const MAX_ESTRATEGIAS = 4;
export const MAX_OPORTUNIDADES = 3;

const limpo = (v: unknown, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

export interface Divergencia { onde: string; item: string; naFonte: string; noBanco: string; fonte: string }
export interface NaoEncaixou { canal: string; texto: string; fonte: string }
export interface Manter { origem: string; substitui: string | null; depoisDe: string | null; motivo: string }
export interface ResultadoLote {
  canais: Record<string, TextoCanalIA>;
  devolucoes: string[];
  proximosPassos: string[];
  divergencias: Divergencia[];
  duplicados: string[];
  naoEncaixou: NaoEncaixou[];
  manter: Manter[];
  observacoes: string[];
}
export const loteVazio = (): ResultadoLote => ({ canais: {}, devolucoes: [], proximosPassos: [], divergencias: [], duplicados: [], naoEncaixou: [], manter: [], observacoes: [] });

// ------------------------------------------------------------------ prompts
const BASE = (fatos: FatosMes, fontes: FonteParaIA[], instrucaoGeral: string, refsComImagem: string[]) => {
  const lista = fontes.map((f) => ({ apresentacao: f.letra, arquivo: f.nome, formato: f.formato, instrucaoDoGestorParaEstaApresentacao: limpo(f.instrucao, 3000) || "(sem instrução específica)", slides: f.slides }));
  return `Você é o editor da apresentação mensal do time de e-commerce da Best Fit (marca brasileira de garrafas, copos, squeezes, lancheiras, mochilas e acessórios). O gestor enviou ${fontes.length} apresentação(ões) da reunião de ${fatos.mes} e quer UMA apresentação nova, com as informações corrigidas e sem duplicações. Escreva em português do Brasil.

COMO O APP MONTA A APRESENTAÇÃO NOVA:
- A ESTRUTURA e TODOS OS NÚMEROS dos slides vêm do banco de dados do app (os FATOS abaixo): os slides de números já saem certos.
- Os TEXTOS de análise (ações e estratégias do mês, estratégia de maior efeito, motivo do produto campeão, oportunidades, ações de devoluções, próximos passos) vêm das apresentações enviadas. Sua tarefa é copiá-los para os campos certos, sem alterar o que o gestor escreveu.

INSTRUÇÃO GERAL DO GESTOR:
"""
${limpo(instrucaoGeral, 4000) || "(sem instrução geral)"}
"""

APRESENTAÇÕES ENVIADAS (cada slide tem uma referência: A3 = slide 3 da apresentação A; "textos" são os textos do slide, "textoPdf" é o texto da página de um PDF):
${JSON.stringify(lista)}
${refsComImagem.length ? `\nAs imagens anexadas, na ordem, são miniaturas destes slides de PDF sem texto: ${refsComImagem.join(", ")}.\n` : ""}
FATOS DO BANCO DE DADOS (valores em reais; percentuais já em %):
${JSON.stringify(fatos)}
`;
};

const REGRAS_COMUNS = `REGRAS:
1. FIDELIDADE: o texto vem das apresentações enviadas, copiado como está. Só corrija ortografia, acentuação e pontuação. Não resuma, não reescreva, não melhore o estilo, não traduza. Ações e estratégias que o gestor escreveu não podem ser alteradas.
2. NÃO INVENTE: o que as fontes não trazem fica vazio. Nunca crie ação, motivo, número ou resultado.
3. SEM DUPLICAÇÃO: a mesma informação em dois slides, ou nas duas apresentações, entra UMA vez só, na versão mais completa e atual (se o gestor disse qual fonte vale, siga). Cada duplicado descartado vai em "duplicados" (frase curta, ex.: "Cupom de frete grátis do TikTok aparece em A12 e B14; usei A12").
4. CONFERÊNCIA COM O BANCO: sempre que uma fonte trouxer um número que também está nos FATOS (faturamento, variação, margem, pedidos, investimento e retorno de Ads, ROAS, ACOS, produto mais vendido, devoluções, budget...), compare. Diferença só de arredondamento ou formato (R$ 482,3 mil = 482.310) NÃO é divergência. Se divergir, registre em "divergencias" ("onde": canal ou assunto; "item": o que é; "naFonte": como está na fonte; "noBanco": o valor dos FATOS; "fonte": a referência, ex.: A5). Se o número divergente aparecer num texto que você copia, troque-o pelo do banco (no mesmo formato do texto): é a correção. Números que NÃO estão nos FATOS (ex.: pico de uma semana, conversão de uma campanha) ficam exatamente como na fonte.
5. O que for relevante mas não couber em nenhum campo (ex.: uma 5ª estratégia quando só cabem 4) vai em "naoEncaixou", copiado literalmente, com a fonte. Nada se perde.
6. Sem emojis. Sem markdown.
7. TAMANHO DA RESPOSTA (respostas enxutas são mais rápidas e seguras): no máximo 8 divergências (as mais importantes), 6 duplicados, 6 itens em "naoEncaixou" e 3 observações, cada um numa frase curta. Não repita o mesmo achado.`;

export function pedidoLoteCanais(fatos: FatosMes, fontes: FonteParaIA[], instrucaoGeral: string, chaves: string[], refsComImagem: string[] = []): string {
  const nomes = fatos.canais.filter((c) => chaves.includes(c.chave)).map((c) => `"${c.chave}" (${c.canal})`).join(", ");
  return `${BASE(fatos, fontes, instrucaoGeral, refsComImagem)}${SEPARADOR_TAREFA}TAREFA (este pedido cobre só estes canais, usando a "chave" como chave do JSON): ${nomes}.
Para cada canal, procure nas fontes tudo que fala dele (o nome varia: "ML 1.0", "Mercado Livre", "TikTok Shop"...) e preencha:
- "estrategias": até ${MAX_ESTRATEGIAS} ações do mês, na ordem de importância. "titulo": a ação, como escrita na fonte. "resultado": o efeito medido que a fonte traz para essa ação ("" se não traz). Ações além de ${MAX_ESTRATEGIAS} vão em "naoEncaixou".
- "maiorEfeito": a estratégia de maior efeito, SÓ se a fonte indicar. "titulo", "destaque" (o número-chave curto, como na fonte) e "explicacao" (como na fonte). Senão null.
- "produto": por que o produto mais vendido do canal vendeu bem, SÓ se a fonte explicar. "tags": até 2 palavras em maiúsculas tiradas da própria fonte (ex.: "PROMOÇÃO", "LIVE"); "motivo": o texto da fonte. Senão null.
- "oportunidades": até ${MAX_OPORTUNIDADES} frases da fonte sobre oportunidades para o próximo mês (as demais vão em "naoEncaixou").
Canal sem nada nas fontes: listas vazias e null.

${REGRAS_COMUNS}

Responda SOMENTE com JSON neste formato, sem texto antes ou depois. "canais" é um OBJETO (não uma lista) e cada chave é exatamente uma das chaves pedidas acima:
{"canais":{"<chave>":{"estrategias":[{"titulo":"","resultado":""}],"maiorEfeito":{"titulo":"","destaque":"","explicacao":""},"produto":{"tags":[""],"motivo":""},"oportunidades":[""]}},"divergencias":[{"onde":"","item":"","naFonte":"","noBanco":"","fonte":""}],"duplicados":[""],"naoEncaixou":[{"canal":"","texto":"","fonte":""}],"observacoes":[""]}`;
}

export function pedidoLoteGeral(fatos: FatosMes, fontes: FonteParaIA[], instrucaoGeral: string, titulosGerados: string[], refsComImagem: string[] = []): string {
  return `${BASE(fatos, fontes, instrucaoGeral, refsComImagem)}${SEPARADOR_TAREFA}SLIDES QUE O APP VAI GERAR (títulos, na ordem): ${JSON.stringify(titulosGerados)}
(Os três slides de cada canal, "RESULTADO DO MÊS – <CANAL>", "ESTRATÉGIAS DO MÊS – <CANAL>" e "ADS E OPORTUNIDADES – <CANAL>", são tratados à parte: ignore o conteúdo por canal.)

TAREFA GERAL (o que não é por canal):
- "devolucoes": até 5 ações para reduzir trocas e devoluções, como escritas nas fontes ([] se não houver).
- "proximosPassos": até 8 itens sobre o próximo mês, orçamento de campanhas ou propostas à diretoria, como escritos nas fontes ([] se não houver).
- "manter": slides das fontes que o app NÃO gera e que têm informação que não existe no banco (ex.: métricas de Instagram e TikTok, clips, cadastros, tendência, qualquer slide extra do gestor). Esses slides entram na apresentação nova exatamente como vieram. Para cada um: "origem" (referência, ex.: A27); "substitui": o título de um slide gerado que ele substitui, quando for o mesmo assunto (ex.: "MARKETING"), senão null; "depoisDe": quando não substitui, o título do slide gerado depois do qual ele entra (use só títulos da lista acima), senão null. NÃO mantenha slides cujo conteúdo é número do banco (budget, resultado do mês, acumulado, todos os canais, canais, devoluções) nem slides em branco/modelo sem informação preenchida, e nunca mantenha o mesmo slide duas vezes nem dois slides repetidos.
- Conferência dos números gerais (budget anual, resultado do mês, acumulado do ano, quadro de todos os canais, devoluções, cancelamentos) com "totais" e os canais dos FATOS: registre divergências.
- Slides repetidos entre as apresentações: registre em "duplicados".

${REGRAS_COMUNS}

Responda SOMENTE com JSON neste formato, sem texto antes ou depois:
{"devolucoes":[""],"proximosPassos":[""],"manter":[{"origem":"A27","substitui":"MARKETING","depoisDe":null,"motivo":""}],"divergencias":[{"onde":"","item":"","naFonte":"","noBanco":"","fonte":""}],"duplicados":[""],"naoEncaixou":[{"canal":"","texto":"","fonte":""}],"observacoes":[""]}`;
}

// ------------------------------------------------------------------ leitura da resposta
const lista = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((x) => limpo(x, max)).filter(Boolean).slice(0, n);

function lerComuns(j: any, r: ResultadoLote, refs: Set<string>) {
  for (const d of Array.isArray(j.divergencias) ? j.divergencias : []) {
    const item = limpo(d?.item, 160), naFonte = limpo(d?.naFonte, 160), noBanco = limpo(d?.noBanco, 160);
    if (!item || !naFonte || !noBanco || norm(naFonte) === norm(noBanco)) continue;
    const fonte = limpo(d?.fonte, 12).toUpperCase();
    r.divergencias.push({ onde: limpo(d?.onde, 80), item, naFonte, noBanco, fonte: refs.has(fonte) ? fonte : "" });
  }
  r.duplicados.push(...lista(j.duplicados, 20, 260));
  for (const n of Array.isArray(j.naoEncaixou) ? j.naoEncaixou : []) {
    const texto = limpo(n?.texto, 700); if (!texto) continue;
    const fonte = limpo(n?.fonte, 12).toUpperCase();
    r.naoEncaixou.push({ canal: limpo(n?.canal, 60), texto, fonte: refs.has(fonte) ? fonte : "" });
  }
  r.observacoes.push(...lista(j.observacoes, 8, 300));
}

/**
 * Acha o objeto de cada canal na resposta, tolerando as variações que o Claude produz: "canais" como objeto (o pedido), como lista de objetos
 * ({"shein":{...}} ou {"chave":"shein",...}), ou os canais direto na raiz. Casa pela chave ou pelo nome do canal (sem acento/caixa).
 */
function acharCanais(j: any, chaves: string[], nomes: Record<string, string>): Record<string, any> {
  const achados: Record<string, any> = {};
  const qual = (nome: unknown): string | null => {
    const n = norm(nome); if (!n) return null;
    return chaves.find((k) => norm(k) === n) || chaves.find((k) => norm(nomes[k]) === n) || null;
  };
  const guardar = (nome: unknown, dados: any) => { const k = qual(nome); if (k && dados && typeof dados === "object" && !Array.isArray(dados) && !(k in achados)) achados[k] = dados; };
  const varrer = (v: any) => {
    if (Array.isArray(v)) {
      for (const it of v) {
        if (!it || typeof it !== "object") continue;
        const nomeProprio = it.chave ?? it.canal ?? it.nome;
        if (nomeProprio !== undefined && qual(nomeProprio)) guardar(nomeProprio, it);
        else for (const [nome, dados] of Object.entries(it)) guardar(nome, dados);   // {"shein":{...}}
      }
    } else if (v && typeof v === "object") {
      for (const [nome, dados] of Object.entries(v)) guardar(nome, dados);
    }
  };
  varrer(j?.canais);
  if (!Object.keys(achados).length) varrer(j);     // canais direto na raiz
  return achados;
}

const listaDeItens = (v: unknown): any[] => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []);

/** Resposta de um lote de canais. null = fora do formato (a chamada tenta de novo). `nomes` = nome de cada canal por chave (ajuda a casar a resposta). */
export function lerLoteCanais(texto: string, chaves: string[], refs: Set<string>, nomes: Record<string, string> = {}): ResultadoLote | null {
  const j = extrairJson(texto);
  if (!j || typeof j !== "object") return null;
  const dados = acharCanais(j, chaves, nomes);
  const r = loteVazio();
  for (const k of chaves) {
    const c = dados[k];
    if (!c) continue;
    const todas: EstrategiaIA[] = listaDeItens(c.estrategias).map((e: any) => typeof e === "string" ? { titulo: limpo(e, 260), resultado: "" } : { titulo: limpo(e?.titulo ?? e?.acao, 260), resultado: limpo(e?.resultado, 320) }).filter((e: EstrategiaIA) => e.titulo);
    todas.slice(MAX_ESTRATEGIAS).forEach((e) => r.naoEncaixou.push({ canal: k, texto: e.titulo + (e.resultado ? " — " + e.resultado : ""), fonte: "" }));
    const ops = lista(listaDeItens(c.oportunidades), 30, 320);
    ops.slice(MAX_OPORTUNIDADES).forEach((t) => r.naoEncaixou.push({ canal: k, texto: t, fonte: "" }));
    const me = c.maiorEfeito && typeof c.maiorEfeito === "object" ? { titulo: limpo(c.maiorEfeito.titulo, 120), destaque: limpo(c.maiorEfeito.destaque, 40), explicacao: limpo(c.maiorEfeito.explicacao, 420) } : null;
    const pr = c.produto && typeof c.produto === "object" ? { tags: lista(listaDeItens(c.produto.tags), 2, 22).map((t) => t.toUpperCase()), motivo: limpo(c.produto.motivo, 420) } : null;
    r.canais[k] = { estrategias: todas.slice(0, MAX_ESTRATEGIAS), maiorEfeito: me && (me.titulo || me.destaque || me.explicacao) ? me : null, produto: pr && pr.motivo ? pr : null, oportunidades: ops.slice(0, MAX_OPORTUNIDADES) };
  }
  if (Object.keys(r.canais).length === 0) return null;
  lerComuns(j, r, refs);
  return r;
}

/** Resposta do pedido geral. `titulosGerados` = títulos dos slides que o app gera (âncoras válidas). */
export function lerLoteGeral(texto: string, refs: Set<string>, titulosGerados: string[]): ResultadoLote | null {
  const j = extrairJson(texto);
  if (!j || typeof j !== "object" || !("manter" in j || "proximosPassos" in j || "devolucoes" in j || "divergencias" in j)) return null;
  const r = loteVazio();
  r.devolucoes = lista(j.devolucoes, 5, 320);
  r.proximosPassos = lista(j.proximosPassos, 8, 320);
  const usados = new Set<string>();
  const titulo = (t: unknown) => { const n = norm(t); return n ? titulosGerados.find((x) => norm(x) === n) || titulosGerados.find((x) => norm(x).startsWith(n)) || null : null; };
  for (const m of Array.isArray(j.manter) ? j.manter : []) {
    const origem = limpo(m?.origem, 12).toUpperCase();
    if (!refs.has(origem)) { if (origem) r.observacoes.push(`A IA quis manter o slide ${origem}, que não existe; foi ignorado.`); continue; }
    if (usados.has(origem)) continue;
    usados.add(origem);
    const substitui = titulo(m?.substitui), depoisDe = titulo(m?.depoisDe);
    if ((limpo(m?.substitui) && !substitui) || (limpo(m?.depoisDe) && !depoisDe && !substitui)) r.observacoes.push(`O slide ${origem} vai para o fim da apresentação: o ponto de encaixe indicado pela IA (“${limpo(m?.substitui || m?.depoisDe, 60)}”) não existe.`);
    r.manter.push({ origem, substitui, depoisDe, motivo: limpo(m?.motivo, 200) });
  }
  lerComuns(j, r, refs);
  return r;
}

/** Junta os resultados de todos os lotes. */
export function juntarLotes(lotes: ResultadoLote[]): ResultadoLote {
  const r = loteVazio();
  const vistoD = new Set<string>(), vistoN = new Set<string>();
  for (const l of lotes) {
    Object.assign(r.canais, l.canais);
    if (l.devolucoes.length) r.devolucoes = l.devolucoes;
    if (l.proximosPassos.length) r.proximosPassos = l.proximosPassos;
    for (const d of l.divergencias) { const k = norm(d.onde + d.item + d.naFonte); if (!vistoD.has(k)) { vistoD.add(k); r.divergencias.push(d); } }
    for (const n of l.naoEncaixou) { const k = norm(n.texto); if (!vistoN.has(k)) { vistoN.add(k); r.naoEncaixou.push(n); } }
    r.duplicados.push(...l.duplicados.filter((x) => !r.duplicados.includes(x)));
    r.observacoes.push(...l.observacoes.filter((x) => !r.observacoes.includes(x)));
    for (const m of l.manter) if (!r.manter.some((x) => x.origem === m.origem)) r.manter.push(m);
  }
  return r;
}

export const textosDoResultado = (r: ResultadoLote): TextosIA => ({ canais: r.canais, devolucoes: r.devolucoes, proximosPassos: r.proximosPassos });

// ------------------------------------------------------------------ montar a apresentação final
/**
 * Coloca na apresentação gerada pelo app os slides das fontes que o gestor quer manter (no lugar de um slide gerado, ou depois de um) e,
 * no fim, um slide com o que não coube nos campos. `origens` = slides lidos das fontes (imagens já com a URL final).
 */
export function montarFinal(geradas: Slide[], r: ResultadoLote, origens: Map<string, Slide>): { slides: Slide[]; avisos: string[] } {
  const avisos: string[] = [];
  const acha = (t: string | null) => (t ? geradas.find((s) => norm(s.titulo) === norm(t)) || geradas.find((s) => norm(s.titulo).startsWith(norm(t))) : undefined);
  const troca = new Map<string, Slide[]>(), depois = new Map<string, Slide[]>(), fim: Slide[] = [];
  for (const m of r.manter) {
    const base = origens.get(m.origem);
    if (!base) { avisos.push(`Não encontrei o slide ${m.origem} para manter.`); continue; }
    const copia = duplicarSlide(base);
    const alvoTroca = acha(m.substitui);
    if (alvoTroca) { troca.set(alvoTroca.id, [...(troca.get(alvoTroca.id) || []), copia]); continue; }
    if (m.substitui) avisos.push(`O slide ${m.origem} ia substituir “${m.substitui}”, que não existe; ele foi para o fim.`);
    const alvo = acha(m.depoisDe);
    if (alvo) depois.set(alvo.id, [...(depois.get(alvo.id) || []), copia]); else fim.push(copia);
  }
  const slides: Slide[] = [];
  for (const g of geradas) {
    slides.push(...(troca.get(g.id) || [g]));
    slides.push(...(depois.get(g.id) || []));
  }
  slides.push(...fim);
  if (r.naoEncaixou.length) {
    for (let i = 0; i < r.naoEncaixou.length; i += 8) {
      const grupo = r.naoEncaixou.slice(i, i + 8);
      const bloco: BlocoLista = { ...(novoBloco("lista") as BlocoLista), id: novoId(), titulo: "Textos das apresentações que não couberam nos slides acima", numerada: false, itens: grupo.map((n) => ({ titulo: n.texto, detalhe: [n.canal, n.fonte].filter(Boolean).join(" · ") })) };
      slides.push({ id: novoId(), layout: "conteudo", titulo: "PARA REVISAR – TEXTOS QUE NÃO COUBERAM" + (r.naoEncaixou.length > 8 ? ` (${i / 8 + 1})` : ""), subtitulo: "Mova para o slide certo ou apague", blocos: [bloco], tema: "moderno" });
    }
    avisos.push(`${r.naoEncaixou.length} texto(s) das apresentações não couberam nos campos dos slides: estão no(s) slide(s) “PARA REVISAR” no fim.`);
  }
  return { slides, avisos };
}

// ------------------------------------------------------------------ saneamento do que o navegador envia (usado pela rota)
export const MAX_FONTES_CRIAR = 6;
export const MAX_SLIDES_CRIAR = 200;
export const MAX_TEXTO_CRIAR = 3500;

/** Valida e limita as fontes recebidas. `refs` = referências de slides que existem (para conferir o que a IA citar). */
export function sanearFontes(brutas: unknown): { fontes: FonteParaIA[]; refs: Set<string>; total: number } {
  const fontes: FonteParaIA[] = [];
  const refs = new Set<string>();
  let total = 0;
  for (const f of (Array.isArray(brutas) ? brutas : []).slice(0, MAX_FONTES_CRIAR) as any[]) {
    const slides = (Array.isArray(f?.slides) ? f.slides : []).slice(0, MAX_SLIDES_CRIAR).map((s: any) => ({
      ref: String(s?.ref || "").toUpperCase(), n: Number(s?.n) || 0,
      tipo: s?.tipo === "capa" || s?.tipo === "secao" || s?.tipo === "imagem_pdf" ? s.tipo : "conteudo",
      titulo: String(s?.titulo || "").slice(0, 200), subtitulo: String(s?.subtitulo || "").slice(0, 200),
      textos: (Array.isArray(s?.textos) ? s.textos : []).slice(0, 40).map((t: any) => ({ b: Number(t?.b), texto: String(t?.texto || "").slice(0, MAX_TEXTO_CRIAR) })).filter((t: any) => Number.isInteger(t.b)),
      imagens: Number(s?.imagens) || 0,
      ...(s?.tipo === "imagem_pdf" ? { textoPdf: String(s?.textoPdf || "").slice(0, MAX_TEXTO_CRIAR), semTexto: s?.semTexto === true } : {}),
    })).filter((s: { ref: string }) => /^[A-Z]\d{1,3}$/.test(s.ref));
    if (!slides.length) continue;
    total += slides.length;
    for (const s of slides) refs.add(s.ref);
    fontes.push({ letra: String(f?.letra || "").toUpperCase().slice(0, 2), nome: String(f?.nome || "").slice(0, 120), formato: f?.formato === "pdf" ? "pdf" : "pptx", instrucao: String(f?.instrucao || "").slice(0, 3000), slides });
  }
  return { fontes, refs, total };
}
