"use client";
// Tarefa vencida trava o app inteiro: painel no centro da tela, em todas as páginas, até a pessoa escolher outra data (no máximo 7 dias à frente).
// Vale só para tarefas de prazo (com data) em que a pessoa é responsável e ainda não concluiu. Regras em lib/tarefasVencidas.ts.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buscarTudo } from "../../lib/buscarTudo";
import { supabase } from "../../lib/supabase";
import { agoraSP, type Conclusao } from "../../lib/tarefas";
import { tocarAlerta } from "../../lib/som";
import { JANELA_ADIAMENTO_DIAS, MOTIVO_MIN_CARACTERES, limitesNovaData, tarefasTravando, validarMotivo, validarNovoPrazo, type Adiamento } from "../../lib/tarefasVencidas";

const CANAL = "bestfit-tarefas-adiamentos";
export const EVENTO_TAREFAS_ALTERADAS = "bestfit-tarefas-alteradas";
const INTERVALO_MS = 30000;

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};

/** "venceu há 2 dias" / "venceu há 3 horas" / "venceu agora há pouco" */
function haQuanto(data: string, hora: string | null, agora: Date): string {
  const ms = agora.getTime() - new Date(`${data}T${hora || "23:59"}:00-03:00`).getTime();
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 60) return min <= 1 ? "venceu agora há pouco" : `venceu há ${min} minutos`;
  if (min < 1440) return `venceu há ${Math.floor(min / 60)} h`;
  const d = Math.floor(min / 1440);
  return `venceu há ${d} ${d === 1 ? "dia" : "dias"}`;
}

