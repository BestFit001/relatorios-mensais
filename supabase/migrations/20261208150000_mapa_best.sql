-- Mapa Best: as mesmas tabelas do Mapa GCA, para a conta principal (Best Fit) do Tiny lida pela API v3.
-- produtos/canais/fichas seguem o padrão do Mapa GCA (lidas pela tela); notas ficam com RLS ligada e sem políticas (só o servidor lê e grava).
create table if not exists public.best_produtos (like public.gca_produtos including all);
create table if not exists public.best_canais (like public.gca_canais including all);
create table if not exists public.best_fichas (like public.gca_fichas including all);
create table if not exists public.best_notas (like public.gca_notas including all);
alter table public.best_notas enable row level security;
