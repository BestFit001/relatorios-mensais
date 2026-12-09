// Apresentação Time > "Acrescentar com IA": a pessoa escreve (num prompt) as informações novas que quer incluir numa apresentação que já está salva.
// A IA lê o resumo dos slides e propõe SÓ ACRÉSCIMOS: slide novo, bloco novo num slide ou mais itens/linhas/texto dentro de um bloco que já existe.
// Nada do que já existe é apagado nem reescrito: isso é garantido aqui (o aplicador só sabe somar), não só pedido à IA.
// Sem servidor nem navegador: prompt, leitor da resposta e aplicador são testáveis sozinhos.
import { extrairJson } from "./iaPosts";
import { novoBloco, novoId, posPadrao, type Bloco, type BlocoCartao, type BlocoTexto, type ItemLista, type Slide } from "./apresentacao";

export const MAX_INSTRUCAO_ACR = 6000;
export const MAX_ACRESCIMOS = 20;
const ORCAMENTO_RESUMO = 45_000;

const limpo = (v: unknown, max = 220) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const limparTexto = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

// ------------------------------------------------------------------ resumo da apresentação para a IA
export interface BlocoResumo { b: number; tipo: Bloco["tipo"]; titulo?: string; conteudo: string; extensivel: boolean; colunas?: number; temTotal?: boolean }
export interface SlideResumo { n: number; tipo: "capa" | "conteudo" | "secao" | "imagem_pdf"; titulo: string; subtitulo: string; blocos: BlocoResumo[] }

function resumirBloco(b: Bloco, i: number, corte: number): BlocoResumo {
  const c = (v: string) => limpo(v, corte);
  switch (b.tipo) {
    case "texto": return { b: i, tipo: b.tipo, titulo: limpo(b.titulo, 80), conteudo: limparTexto(b.texto, corte), extensivel: true };
    case "lista": return { b: i, tipo: b.tipo, titulo: limpo(b.titulo, 80), conteudo: c(b.itens.map((x, k) => `${k + 1}. ${x.titulo}${x.detalhe ? " — " + x.detalhe : ""}`).join(" | ")), extensivel: true };
    case "metricas": return { b: i, tipo: b.tipo, conteudo: c(b.itens.map((x) => `${x.rotulo} = ${x.valor}`).join(" | ")), extensivel: true };
    case "tabela": return { b: i, tipo: b.tipo, titulo: limpo(b.titulo, 80), colunas: b.colunas.length, temTotal: b.destacarUltima, conteudo: c(`colunas: ${b.colunas.join("; ")} || ` + b.linhas.slice(0, 14).map((l) => l.join("; ")).join(" | ")), extensivel: true };
    case "cartao": return { b: i, tipo: b.tipo, conteudo: c([b.rotulo, b.titulo, b.valor, b.chip, b.detalhe, b.texto].filter(Boolean).join(" · ")), extensivel: false };
    case "progresso": return { b: i, tipo: b.tipo, conteudo: c(`${b.rotulo}: ${b.atual} de ${b.meta}. ${b.texto}`), extensivel: false };
    case "grafico": return { b: i, tipo: b.tipo, titulo: limpo(b.titulo, 80), conteudo: c(`rótulos: ${b.rotulos.join(", ")}; séries: ${b.series.map((s) => s.nome).join(", ")}`), extensivel: false };
    default: return { b: i, tipo: "imagens", conteudo: `${b.urls.length} imagem(ns)`, extensivel: false };
  }
}

/** Resumo de todos os slides (n = posição 1, 2, 3…). Se ficar grande demais, encurta o conteúdo dos blocos (os títulos ficam sempre). */
export function resumirApresentacao(slides: Slide[], orcamento = ORCAMENTO_RESUMO): SlideResumo[] {
  const montar = (corte: number): SlideResumo[] => slides.map((s, k) => ({
    n: k + 1, tipo: s.layout === "imagem" ? "imagem_pdf" : s.layout, titulo: limpo(s.titulo, 140), subtitulo: limpo(s.subtitulo, 140),
    blocos: s.blocos.map((b, i) => resumirBloco(b, i, corte)),
  }));
  for (const corte of [420, 160, 60, 0]) {
    const r = montar(corte);
    if (JSON.stringify(r).length <= orcamento || corte === 0) return r;
  }
  return montar(0);
}

