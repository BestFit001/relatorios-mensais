-- Padrão de imagens de roupa: o layout "Tabela de tamanhos" (foto da modelo + tabela de medidas) precisa ser aceito pelo banco.
-- Só amplia a regra; os padrões que já existem (acessórios) não mudam.
alter table public.padroes_imagens drop constraint if exists padroes_imagens_layout_check;
alter table public.padroes_imagens add constraint padroes_imagens_layout_check
  check (layout = any (array['foto_unica','detalhe','colagem','medidas','beneficios','tabela_tamanhos']));
