-- Apresentação Time: cada apresentação fica guardada por MÊS e FINALIDADE; gerar uma nova nunca substitui outra.
alter table public.apresentacoes add column if not exists mes text;          -- "AAAA-MM" a que a apresentação se refere
alter table public.apresentacoes add column if not exists finalidade text;   -- ex.: Reunião mensal, Treinamento das lives
create index if not exists ix_apresentacoes_mes_finalidade on public.apresentacoes (mes, finalidade);
-- as que já existiam: mês e finalidade pelo nome (padrão "Reunião ... – Novembro/2026"); sem nome reconhecível, mês da criação
update public.apresentacoes set
  finalidade = coalesce(finalidade, case when titulo ilike 'Reunião%' then 'Reunião mensal' end),
  mes = coalesce(mes, case
    when titulo ~* 'janeiro/(\d{4})' then substring(titulo from '(?i)janeiro/(\d{4})') || '-01'
    when titulo ~* 'fevereiro/(\d{4})' then substring(titulo from '(?i)fevereiro/(\d{4})') || '-02'
    when titulo ~* 'março/(\d{4})' then substring(titulo from '(?i)março/(\d{4})') || '-03'
    when titulo ~* 'abril/(\d{4})' then substring(titulo from '(?i)abril/(\d{4})') || '-04'
    when titulo ~* 'maio/(\d{4})' then substring(titulo from '(?i)maio/(\d{4})') || '-05'
    when titulo ~* 'junho/(\d{4})' then substring(titulo from '(?i)junho/(\d{4})') || '-06'
    when titulo ~* 'julho/(\d{4})' then substring(titulo from '(?i)julho/(\d{4})') || '-07'
    when titulo ~* 'agosto/(\d{4})' then substring(titulo from '(?i)agosto/(\d{4})') || '-08'
    when titulo ~* 'setembro/(\d{4})' then substring(titulo from '(?i)setembro/(\d{4})') || '-09'
    when titulo ~* 'outubro/(\d{4})' then substring(titulo from '(?i)outubro/(\d{4})') || '-10'
    when titulo ~* 'novembro/(\d{4})' then substring(titulo from '(?i)novembro/(\d{4})') || '-11'
    when titulo ~* 'dezembro/(\d{4})' then substring(titulo from '(?i)dezembro/(\d{4})') || '-12'
    else to_char(created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') end);
notify pgrst, 'reload schema';