export interface InfoBlocoAcr { tipo: Bloco["tipo"]; extensivel: boolean }
export interface InfoSlideAcr { tipo: SlideResumo["tipo"]; blocos: Map<number, InfoBlocoAcr> }
export type InfoApresentacao = Map<number, InfoSlideAcr>;

export function infoDoResumo(r: SlideResumo[]): InfoApresentacao {
  const m: InfoApresentacao = new Map();
  for (const s of r) m.set(s.n, { tipo: s.tipo, blocos: new Map(s.blocos.map((b) => [b.b, { tipo: b.tipo, extensivel: b.extensivel }])) });
  return m;
}

export function pedidoAcrescentar(instrucao: string, tituloApresentacao: string, resumo: SlideResumo[]): string {
  const texto = limparTexto(instrucao, MAX_INSTRUCAO_ACR);
  return `Você é o editor da apresentação do time de e-commerce da Best Fit (marca brasileira de garrafas, copos, squeezes, lancheiras, mochilas e acessórios). A apresentação "${limpo(tituloApresentacao, 120)}" já existe e está salva. O gestor quer ACRESCENTAR informações novas a ela e escreveu abaixo o que quer. Seu trabalho: decidir ONDE cada informação nova entra e escrever só o que será somado. Escreva em português do Brasil.

PEDIDO DO GESTOR (as informações novas e onde ele quer vê-las):
"""
${texto}
"""

APRESENTAÇÃO ATUAL (cada slide tem um número n; cada bloco tem o número "b" dentro do slide; "extensivel" = dá para acrescentar texto, itens ou linhas nele):
${JSON.stringify(resumo)}

REGRAS (leia com atenção):
1. Você só ACRESCENTA. Nunca apague, nunca reescreva, nunca mude o que já existe. Se o pedido exigir mudar ou apagar algo que já está lá, não faça: diga em "observacoes" o que ele precisa editar à mão.
2. Informe só o que o gestor escreveu no pedido (ou que ele mandou tirar dos slides atuais). Copie números exatamente como ele escreveu. Não invente, não estime e não calcule. Se faltar uma informação, escreva [a preencher] no lugar (esse texto aparece em vermelho no slide para ele completar).
3. Escolha o melhor lugar: prefira acrescentar dentro de um bloco que já existe e é do mesmo assunto (mais um item da lista, mais uma linha da tabela, mais um parágrafo do texto, mais uma métrica); use um bloco novo num slide do mesmo assunto quando não houver bloco adequado; crie um slide novo (logo depois do slide do assunto) quando o conteúdo é longo ou é um assunto que ainda não tem slide. Se o gestor disser onde quer, siga.
4. Em tabela, cada linha nova tem exatamente o mesmo número de colunas da tabela ("colunas" do bloco). Se a tabela tem linha de total ("temTotal"), ela NÃO é recalculada: avise em "observacoes" que o total precisa ser atualizado.
5. Slides do tipo "imagem_pdf" são imagens e slides "capa" e "secao" não têm blocos: neles não dá para acrescentar nada; use um slide novo depois deles.
6. Mantenha o tom e o formato do que já existe (por exemplo, valores em R$ no mesmo estilo dos blocos vizinhos). Seja objetivo; sem emojis e sem markdown.
7. "motivo": uma frase curta (até 140 caracteres) dizendo por que entra ali. "observacoes": até 8 avisos úteis (informação que faltou, total a atualizar, algo que ele precisa editar à mão). No máximo ${MAX_ACRESCIMOS} acréscimos.

Responda SOMENTE com JSON neste formato, sem texto antes ou depois:
{"acrescimos":[
 {"tipo":"mais_no_bloco","slide":3,"b":1,"texto":"parágrafo a somar (se o bloco for texto)","itens":[{"titulo":"","detalhe":""}],"linhas":[["",""]],"motivo":""},
 {"tipo":"novo_bloco","slide":4,"bloco":BLOCO,"motivo":""},
 {"tipo":"novo_slide","depoisDoSlide":5,"layout":"conteudo","titulo":"","subtitulo":"","blocos":[BLOCO],"motivo":""}
],"observacoes":[""]}
Em "mais_no_bloco" use só o campo que combina com o tipo do bloco: "texto" para bloco texto; "itens" para lista ({"titulo","detalhe"}) ou métricas ({"rotulo","valor"}); "linhas" para tabela.
BLOCO é um destes: {"tipo":"texto","titulo":"","texto":""} | {"tipo":"lista","titulo":"","numerada":true,"itens":[{"titulo":"","detalhe":""}]} | {"tipo":"metricas","itens":[{"rotulo":"","valor":""}]} | {"tipo":"tabela","titulo":"","colunas":[""],"linhas":[[""]]} | {"tipo":"cartao","rotulo":"","titulo":"","valor":"","detalhe":"","texto":"","tom":"pos|neg|neutro"}
("depoisDoSlide": 0 = no começo; "layout" de slide novo: "conteudo" ou "secao".)`;
}

