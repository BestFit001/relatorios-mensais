"use client";
// Avatar escolhido pela pessoa: guardado no navegador (aparece na hora) e no servidor (vale em qualquer computador).
import { useEffect, useState } from "react";
import { AVATAR_PADRAO, chaveAvatar, ehAvatar, type AvatarId } from "../../lib/roboAvatar";

const EVENTO = "bestfit-robo-avatar";
const jaBuscou = new Set<string>();

const lerEmail = (): string => {
  try { return String(JSON.parse(localStorage.getItem("usuario_logado") || "null")?.email || "").trim().toLowerCase(); } catch { return ""; }
};
const lerLocal = (email: string): AvatarId => {
  try { const v = localStorage.getItem(chaveAvatar(email)); return ehAvatar(v) ? v : AVATAR_PADRAO; } catch { return AVATAR_PADRAO; }
};

export function escolherAvatar(id: AvatarId) {
  const email = lerEmail(); if (!email) return;
  try { localStorage.setItem(chaveAvatar(email), id); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: id }));
  fetch("/api/robo-avatar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ avatar: id }) }).catch(() => { /* fica só neste navegador até a próxima escolha */ });
}

export function useAvatarRobo(): AvatarId {
  const [avatar, setAvatar] = useState<AvatarId>(AVATAR_PADRAO);
  useEffect(() => {
    const email = lerEmail();
    setAvatar(email ? lerLocal(email) : AVATAR_PADRAO);
    const ouvir = (e: Event) => { const d = (e as CustomEvent).detail; if (ehAvatar(d)) setAvatar(d); };
    window.addEventListener(EVENTO, ouvir);
    if (email && !jaBuscou.has(email)) {
      jaBuscou.add(email);
      fetch("/api/robo-avatar", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
        if (!j || !ehAvatar(j.avatar)) return;
        try { localStorage.setItem(chaveAvatar(email), j.avatar); } catch { /* ignora */ }
        if (lerEmail() === email) window.dispatchEvent(new CustomEvent(EVENTO, { detail: j.avatar }));
      }).catch(() => jaBuscou.delete(email));
    }
    return () => window.removeEventListener(EVENTO, ouvir);
  }, []);
  return avatar;
}
