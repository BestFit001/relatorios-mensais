-- Sugestões para o aplicativo: qualquer usuário registra ideias de melhoria e todos veem as dos outros.
-- Os administradores marcam a caixinha "feito" quando a sugestão é atendida.
-- Mesmo padrão das demais tabelas do app (sem RLS; o perfil vem do login guardado no navegador).
create table if not exists public.sugestoes_app (
  id bigint generated always as identity primary key,
  titulo text not null,
  descricao text,
  categoria text not null default 'Melhoria',
  autor_email text not null,
  created_at timestamptz not null default now(),
  feito boolean not null default false,
  feito_por text,
  feito_em timestamptz
);
create index if not exists ix_sugestoes_app_feito on public.sugestoes_app (feito, created_at desc);
grant select, insert, update, delete on public.sugestoes_app to anon, authenticated;
notify pgrst, 'reload schema';