// ------------------------------------------------------------------ resposta da IA, já validada
export type BlocoNovo =
  | { tipo: "texto"; titulo: string; texto: string }
  | { tipo: "lista"; titulo: string; numerada: boolean; itens: ItemLista[] }
  | { tipo: "metricas"; itens: { rotulo: string; valor: string }[] }
  | { tipo: "tabela"; titulo: string; colunas: string[]; linhas: string[][] }
  | { tipo: "cartao"; rotulo: string; titulo: string; valor: string; detalhe: string; texto: string; tom: "pos" | "neg" | "neutro" };

export type Acrescimo =
  | { tipo: "novo_slide"; depoisDoSlide: number; layout: "conteudo" | "secao"; titulo: string; subtitulo: string; blocos: BlocoNovo[]; motivo: string }
  | { tipo: "novo_bloco"; slide: number; bloco: BlocoNovo; motivo: string }
  | { tipo: "mais_no_bloco"; slide: number; b: number; alvo: "texto"; texto: string; motivo: string }
  | { tipo: "mais_no_bloco"; slide: number; b: number; alvo: "lista"; itens: ItemLista[]; motivo: string }
  | { tipo: "mais_no_bloco"; slide: number; b: number; alvo: "metricas"; itens: { rotulo: string; valor: string }[]; motivo: string }
  | { tipo: "mais_no_bloco"; slide: number; b: number; alvo: "tabela"; linhas: string[][]; motivo: string };

export interface PlanoAcrescimo { acrescimos: Acrescimo[]; observacoes: string[]; avisos: string[] }

const celulas = (l: unknown, n: number): string[] => {
  const arr = (Array.isArray(l) ? l : []).map((c) => limpo(c, 120));
  while (arr.length < n) arr.push("");
  return arr.slice(0, n);
};

