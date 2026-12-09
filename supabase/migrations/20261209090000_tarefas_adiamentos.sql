-- Tarefas vencidas: quando uma tarefa com data passa do prazo, o responsável precisa escolher uma nova data (até 7 dias à frente).
-- Cada troca vira uma linha aqui (histórico); vale a mais recente de cada par tarefa + responsável. Mesmo padrão das demais tabelas das tarefas (sem RLS).
create table if not exists public.home_tarefas_adiamentos (
  id bigint generated always as identity primary key,
  tarefa_id bigint not null references public.home_tarefas(id) on delete cascade,
  email text not null,
  data_anterior date not null,
  hora_anterior time,
  nova_data date not null,
  nova_hora time,
  created_at timestamptz not null default now()
);
create index if not exists ix_home_adiam_tarefa on public.home_tarefas_adiamentos (tarefa_id, email, id desc);
grant select, insert, update, delete on public.home_tarefas_adiamentos to anon, authenticated;
