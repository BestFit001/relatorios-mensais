-- Catálogo único de produtos: padroes_anuncios passa a guardar também o que antes ficava em produtos_imagens
-- (cadastro completo do Tiny, dados do gerador de imagens). produtos_imagens NÃO é apagada: fica como cópia de segurança.
alter table public.padroes_anuncios
  add column if not exists chave text,
  add column if not exists linha1 text not null default '',
  add column if not exists linha2 text not null default '',
  add column if not exists capacidade text not null default '',
  add column if not exists beneficios jsonb not null default '[]'::jsonb,
  add column if not exists medidas_extras jsonb not null default '[]'::jsonb,
  add column if not exists texto_logo text not null default '',
  add column if not exists preco numeric,
  add column if not exists preco_custo numeric,
  add column if not exists ncm text,
  add column if not exists origem text,
  add column if not exists gtin text,
  add column if not exists cest text,
  add column if not exists unidade text,
  add column if not exists cadastro_tiny jsonb,
  add column if not exists qtd_variacoes integer,
  add column if not exists updated_at timestamptz not null default now();

-- chave = título + marca sem acento nem caixa (mesma regra do app); só para achar o mesmo produto numa reimportação
update public.padroes_anuncios
   set chave = translate(lower(regexp_replace(btrim(titulo), '\s+', ' ', 'g')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
            || '|' || translate(lower(regexp_replace(btrim(coalesce(nullif(btrim(marca), ''), 'BEST FIT')), '\s+', ' ', 'g')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
 where chave is null;

create index if not exists padroes_anuncios_chave_idx on public.padroes_anuncios (chave);
create index if not exists padroes_anuncios_sku_idx on public.padroes_anuncios (sku);

-- traz o que já existia na lista do gerador (sem duplicar o que já está no catálogo)
insert into public.padroes_anuncios
  (chave, titulo, marca, sku, categoria, altura, largura, comprimento, peso, descricao_seo, descricao_complementar,
   linha1, linha2, capacidade, beneficios, medidas_extras, texto_logo, preco, preco_custo, ncm, origem, gtin, cest, unidade,
   cadastro_tiny, qtd_variacoes, created_at, updated_at)
select p.chave, p.titulo, p.marca, p.sku, p.categoria, p.altura, p.largura, p.comprimento, p.peso, p.descricao_seo, p.descricao_complementar,
       p.linha1, p.linha2, p.capacidade, p.beneficios, p.medidas_extras, p.texto_logo, p.preco, p.preco_custo, p.ncm, p.origem, p.gtin, p.cest, p.unidade,
       p.cadastro_tiny, p.qtd_variacoes, p.created_at, p.updated_at
  from public.produtos_imagens p
 where not exists (select 1 from public.padroes_anuncios a where a.chave = p.chave);