function lerBlocoNovo(b: any): BlocoNovo | null {
  if (!b || typeof b !== "object") return null;
  switch (b.tipo) {
    case "texto": { const texto = limparTexto(b.texto, 1500); return texto ? { tipo: "texto", titulo: limpo(b.titulo, 100), texto } : null; }
    case "lista": {
      const itens = (Array.isArray(b.itens) ? b.itens : []).map((i: any) => ({ titulo: limpo(i?.titulo, 160), detalhe: limpo(i?.detalhe, 400) })).filter((i: ItemLista) => i.titulo || i.detalhe).slice(0, 12);
      return itens.length ? { tipo: "lista", titulo: limpo(b.titulo, 100), numerada: b.numerada !== false, itens } : null;
    }
    case "metricas": {
      const itens = (Array.isArray(b.itens) ? b.itens : []).map((i: any) => ({ rotulo: limpo(i?.rotulo, 60), valor: limpo(i?.valor, 40) })).filter((i: { rotulo: string; valor: string }) => i.rotulo || i.valor).slice(0, 8);
      return itens.length ? { tipo: "metricas", itens } : null;
    }
    case "tabela": {
      const colunas = (Array.isArray(b.colunas) ? b.colunas : []).map((c: unknown) => limpo(c, 60)).slice(0, 8);
      if (!colunas.length) return null;
      const linhas = (Array.isArray(b.linhas) ? b.linhas : []).map((l: unknown) => celulas(l, colunas.length)).filter((l: string[]) => l.some(Boolean)).slice(0, 15);
      return linhas.length ? { tipo: "tabela", titulo: limpo(b.titulo, 100), colunas, linhas } : null;
    }
    case "cartao": {
      const c = { rotulo: limpo(b.rotulo, 60), titulo: limpo(b.titulo, 120), valor: limpo(b.valor, 40), detalhe: limpo(b.detalhe, 200), texto: limparTexto(b.texto, 600) };
      if (!c.titulo && !c.valor && !c.texto && !c.detalhe) return null;
      return { tipo: "cartao", ...c, tom: b.tom === "pos" || b.tom === "neg" ? b.tom : "neutro" };
    }
    default: return null;
  }
}

/**
 * Lê a resposta da IA. Só aceita acréscimos que cabem na apresentação real (slide e bloco existentes, tipo certo), corta exageros e
 * devolve avisos do que foi descartado. null = resposta sem nada aproveitável (a chamada tenta de novo).
 */
