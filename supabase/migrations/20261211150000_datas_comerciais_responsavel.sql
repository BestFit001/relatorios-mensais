-- Datas comerciais: cada analista passa a ter o seu calendário (ações estratégicas e datas próprias).
-- responsavel = e-mail do analista dono da linha; null = calendário comercial compartilhado (mantido pelos administradores).
alter table public.datas_comerciais add column if not exists responsavel text;
create index if not exists datas_comerciais_responsavel_idx on public.datas_comerciais (responsavel);
