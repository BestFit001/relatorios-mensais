"use client";
// Texto com os endereços (http/https) viram links clicáveis, abrindo em outra aba. Só aceita http e https.
import React from "react";
import { rotuloDoLink, URL_NO_TEXTO } from "../../lib/chat";

export default function LinksClicaveis({ texto, curto = false }: { texto: string; curto?: boolean }) {
  const t = String(texto ?? "");
  const partes: React.ReactNode[] = [];
  let ultimo = 0, k = 0;
  for (const m of t.matchAll(URL_NO_TEXTO)) {
    const url = m[0].replace(/[.,;:!?)\]}]+$/, ""), ini = m.index || 0;
    let valido = false;
    try { const u = new URL(url); valido = u.protocol === "http:" || u.protocol === "https:"; } catch { /* endereço inválido: fica como texto */ }
    if (!valido) continue;
    partes.push(t.slice(ultimo, ini));
    partes.push(
      <a key={k++} href={url} target="_blank" rel="noopener noreferrer" data-link-clicavel title={url}
        onClick={(e) => e.stopPropagation()} className="text-cyan-300 underline underline-offset-2 hover:text-cyan-200 break-all">
        {curto ? rotuloDoLink(url) : url}
      </a>,
    );
    ultimo = ini + url.length;
  }
  partes.push(t.slice(ultimo));
  return <>{partes}</>;
}