export function lerAcrescimos(texto: string, info: InfoApresentacao): PlanoAcrescimo | null {
  const j = extrairJson(texto);
  if (!j || typeof j !== "object" || !Array.isArray(j.acrescimos)) return null;
  const total = info.size;
  const avisos: string[] = [];
  const out: Acrescimo[] = [];
  for (const a of (j.acrescimos as any[]).slice(0, MAX_ACRESCIMOS)) {
    if (!a || typeof a !== "object") continue;
    const motivo = limpo(a.motivo, 200);
    if (a.tipo === "novo_slide") {
      const blocos = (Array.isArray(a.blocos) ? a.blocos : []).map(lerBlocoNovo).filter(Boolean).slice(0, 6) as BlocoNovo[];
      const titulo = limpo(a.titulo, 120), subtitulo = limpo(a.subtitulo, 160);
      if (!titulo && !blocos.length) { avisos.push("A IA propôs um slide novo vazio; foi ignorado."); continue; }
      const dep = Number(a.depoisDoSlide);
      const depois = Number.isInteger(dep) && dep >= 0 && dep <= total ? dep : total;
      out.push({ tipo: "novo_slide", depoisDoSlide: depois, layout: a.layout === "secao" ? "secao" : "conteudo", titulo, subtitulo, blocos: a.layout === "secao" ? [] : blocos, motivo });
    } else if (a.tipo === "novo_bloco") {
      const n = Number(a.slide), s = info.get(n);
      const bloco = lerBlocoNovo(a.bloco);
      if (!s) { avisos.push(`A IA citou o slide ${a.slide}, que não existe; o acréscimo foi ignorado.`); continue; }
      if (s.tipo !== "conteudo") { avisos.push(`O slide ${n} é ${s.tipo === "imagem_pdf" ? "uma imagem de PDF" : "capa/seção"} e não comporta blocos; o acréscimo foi ignorado.`); continue; }
      if (!bloco) { avisos.push(`A IA propôs um bloco inválido para o slide ${n}; foi ignorado.`); continue; }
      out.push({ tipo: "novo_bloco", slide: n, bloco, motivo });
    } else if (a.tipo === "mais_no_bloco") {
      const n = Number(a.slide), b = Number(a.b), s = info.get(n), alvo = s?.blocos.get(b);
      if (!s || !alvo) { avisos.push(`A IA citou o bloco ${a.b} do slide ${a.slide}, que não existe; o acréscimo foi ignorado.`); continue; }
      if (!alvo.extensivel) { avisos.push(`O bloco ${b} do slide ${n} (${alvo.tipo}) não aceita acréscimos; foi ignorado.`); continue; }
      if (alvo.tipo === "texto") {
        const t = limparTexto(a.texto, 1500);
        if (t) out.push({ tipo: "mais_no_bloco", slide: n, b, alvo: "texto", texto: t, motivo }); else avisos.push(`Acréscimo vazio no slide ${n}; ignorado.`);
      } else if (alvo.tipo === "lista") {
        const itens = (Array.isArray(a.itens) ? a.itens : []).map((i: any) => ({ titulo: limpo(i?.titulo, 160), detalhe: limpo(i?.detalhe, 400) })).filter((i: ItemLista) => i.titulo || i.detalhe).slice(0, 12);
        if (itens.length) out.push({ tipo: "mais_no_bloco", slide: n, b, alvo: "lista", itens, motivo }); else avisos.push(`Acréscimo vazio no slide ${n}; ignorado.`);
      } else if (alvo.tipo === "metricas") {
        const itens = (Array.isArray(a.itens) ? a.itens : []).map((i: any) => ({ rotulo: limpo(i?.rotulo, 60), valor: limpo(i?.valor, 40) })).filter((i: { rotulo: string; valor: string }) => i.rotulo || i.valor).slice(0, 8);
        if (itens.length) out.push({ tipo: "mais_no_bloco", slide: n, b, alvo: "metricas", itens, motivo }); else avisos.push(`Acréscimo vazio no slide ${n}; ignorado.`);
      } else if (alvo.tipo === "tabela") {
        const linhas = (Array.isArray(a.linhas) ? a.linhas : []).map((l: unknown) => (Array.isArray(l) ? l.map((c) => limpo(c, 120)) : [])).filter((l: string[]) => l.some(Boolean)).slice(0, 15);
        if (linhas.length) out.push({ tipo: "mais_no_bloco", slide: n, b, alvo: "tabela", linhas, motivo }); else avisos.push(`Acréscimo vazio no slide ${n}; ignorado.`);
      }
    } else {
      avisos.push(`A IA propôs uma ação que não é acréscimo (“${limpo(a.tipo, 30) || "sem tipo"}”); foi ignorada: este recurso só soma, nunca apaga nem muda o que existe.`);
    }
  }
  const observacoes = (Array.isArray(j.observacoes) ? j.observacoes : []).map((o: unknown) => limpo(o, 280)).filter(Boolean).slice(0, 8);
  if (!out.length && !observacoes.length) return null;
  return { acrescimos: out, observacoes, avisos };
}

// ------------------------------------------------------------------ mostrar o acréscimo antes de aplicar
const rotuloSlide = (n: number, resumo: SlideResumo[]) => {
  const t = resumo.find((s) => s.n === n)?.titulo;
  return `slide ${n}${t ? ` (${t.slice(0, 40)})` : ""}`;
};
const cortar = (s: string, n = 110) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export function descreverBloco(b: BlocoNovo): string[] {
  switch (b.tipo) {
    case "texto": return [`Texto${b.titulo ? ` “${b.titulo}”` : ""}: ${cortar(b.texto.replace(/\n+/g, " / "), 160)}`];
    case "lista": return [`Lista${b.titulo ? ` “${b.titulo}”` : ""}:`, ...b.itens.map((i) => `• ${cortar(i.titulo + (i.detalhe ? " — " + i.detalhe : ""))}`)];
    case "metricas": return ["Métricas: " + b.itens.map((i) => `${i.rotulo} ${i.valor}`).join(" · ")];
    case "tabela": return [`Tabela${b.titulo ? ` “${b.titulo}”` : ""} (${b.colunas.join(" | ")}):`, ...b.linhas.map((l) => `• ${cortar(l.join(" | "))}`)];
    case "cartao": return [`Cartão: ${cortar([b.rotulo, b.titulo, b.valor, b.detalhe, b.texto].filter(Boolean).join(" · "), 160)}`];
  }
}

