"use client";
// A "lousa" do Quadro: tela clara no padrão de apresentação da Best Fit (fundo branco, logo, títulos em maiúsculas, vermelho como destaque).
// Três colunas de recados (estoque acabando, parado, vendendo mais que o normal) e, embaixo, a lista de todos os produtos. Todas as listas têm paginação.
import React, { useEffect, useMemo, useState } from "react";
import Paginacao from "../../components/Paginacao";
import { usePaginacao } from "../../components/usePaginacao";
import { OPCOES_PAGINA, paginar } from "../../../lib/cadastroCanais";
import { ROTULO_ALERTA, type AlertaQuadro, type ItemQuadro, type Quadro } from "../../../lib/quadro";

export const COR = { tinta: "#0b0b0b", vermelho: "#e60000", cartao: "#f3f3f0", linha: "#e2e2dd", mudo: "#76766f", pos: "#0e8a4b", neg: "#d12b2b", ambar: "#b45309" } as const;
const FONTE = "Poppins, 'Segoe UI', Roboto, Arial, sans-serif";
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const dec = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const quandoTexto = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "—");

const COLUNAS: { alerta: AlertaQuadro[]; titulo: string; dica: string; cor: string; vazio: string; id: string }[] = [
  { id: "acabando", alerta: ["zerado", "acabando"], titulo: "Vendendo e estoque acabando", dica: "Saem todo dia e o estoque não aguenta muito tempo", cor: COR.vermelho, vazio: "Nenhum produto com estoque acabando. 🎉" },
  { id: "parado", alerta: ["parado"], titulo: "Parado, sem render", dica: "Tem estoque e não teve nenhuma saída no período", cor: COR.tinta, vazio: "Nenhum produto parado. 🎉" },
  { id: "em_alta", alerta: ["em_alta"], titulo: "Vendendo mais que o normal", dica: "Última semana acima do ritmo dos dias anteriores", cor: COR.pos, vazio: "Nenhum produto acelerando agora." },
];

/** Barra de profundidade: quantos dias o estoque aguenta no ritmo atual (cheia = 60 dias ou mais). */
function Profundidade({ item, limite }: { item: ItemQuadro; limite: number }) {
  const d = item.coberturaDias;
  const pct = d === null ? (item.estoque > 0 ? 100 : 0) : Math.min(100, (d / 60) * 100);
  const cor = item.estoque <= 0 ? COR.neg : d === null ? COR.mudo : d <= limite ? COR.neg : d <= 30 ? COR.ambar : COR.pos;
  return (
    <div title={d === null ? "Sem venda recente: não dá para projetar" : `Estoque para ${dec(d)} dias no ritmo atual`}>
      <div style={{ height: 6, borderRadius: 3, background: COR.linha, overflow: "hidden" }}><div style={{ width: `${pct}%`, height: "100%", background: cor }} /></div>
    </div>
  );
}

function Recado({ item, limite, cor }: { item: ItemQuadro; limite: number; cor: string }) {
  const zerado = item.alertas.includes("zerado");
  return (
    <div data-quadro-recado data-sku={item.sku} style={{ background: COR.cartao, border: `1px solid ${COR.linha}`, borderLeft: `4px solid ${cor}`, borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: COR.tinta, lineHeight: 1.25 }}>{item.produto}</div>
      <div style={{ fontSize: 10.5, color: COR.mudo, marginTop: 2 }}>{item.sku.toUpperCase()} · {item.marca}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 8 }}>
        <Num rotulo="Estoque" valor={num(item.estoque)} forte={zerado ? COR.neg : undefined} />
        <Num rotulo="Saídas 30 dias" valor={num(item.saidas30)} />
        <Num rotulo="GMV 30 dias" valor={brl(item.gmv30)} />
      </div>
      <div style={{ marginTop: 8 }}><Profundidade item={item} limite={limite} /></div>
      <div style={{ fontSize: 10.5, color: COR.mudo, marginTop: 4 }}>
        {zerado ? <b style={{ color: COR.neg }}>Zerado, vendendo {dec(item.mediaDia)} por dia</b>
          : item.coberturaDias !== null ? <>Aguenta <b style={{ color: COR.tinta }}>{item.coberturaDias > 365 ? "mais de 1 ano" : `${dec(item.coberturaDias)} dias`}</b>{item.esgotaEm ? <> · acaba por volta de <b style={{ color: COR.tinta }}>{dataCurta(item.esgotaEm)}</b></> : null}</>
          : <>Sem saída recente · {item.saidas90 > 0 ? `${num(item.saidas90)} un. em 90 dias` : "nenhuma venda em 90 dias"}</>}
      </div>
      {item.afiliado && <div style={{ marginTop: 6, fontSize: 10.5, fontWeight: 700, color: COR.pos }} data-quadro-afiliado>Teve venda de afiliados no mês: {num(item.afiliado.unidades)} un. · {brl(item.afiliado.receita)}</div>}
    </div>
  );
}
const Num = ({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: string }) => (
  <div><div style={{ fontSize: 9.5, color: COR.mudo, textTransform: "uppercase", letterSpacing: .4 }}>{rotulo}</div><div style={{ fontSize: 14, fontWeight: 700, color: forte || COR.tinta }}>{valor}</div></div>
);

