"use client";
// Apresentação Time > "Acrescentar com IA": escreva as informações novas, a IA propõe só acréscimos na apresentação aberta (slide novo, bloco novo,
// mais itens/linhas/texto num bloco que já existe). Você marca o que aceita e aplica; nada que já existe é apagado ou reescrito.
import React, { useMemo, useState } from "react";
import type { Slide } from "../../lib/apresentacao";
import { useTarefaDoEstado } from "../../lib/tarefasEmAndamento";
import {
  MAX_INSTRUCAO_ACR, aplicarAcrescimos, descreverAcrescimo, resumirApresentacao,
  type PlanoAcrescimo, type ResultadoAcrescimo, type SlideResumo,
} from "../../lib/acrescentarApresentacao";

interface Props {
  slides: Slide[];
  titulo: string;
  fechar: () => void;
  ocupadoGlobal: boolean;
  /** coloca os slides novos no editor (e salva, se pedido) */
  aplicar: (r: ResultadoAcrescimo, linhas: string[], salvar: boolean) => Promise<void>;
  podeDesfazer: boolean;
  desfazer: () => void;
}

const campo = "w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500";
const rotuloCls = "block text-[10px] font-bold text-slate-400 uppercase mb-1";
const botaoPrimario = "bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl text-xs uppercase cursor-pointer shadow";
const botaoSecundario = "bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold px-4 py-2.5 rounded-xl text-xs cursor-pointer";

