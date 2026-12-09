"use client";
// Passo 1 do Upload sem planilha: as notas de saída da Best Fit são lidas no Tiny (API v3) e viram os faturados do mês (pedido + data da NF-e).
// O app já faz isso sozinho várias vezes ao dia; o botão serve para puxar na hora ou para trazer um mês anterior. A planilha continua valendo como contingência.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { ORIGEM_NOTA_BEST } from "../../lib/notasNosFaturados";

const NOMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const emailLogado = () => { try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; } };
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** O mês atual (horário de Brasília) e os 5 anteriores, do mais novo ao mais antigo. */
export function mesesParaPuxar(agora: number = Date.now()): { ano: number; mes: number; rotulo: string }[] {
  const d = new Date(agora - 3 * 36e5); let ano = d.getUTCFullYear(), mes = d.getUTCMonth() + 1;
  const out = [];
  for (let i = 0; i < 6; i++) { out.push({ ano, mes, rotulo: `${NOMES[mes - 1]} de ${ano}` }); mes--; if (mes === 0) { mes = 12; ano--; } }
  return out;
}

export default function FaturadosPelaApi() {
  const opcoes = useMemo(() => mesesParaPuxar(), []);
  const [escolha, setEscolha] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [detalhe, setDetalhe] = useState("");
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [contagem, setContagem] = useState<{ api: number; total: number } | null>(null);
  const alvo = opcoes[escolha];

  const contar = useCallback(async () => {
    const [a, t] = await Promise.all([
      supabase.from("faturados").select("id", { count: "exact", head: true }).eq("mes_referencia", alvo.rotulo).eq("origem", ORIGEM_NOTA_BEST),
      supabase.from("faturados").select("id", { count: "exact", head: true }).eq("mes_referencia", alvo.rotulo),
    ]);
    setContagem(a.error || t.error ? null : { api: a.count || 0, total: t.count || 0 });
  }, [alvo.rotulo]);
  useEffect(() => { contar(); }, [contar]);

  async function puxar() {
    setOcupado(true); setResultado(null);
    try {
      let offset: number | null = 0, lidos = 0, faturados: any = null;
      while (offset !== null) {
        const r = await fetch("/api/tiny-gca", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "sincronizar_notas", conta: "best", ano: alvo.ano, mes: alvo.mes, offset, email: emailLogado() }) });
        const j: any = await r.json().catch(() => ({}));
        if (j?.limite) { for (let s = Number(j.esperarS) || 60; s > 0; s--) { setDetalhe(`O Tiny pediu uma pausa; retomando em ${s}s`); await dormir(1000); } continue; }
        if (!r.ok) throw new Error(j?.erro || `Erro ${r.status}`);
        lidos += j.lidos || 0; setDetalhe(`${lidos} de ${j.total} nota(s) lidas…`);
        if (j.faturadosErro) throw new Error(j.faturadosErro);
        if (j.faturados) faturados = j.faturados;
        offset = j.proximo ?? null; if (offset !== null) await dormir(1500);
      }
      setResultado({ ok: true, texto: `${lidos} nota(s) de ${alvo.rotulo} lidas no Tiny.${faturados ? ` ${faturados.inseridos} pedido(s) novo(s) ou corrigido(s) nos faturados, ${faturados.removidos} removido(s) (nota cancelada ou trocada).` : ""}` });
      await contar();
    } catch (e: any) {
      setResultado({ ok: false, texto: `${String(e?.message || e)} Se o Tiny estiver instável, use a planilha de NF-e logo abaixo.` });
    } finally { setOcupado(false); setDetalhe(""); }
  }

  return (
    <div className="space-y-2 bg-slate-950 border border-emerald-900/60 rounded-xl p-3" data-faturados-api>
      <p className="text-xs font-black text-emerald-300">Faturados pelo Tiny (automático)</p>
      <p className="text-[10px] text-slate-400">O app lê as notas de saída da Best Fit no Tiny várias vezes ao dia e já grava pedido e data da NF-e. Não precisa subir planilha; o botão abaixo só puxa na hora ou traz um mês anterior.</p>
      <div className="flex gap-2">
        <select value={escolha} onChange={(e) => setEscolha(Number(e.target.value))} disabled={ocupado} data-faturados-api-mes className="flex-1 bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-bold outline-none cursor-pointer">
          {opcoes.map((o, i) => <option key={o.rotulo} value={i}>{o.rotulo}</option>)}
        </select>
        <button onClick={puxar} disabled={ocupado} data-faturados-api-puxar className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-xs px-4 rounded-lg">
          {ocupado ? "Puxando…" : "Puxar do Tiny agora"}
        </button>
      </div>
      {contagem && <p className="text-[10px] text-slate-300" data-faturados-api-contagem>{alvo.rotulo}: {contagem.total} pedido(s) faturado(s), {contagem.api} vindos do Tiny{contagem.total > contagem.api ? ` e ${contagem.total - contagem.api} de planilha` : ""}.</p>}
      {ocupado && detalhe && <p className="text-[10px] text-amber-300" data-faturados-api-detalhe>{detalhe}</p>}
      {resultado && <p className={`text-[10px] font-bold ${resultado.ok ? "text-emerald-400" : "text-rose-400"}`} data-faturados-api-resultado>{resultado.ok ? "✓ " : "⚠️ "}{resultado.texto}</p>}
    </div>
  );
}