function ColunaRecados({ def, itens, limite }: { def: (typeof COLUNAS)[number]; itens: ItemQuadro[]; limite: number }) {
  const pag = usePaginacao(`quadro_${def.id}`, 10);
  const p = paginar(itens.length, pag.pagina, pag.tamanho);
  return (
    <section data-quadro-coluna={def.id} style={{ background: "#fff", border: `1px solid ${COR.linha}`, borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <header>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: def.cor }} />
          <h3 style={{ margin: 0, fontSize: 13, fontWeight: 800, textTransform: "uppercase", letterSpacing: .3, color: COR.tinta }}>{def.titulo}</h3>
          <span data-quadro-contagem style={{ marginLeft: "auto", fontSize: 12, fontWeight: 800, color: "#fff", background: def.cor, borderRadius: 10, padding: "1px 9px" }}>{itens.length}</span>
        </div>
        <p style={{ margin: "3px 0 0", fontSize: 10.5, color: COR.mudo }}>{def.dica}</p>
      </header>
      {itens.length === 0 ? <p style={{ fontSize: 12, color: COR.mudo, padding: "18px 4px" }}>{def.vazio}</p> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {itens.slice(p.inicio, p.fim).map((i) => <Recado key={i.sku} item={i} limite={limite} cor={def.cor} />)}
        </div>
      )}
      <div className="quadro-paginacao-clara"><Paginacao total={itens.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="produtos" /></div>
    </section>
  );
}

