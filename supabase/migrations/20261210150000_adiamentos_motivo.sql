-- Tarefa vencida: o analista passa a justificar por que a entrega não foi feita no prazo (obrigatório na tela; linhas antigas ficam sem motivo).
alter table public.home_tarefas_adiamentos add column if not exists motivo text;
