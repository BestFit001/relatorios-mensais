// Responsável de cada canal nos painéis (Executivo e Simplificado): vem de Área do gestor > Canais de cada analista (tabela home_responsaveis_canais).
// Quando o canal tem analista definido, o nome dele(s) substitui o texto antigo do campo "responsável" das Regras (ex.: "Equipe Best Fit").
// Sem analista definido, continua valendo o texto antigo.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { nomeDeExibicao, useNomes } from "./nomes";

export interface ResponsavelCanal { email: string; canal: string }

const norm = (v: any) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const primeiroNome = (nome: string) => String(nome || "").trim().split(" ")[0];

/** "Gabrielle" / "Alisson, Gabrielle" (primeiro nome de cada responsável, em ordem alfabética); sem ninguém definido devolve o texto de reserva. */
export function responsavelDoCanal(canal: string, mapas: ResponsavelCanal[], reserva: string, nomeDe: (email: string) => string = (e) => e): string {
  const k = norm(canal);
  const nomes = Array.from(new Set(mapas.filter((m) => norm(m.canal) === k).map((m) => primeiroNome(nomeDe(String(m.email).trim().toLowerCase()))).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  return nomes.length ? nomes.join(", ") : reserva;
}

/** Hook das telas: devolve `responsavelDe(canal, reserva)` já com os nomes de exibição definidos pelo admin. */
export function useResponsaveisCanais() {
  const versaoNomes = useNomes();
  const [mapas, setMapas] = useState<ResponsavelCanal[]>([]);
  useEffect(() => {
    let ativo = true;
    supabase.from("home_responsaveis_canais").select("email, canal").then(({ data, error }) => { if (ativo && !error) setMapas((data as ResponsavelCanal[]) || []); });
    return () => { ativo = false; };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((canal: string, reserva: string) => responsavelDoCanal(canal, mapas, reserva, nomeDeExibicao), [mapas, versaoNomes]);
}
