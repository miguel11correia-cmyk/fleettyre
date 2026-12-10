-- ══════════════════════════════════════════════════════════════════
-- FleetTyre — Migração: marca SEMPERIT (Grupo Continental) e os seus
-- modelos de pesados no catálogo, com posição e descrição.
--
-- DEPLOY: correr no SQL Editor do Supabase. Não depende de nenhuma
-- Edge Function nem há funções para publicar. Pode correr-se mais do
-- que uma vez sem duplicar nada.
--
-- Fontes: catálogo "Product Range Commercial Vehicle Tyres" e
-- apresentação comercial 2023 da Semperit (gama de 2.ª geração: o nome
-- indica a aplicação — Runner (autoestrada/regional), Worker (on/off,
-- obras), Winter, City (autocarro urbano) —, a letra o eixo — F direção,
-- D tração, T reboque, A todas as posições — e o número a geração),
-- Tyrepress/TyreTrade (lançamento da família Runner, 2015-2016).
-- Inclui a 2.ª geração (F2/D2/T2, ainda em uso nas frotas) e a 3.ª
-- geração Runner (F3/D3/T3), que a vai substituindo.
-- Modelos antigos (M434, M470…) ficam de fora: já não são vendidos.
--
--   1. Acrescenta SEMPERIT ao catálogo global (empresas novas nascem
--      já com ela, pelo trigger de 029/031).
--   2. Acrescenta os modelos ao catálogo, com posição e descrição.
--   3. Backfill: as empresas existentes ganham a marca (com o código
--      seguinte ao maior que já usam) e os modelos, sem duplicar o que
--      já tenham registado à mão.
-- ══════════════════════════════════════════════════════════════════

insert into public.marcas_catalogo (nome) values ('SEMPERIT')
on conflict (nome) do nothing;

insert into public.subtipos_catalogo (marca_catalogo_id, nome, posicao, descricao)
select mc.id, v.nome, v.posicao, v.descricao
from (values
  ('Runner F2',  'Direção', 'Longo curso e regional, alta quilometragem, carcaça recauchutável (M+S)'),
  ('Runner D2',  'Tração',  'Longo curso e regional, alta quilometragem, apto para neve (M+S e 3PMSF), recauchutável'),
  ('Runner T2',  'Reboque', 'Longo curso e regional, alta quilometragem, carcaça recauchutável'),
  ('Runner F3',  'Direção', 'Nova geração Runner: longo curso e regional, apto para neve (M+S e 3PMSF)'),
  ('Runner D3',  'Tração',  'Nova geração Runner: regional e misto, baixo consumo, resistente a fissuras, boa aderência em molhado e inverno'),
  ('Runner T3',  'Reboque', 'Nova geração Runner: alta quilometragem (piso largo), resistente a cortes, apto para neve (3PMSF)'),
  ('Worker F2',  'Direção', 'Obras e uso misto on/off-road, resistente a cortes de gravilha e pedra'),
  ('Worker D2',  'Tração',  'Obras e uso misto on/off-road, boa tração em terreno difícil'),
  ('Worker T2',  'Reboque', 'Obras e uso misto on/off-road, apto para estradas de inverno'),
  ('Worker A2',  'Misto',   'Obras e uso misto on/off-road, todas as posições, construção robusta, apto para neve (3PMSF)'),
  ('Winter F2',  'Direção', 'Inverno, aderência em neve e gelo (3PMSF)'),
  ('Winter D2+', 'Tração',  'Inverno, tração em neve e gelo (3PMSF)'),
  ('City A2',    'Misto',   'Autocarros urbanos, todas as posições, muitas paragens e arranques')
) as v(nome, posicao, descricao)
join public.marcas_catalogo mc on mc.nome = 'SEMPERIT'
on conflict (marca_catalogo_id, nome) do update
  set posicao = excluded.posicao, descricao = excluded.descricao;

-- Backfill da marca nas empresas existentes (mesma lógica de 029).
insert into public.marcas (empresa_id, codigo, nome)
select e.id,
       lpad((coalesce((select max(m2.codigo::int) from public.marcas m2 where m2.empresa_id = e.id), 0) + 1)::text, 2, '0'),
       'SEMPERIT'
from public.empresas e
where not exists (
  select 1 from public.marcas m where m.empresa_id = e.id and upper(m.nome) = 'SEMPERIT'
);

-- Backfill dos modelos (só os que a empresa ainda não tenha).
insert into public.subtipos_marca (empresa_id, marca_id, nome, posicao, descricao)
select m.empresa_id, m.id, sc.nome, sc.posicao, sc.descricao
from public.marcas m
join public.marcas_catalogo mc on mc.nome = 'SEMPERIT' and upper(m.nome) = 'SEMPERIT'
join public.subtipos_catalogo sc on sc.marca_catalogo_id = mc.id
where not exists (
  select 1 from public.subtipos_marca sm
  where sm.marca_id = m.id and upper(sm.nome) = upper(sc.nome)
);

-- Para verificar:
-- select m.codigo, m.nome, sm.nome as modelo, sm.posicao, sm.descricao
-- from marcas m join subtipos_marca sm on sm.marca_id = m.id
-- where m.nome = 'SEMPERIT' order by sm.posicao, sm.nome;
