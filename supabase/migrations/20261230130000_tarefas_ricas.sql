-- Tarefas mais ricas: checklist (subtarefas), comentários dentro da tarefa e modelos de tarefa.
-- Mesmo padrão das demais tabelas do app (sem RLS; quem pode mexer é decidido pela tela, como nas tarefas).
-- Apagar a tarefa apaga junto os passos e os comentários.
create table if not exists public.home_tarefas_subtarefas (
  id bigint generated always as identity primary key,
  tarefa_id bigint not null references public.home_tarefas(id) on delete cascade,
  titulo text not null,
  ordem integer not null default 0,
  feita boolean not null default false,
  feita_por text,
  feita_em timestamptz,
  criado_por text,
  created_at timestamptz not null default now()
);
create index if not exists ix_home_tarefas_subtarefas_tarefa on public.home_tarefas_subtarefas (tarefa_id, ordem);

create table if not exists public.home_tarefas_comentarios (
  id bigint generated always as identity primary key,
  tarefa_id bigint not null references public.home_tarefas(id) on delete cascade,
  autor_email text not null,
  texto text not null,
  created_at timestamptz not null default now()
);
create index if not exists ix_home_tarefas_comentarios_tarefa on public.home_tarefas_comentarios (tarefa_id, created_at);

create table if not exists public.home_tarefas_modelos (
  id bigint generated always as identity primary key,
  nome text not null,
  titulo text not null,
  descricao text,
  prioridade text not null default 'Média',
  tipo text not null default 'prazo',
  ciclo text,
  ciclo_dia_semana smallint,
  hora_entrega time,
  aviso_minutos integer,
  dias_prazo integer,
  responsaveis text[] not null default '{}',
  subtarefas text[] not null default '{}',
  criado_por text,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.home_tarefas_subtarefas, public.home_tarefas_comentarios, public.home_tarefas_modelos to anon, authenticated;
notify pgrst, 'reload schema';
