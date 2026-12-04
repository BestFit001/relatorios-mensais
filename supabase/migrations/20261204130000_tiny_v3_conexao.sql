-- Conexão OAuth do app com a API v3 do Tiny (conta GCA). Guarda os tokens CRIPTOGRAFADOS (chave derivada do Client Secret, que só existe na Vercel).
-- RLS ligada e sem nenhuma política: o navegador (chave anon) não lê nem grava; só o servidor, com a chave de serviço.
create table if not exists public.tiny_v3_conexao (
  id text primary key,
  dados text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.tiny_v3_conexao enable row level security;