export function descreverAcrescimo(a: Acrescimo, resumo: SlideResumo[]): { titulo: string; linhas: string[] } {
  if (a.tipo === "novo_slide") {
    const onde = a.depoisDoSlide === 0 ? "no começo da apresentação" : a.depoisDoSlide >= resumo.length ? "no final da apresentação" : `depois do ${rotuloSlide(a.depoisDoSlide, resumo)}`;
    return { titulo: `Slide novo ${onde}`, linhas: [`“${a.titulo || "(sem título)"}”${a.subtitulo ? " — " + a.subtitulo : ""}`, ...a.blocos.flatMap(descreverBloco)] };
  }
  if (a.tipo === "novo_bloco") return { titulo: `Bloco novo no ${rotuloSlide(a.slide, resumo)}`, linhas: descreverBloco(a.bloco) };
  const donde = `no ${rotuloSlide(a.slide, resumo)}, bloco ${a.b + 1}`;
  if (a.alvo === "texto") return { titulo: `Parágrafo a mais ${donde}`, linhas: [cortar(a.texto.replace(/\n+/g, " / "), 200)] };
  if (a.alvo === "lista") return { titulo: `${a.itens.length} item(ns) a mais na lista ${donde}`, linhas: a.itens.map((i) => `• ${cortar(i.titulo + (i.detalhe ? " — " + i.detalhe : ""))}`) };
  if (a.alvo === "metricas") return { titulo: `${a.itens.length} métrica(s) a mais ${donde}`, linhas: [a.itens.map((i) => `${i.rotulo} ${i.valor}`).join(" · ")] };
  return { titulo: `${a.linhas.length} linha(s) a mais na tabela ${donde}`, linhas: a.linhas.map((l) => `• ${cortar(l.join(" | "))}`) };
}

// ------------------------------------------------------------------ aplicar (só soma)
function blocoReal(b: BlocoNovo): Bloco {
  const id = novoId();
  switch (b.tipo) {
    case "texto": return { ...(novoBloco("texto") as BlocoTexto), id, titulo: b.titulo, texto: b.texto };
    case "lista": return { id, tipo: "lista", titulo: b.titulo, itens: b.itens, numerada: b.numerada };
    case "metricas": return { id, tipo: "metricas", itens: b.itens };
    case "tabela": return { id, tipo: "tabela", titulo: b.titulo || undefined, colunas: b.colunas, linhas: b.linhas, destacarUltima: false };
    case "cartao": return { ...(novoBloco("cartao") as BlocoCartao), id, rotulo: b.rotulo, titulo: b.titulo, valor: b.valor, detalhe: b.detalhe, texto: b.texto, tom: b.tom };
  }
}

/** Y logo abaixo do que já está no slide de posicionamento livre (altura estimada quando o elemento cresce sozinho). */
function yAbaixo(s: Slide): number {
  let max = 300;
  for (const b of s.blocos) { const p = s.posicoes?.[b.id]; if (p) max = Math.max(max, p.y + (p.h ?? 220)); }
  return Math.min(max + 24, 880);
}

export interface ResultadoAcrescimo { slides: Slide[]; avisos: string[]; /** posição (0, 1…) do primeiro slide mexido, para a tela ir até ele */ primeiro: number; mexidos: number }

/**
 * Soma os acréscimos aos slides. Não remove nem reescreve nada: texto novo vai depois do existente, itens e linhas entram no fim
 * (linhas de tabela entram antes da linha de total, se houver). Os slides recebem cópias; os originais não são tocados.
 * Os números `slide` dos acréscimos são as posições da apresentação ANTES de aplicar (1, 2, 3…).
 */