export default function AcrescentarComIA({ slides, titulo, fechar, ocupadoGlobal, aplicar, podeDesfazer, desfazer }: Props) {
  const [instrucao, setInstrucao] = useState("");
  const [etapa, setEtapa] = useState<"escrever" | "analisando" | "plano" | "aplicando">("escrever");
  const [plano, setPlano] = useState<PlanoAcrescimo | null>(null);
  const [marcados, setMarcados] = useState<boolean[]>([]);
  const [resumo, setResumo] = useState<SlideResumo[]>([]);
  const [base, setBase] = useState<Slide[] | null>(null);
  const [erro, setErro] = useState("");
  const [feito, setFeito] = useState("");

  const descricoes = useMemo(() => (plano ? plano.acrescimos.map((a) => descreverAcrescimo(a, resumo)) : []), [plano, resumo]);
  const qtd = marcados.filter(Boolean).length;
  const desatualizado = etapa === "plano" && base !== null && base !== slides;

  const analisar = async () => {
    setErro(""); setFeito("");
    if (!slides.length) return setErro("A apresentação não tem slides ainda. Use “Juntar” ou “Gerar do mês”, ou adicione um slide.");
    if (!instrucao.trim()) return setErro("Escreva as informações que quer acrescentar.");
    setEtapa("analisando");
    try {
      const r = resumirApresentacao(slides);
      const resp = await fetch("/api/apresentacao-acrescentar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instrucao, titulo, slides: r }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j?.erro || `erro ${resp.status}`);
      const p = j.plano as PlanoAcrescimo;
      setPlano(p); setResumo(r); setBase(slides); setMarcados(p.acrescimos.map(() => true));
      setEtapa("plano");
    } catch (e: any) {
      setErro("A IA não conseguiu: " + (e?.message || String(e)));
      setEtapa("escrever");
    }
  };

  const aceitar = async (salvar: boolean) => {
    if (!plano || desatualizado) return;
    setEtapa("aplicando"); setErro("");
    try {
      const escolhidos = plano.acrescimos.filter((_, i) => marcados[i]);
      const r = aplicarAcrescimos(slides, escolhidos);
      const linhas = [
        `Acrescentado pela IA: ${escolhidos.length} item(ns), ${r.mexidos} slide(s) afetado(s). Nada do que já existia foi apagado.`,
        ...plano.observacoes.map((o) => "Observação da IA: " + o), ...plano.avisos, ...r.avisos,
        salvar ? "Apresentação salva." : "Confira e clique em Salvar.",
      ];
      await aplicar(r, linhas, salvar);
      setFeito(`Pronto: ${escolhidos.length} acréscimo(s) aplicado(s)${salvar ? " e salvos" : " (ainda não salvos)"}. Pode pedir mais.`);
      setPlano(null); setInstrucao(""); setEtapa("escrever");
    } catch (e: any) {
      setErro("Não consegui aplicar: " + (e?.message || String(e)));
      setEtapa("plano");
    }
  };

  const ocupado = etapa === "analisando" || etapa === "aplicando";
  useTarefaDoEstado(etapa === "analisando" ? "A IA está lendo a apresentação e decidindo onde acrescentar…" : etapa === "aplicando" ? "Aplicando os acréscimos…" : "", "Acrescentar com IA", erro || null);

  return (
    <div className="bg-slate-900 border border-violet-900/60 rounded-2xl p-4 space-y-4" data-painel-acrescentar>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-black text-white">✨ Acrescentar com IA na apresentação “{titulo || "sem título"}”</h2>
          <p className="text-[11px] text-slate-400 max-w-3xl">Escreva as informações novas (números, fatos, próximos passos) e, se quiser, onde elas devem entrar. A IA lê a apresentação salva e propõe só <strong className="text-slate-200">acréscimos</strong>: mais uma linha na tabela, mais um item da lista, um bloco ou um slide novo. Nada que já está nos slides é apagado ou reescrito, e você escolhe o que aceita antes de aplicar. Não precisa subir arquivo de novo.</p>
        </div>
        <button type="button" onClick={fechar} disabled={etapa === "aplicando"} className="text-xs text-slate-400 hover:text-white cursor-pointer" data-acrescentar-fechar>✕</button>
      </div>

      {erro && <div className="p-3 rounded-xl border border-rose-900/60 bg-rose-950/40 text-rose-300 text-xs font-semibold" data-acrescentar-erro>{erro}</div>}
      {feito && <div className="p-3 rounded-xl border border-emerald-900/60 bg-emerald-950/40 text-emerald-300 text-xs font-semibold flex flex-wrap items-center gap-3" data-acrescentar-feito>
        <span>{feito}</span>
        {podeDesfazer && <button type="button" onClick={() => { desfazer(); setFeito(""); }} data-acrescentar-desfazer className="underline text-emerald-200 hover:text-white cursor-pointer">↩ Desfazer este acréscimo</button>}
      </div>}

      {(etapa === "escrever" || etapa === "analisando") && (
        <>
          <div>
            <label className={rotuloCls}>O que acrescentar</label>
            <textarea value={instrucao} disabled={ocupado} onChange={(e) => setInstrucao(e.target.value.slice(0, MAX_INSTRUCAO_ACR))} rows={6} data-acrescentar-texto
              placeholder={"Exemplos:\nNa live de ontem no TikTok vendemos R$ 12.300 com 340 pedidos; coloque no slide do TikTok.\nAcrescente na tabela de canais: Netshoes, R$ 8.450, 3,2% do total.\nCrie um slide novo no final com os próximos passos: revisar a descrição das mochilas e validar o budget de dezembro."}
              className={campo + " resize-y leading-relaxed"} />
            <p className="text-[10px] text-slate-500 mt-1">Os números entram exatamente como você escrever; a IA não calcula nem inventa. O que faltar fica como [a preencher], em vermelho, para você completar.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={analisar} disabled={ocupado || ocupadoGlobal || !instrucao.trim()} data-acrescentar-analisar className={botaoPrimario}>{etapa === "analisando" ? "A IA está lendo a apresentação…" : "🤖 Ver onde a IA acrescentaria"}</button>
            {!feito && podeDesfazer && <button type="button" onClick={desfazer} data-acrescentar-desfazer className={botaoSecundario}>↩ Desfazer último acréscimo</button>}
          </div>
        </>
      )}

      {(etapa === "plano" || etapa === "aplicando") && plano && (
        <div className="space-y-3" data-acrescentar-plano>
          {desatualizado && <div className="p-3 rounded-xl border border-amber-900/60 bg-amber-950/30 text-amber-200 text-xs font-semibold" data-acrescentar-desatualizado>A apresentação foi alterada depois da análise. Volte e analise de novo para a IA ver os slides atuais.</div>}
          {plano.observacoes.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-900/60 bg-amber-950/30 text-amber-200 text-xs space-y-1" data-acrescentar-observacoes>
              <p className="font-black uppercase text-[10px] tracking-wider">Observações da IA</p>
              {plano.observacoes.map((o, i) => <p key={i}>• {o}</p>)}
            </div>
          )}
          {plano.avisos.length > 0 && <div className="text-[11px] text-slate-400 space-y-0.5">{plano.avisos.map((a, i) => <p key={i}>• {a}</p>)}</div>}
          {plano.acrescimos.length === 0 ? (
            <p className="text-xs text-slate-300" data-acrescentar-vazio>A IA não encontrou nada para acrescentar com esse pedido. Veja as observações acima e ajuste o texto.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <p className={rotuloCls + " !mb-0"}>Acréscimos propostos ({qtd} de {plano.acrescimos.length} marcados)</p>
                <button type="button" onClick={() => setMarcados(plano.acrescimos.map(() => true))} className="text-[10px] font-bold text-slate-400 hover:text-white cursor-pointer">marcar todos</button>
                <button type="button" onClick={() => setMarcados(plano.acrescimos.map(() => false))} className="text-[10px] font-bold text-slate-400 hover:text-white cursor-pointer">desmarcar todos</button>
              </div>
              <ul className="space-y-2" data-acrescentar-lista>
                {plano.acrescimos.map((a, i) => (
                  <li key={i} data-acrescimo={a.tipo} className={`rounded-xl border px-3 py-2.5 ${marcados[i] ? "border-emerald-800/60 bg-slate-950" : "border-slate-800 bg-slate-950/50 opacity-60"}`}>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input type="checkbox" checked={!!marcados[i]} disabled={etapa === "aplicando"} onChange={(e) => setMarcados((m) => m.map((v, k) => (k === i ? e.target.checked : v)))} data-acrescimo-marca className="mt-1 accent-emerald-500" />
                      <div className="flex-1 min-w-0 space-y-1">
                        <p className="text-xs font-bold text-white"><span className="text-emerald-400 mr-1">＋</span>{descricoes[i].titulo}</p>
                        {descricoes[i].linhas.map((l, k) => <p key={k} className="text-[11px] text-slate-300 break-words">{l}</p>)}
                        {a.motivo && <p className="text-[10px] text-slate-500">Por quê: {a.motivo}</p>}
                      </div>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {plano.acrescimos.length > 0 && <>
              <button type="button" onClick={() => aceitar(true)} disabled={qtd === 0 || etapa === "aplicando" || ocupadoGlobal || desatualizado} data-acrescentar-aplicar-salvar className={botaoPrimario}>✔ Aplicar e salvar</button>
              <button type="button" onClick={() => aceitar(false)} disabled={qtd === 0 || etapa === "aplicando" || ocupadoGlobal || desatualizado} data-acrescentar-aplicar className={botaoSecundario}>Aplicar sem salvar</button>
            </>}
            <button type="button" onClick={() => { setEtapa("escrever"); setPlano(null); }} disabled={etapa === "aplicando"} data-acrescentar-voltar className={botaoSecundario}>Voltar e ajustar o pedido</button>
          </div>
        </div>
      )}
    </div>
  );
}
