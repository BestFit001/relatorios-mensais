// Mapa GCA e Mapa Best: leem da conta do Tiny (GCA ou Best Fit, campo "conta" do pedido), pela API v3, os produtos cadastrados e guardam no Supabase (gca_* ou best_*).
// A conexão (OAuth) fica em lib/tinyV3.ts: tokens criptografados, renovados sozinhos; nada de token passa por aqui nem volta para a tela.
// A v3 não tem rota de anúncios, então os canais de cada produto não vêm daqui (a tela mostra "não informado").
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { acessoTotal } from "../../../lib/perfis";
import { linhaDoProdutoV3 } from "../../../lib/tinyGca";
import { decidirRemocao } from "../../../lib/tinyExcluidos";
import { notasSalvas, refletirNotasNosFaturados, sincronizarPaginaNotas } from "../../../lib/tinyGcaNotas";
import { CONTAS, contaDe, mesAtual, mesValido, type ContaTiny } from "../../../lib/contasTiny";
import { linhasDaNota, notaEDevolucao } from "../../../lib/tinyEntradas";
import { atualizarEstoques } from "../../../lib/tinyGcaEstoque";
import { notasDoPedido } from "../../../lib/tinyNotasDoPedido";
import { camposValidos, contextoDoProduto, lerFicha, pedidoFicha } from "../../../lib/fichaTecnica";
import { gerarTexto, provedoresConfigurados, resumirFalhas } from "../../../lib/iaProvedores";
import { MOTIVO_SEM_CHAVE } from "../../../lib/adaptarModelo";
import { chamarV3, configurado, lerConexao, repositorioDa, temChaveDeServico } from "../../../lib/tinyV3";
import { emailDaSessao } from "../../../lib/authServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
const json = (corpo: any, status = 200) => NextResponse.json(corpo, { status });
const POR_PAGINA = 100;
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Caminhos dos campos de um objeto (até 2 níveis; listas pelo 1º elemento). Só nomes, nunca valores. */
function caminhos(o: any, prefixo = "", nivel = 0): string[] {
  if (!o || typeof o !== "object") return [];
  const alvo = Array.isArray(o) ? o[0] : o;
  if (!alvo || typeof alvo !== "object") return [];
  return Object.entries(alvo).flatMap(([k, v]) => {
    const c = prefixo + k + (Array.isArray(v) ? "[]" : "");
    return nivel < 1 && v && typeof v === "object" ? [c, ...caminhos(v, c + ".", nivel + 1)] : [c];
  });
}

async function podeVer(email: any, conta: ContaTiny, tambem?: string): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const { data } = await supabase.from("usuarios_permissoes").select("email,perfil,paginas_permitidas").ilike("email", e).limit(1);
  const u = (data as any[])?.[0];
  if (!u) return false;
  return acessoTotal(u.perfil) || (Array.isArray(u.paginas_permitidas) && (u.paginas_permitidas.includes(CONTAS[conta].rota) || (!!tambem && u.paginas_permitidas.includes(tambem))));
}