export default function BloqueioTarefaVencida() {
  const [email, setEmail] = useState("");
  const [tarefas, setTarefas] = useState<any[]>([]);
  const [conclusoes, setConclusoes] = useState<Conclusao[]>([]);
  const [adiamentos, setAdiamentos] = useState<Adiamento[]>([]);
  const [agora, setAgora] = useState(() => new Date());
  const [campos, setCampos] = useState<Record<string, { data: string; hora: string; motivo: string; erro: string; salvando: boolean }>>({});
  const canalRef = useRef<BroadcastChannel | null>(null);
  const raizRef = useRef<HTMLDivElement | null>(null);
  const tocouRef = useRef(false);

  const carregar = useCallback(async () => {
    const e = lerEmail();
    setEmail(e);
    if (!e) { setTarefas([]); return; }
    try {
      const [t, c, a] = await Promise.all([buscarTudo("home_tarefas", "*"), buscarTudo("home_tarefas_conclusoes", "*"), buscarTudo("home_tarefas_adiamentos", "*")]);
      setTarefas(t); setConclusoes(c as Conclusao[]); setAdiamentos(a as Adiamento[]);
    } catch { /* sem rede ou tabela ainda não criada: não trava ninguém */ }
  }, []);

  useEffect(() => {
    carregar();
    let canal: BroadcastChannel | null = null;
    try { canal = new BroadcastChannel(CANAL); canal.onmessage = () => carregar(); } catch { /* sem BroadcastChannel: o ciclo de 30 s resolve */ }
    canalRef.current = canal;
    const aoVoltar = () => { if (document.visibilityState === "visible") carregar(); };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener(EVENTO_TAREFAS_ALTERADAS, carregar);
    const i = setInterval(carregar, INTERVALO_MS);
    const relogio = setInterval(() => setAgora(new Date()), 10000);   // o prazo pode vencer entre uma leitura e outra
    return () => { clearInterval(i); clearInterval(relogio); document.removeEventListener("visibilitychange", aoVoltar); window.removeEventListener(EVENTO_TAREFAS_ALTERADAS, carregar); canal?.close(); };
  }, [carregar]);

  const travando = useMemo(() => tarefasTravando(tarefas, email, conclusoes, adiamentos, agora), [tarefas, email, conclusoes, adiamentos, agora]);
  const aberto = travando.length > 0;

  // um bi-bip quando o painel aparece (sem ficar repetindo: ele já ocupa a tela toda)
  useEffect(() => {
    if (aberto && !tocouRef.current) { tocouRef.current = true; try { tocarAlerta(2); } catch { /* sem som */ } }
    if (!aberto) tocouRef.current = false;
  }, [aberto]);

  // trava de verdade: o resto da página fica inerte (sem clique nem Tab) e sem rolagem
  useEffect(() => {
    if (!aberto) return;
    const raiz = raizRef.current;
    const outros = Array.from(document.body.children).filter((el) => el !== raiz && !(raiz && el.contains(raiz))) as HTMLElement[];
    const antes = outros.map((el) => el.hasAttribute("inert"));
    outros.forEach((el) => el.setAttribute("inert", ""));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { outros.forEach((el, k) => { if (!antes[k]) el.removeAttribute("inert"); }); document.body.style.overflow = overflow; };
  }, [aberto, travando.length]);

  const { min, max } = limitesNovaData(agora);
  const campo = (id: string, exigeHora: string | null) => campos[id] || { data: "", hora: exigeHora || "", motivo: "", erro: "", salvando: false };
  const mudar = (id: string, parte: Partial<{ data: string; hora: string; motivo: string; erro: string; salvando: boolean }>, horaPadrao: string | null) =>
    setCampos((c) => ({ ...c, [id]: { ...campo(id, horaPadrao), ...c[id], ...parte } }));

  async function salvar(item: ReturnType<typeof tarefasTravando>[number]) {
    const id = String(item.tarefa.id);
    const f = campo(id, item.hora);
    const agoraReal = new Date();
    const erro = validarMotivo(f.motivo) || validarNovoPrazo(f.data, f.hora, !!item.hora, agoraReal);
    if (erro) { mudar(id, { erro }, item.hora); return; }
    mudar(id, { erro: "", salvando: true }, item.hora);
    const linha = {
      tarefa_id: item.tarefa.id, email, data_anterior: item.data, hora_anterior: item.hora,
      nova_data: f.data, nova_hora: item.hora ? f.hora : null, motivo: f.motivo.replace(/\s+/g, " ").trim(),
    };
    const { data, error } = await supabase.from("home_tarefas_adiamentos").insert(linha).select().single();
    if (error) { mudar(id, { erro: "Não consegui salvar a nova data: " + error.message, salvando: false }, item.hora); return; }
    setAdiamentos((l) => [...l, (data as Adiamento) || { ...linha, created_at: agoraReal.toISOString() }]);
    mudar(id, { salvando: false }, item.hora);
    try { canalRef.current?.postMessage({ tipo: "adiado" }); } catch { /* ignora */ }
    try { window.dispatchEvent(new Event(EVENTO_TAREFAS_ALTERADAS)); } catch { /* ignora */ }
  }

  return (
    <div ref={raizRef} data-bloqueio-tarefa-vencida-raiz>
      {aberto && (
        <div data-bloqueio-tarefa-vencida role="alertdialog" aria-modal="true" aria-labelledby="bloqueio-titulo"
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-rose-700/70 bg-slate-950 shadow-2xl p-6 space-y-4">
            <div>
              <h2 id="bloqueio-titulo" className="text-lg font-bold text-rose-300">⏰ {travando.length === 1 ? "Tarefa vencida" : `${travando.length} tarefas vencidas`}</h2>
              <p className="text-xs text-slate-300 mt-1">
                {travando.length === 1 ? "Esta tarefa passou do prazo e ainda não foi concluída." : "Estas tarefas passaram do prazo e ainda não foram concluídas."}{" "}
                Explique o motivo e escolha uma nova data para a entrega (de hoje até {dataBR(max)}, no máximo {JANELA_ADIAMENTO_DIAS} dias) para liberar o aplicativo.
              </p>
            </div>
            {travando.map((item) => {
              const id = String(item.tarefa.id);
              const f = campo(id, item.hora);
              return (
                <div key={id} data-bloqueio-item={id} className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
                  <div>
                    <div className="text-sm font-bold text-white">{item.titulo}</div>
                    {item.tarefa.descricao && <div className="text-[11px] text-slate-400 mt-0.5 whitespace-pre-line line-clamp-4">{item.tarefa.descricao}</div>}
                    <div className="text-[11px] text-rose-300 font-bold mt-1">Prazo era {dataBR(item.data)}{item.hora ? ` às ${item.hora}` : ""} · {haQuanto(item.data, item.hora, agora)}</div>
                  </div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase">Por que não foi feita no prazo? (obrigatório)
                    <textarea data-bloqueio-motivo rows={2} maxLength={400} value={f.motivo} onChange={(e) => mudar(id, { motivo: e.target.value, erro: "" }, item.hora)}
                      placeholder="Ex.: aguardando retorno do fornecedor; a planilha chegou depois do prazo…"
                      className="block w-full mt-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none normal-case font-normal" />
                    <span className="text-[10px] text-slate-500 normal-case font-normal">Mínimo {MOTIVO_MIN_CARACTERES} caracteres. O gestor vê esta justificativa.</span>
                  </label>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="text-[10px] font-bold text-slate-400 uppercase">Nova data
                      <input data-bloqueio-data type="date" min={min} max={max} value={f.data} onChange={(e) => mudar(id, { data: e.target.value, erro: "" }, item.hora)}
                        className="block mt-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none" />
                    </label>
                    {item.hora && (
                      <label className="text-[10px] font-bold text-slate-400 uppercase">Novo horário
                        <input data-bloqueio-hora type="time" value={f.hora} onChange={(e) => mudar(id, { hora: e.target.value, erro: "" }, item.hora)}
                          className="block mt-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none" />
                      </label>
                    )}
                    <button data-bloqueio-salvar type="button" disabled={f.salvando} onClick={() => salvar(item)}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50">
                      {f.salvando ? "Salvando…" : "Salvar nova data"}
                    </button>
                  </div>
                  {f.erro && <p data-bloqueio-erro className="text-[11px] font-bold text-rose-300">{f.erro}</p>}
                </div>
              );
            })}
            <p className="text-[10px] text-slate-500">Já fez a tarefa? Escolha a nova data para liberar a tela e depois marque como concluída em Início.</p>
          </div>
        </div>
      )}
    </div>
  );
}
