-- Faturados que vêm das notas da GCA (API v3 do Tiny): "origem" marca essas linhas para o app poder refazê-las
-- (nota cancelada some, nota nova entra) sem mexer nos faturados que vêm da planilha de NF-e da Best Fit.
alter table public.faturados add column if not exists origem text;
create index if not exists faturados_origem_idx on public.faturados (origem) where origem is not null;
