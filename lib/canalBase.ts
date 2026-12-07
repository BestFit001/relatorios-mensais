// Associação de canais pelo NOME: "TikTok GCA" usa as regras do "TikTok" (e do "TikTok Shop" na tarifação), "Shopee GCA" as da "Shopee", e
// assim para qualquer canal novo (uma segunda conta Shopee, Shein GCA...). A conta nova só precisa começar com o nome do canal.
// Regra de ouro: o que o canal tem de PRÓPRIO sempre vale; só o que faltar vem do canal-base.

const SEM_ACENTO = (s: any) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// palavras que não identificam o canal: "TikTok Shop" = "TikTok", "TikTok GCA" = "TikTok"
const IGNORADAS = new Set(["shop", "store", "loja", "oficial", "gca"]);

/** Nome inteiro, só para comparar igualdade ("tiktok shop"). */
export const nomeNormalizado = (nome: any): string => SEM_ACENTO(nome).replace(/[^a-z0-9]+/g, " ").trim();

/** Chave do canal sem as palavras que não o identificam: "TikTok GCA" → "tiktok", "Mercado Livre 1" → "mercado livre 1". */
export function chaveDoCanal(nome: any): string {
  let palavras = nomeNormalizado(nome).split(" ").filter(Boolean);
  if (palavras.includes("magazine")) palavras = ["magalu"];   // Magazine Luiza = Magalu
  return palavras.filter((p) => !IGNORADAS.has(p)).join(" ");
}

/** Canal da conta GCA: o nome traz "GCA" ("TikTok GCA"). */
export const ehContaGca = (nome: any): boolean => nomeNormalizado(nome).split(" ").includes("gca");

const prefixoDePalavras = (curta: string, longa: string) => curta === longa || longa.startsWith(curta + " ");

/** Mesma família: as chaves são iguais ou uma começa com a outra ("tiktok" e "tiktok", "mercado livre" e "mercado livre 1"). */
export function mesmaFamiliaDeCanal(a: any, b: any): boolean {
  const ka = chaveDoCanal(a), kb = chaveDoCanal(b);
  if (!ka || !kb) return false;
  return prefixoDePalavras(ka, kb) || prefixoDePalavras(kb, ka);
}

/**
 * Acha o canal-base de um canal entre os nomes existentes (ou null se ele já é um canal-base).
 *  - Canal da GCA: o canal de mesmo nome sem "GCA" (TikTok GCA → TikTok). Em "Mercado Livre GCA", o primeiro Mercado Livre da lista.
 *  - Outro canal: o canal cujo nome é o início do dele (Shopee 2 → Shopee).
 */
export function canalBaseDe(canal: any, existentes: any[]): string | null {
  const meu = chaveDoCanal(canal);
  if (!meu) return null;
  const outros = (existentes || []).map((x) => String(x ?? "")).filter((x) => x && nomeNormalizado(x) !== nomeNormalizado(canal) && !ehContaGca(x));
  if (ehContaGca(canal)) {
    return outros.find((x) => chaveDoCanal(x) === meu)
      || outros.find((x) => mesmaFamiliaDeCanal(x, canal))
      || null;
  }
  const candidatos = outros.filter((x) => { const k = chaveDoCanal(x); return k !== meu && prefixoDePalavras(k, meu); });
  candidatos.sort((a, b) => chaveDoCanal(b).length - chaveDoCanal(a).length);   // o início mais comprido é o mais específico
  return candidatos[0] ?? null;
}

// ───────── regras de tarifação (config_regras_tarifacao: comissão, tarifa fixa e frete por faixa) ─────────
export interface RegraComCanal { canal?: string | null; [k: string]: any }

/**
 * Regras de tarifação que valem para o canal:
 *  1) as do próprio nome (se o canal tiver regras próprias, só elas valem);
 *  2) senão, as de um canal da mesma família (TikTok GCA → "TikTok Shop");
 *  3) senão, o casamento tolerante antigo (um nome contido no outro).
 */
export function regrasTarifacaoDoCanal<T extends RegraComCanal>(regras: T[], canal: any): T[] {
  const lista = regras || [];
  const nome = nomeNormalizado(canal);
  if (!nome) return [];
  const proprias = lista.filter((r) => nomeNormalizado(r.canal) === nome);
  if (proprias.length > 0) return proprias;
  const daFamilia = lista.filter((r) => mesmaFamiliaDeCanal(r.canal, canal));
  if (daFamilia.length > 0) return daFamilia;
  return lista.filter((r) => {
    const rc = nomeNormalizado(r.canal);
    if (!rc) return false;
    return rc.includes(nome) || nome.includes(rc);
  });
}

// ───────── configuração do canal (config_regras_canais: fórmula do repasse e colunas da planilha de vendas) ─────────
const CAMPOS_HERDADOS = ["formula_excel", "col_id_pedido", "col_sku", "col_estado", "col_pdv", "col_quantidade", "col_repasse", "col_cupom", "coluna_sku"] as const;
const vazio = (v: any) => v === null || v === undefined || String(v).trim() === "";

/**
 * Devolve as linhas de config_regras_canais com os campos de cálculo que estiverem em branco preenchidos pelos do canal-base.
 * Só completa (o que o canal tem de próprio é mantido); visibilidade (ads/dashboard), logo e responsável não são herdados.
 */
export function herdarConfigDosCanais<T extends { canal?: string | null }>(linhas: T[] | null | undefined): T[] {
  const lista = (linhas || []) as T[];
  const nomes = lista.map((l) => String(l.canal ?? ""));
  return lista.map((linha) => {
    const baseNome = canalBaseDe(linha.canal, nomes);
    if (!baseNome) return linha;
    const base = lista.find((l) => nomeNormalizado(l.canal) === nomeNormalizado(baseNome));
    if (!base) return linha;
    let copia: any = null;
    for (const campo of CAMPOS_HERDADOS) {
      if (campo in (base as any) && vazio((linha as any)[campo]) && !vazio((base as any)[campo])) {
        copia = copia || { ...(linha as any) };
        copia[campo] = (base as any)[campo];
      }
    }
    return (copia || linha) as T;
  });
}

// ───────── listas de canais ─────────
/**
 * Canais que a Calculadora soma à lista fixa dela. Canal com o mesmo nome-base (TikTok GCA, Shopee 2...) NÃO entra: usa o canal padrão
 * (TikTok Shop, Shopee), porque as regras são as mesmas. A exceção são as contas do Mercado Livre, cujo frete e comissão são próprios:
 * as que não estão na lista fixa (Mercado Livre GCA) entram como Clássico e Premium.
 */
export function canaisDerivadosParaCalculadora(nomesCadastrados: any[]): string[] {
  const saida: string[] = [];
  for (const bruto of nomesCadastrados || []) {
    const nome = String(bruto ?? "").trim();
    if (!nome || !chaveDoCanal(nome).startsWith("mercado livre")) continue;
    if (/^mercado livre [12]$/i.test(nome.replace(/\s+/g, " "))) continue;   // 1 e 2 já estão na lista fixa
    saida.push(`${nome} Clássico`, `${nome} Premium`);
  }
  return saida;
}