export function aplicarAcrescimos(slides: Slide[], acrescimos: Acrescimo[]): ResultadoAcrescimo {
  const avisos: string[] = [];
  const copia: Slide[] = slides.map((s) => ({ ...s, blocos: s.blocos.slice(), ...(s.posicoes ? { posicoes: { ...s.posicoes } } : {}) }));
  const mexidos = new Set<string>();
  const avisoTotal = new Set<number>();
  const avisoLivre = new Set<number>();

  for (const a of acrescimos) {
    if (a.tipo === "novo_slide") continue;
    const s = copia[a.slide - 1];
    if (!s) { avisos.push(`Slide ${a.slide} não encontrado; um acréscimo foi ignorado.`); continue; }
    if (a.tipo === "novo_bloco") {
      if (s.layout !== "conteudo") { avisos.push(`O slide ${a.slide} não comporta blocos; um acréscimo foi ignorado.`); continue; }
      const nb = blocoReal(a.bloco);
      if (s.posicoes) {
        s.posicoes[nb.id] = { ...posPadrao(nb.tipo, 0), x: 160, y: yAbaixo(s) };
        avisoLivre.add(a.slide);
      }
      s.blocos.push(nb); mexidos.add(s.id);
      continue;
    }
    const alvo = s.blocos[a.b];
    if (!alvo) { avisos.push(`Bloco ${a.b + 1} do slide ${a.slide} não encontrado; um acréscimo foi ignorado.`); continue; }
    if (a.alvo === "texto" && alvo.tipo === "texto") s.blocos[a.b] = { ...alvo, texto: alvo.texto.trim() ? alvo.texto.replace(/\s+$/, "") + "\n" + a.texto : a.texto };
    else if (a.alvo === "lista" && alvo.tipo === "lista") s.blocos[a.b] = { ...alvo, itens: [...alvo.itens, ...a.itens] };
    else if (a.alvo === "metricas" && alvo.tipo === "metricas") s.blocos[a.b] = { ...alvo, itens: [...alvo.itens, ...a.itens] };
    else if (a.alvo === "tabela" && alvo.tipo === "tabela") {
      const novas = a.linhas.map((l) => celulas(l, alvo.colunas.length));
      const linhas = alvo.linhas.slice();
      if (alvo.destacarUltima && linhas.length > 0) { linhas.splice(linhas.length - 1, 0, ...novas); avisoTotal.add(a.slide); }
      else linhas.push(...novas);
      s.blocos[a.b] = { ...alvo, linhas };
    } else { avisos.push(`O bloco ${a.b + 1} do slide ${a.slide} mudou de tipo; um acréscimo foi ignorado.`); continue; }
    mexidos.add(s.id);
  }
  for (const n of avisoTotal) avisos.push(`A tabela do slide ${n} tem linha de total: as linhas novas entraram acima dela, mas o total NÃO foi recalculado. Atualize-o.`);
  for (const n of avisoLivre) avisos.push(`O slide ${n} tem posicionamento livre: o bloco novo entrou na parte de baixo; arraste se precisar.`);

  // slides novos: entram depois do slide indicado (posição original), na ordem em que a IA os listou
  const novos = new Map<number, Slide[]>();
  const tema = (copia.find((s) => s.tema)?.tema);
  for (const a of acrescimos) {
    if (a.tipo !== "novo_slide") continue;
    const vizinho = copia[Math.max(0, a.depoisDoSlide - 1)];
    const s: Slide = {
      id: novoId(), layout: a.layout, titulo: a.titulo, subtitulo: a.subtitulo, blocos: a.layout === "conteudo" ? a.blocos.map(blocoReal) : [],
      ...((vizinho?.tema || tema) ? { tema: (vizinho?.tema || tema) as "moderno" } : {}),
    };
    novos.set(a.depoisDoSlide, [...(novos.get(a.depoisDoSlide) || []), s]);
    mexidos.add(s.id);
  }
  const final: Slide[] = [...(novos.get(0) || [])];
  copia.forEach((s, i) => { final.push(s); final.push(...(novos.get(i + 1) || [])); });
  const primeiro = Math.max(0, final.findIndex((s) => mexidos.has(s.id)));
  return { slides: final, avisos, primeiro, mexidos: mexidos.size };
}
