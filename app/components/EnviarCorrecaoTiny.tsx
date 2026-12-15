"use client";
// Aba "Planilha do Tiny": além de baixar a planilha corrigida, envia as mesmas correções direto ao Tiny da Best Fit (produto por produto, com conferência).
import { useMemo, useRef, useState } from "react";
import { OPCOES_PAGINA, paginar } from "../../lib/cadastroCanais";
import { ROTULO_STATUS, itensParaEnvio, type ItemEnvio, type ResultadoEnvio, type StatusEnvio } from "../../lib/envioPlanilhaTiny";
import Paginacao from "./Paginacao";
import { usePaginacao } from "./usePaginacao";

const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const LOTE = 4;
const COR: Record<StatusEnvio, string> = {
  gravou: "bg-emerald-950/60 text-emerald-300 border-emerald-900", ja_igual: "bg-slate-800 text-slate-300 border-slate-700", parcial: "bg-amber-950/60 text-amber-300 border-amber-900",
  nao_gravou: "bg-amber-950/60 text-amber-300 border-amber-900", nao_achou: "bg-amber-950/60 text-amber-300 border-amber-900", erro: "bg-rose-950/60 text-rose-300 border-rose-900",
};
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function EnviarCorrecaoTiny({ resultados }: { resultados: { alteracoes: { sku: string; tipo: string; campo: string; depois: string }[] }[] }) {
  const { itens, semApi } = useMemo(() => itensParaEnvio(resultados), [resultados]);
  const [enviando, setEnviando] = useState(false);
  const [feitos, setFeitos] = useState(0);
  const [total, setTotal] = useState(0);
  const [pausa, setPausa] = useState(0);
  const [erro, setErro] = useState("");
  const [envios, setEnvios] = useState<Map<string, ResultadoEnvio>>(new Map());
  const [filtro, setFiltro] = useState<"todos" | "problemas">("todos");
  const parar = useRef(false);
  const pag = usePaginacao("correcao_planilha_envio", 10);

  const lista = Array.from(envios.values());
  const conta = (s: StatusEnvio) => lista.filter((r) => r.status === s).length;
  const problemas = lista.filter((r) => r.status !== "gravou" && r.status !== "ja_igual");
  const mostrados = filtro === "todos" ? lista : problemas;
  const pg = paginar(mostrados.length, pag.pagina, pag.tamanho);

  async function enviar(alvo: ItemEnvio[]) {
    if (!alvo.length || enviando) return;
    setEnviando(true); setErro(""); parar.current = false; setFeitos(0); setTotal(alvo.length);
    let fila = alvo.slice(); let concluidos = 0;
    while (fila.length && !parar.current) {
      const lote = fila.slice(0, LOTE);
      let r: Response; let j: any = {};
      try {
        r = await fetch("/api/corrigir-planilha-tiny", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: emailLogado(), confirmar: true, itens: lote }) });
        j = await r.json().catch(() => ({}));
      } catch (e: any) { setErro("Falha de rede: " + (e?.message || e)); break; }
      const feitosAgora: ResultadoEnvio[] = Array.isArray(j.resultados) ? j.resultados : [];
      if (feitosAgora.length) setEnvios((prev) => { const n = new Map(prev); feitosAgora.forEach((x) => n.set(x.sku, x)); return n; });
      concluidos += feitosAgora.length; setFeitos(concluidos);
      const ficaram: string[] = Array.isArray(j.pendentes) ? j.pendentes : [];
      if (!r.ok) { setErro(j.erro || `Erro ${r.status}`); break; }
      // o Tiny pediu pausa: espera e refaz só o que faltou
      const faltantes = lote.filter((i) => ficaram.includes(i.sku));
      fila = [...faltantes, ...fila.slice(LOTE)];
      if (faltantes.length && j.limite) {
        for (let s = Number(j.limite); s > 0 && !parar.current; s--) { setPausa(s); await espera(1000); }
        setPausa(0);
      } else if (!faltantes.length) { /* lote completo */ } else break;
    }
    setEnviando(false); setPausa(0);
  }

  function pedirEnvio(alvo: ItemEnvio[]) {
    if (!window.confirm(`Enviar ao Tiny da Best Fit?\n\n${alvo.length} produto(s) serão alterados (título, descrição, SEO e/ou medidas, conforme o que você marcou na correção).\nO texto atual deles no Tiny será substituído e depois o app confere o que foi gravado.\n\nA categoria não vai por aqui.`)) return;
    enviar(alvo);
  }

  const reenviar = () => { const skus = new Set(lista.filter((r) => r.status === "erro").map((r) => r.sku)); pedirEnvio(itens.filter((i) => skus.has(i.sku))); };

  return (
    <div className="space-y-4 border-t border-gray-800 pt-4" data-envio-tiny>
      <div>
        <h3 className="text-sm font-bold text-white">Enviar direto ao Tiny</h3>
        <p className="text-xs text-gray-400 mt-1">Em vez de baixar e importar a planilha, envie estas mesmas correções ao Tiny da Best Fit, produto por produto. Só vai o que está diferente do que o Tiny tem agora, e depois o app relê cada produto para conferir. Fica pronto sem sair daqui.</p>
        {semApi.length > 0 && <p data-envio-sem-api className="text-[11px] text-amber-300 mt-1">{semApi.length} alteração(ões) de categoria não vão pela API (o Tiny pede o código da categoria): para elas, use a planilha corrigida.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-envio-enviar onClick={() => pedirEnvio(itens)} disabled={enviando || itens.length === 0}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white px-6 py-2.5 rounded-lg text-sm font-bold cursor-pointer">
          {enviando ? `Enviando ${feitos} de ${total}…` : `Enviar ${itens.length} produto(s) ao Tiny`}
        </button>
        {enviando && <button type="button" data-envio-parar onClick={() => { parar.current = true; }} className="bg-gray-800 hover:bg-gray-700 text-gray-200 px-4 py-2.5 rounded-lg text-sm cursor-pointer">Parar</button>}
        {conta("erro") > 0 && !enviando && <button type="button" data-envio-reenviar onClick={reenviar} className="bg-rose-900/70 hover:bg-rose-800 text-rose-100 px-4 py-2.5 rounded-lg text-sm font-bold cursor-pointer">Reenviar os {conta("erro")} com erro</button>}
        {itens.length === 0 && <span className="text-xs text-gray-500">Nenhuma alteração para enviar.</span>}
      </div>
      {pausa > 0 && <p data-envio-pausa className="text-xs text-amber-300">O Tiny pediu uma pausa. Continuo sozinho em {pausa}s…</p>}
      {erro && <p data-envio-erro className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900 rounded-lg px-3 py-2">{erro}</p>}
      {lista.length > 0 && (
        <div className="space-y-2" data-envio-resultado>
          <p className="text-xs text-gray-300">
            {(["gravou", "ja_igual", "parcial", "nao_gravou", "nao_achou", "erro"] as StatusEnvio[]).filter((s) => conta(s) > 0).map((s) => `${conta(s)} ${ROTULO_STATUS[s].toLowerCase()}`).join(" · ")}
          </p>
          {problemas.length > 0 && <p className="text-[11px] text-amber-300">Os que não foram gravados podem ser corrigidos pela planilha corrigida (baixe acima e importe no Tiny).</p>}
          <div className="flex flex-wrap items-center gap-3">
            <select data-envio-filtro value={filtro} onChange={(e) => { setFiltro(e.target.value as any); pag.voltarAoInicio(); }} className="bg-[#0d0f18] border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white cursor-pointer">
              <option value="todos">Mostrar todos</option><option value="problemas">Só os com problema ({problemas.length})</option>
            </select>
          </div>
          <Paginacao total={mostrados.length} pagina={pag.pagina} tamanho={pag.tamanho} onPagina={pag.setPagina} onTamanho={pag.mudarTamanho} opcoes={OPCOES_PAGINA} rotulo="produtos" />
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead><tr className="text-[10px] uppercase text-gray-500 border-b border-gray-800"><th className="py-1 pr-3">SKU</th><th className="py-1 pr-3">Situação</th><th className="py-1">Detalhe</th></tr></thead>
              <tbody>
                {mostrados.slice(pg.inicio, pg.fim).map((r) => (
                  <tr key={r.sku} data-envio-linha={r.sku} data-envio-status={r.status} className="border-b border-gray-900 align-top">
                    <td className="py-1.5 pr-3 font-mono text-gray-300 whitespace-nowrap">{r.sku}</td>
                    <td className="py-1.5 pr-3"><span className={`px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${COR[r.status]}`}>{ROTULO_STATUS[r.status]}</span></td>
                    <td className="py-1.5 text-gray-300">{r.detalhe}{r.campos?.length ? <span className="text-gray-500"> · {r.campos.join(", ")}</span> : null}{r.naoGravou?.length ? <span className="text-amber-300"> · não gravou: {r.naoGravou.join(", ")}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