type Ordem = "gmv30" | "estoque" | "saidas30" | "cobertura";
export default function Lousa({ quadro, foco }: { quadro: Quadro; foco?: string | null }) {
  const { resumo, config } = quadro;
  const [busca, setBusca] = useState(""); const [marca, setMarca] = useState(""); const [filtro, setFiltro] = useState<"" | AlertaQuadro | "afiliado" | "sem_alerta">(""); const [ordem, setOrdem] = useState<Ordem>("gmv30");
  const pagTudo = usePaginacao("quadro_todos", 20);
  const colunas = useMemo(() => COLUNAS.map((c) => {
    const itens = quadro.itens.filter((i) => i.alertas.some((a) => c.alerta.includes(a)));
    itens.sort(c.id === "acabando" ? (a, b) => (a.alertas.includes("zerado") === b.alertas.includes("zerado") ? (a.coberturaDias ?? 1e9) - (b.coberturaDias ?? 1e9) || b.gmv30 - a.gmv30 : a.alertas.includes("zerado") ? -1 : 1)
      : c.id === "parado" ? (a, b) => b.estoque - a.estoque : (a, b) => b.saidas7 - a.saidas7);
    return { def: c, itens };
  }), [quadro]);
  const marcas = useMemo(() => Array.from(new Set(quadro.itens.map((i) => i.marca))).sort((a, b) => a.localeCompare(b, "pt-BR")), [quadro]);
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const l = quadro.itens.filter((i) => (!q || i.produto.toLowerCase().includes(q) || i.sku.includes(q)) && (!marca || i.marca === marca)
      && (!filtro || (filtro === "afiliado" ? !!i.afiliado : filtro === "sem_alerta" ? i.alertas.length === 0 : i.alertas.includes(filtro))));
    const ch = (i: ItemQuadro) => ordem === "gmv30" ? i.gmv30 : ordem === "estoque" ? i.estoque : ordem === "saidas30" ? i.saidas30 : -(i.coberturaDias ?? 1e9);
    return [...l].sort((a, b) => ch(b) - ch(a));
  }, [quadro, busca, marca, filtro, ordem]);
  useEffect(() => { pagTudo.voltarAoInicio(); }, [busca, marca, filtro, ordem]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (foco) setBusca(foco); }, [foco]);
  const p = paginar(lista.length, pagTudo.pagina, pagTudo.tamanho);
  const kpis = [
    { r: "Produtos acompanhados", v: num(resumo.produtos) }, { r: "Unidades em estoque", v: num(resumo.unidadesEmEstoque) },
    { r: "Saídas em 30 dias", v: num(resumo.saidas30) }, { r: "GMV em 30 dias", v: brl(resumo.gmv30) }, { r: "Com venda de afiliados", v: num(resumo.comAfiliado) },
  ];
  const sel: React.CSSProperties = { border: `1px solid ${COR.linha}`, borderRadius: 8, padding: "6px 8px", fontSize: 12, background: "#fff", color: COR.tinta };
  return (
    <div data-quadro-lousa style={{ background: "#fff", color: COR.tinta, fontFamily: FONTE, borderRadius: 18, border: `1px solid ${COR.linha}`, padding: "22px 24px 26px", boxShadow: "0 10px 40px rgba(0,0,0,.25)" }}>
      <style>{`.quadro-paginacao-clara, .quadro-paginacao-clara * { color: ${COR.mudo} !important; } .quadro-paginacao-clara button { background: #fff !important; border-color: ${COR.linha} !important; } .quadro-paginacao-clara select { background: #fff !important; border-color: ${COR.linha} !important; color: ${COR.tinta} !important; } .quadro-paginacao-clara b { color: ${COR.tinta} !important; }`}</style>
      <header style={{ display: "flex", alignItems: "flex-start", gap: 16, borderBottom: `1.5px solid ${COR.linha}`, paddingBottom: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800, textTransform: "uppercase", letterSpacing: .2 }}>Quadro de produtos</h2>
          <p style={{ margin: "4px 0 0", fontSize: 12, color: COR.mudo }}>
            Atualizado em <b style={{ color: COR.tinta }}>{quandoTexto(quadro.geradoEm)}</b> · estoque lido do Tiny em <b style={{ color: COR.tinta }}>{quandoTexto(quadro.estoqueLidoEm)}</b>
            {" "}· acabando = estoque para até {config.diasAcabando} dias · parado = sem saída em {config.diasParado} dias
          </p>
          {!quadro.estoqueRecente && <p data-quadro-aviso-estoque style={{ margin: "6px 0 0", fontSize: 11.5, color: COR.ambar, fontWeight: 600 }}>A última leitura do estoque pela API tem mais de 14 horas: confira o Mapa Best antes de decidir.</p>}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bestfit-logo.png" alt="Best Fit" style={{ height: 38, width: "auto" }} />
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginTop: 16 }}>
        {kpis.map((k) => (
          <div key={k.r} style={{ background: COR.cartao, border: `1px solid ${COR.linha}`, borderRadius: 12, padding: "10px 14px" }}>
            <div style={{ fontSize: 10, color: COR.mudo, textTransform: "uppercase", letterSpacing: .4, fontWeight: 700 }}>{k.r}</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{k.v}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14, marginTop: 16, alignItems: "start" }}>
        {colunas.map((c) => <ColunaRecados key={c.def.id} def={c.def} itens={c.itens} limite={config.diasAcabando} />)}
      </div>

      <section data-quadro-todos style={{ marginTop: 22 }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 800, textTransform: "uppercase" }}>Todos os produtos</h3>
        <p style={{ margin: "0 0 10px", fontSize: 11, color: COR.mudo }}>GMV = faturamento bruto dos pedidos faturados nos canais de e-commerce. Média por dia = metade da média dos últimos 7 dias e metade da dos últimos 30.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <input data-quadro-busca value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto ou SKU…" style={{ ...sel, minWidth: 220 }} />
          <select data-quadro-marca value={marca} onChange={(e) => setMarca(e.target.value)} style={sel}><option value="">Todas as marcas</option>{marcas.map((m) => <option key={m}>{m}</option>)}</select>
          <select data-quadro-filtro value={filtro} onChange={(e) => setFiltro(e.target.value as any)} style={sel}>
            <option value="">Todas as situações</option>
            {(Object.keys(ROTULO_ALERTA) as AlertaQuadro[]).map((a) => <option key={a} value={a}>{ROTULO_ALERTA[a]}</option>)}
            <option value="afiliado">Com venda de afiliados</option><option value="sem_alerta">Sem alerta</option>
          </select>
          <select data-quadro-ordem value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} style={sel}>
            <option value="gmv30">Maior GMV (30 dias)</option><option value="saidas30">Mais saídas (30 dias)</option><option value="estoque">Maior estoque</option><option value="cobertura">Acaba primeiro</option>
          </select>
        </div>
        <div style={{ overflowX: "auto", border: `1px solid ${COR.linha}`, borderRadius: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr style={{ background: COR.tinta, color: "#fff", textAlign: "right" }}>
              {["Produto", "Estoque", "Saídas 7d", "Saídas 30d", "GMV 30d", "Por dia", "Aguenta", "Acaba em", "Afiliados", "Situação"].map((h, k) => <th key={h} style={{ padding: "8px 10px", textAlign: k === 0 || k === 9 ? "left" : "right", fontWeight: 700, whiteSpace: "nowrap" }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {lista.slice(p.inicio, p.fim).map((i, k) => (
                <tr key={i.sku} data-quadro-linha style={{ background: k % 2 ? "#f9f9f6" : "#fff", borderTop: `1px solid ${COR.linha}`, textAlign: "right" }}>
                  <td style={{ padding: "7px 10px", textAlign: "left", maxWidth: 320 }}><div style={{ fontWeight: 700 }}>{i.produto}</div><div style={{ fontSize: 10.5, color: COR.mudo }}>{i.sku.toUpperCase()} · {i.marca}</div></td>
                  <td style={{ padding: "7px 10px", fontWeight: 700, color: i.estoque <= 0 ? COR.neg : COR.tinta }}>{num(i.estoque)}</td>
                  <td style={{ padding: "7px 10px" }}>{num(i.saidas7)}</td><td style={{ padding: "7px 10px" }}>{num(i.saidas30)}</td>
                  <td style={{ padding: "7px 10px" }}>{brl(i.gmv30)}</td><td style={{ padding: "7px 10px" }}>{dec(i.mediaDia)}</td>
                  <td style={{ padding: "7px 10px" }}>{i.coberturaDias === null ? "—" : (i.coberturaDias > 365 ? "+1 ano" : `${dec(i.coberturaDias)} d`)}</td>
                  <td style={{ padding: "7px 10px" }}>{i.esgotaEm ? dataCurta(i.esgotaEm) : "—"}</td>
                  <td style={{ padding: "7px 10px", color: i.afiliado ? COR.pos : COR.mudo, fontWeight: i.afiliado ? 700 : 400 }}>{i.afiliado ? `${num(i.afiliado.unidades)} un.` : "—"}</td>
                  <td style={{ padding: "7px 10px", textAlign: "left", fontSize: 11 }}>{i.alertas.length ? i.alertas.map((a) => ROTULO_ALERTA[a]).join(" · ") : <span style={{ color: COR.mudo }}>Normal</span>}</td>
                </tr>
              ))}
              {lista.length === 0 && <tr><td colSpan={10} style={{ padding: 18, textAlign: "center", color: COR.mudo }}>Nenhum produto com esses filtros.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="quadro-paginacao-clara" style={{ marginTop: 10 }}><Paginacao total={lista.length} pagina={pagTudo.pagina} tamanho={pagTudo.tamanho} onPagina={pagTudo.setPagina} onTamanho={pagTudo.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="produtos" /></div>
      </section>
    </div>
  );
}
