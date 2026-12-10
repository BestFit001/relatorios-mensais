-- Imagem de medidas para roupas: tabela de tamanhos (PP, P, M… × busto, cintura, quadril…) guardada em cada produto do catálogo.
-- Formato: { ativa, titulo, colunas: [..], linhas: [[..]], rodape }. Nulo = produto sem tabela (imagem de medidas com setas, como sempre).
alter table public.padroes_anuncios add column if not exists tabela_tamanhos jsonb;
