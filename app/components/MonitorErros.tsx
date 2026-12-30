"use client";
// Monitor de erros do navegador: quando algo quebra numa tela, avisa /api/erros (texto limpo, sem dados pessoais) para aparecer na Saúde do Hub.
// Não aparece nada para quem usa o app. Só roda com a pessoa logada (a rota exige sessão) e manda poucos avisos por tela aberta.
import { useEffect } from "react";
import { ehRuido, sanearTexto } from "../../lib/saudeHub";

const MAX_POR_TELA = 5;

export default function MonitorErros() {
  useEffect(() => {
    const vistos = new Set<string>();
    let enviados = 0;
    const enviar = (mensagem: string, arquivo = "") => {
      const m = sanearTexto(mensagem);
      if (ehRuido(m, arquivo) || vistos.has(m) || enviados >= MAX_POR_TELA) return;
      vistos.add(m); enviados++;
      try {
        fetch("/api/erros", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ mensagem: m, arquivo, caminho: window.location.pathname }) }).catch(() => {});
      } catch { /* sem rede: não faz nada */ }
    };
    const aoErrar = (e: ErrorEvent) => enviar(e.message || (e.error && String(e.error.message)) || "", e.filename || "");
    const aoRejeitar = (e: PromiseRejectionEvent) => {
      const r: any = e.reason;
      enviar(r && typeof r === "object" && "message" in r ? String(r.message) : String(r ?? ""));
    };
    window.addEventListener("error", aoErrar);
    window.addEventListener("unhandledrejection", aoRejeitar);
    return () => { window.removeEventListener("error", aoErrar); window.removeEventListener("unhandledrejection", aoRejeitar); };
  }, []);
  return null;
}
