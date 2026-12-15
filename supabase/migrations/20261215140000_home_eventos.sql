-- Calendário da tela inicial: eventos de cada pessoa e períodos de férias (início e fim).
-- Evento: só o dono e os administradores veem. Férias: toda a equipe vê (para planejar). Cada um edita os próprios; administrador edita qualquer um.
-- Mesmo padrão das demais tabelas das tarefas (sem RLS).
create table if not exists public.home_eventos (
  id bigint generated always as identity primary key,
  email text not null,
  tipo text not null default 'evento' check (tipo in ('evento', 'ferias')),
  titulo text not null,
  descricao text,
  data_inicio date not null,
  data_fim date not null,
  hora time,
  criado_por text,
  created_at timestamptz not null default now(),
  constraint home_eventos_periodo check (data_fim >= data_inicio)
);
create index if not exists ix_home_eventos_periodo on public.home_eventos (data_inicio, data_fim);
create index if not exists ix_home_eventos_email on public.home_eventos (email);
grant select, insert, update, delete on public.home_eventos to anon, authenticated;
