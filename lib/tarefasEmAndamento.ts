"use client";
// Tarefas demoradas (subir foto, ler/gerar planilha, montar imagens, enviar ao Tiny...). Quem faz o trabalho registra aqui e o PainelTarefas,
// montado no layout, mostra num cantinho da tela o que está rodando, há quanto tempo e quanto falta, para a pessoa não ficar sem saber se travou.
import { useEffect, useRef, useSyncExternalStore } from "react";

export type EstadoTarefa = "rodando" | "ok" | "erro";
export interface Tarefa { id: number; rotulo: string; detalhe: string; inicio: number; fim?: number; estado: EstadoTarefa; feito?: number; total?: number }

let tarefas: Tarefa[] = [];
let seq = 0;
const ouvintes = new Set<() => void>();
const avisar = () => { tarefas = [...tarefas]; ouvintes.forEach((f) => f()); };
const timers = new Map<number, ReturnType<typeof setTimeout>>();

/** Quanto tempo a tarefa concluída fica na tela antes de sumir (erro fica até a pessoa fechar). */
const FICA_OK_MS = 5000;
/** Tarefas que terminam rápido demais não precisam de aviso. */
const RAPIDA_MS = 1500;

function remover(id: number) { const t = timers.get(id); if (t) clearTimeout(t); timers.delete(id); tarefas = tarefas.filter((x) => x.id !== id); avisar(); }

export function iniciarTarefa(rotulo: string, detalhe = "", total?: number): number {
  const id = ++seq;
  tarefas.push({ id, rotulo, detalhe, inicio: Date.now(), estado: "rodando", total, feito: total ? 0 : undefined });
  avisar(); return id;
}
export function atualizarTarefa(id: number, p: { detalhe?: string; feito?: number; total?: number }) {
  const t = tarefas.find((x) => x.id === id); if (!t || t.estado !== "rodando") return;
  Object.assign(t, p); avisar();
}
export function concluirTarefa(id: number, detalhe?: string) {
  const t = tarefas.find((x) => x.id === id); if (!t || t.estado !== "rodando") return;
  if (Date.now() - t.inicio < RAPIDA_MS) { remover(id); return; }
  t.estado = "ok"; t.fim = Date.now(); if (detalhe !== undefined) t.detalhe = detalhe; if (t.total) t.feito = t.total;
  avisar(); timers.set(id, setTimeout(() => remover(id), FICA_OK_MS));
}
export function falharTarefa(id: number, detalhe: string) {
  const t = tarefas.find((x) => x.id === id); if (!t) return;
  t.estado = "erro"; t.fim = Date.now(); t.detalhe = detalhe; avisar();
}
export const fecharTarefa = remover;

export function useTarefas(): Tarefa[] {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => tarefas, () => tarefas);
}

/**
 * Espelha um texto de "ocupado" da tela numa tarefa: enquanto o texto não for vazio a tarefa fica rodando (com o texto como detalhe); quando esvazia, conclui.
 * Um trecho "(3 de 8)" ou "(3 de 8 prontas)" no texto vira barra de progresso.
 */
export function useTarefaDoEstado(texto: string | false | null | undefined, rotulo: string, erro?: string | null) {
  const id = useRef<number | null>(null);
  const erroAoIniciar = useRef<string | null>(null);
  useEffect(() => {
    const t = texto || "";
    if (t) {
      // "(2 de 5 prontas)" = 2 terminadas; "(2 de 5)" = está na 2ª, então 1 terminada
      const m = t.match(/(\d+)\s+de\s+(\d+)(\s+prontas)?/); const total = m ? Number(m[2]) : undefined;
      const feito = m ? (m[3] ? Number(m[1]) : Math.max(0, Number(m[1]) - 1)) : undefined;
      if (id.current === null) { id.current = iniciarTarefa(rotulo, t, total); erroAoIniciar.current = erro || null; }
      atualizarTarefa(id.current, { detalhe: t, feito, total });
    } else if (id.current !== null) {
      // terminou: se apareceu um erro novo enquanto rodava, mostra a falha (fica na tela até fechar); senão, concluído
      if (erro && erro !== erroAoIniciar.current) falharTarefa(id.current, erro); else concluirTarefa(id.current, "Concluído");
      id.current = null;
    }
  }, [texto, rotulo, erro]);
  useEffect(() => () => { if (id.current !== null) { concluirTarefa(id.current); id.current = null; } }, []);
}