export async function POST(req: Request) {
  let c: any; try { c = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  const conta = contaDe(c?.conta); const info = CONTAS[conta]; const repo = repositorioDa(conta);
  const acao = String(c?.acao || "");
  // a ficha técnica (IA) fica em Correção de anúncios: quem tem essa página também usa as ações dela, sem precisar do mapa
  const daFicha = ["status", "produto_detalhe", "ficha_ia"].includes(acao) ? "/correcao-anuncios" : acao === "sincronizar_notas" ? "/upload" : acao === "notas_dos_pedidos" ? "/checagem-cancelados" : undefined;
  if (!(await podeVer(emailDaSessao(req), conta, daFicha))) return json({ erro: `Você não tem acesso ao ${info.titulo}.` }, 403);

  try {
    if (acao === "status") {
      const base = { configurado: configurado(conta), servico: temChaveDeServico() };
      if (!base.configurado || !base.servico) return json({ ...base, conectado: false });
      const d = await lerConexao(repo);
      return json({ ...base, conectado: !!d, conta: d?.conta ?? null, renovacaoAte: d?.renovacaoExp ?? null });
    }

    if (acao === "listar") {
      const situacao = String(c?.situacao || "A"); const offset = Math.max(0, Number(c?.offset) || 0);
      if (!["A", "I"].includes(situacao)) return json({ erro: "Situação inválida." }, 400);
      const servidorEm = new Date().toISOString();   // relógio do servidor: tudo regravado depois disso é "visto nesta leitura"
      const r = await chamarV3("/produtos", { situacao, limit: POR_PAGINA, offset }, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Conectar à ${info.nome}” para renovar.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a listagem (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
      const linhas = itens.map(linhaDoProdutoV3).filter(Boolean) as any[];
      if (linhas.length) {
        const { error } = await supabase.from(info.tabelas.produtos).upsert(linhas, { onConflict: "id" });
        if (error) return json({ erro: "Não consegui gravar os produtos: " + error.message }, 500);
      }
      const total = Number(r.json?.paginacao?.total) || 0;
      return json({ situacao, offset, servidorEm, lidos: linhas.length, comGtin: linhas.filter((l) => l.gtin).length, total, proximo: itens.length === POR_PAGINA && offset + itens.length < total ? offset + itens.length : null });
    }

    // Fim de uma leitura completa: tira do app os produtos que o Tiny não devolveu mais (excluídos lá). Ver lib/tinyExcluidos.ts.
    if (acao === "remover_excluidos") {
      const inicio = String(c?.inicio || "");
      if (!/^\d{4}-\d{2}-\d{2}T/.test(inicio) || isNaN(new Date(inicio).getTime())) return json({ erro: "Início da leitura inválido." }, 400);
      const tabela = info.tabelas.produtos;
      const [tot, obs] = await Promise.all([
        supabase.from(tabela).select("id", { count: "exact", head: true }),
        supabase.from(tabela).select("id", { count: "exact", head: true }).or(`atualizado_em.is.null,atualizado_em.lt.${inicio}`),
      ]);
      if (tot.error || obs.error) return json({ erro: "Não consegui conferir o cadastro: " + (tot.error || obs.error)!.message }, 500);
      const d = decidirRemocao({ lidos: Number(c?.lidos) || 0, esperado: Number(c?.esperado) || 0, existentes: tot.count || 0, obsoletos: obs.count || 0, confirmado: c?.confirmar === true });
      if (d.acao === "pular") return json({ removidos: 0, pulou: d.motivo });
      if (d.acao === "nada") return json({ removidos: 0 });
      if (d.acao === "confirmar") return json({ removidos: 0, precisaConfirmar: true, obsoletos: d.obsoletos, existentes: d.existentes });
      const del = await supabase.from(tabela).delete({ count: "exact" }).or(`atualizado_em.is.null,atualizado_em.lt.${inicio}`);
      if (del.error) return json({ erro: "Não consegui remover os excluídos: " + del.error.message }, 500);
      return json({ removidos: del.count ?? d.obsoletos });
    }

    // Sonda só de leitura: testa se alguma rota da v3 (documentada ou não) devolve os anúncios. Devolve apenas status e NOMES de campos, nunca dados.
    if (acao === "sondar") {
      const { data: um } = await supabase.from(info.tabelas.produtos).select("id").eq("situacao", "A").eq("tipo_variacao", "N").limit(1);
      const id = (um as any[])?.[0]?.id || (await supabase.from(info.tabelas.produtos).select("id").limit(1)).data?.[0]?.id;
      const rotas = ["/anuncios", "/anuncios-produtos", "/produtos/anuncios", "/mapeamentos", "/integracoes", "/ecommerces", "/canais-venda", "/marketplaces", "/lojas-virtuais",
        ...(id ? [`/produtos/${id}`, `/produtos/${id}/anuncios`, `/produtos/${id}/mapeamentos`, `/produtos/${id}/canais`] : [])];
      const resultados: any[] = [];
      for (const caminho of rotas) {
        const r = await chamarV3(caminho, caminho.split("/").length === 2 ? { limit: 1 } : {}, repo);
        if (!r.ok && (r.motivo === "nao_conectado" || r.motivo === "venceu")) return json({ erro: `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`, reconectar: true }, 401);
        if (r.ok) {
          const j = r.json; const alvo = Array.isArray(j?.itens) ? j.itens[0] : j;
          resultados.push({ caminho, status: 200, campos: alvo && typeof alvo === "object" ? Object.keys(alvo).slice(0, 40) : [], itens: Array.isArray(j?.itens) ? (j?.paginacao?.total ?? j.itens.length) : null });
        } else resultados.push({ caminho, status: r.status ?? 0, motivo: r.motivo, mensagem: r.mensagem?.slice(0, 120) });
        await new Promise((ok) => setTimeout(ok, 400));
      }
      return json({ resultados });
    }

    // Editar > ficha técnica: lê do Tiny o texto do produto (título, descrição, marca…) que a IA vai usar. Só leitura.
    if (acao === "produto_detalhe") {
      const id = String(c?.id || "");
      if (!/^\d{1,15}$/.test(id)) return json({ erro: "Produto inválido." }, 400);
      const r = await chamarV3(`/produtos/${id}`, {}, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a leitura do produto (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      return json({ titulo: String(r.json?.descricao || ""), contexto: contextoDoProduto(r.json) });
    }

    // Editar > Preencher com IA: extrai da descrição os valores dos campos da ficha; o que não achar volta vazio.
    if (acao === "ficha_ia") {
      const contexto = String(c?.contexto || "").slice(0, 12000); const campos = camposValidos(c?.campos);
      if (contexto.length < 20) return json({ erro: "O produto não tem descrição para a IA ler." }, 400);
      if (!campos.length) return json({ erro: "Nenhum campo na ficha." }, 400);
      const provedores = provedoresConfigurados();
      if (!provedores.length) return json({ erro: MOTIVO_SEM_CHAVE }, 503);
      const res = await gerarTexto(provedores, pedidoFicha(contexto, campos), { json: true, maxTokens: 1500, prazoFinal: Date.now() + 50_000, aceitar: (t) => lerFicha(t, campos) !== null });
      const ficha = res.texto ? lerFicha(res.texto, campos) : null;
      if (!ficha) return json({ erro: "A IA não respondeu: " + (resumirFalhas(res.falhas) || "sem detalhe") + ". Preencha à mão." }, 502);
      return json({ campos: ficha, preenchidos: Object.keys(ficha).length });
    }

    // Estoque: lê o saldo dos produtos ainda não lidos nesta rodada ("antesDe" é devolvido na 1ª chamada e reenviado nas seguintes).
    if (acao === "estoque") {
      const antesDe = /^\d{4}-\d{2}-\d{2}T/.test(String(c?.antesDe || "")) ? String(c.antesDe) : undefined;
      const r = await atualizarEstoques(35000, antesDe, conta);
      if (r.ok) return json(r);
      if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60, feitos: r.feitos });
      if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
      if (r.motivo === "sem_acesso") return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Se você não mudou as permissões do aplicativo no Tiny, a conexão é que precisa ser refeita: clique em “Reconectar”. Se mudou, confira a permissão de Leitura em Estoque.` }, 403);
      return json({ erro: `Não consegui ler o estoque (${r.motivo}): ${r.mensagem || "sem detalhe"}` }, 422);
    }

    // Notas já guardadas no app, de um mês (por padrão o atual) e a lista de meses que têm notas.
    if (acao === "notas_salvas") {
      const hoje = mesAtual();
      const [ano, mes] = mesValido(c?.ano, c?.mes) ? [Number(c.ano), Number(c.mes)] : [hoje.ano, hoje.mes];
      return json(await notasSalvas(conta, ano, mes));
    }

    // "Atualizar agora": lê uma página das notas de UM mês (o atual, se não vier outro; nunca um mês futuro) no Tiny e grava. Na última página, as notas viram faturados.
    if (acao === "sincronizar_notas") {
      const offset = Math.max(0, Number(c?.offset) || 0);
      const hoje = mesAtual();
      const pedido = mesValido(c?.ano, c?.mes) ? { ano: Number(c.ano), mes: Number(c.mes) } : hoje;
      if (pedido.ano * 12 + pedido.mes > hoje.ano * 12 + hoje.mes) return json({ erro: "Esse mês ainda não começou." }, 422);
      const r = await sincronizarPaginaNotas(offset, conta, pedido);
      if (r.ok) {
        // última página lida: as notas passam a valer como faturados dos pedidos da conta (planilha de NF-e só como contingência)
        if (r.proximo === null) { try { return json({ ...r, faturados: await refletirNotasNosFaturados(conta) }); } catch (e: any) { return json({ ...r, faturadosErro: String(e?.message || e) }); } }
        return json(r);
      }
      if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
      if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
      if (r.motivo === "sem_acesso") return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Se você não mudou as permissões do aplicativo no Tiny, a conexão é que precisa ser refeita: clique em “Reconectar”. Se mudou, confira a permissão de Leitura em Notas Fiscais.` }, 403);
      return json({ erro: `Não consegui atualizar as notas (${r.motivo}): ${r.mensagem || "sem detalhe"}` }, 422);
    }

    // Checagem de Cancelados > NF-e em cancelados: as notas (situação, número, itens) de alguns pedidos pelo número do pedido do canal. Só leitura: nada é gravado.
    // Para no limite de tempo e devolve em `pendentes` os pedidos que ficaram para a próxima chamada.
    if (acao === "notas_dos_pedidos") {
      const lista = (Array.isArray(c?.pedidos) ? c.pedidos : []).map((x: any) => String(x ?? "").trim()).filter((x: string) => x && x.length <= 60).slice(0, 10);
      if (!lista.length) return json({ erro: "Nenhum pedido informado." }, 400);
      const inicio = Date.now();
      const resultados: Record<string, any> = {};
      for (let i = 0; i < lista.length; i++) {
        if (i > 0 && Date.now() - inicio > 42000) break;          // o resto vai na próxima chamada
        const r = await notasDoPedido(lista[i], repo);
        if (r.ok) { resultados[lista[i]] = { notas: r.notas }; await pausa(250); continue; }
        if (r.motivo === "limite") return json({ resultados, pendentes: lista.filter((x: string) => !(x in resultados)), limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Abra o ${info.titulo} e clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 422);
        if (r.motivo === "sem_acesso") return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Abra o ${info.titulo} e clique em “Reconectar”.`, reconectar: true }, 422);
        resultados[lista[i]] = { erro: String(r.mensagem || "o Tiny não respondeu").slice(0, 200) };      // falha só deste pedido: os outros seguem
      }
      return json({ resultados, pendentes: lista.filter((x: string) => !(x in resultados)) });
    }

    // Notas e pedidos (diagnóstico): só leitura. Devolve status, NOMES de campos e a contagem de situações das notas; nenhum dado de cliente ou valor.
    if (acao === "sondar_notas") {
      const out: any = { passos: [] as any[] };
      const passo = async (rotulo: string, caminho: string, consulta: Record<string, string | number> = {}) => {
        const r = await chamarV3(caminho, consulta, repo);
        if (!r.ok && (r.motivo === "nao_conectado" || r.motivo === "venceu")) throw Object.assign(new Error(`A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`), { reconectar: true });
        await pausa(500);
        out.passos.push(r.ok ? { rotulo, caminho, status: 200 } : { rotulo, caminho, status: r.status ?? 0, motivo: r.motivo, mensagem: r.mensagem });
        return r;
      };
      const lista = await passo("Lista de notas", "/notas", { limit: 100 });
      let idNota: any = null;
      if (lista.ok) {
        const itens: any[] = Array.isArray(lista.json?.itens) ? lista.json.itens : [];
        out.passos[out.passos.length - 1].total = lista.json?.paginacao?.total ?? itens.length;
        out.passos[out.passos.length - 1].campos = caminhos(itens[0]);
        const sit: Record<string, number> = {};
        itens.forEach((n) => { const k = String(n?.situacao ?? n?.situacaoDescricao ?? "?"); sit[k] = (sit[k] || 0) + 1; });
        out.situacoesNotas = sit; idNota = itens[0]?.id;
      }
      if (idNota) { const d = await passo("Uma nota (detalhe)", `/notas/${idNota}`); if (d.ok) out.passos[out.passos.length - 1].campos = caminhos(d.json); }
      const ped = await passo("Lista de pedidos", "/pedidos", { limit: 1 });
      let idPedido: any = null;
      if (ped.ok) { const it = ped.json?.itens?.[0]; out.passos[out.passos.length - 1].campos = caminhos(it); idPedido = it?.id; }
      if (idPedido) { const d = await passo("Um pedido (detalhe)", `/pedidos/${idPedido}`); if (d.ok) out.passos[out.passos.length - 1].campos = caminhos(d.json); }
      const camposDe = (rot: string) => (out.passos.find((p: any) => p.rotulo === rot)?.campos || []) as string[];
      out.ligacao = {
        notaParaPedido: [...camposDe("Lista de notas"), ...camposDe("Uma nota (detalhe)")].filter((c) => /pedido|ecommerce|venda|origem/i.test(c)),
        pedidoParaNota: [...camposDe("Lista de pedidos"), ...camposDe("Um pedido (detalhe)")].filter((c) => /nota/i.test(c)),
      };
      return json(out);
    }
    // Consulta por SKU: uma página de notas (tipo E ou S), da mais nova para a mais antiga, com os itens que vierem na lista. Só leitura.
    // Nas notas de SAÍDA o nome do cliente nunca sai daqui (só canal e número do pedido interessam à consulta).
    if (acao === "notas_pagina") {
      const tipo = c?.tipo === "S" ? "S" : "E";
      const offset = Math.max(0, Number(c?.offset) || 0); const limite = Math.min(100, Math.max(10, Number(c?.limite) || 100));
      const r = await chamarV3("/notas", { tipo, limit: limite, offset, orderBy: "desc" }, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
        if (r.motivo === "sem_acesso") return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Confira a permissão de Leitura em Notas Fiscais no aplicativo do Tiny.` }, 403);
        return json({ erro: `O Tiny recusou a lista de notas (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
      const notas = itens.map((n) => ({
        id: String(n?.id ?? ""), numero: String(n?.numero ?? ""), serie: String(n?.serie ?? ""), situacao: n?.situacao ?? null, dataEmissao: String(n?.dataEmissao ?? "").slice(0, 10),
        devolucao: notaEDevolucao({ ...n, tipo }), canal: String(n?.ecommerce?.canalVenda || n?.ecommerce?.nome || ""), temItens: Array.isArray(n?.itens) && n.itens.length > 0,
        linhas: linhasDaNota(n).map((l) => (tipo === "S" ? { ...l, fornecedor: "" } : l)),
      })).filter((n) => n.id);
      const total = Number(r.json?.paginacao?.total) || 0;
      return json({ tipo, offset, notas, total, campos: caminhos(itens[0]), proximo: itens.length === limite && offset + itens.length < total ? offset + itens.length : null });
    }

    // Consulta por SKU: o EAN guardado no Tiny para um produto (quando o cadastro do app ainda não tem).
    if (acao === "produto_gtin") {
      const id = String(c?.id || "");
      if (!/^\d{1,15}$/.test(id)) return json({ erro: "Produto inválido." }, 400);
      const r = await chamarV3(`/produtos/${id}`, {}, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a leitura do produto (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      return json({ gtin: String(r.json?.gtin ?? "").replace(/\D/g, "") });
    }

    // Histórico de entrada (teste): uma página de notas de ENTRADA (tipo E), da mais nova para a mais antiga, com os itens que vieram na lista.
    // A tela chama página por página e lê o detalhe das notas que vierem sem itens; só leitura, nada é gravado.
    if (acao === "entradas_pagina") {
      const offset = Math.max(0, Number(c?.offset) || 0); const limite = 20;
      const r = await chamarV3("/notas", { tipo: "E", limit: limite, offset, orderBy: "desc" }, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: r.motivo === "venceu" ? `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.` : `O app ainda não está conectado à ${info.nome}.`, reconectar: true }, 401);
        if (r.motivo === "sem_acesso") return json({ erro: `${r.mensagem || "O Tiny recusou o acesso."} Confira a permissão de Leitura em Notas Fiscais no aplicativo do Tiny.` }, 403);
        return json({ erro: `O Tiny recusou a lista de notas de entrada (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
      const notas = itens.map((n) => ({ id: String(n?.id ?? ""), numero: String(n?.numero ?? ""), situacao: n?.situacao ?? null, devolucao: notaEDevolucao({ ...n, tipo: "E" }), temItens: Array.isArray(n?.itens) && n.itens.length > 0, linhas: linhasDaNota(n) })).filter((n) => n.id);
      const total = Number(r.json?.paginacao?.total) || 0;
      return json({ offset, notas, total, campos: caminhos(itens[0]), proximo: itens.length === limite && offset + itens.length < total ? offset + itens.length : null });
    }

    // Histórico de entrada (teste): lê UM item de uma nota (é aqui que vem o EAN/GTIN do item).
    if (acao === "entrada_item") {
      const nota = String(c?.nota || ""), item = String(c?.item || "");
      if (!/^\d{1,15}$/.test(nota) || !/^\d{1,15}$/.test(item)) return json({ erro: "Item inválido." }, 400);
      const r = await chamarV3(`/notas/${nota}/itens/${item}`, {}, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a leitura do item (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      return json({ gtin: String(r.json?.gtin ?? "").replace(/\D/g, ""), gtinEmbalagem: String(r.json?.gtinEmbalagem ?? "").replace(/\D/g, ""), campos: caminhos(r.json) });
    }

    // Histórico de entrada (teste): acha no Tiny o produto de um EAN que o cadastro guardado no app ainda não tem.
    // Pede GET /produtos?gtin=...; como não dá para ter certeza de que o filtro foi aplicado, cada candidato é aberto e só vale se o GTIN dele for IGUAL ao pedido.
    if (acao === "produto_por_ean") {
      const ean = String(c?.ean || "").replace(/\D/g, "");
      if (ean.length < 8 || ean.length > 14) return json({ erro: "EAN inválido." }, 400);
      const r = await chamarV3("/produtos", { gtin: ean, limit: 5 }, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a busca por EAN (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const itens: any[] = Array.isArray(r.json?.itens) ? r.json.itens : [];
      const total = Number(r.json?.paginacao?.total) || itens.length;
      if (total > 5) return json({ ignorado: true, produtos: [] });   // o Tiny ignorou o filtro e devolveu o catálogo
      const norm = (v: any) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
      const achados: { id: string; sku: string; nome: string }[] = [];
      for (const it of itens.slice(0, 3)) {
        if (norm(it?.gtin) === norm(ean) && norm(ean)) { achados.push({ id: String(it.id), sku: String(it.sku ?? ""), nome: String(it.descricao ?? "") }); continue; }
        await pausa(2100);
        const d = await chamarV3(`/produtos/${it?.id}`, {}, repo);
        if (d.ok && norm(d.json?.gtin) === norm(ean) && norm(ean)) achados.push({ id: String(d.json?.id ?? it.id), sku: String(d.json?.sku ?? it.sku ?? ""), nome: String(d.json?.descricao ?? it.descricao ?? "") });
      }
      return json({ ignorado: false, produtos: achados });
    }

    // Histórico de entrada (teste): lê UMA nota pelo detalhe (itens, data de inclusão, emitente).
    if (acao === "entrada_detalhe") {
      const id = String(c?.id || "");
      if (!/^\d{1,15}$/.test(id)) return json({ erro: "Nota inválida." }, 400);
      const r = await chamarV3(`/notas/${id}`, {}, repo);
      if (!r.ok) {
        if (r.motivo === "limite") return json({ limite: true, esperarS: r.esperarS ?? 60 });
        if (r.motivo === "nao_conectado" || r.motivo === "venceu") return json({ erro: `A conexão com a ${info.nome} venceu. Clique em “Reconectar”.`, reconectar: true }, 401);
        return json({ erro: `O Tiny recusou a leitura da nota (${r.status ?? "?"}): ${r.mensagem || "sem detalhe"}` }, 422);
      }
      const saida = String(r.json?.tipo ?? "") === "S";
      return json({ id, tipo: String(r.json?.tipo ?? ""), devolucao: notaEDevolucao(r.json), canal: String(r.json?.ecommerce?.canalVenda || r.json?.ecommerce?.nome || ""), linhas: linhasDaNota(r.json).map((l) => (saida ? { ...l, fornecedor: "" } : l)), campos: caminhos(r.json) });
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e: any) {
    if (e?.reconectar) return json({ erro: String(e.message), reconectar: true }, 401);
    return json({ erro: String(e?.message || e).slice(0, 300) }, 502);
  }
}
