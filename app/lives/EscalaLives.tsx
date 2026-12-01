"use client";
// Aba "Escala das lives": lista de vendedores (adicionar/remover), titular de cada mês e exceções por dia.
import React, { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { SEM_LIVE, diaDaSemana, diasDoMes, ehFimDeSemana, horaParaMin, minParaHora, nomeJaExiste, pessoasDoDia, titularDoMes, validarTurnos, vendedorDoDia, type EscalaLives, type Turno } from "@/lib/escalaLives";

const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const mesBR = (m: string) => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : "—");

export default function EscalaLivesAba({ escala, setEscala }: { escala: EscalaLives; setEscala: React.Dispatch<React.SetStateAction<EscalaLives>> }) {
  const hoje = useMemo(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }), []);
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [novo, setNovo] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // editor de horários de um dia (dia dividido entre vendedores)
  const [editando, setEditando] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<{ vendedor: string; inicio: string; fim: string }[]>([]);
  const [erroTurnos, setErroTurnos] = useState("");

  const titular = titularDoMes(escala.titulares, mes);
  const dias = useMemo(() => diasDoMes(mes), [mes]);
  const vazios = dias.length ? diaDaSemana(dias[0]) : 0;

  // opções de um seletor: a lista atual + (se preciso) o nome já gravado que foi removido da lista
  const opcoes = (atual: string) => (atual && !nomeJaExiste(escala.vendedores, atual) ? [...escala.vendedores, atual] : escala.vendedores);

  const resumo = useMemo(() => {
    const m = new Map<string, { dias: number; reservas: number; parciais: number }>();
    let semLive = 0;
    dias.forEach((d) => {
      const pessoas = pessoasDoDia(escala, d);
      if (pessoas.length === 0 && !ehFimDeSemana(d) && vendedorDoDia(escala, d).semLive) semLive += 1;
      pessoas.forEach((p) => {
        const c = m.get(p.nome) || { dias: 0, reservas: 0, parciais: 0 };
        c.dias += 1; if (p.reserva) c.reservas += 1; if (p.parcial) c.parciais += 1;
        m.set(p.nome, c);
      });
    });
    return { porPessoa: Array.from(m.entries()), semLive };
  }, [dias, escala]);

  async function executar(acao: () => PromiseLike<{ error: { message: string } | null }>, aplicar: () => void, ok?: string) {
    setOcupado(true); setMsg(null);
    const { error } = await acao();
    setOcupado(false);
    if (error) { setMsg({ tipo: "erro", texto: "Não consegui salvar: " + error.message }); return false; }
    aplicar();
    if (ok) setMsg({ tipo: "ok", texto: ok });
    return true;
  }

  async function adicionar() {
    const nome = novo.trim().replace(/\s+/g, " ");
    if (!nome) return;
    if (nomeJaExiste(escala.vendedores, nome)) { setMsg({ tipo: "erro", texto: `"${nome}" já está na lista.` }); return; }
    const ok = await executar(
      () => supabase.from("lives_vendedores").insert({ nome }),
      () => setEscala((e) => ({ ...e, vendedores: [...e.vendedores, nome].sort((a, b) => a.localeCompare(b, "pt-BR")) })),
      `${nome} adicionado(a).`,
    );
    if (ok) setNovo("");
  }

  async function remover(nome: string) {
    const emTitular = Object.entries(escala.titulares).filter(([, v]) => v === nome).map(([m]) => mesBR(m));
    const emDias = Object.values(escala.dias).filter((v) => v === nome).length + Object.values(escala.turnos).filter((ts) => ts.some((t) => t.vendedor === nome)).length;
    let aviso = `Remover ${nome} da lista de vendedores?`;
    if (emTitular.length || emDias) {
      aviso += `\n\n${nome} aparece como titular em ${emTitular.length ? emTitular.join(", ") : "nenhum mês"} e como reserva em ${emDias} dia(s). Esses registros continuam no histórico, mas ${nome} deixa de aparecer para novas escolhas.`;
    }
    if (typeof window !== "undefined" && !window.confirm(aviso)) return;
    await executar(
      () => supabase.from("lives_vendedores").delete().eq("nome", nome),
      () => setEscala((e) => ({ ...e, vendedores: e.vendedores.filter((v) => v !== nome) })),
      `${nome} removido(a) da lista.`,
    );
  }

  async function definirTitular(nome: string) {
    if (!nome) return;
    await executar(
      () => supabase.from("lives_escala_titular").upsert({ mes, vendedor: nome, atualizado_em: new Date().toISOString() }, { onConflict: "mes" }),
      () => setEscala((e) => ({ ...e, titulares: { ...e.titulares, [mes]: nome } })),
      `Titular de ${mesBR(mes)}: ${nome}.`,
    );
  }

  async function definirDia(dia: string, valor: string) {
    // valor: "" = padrão do dia (titular nos dias úteis; sem live no fim de semana) | SEM_LIVE | nome
    const fds = ehFimDeSemana(dia);
    const padrao = !valor || (!fds && valor === titular?.nome);
    if (padrao) {
      if (!escala.dias[dia]) return;
      await executar(
        () => supabase.from("lives_escala_dias").delete().eq("data", dia),
        () => setEscala((e) => { const d = { ...e.dias }; delete d[dia]; return { ...e, dias: d }; }),
      );
      return;
    }
    await executar(
      () => supabase.from("lives_escala_dias").upsert({ data: dia, vendedor: valor, atualizado_em: new Date().toISOString() }, { onConflict: "data" }),
      () => setEscala((e) => ({ ...e, dias: { ...e.dias, [dia]: valor } })),
    );
  }


  function abrirEditor(dia: string) {
    const existentes = escala.turnos[dia];
    let ini: { vendedor: string; inicio: string; fim: string }[];
    if (existentes?.length) ini = existentes.map((t) => ({ vendedor: t.vendedor, inicio: minParaHora(t.inicio), fim: minParaHora(t.fim) }));
    else {
      const atual = vendedorDoDia(escala, dia).nome || titular?.nome || escala.vendedores[0] || "";
      const outro = escala.vendedores.find((v) => v !== atual) || "";
      ini = [{ vendedor: atual, inicio: "00:00", fim: "12:00" }, { vendedor: outro, inicio: "12:00", fim: "00:00" }];
    }
    setLinhas(ini); setErroTurnos(""); setEditando(dia);
  }

  async function salvarTurnos() {
    if (!editando) return;
    const turnos: Turno[] = linhas.map((l) => ({ vendedor: l.vendedor, inicio: horaParaMin(l.inicio), fim: horaParaMin(l.fim, true) }));
    const erro = validarTurnos(turnos);
    if (erro) { setErroTurnos(erro); return; }
    const dia = editando;
    const ordenados = [...turnos].sort((a, b) => a.inicio - b.inicio);
    const ok = await executar(
      async () => {
        const del = await supabase.from("lives_escala_turnos").delete().eq("data", dia);
        if (del.error) return del;
        return supabase.from("lives_escala_turnos").insert(ordenados.map((t) => ({ data: dia, vendedor: t.vendedor, inicio_min: t.inicio, fim_min: t.fim })));
      },
      () => setEscala((e) => ({ ...e, turnos: { ...e.turnos, [dia]: ordenados } })),
      `Horários de ${dia.slice(8)}/${dia.slice(5, 7)} salvos.`,
    );
    if (ok) setEditando(null);
  }

  async function removerTurnos() {
    if (!editando) return;
    const dia = editando;
    const ok = await executar(
      () => supabase.from("lives_escala_turnos").delete().eq("data", dia),
      () => setEscala((e) => { const t = { ...e.turnos }; delete t[dia]; return { ...e, turnos: t }; }),
      `Dia ${dia.slice(8)}/${dia.slice(5, 7)} voltou a ter uma pessoa só.`,
    );
    if (ok) setEditando(null);
  }

  return (
    <div data-escala className="space-y-6 max-w-5xl mx-auto">
      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800/80 shadow-xl space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white uppercase tracking-wider">👥 Quem faz live</h2>
          <p className="text-xs text-slate-400 mt-1">Lista de vendedores disponíveis para a escala. Pode adicionar ou remover quando a equipe mudar.</p>
        </div>
        <div className="flex flex-wrap gap-2" data-escala-lista>
          {escala.vendedores.length === 0 && <span className="text-xs text-slate-500">Nenhum vendedor cadastrado ainda.</span>}
          {escala.vendedores.map((v) => (
            <span key={v} data-escala-vendedor={v} className="inline-flex items-center gap-2 bg-slate-950 border border-emerald-900/60 text-emerald-300 rounded-full pl-3 pr-1.5 py-1 text-xs font-bold">
              {v}
              <button type="button" data-escala-remover={v} disabled={ocupado} onClick={() => remover(v)} title={`Remover ${v}`}
                className="w-5 h-5 rounded-full bg-slate-800 hover:bg-rose-900 text-slate-400 hover:text-rose-200 text-[11px] leading-none cursor-pointer disabled:opacity-40">✕</button>
            </span>
          ))}
        </div>
        <div className="flex gap-2 items-center">
          <input type="text" data-escala-novo value={novo} onChange={(e) => setNovo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") adicionar(); }}
            placeholder="Nome do vendedor" maxLength={40}
            className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white outline-none focus:border-emerald-500 w-64" />
          <button type="button" data-escala-adicionar disabled={ocupado || !novo.trim()} onClick={adicionar}
            className="bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-bold py-2.5 px-4 rounded-xl text-xs uppercase cursor-pointer">+ Adicionar</button>
        </div>
      </div>

      <div className="bg-slate-900/90 p-6 rounded-2xl border border-slate-800/80 shadow-xl space-y-5">
        <div className="flex flex-wrap items-end gap-5">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Mês:</label>
            <input type="month" data-escala-mes value={mes} onChange={(e) => e.target.value && setMes(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white outline-none font-mono" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-indigo-400 uppercase mb-1">Titular do mês (todos os dias):</label>
            <select data-escala-titular value={titular?.nome || ""} disabled={ocupado || escala.vendedores.length === 0} onChange={(e) => definirTitular(e.target.value)}
              className="bg-slate-950 border border-indigo-900/60 rounded-xl p-2.5 text-xs text-indigo-200 outline-none font-bold min-w-[180px]">
              {!titular && <option value="">Escolha o titular…</option>}
              {opcoes(titular?.nome || "").map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <p className="text-[11px] text-slate-500 max-w-sm pb-1">
            {!titular
              ? "Sem titular definido: escolha quem faz a live por padrão neste mês."
              : titular.deMes === mes
                ? "Vale para todos os dias úteis do mês, exceto os marcados como reserva ou sem live abaixo."
                : `Herdado de ${mesBR(titular.deMes)}. Troque aqui para mudar o titular a partir de ${mesBR(mes)}; os meses anteriores não mudam.`}
          </p>
        </div>

        {titular && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[11px]" data-escala-resumo>
              {resumo.porPessoa.map(([nome, c]) => (
                <span key={nome} className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-300">
                  <b className="text-white">{nome}</b>: {c.dias} dia(s){c.parciais > 0 && <span className="text-indigo-300"> ({c.parciais} por horário)</span>}{c.reservas > 0 && <span className="text-amber-300"> ({c.reservas} como reserva)</span>}
                </span>
              ))}
              {resumo.semLive > 0 && <span className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-400">{resumo.semLive} dia(s) útil(eis) sem live</span>}
            </div>
            <p className="text-[11px] text-slate-500">
              Dias úteis: vale o titular; escolha outra pessoa para marcar a <b className="text-amber-300">reserva</b> ou &quot;Sem live&quot; quando não houver. Sábados e domingos começam sem live: escolha quem faz só nos que tiverem live. Se os dois fizerem live no mesmo dia, use "Dividir por horário": a comissão de cada venda vai para quem estava no horário.
              As vendas de dias ou horários de reserva ficam fora do cálculo do Custo da colaboradora; sábados e domingos sem ninguém escalado ficam fora da Análise de Desempenho.
            </p>

            <div className="grid grid-cols-7 gap-1.5" data-escala-calendario>
              {SEMANA.map((s) => <div key={s} className="text-[10px] font-bold text-slate-500 uppercase text-center">{s}</div>)}
              {Array.from({ length: vazios }).map((_, i) => <div key={"v" + i} />)}
              {dias.map((d) => {
                const v = vendedorDoDia(escala, d);
                const fds = ehFimDeSemana(d);
                const ehHoje = d === hoje;
                const estado = v.dividido ? "dividido" : v.reserva ? "reserva" : v.semLive ? "sem-live" : fds ? "fim-de-semana" : "padrao";
                const turnosDia = escala.turnos[d] || [];
                const valor = !v.marcado ? "" : v.semLive ? SEM_LIVE : (!fds && v.nome === titular.nome ? "" : v.nome);
                const caixa = estado === "dividido" ? "bg-indigo-950/40 border-indigo-700/70" : estado === "reserva" ? "bg-amber-950/40 border-amber-700/70" : estado === "fim-de-semana" ? "bg-emerald-950/30 border-emerald-800/70" : estado === "sem-live" ? "bg-slate-950/40 border-slate-800/60 opacity-70" : "bg-slate-950 border-slate-800";
                const sel = estado === "reserva" ? "border-amber-700/70 text-amber-200" : estado === "fim-de-semana" ? "border-emerald-700/70 text-emerald-200" : "border-slate-700 text-slate-300";
                const outros = opcoes(v.nome).filter((o) => fds || o !== titular.nome);
                return (
                  <div key={d} data-escala-dia={d} data-escala-estado={estado}
                    className={`rounded-xl border p-1.5 ${caixa} ${ehHoje ? "ring-1 ring-indigo-400" : ""}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-[11px] font-black font-mono ${ehHoje ? "text-indigo-300" : "text-slate-300"}`}>{d.slice(8)}</span>
                      {estado === "reserva" && <span className="text-[9px] font-bold text-amber-300 uppercase">reserva</span>}
                      {estado === "sem-live" && v.marcado && <span className="text-[9px] font-bold text-slate-400 uppercase">sem live</span>}
                    </div>
                    {estado === "dividido" ? (
                      <div className="space-y-0.5" data-escala-turnos={d}>
                        {turnosDia.map((t, i) => (
                          <div key={i} className="text-[10px] leading-tight text-indigo-200"><b>{t.vendedor}</b> <span className="font-mono text-slate-400">{minParaHora(t.inicio)}–{minParaHora(t.fim)}</span></div>
                        ))}
                        <button type="button" data-escala-editar-horarios={d} disabled={ocupado} onClick={() => abrirEditor(d)} className="text-[10px] font-bold text-indigo-300 hover:text-white underline cursor-pointer">Editar horários</button>
                      </div>
                    ) : (
                      <>
                    <select data-escala-dia-select={d} value={valor} disabled={ocupado} onChange={(e) => definirDia(d, e.target.value)}
                      className={`w-full rounded-lg p-1 text-[11px] font-bold outline-none cursor-pointer bg-slate-900 border ${sel}`}>
                      <option value="">{fds ? "Sem live" : titular.nome}</option>
                      {!fds && <option value={SEM_LIVE}>Sem live</option>}
                      {outros.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                        <button type="button" data-escala-dividir={d} disabled={ocupado || escala.vendedores.length < 1} onClick={() => abrirEditor(d)} title="Dois vendedores no mesmo dia, cada um no seu horário"
                          className="mt-1 text-[10px] font-bold text-slate-500 hover:text-indigo-300 cursor-pointer">⏱ Dividir por horário</button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {editando && (
              <div data-escala-editor className="rounded-2xl border border-indigo-800/70 bg-indigo-950/20 p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">⏱ Horários do dia {editando.slice(8)}/{editando.slice(5, 7)}</h3>
                <p className="text-[11px] text-slate-400">Cada venda vai para quem estiver no horário dela. Horários sem ninguém ficam sem vendedor. Para terminar à meia-noite, use 00:00 no fim.</p>
                {linhas.map((l, i) => (
                  <div key={i} data-escala-linha={i} className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Vendedor</label>
                      <select data-escala-linha-vendedor value={l.vendedor} onChange={(e) => setLinhas((ls) => ls.map((x, k) => (k === i ? { ...x, vendedor: e.target.value } : x)))}
                        className="bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white outline-none min-w-[150px]">
                        <option value="">Escolha…</option>
                        {opcoes(l.vendedor).map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Das</label>
                      <input type="time" data-escala-linha-inicio value={l.inicio} onChange={(e) => setLinhas((ls) => ls.map((x, k) => (k === i ? { ...x, inicio: e.target.value } : x)))}
                        className="bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white outline-none font-mono" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Às</label>
                      <input type="time" data-escala-linha-fim value={l.fim} onChange={(e) => setLinhas((ls) => ls.map((x, k) => (k === i ? { ...x, fim: e.target.value } : x)))}
                        className="bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white outline-none font-mono" />
                    </div>
                    {linhas.length > 1 && (
                      <button type="button" data-escala-linha-remover onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))} className="text-xs text-rose-300 hover:text-rose-200 cursor-pointer pb-2">Remover</button>
                    )}
                  </div>
                ))}
                {erroTurnos && <div data-escala-erro className="text-xs font-bold text-rose-400">{erroTurnos}</div>}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" data-escala-linha-add onClick={() => setLinhas((ls) => [...ls, { vendedor: "", inicio: ls.length ? ls[ls.length - 1].fim : "00:00", fim: "00:00" }])}
                    className="bg-slate-800 hover:bg-slate-700 text-white font-bold py-2 px-4 rounded-xl text-xs cursor-pointer">+ Horário</button>
                  <button type="button" data-escala-salvar-horarios disabled={ocupado} onClick={salvarTurnos}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold py-2 px-4 rounded-xl text-xs cursor-pointer">Salvar horários</button>
                  {escala.turnos[editando]?.length ? (
                    <button type="button" data-escala-remover-horarios disabled={ocupado} onClick={removerTurnos}
                      className="bg-slate-950 border border-rose-900/70 text-rose-300 font-bold py-2 px-4 rounded-xl text-xs cursor-pointer">Voltar a uma pessoa só</button>
                  ) : null}
                  <button type="button" onClick={() => setEditando(null)} className="text-xs text-slate-400 hover:text-white underline cursor-pointer px-2">Cancelar</button>
                </div>
              </div>
            )}
          </>
        )}

        {msg && <div data-escala-msg className={`text-xs font-bold ${msg.tipo === "ok" ? "text-emerald-400" : "text-rose-400"}`}>{msg.texto}</div>}
      </div>
    </div>
  );
}
