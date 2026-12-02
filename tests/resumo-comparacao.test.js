// Resumo semanal: comparação com o envio anterior
// (supabase/functions/_shared/resumo-comparacao.mjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const carregar = () => import(pathToFileURL(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'resumo-comparacao.mjs')).href);

test('primeiro envio: tudo conta como visto hoje, sem novos/continuam a comparar', async () => {
  const { compararComAnterior } = await carregar();
  const c = compararComAnterior([{ chave: 'camiao:1' }, { chave: 'reboque:2' }], null, '2026-12-07');
  assert.equal(c.primeiroEnvio, true);
  assert.equal(c.novos.length, 2);
  assert.equal(c.continuam.length, 0);
  assert.equal(c.resolvidos, 0);
  assert.deepEqual(c.fotografia, { 'camiao:1': '2026-12-07', 'reboque:2': '2026-12-07' });
});

test('semana seguinte: separa novos, continuam (com semanas em atraso) e resolvidos', async () => {
  const { compararComAnterior } = await carregar();
  const anterior = { criticos: { 'camiao:1': '2026-11-02', 'camiao:2': '2026-12-07', 'reboque:9': '2026-12-07' }, totais: {} };
  const c = compararComAnterior([{ chave: 'camiao:1' }, { chave: 'camiao:2' }, { chave: 'camiao:3' }], anterior, '2026-12-14');

  assert.equal(c.primeiroEnvio, false);
  assert.deepEqual(c.novos.map(p => p.chave), ['camiao:3']);
  // Mais antigo primeiro; camiao:1 visto pela 1.ª vez há 6 semanas.
  assert.deepEqual(c.continuam.map(p => [p.chave, p.semanas]), [['camiao:1', 6], ['camiao:2', 1]]);
  assert.equal(c.continuamHaMaisDe4Semanas, 1);
  assert.equal(c.resolvidos, 1, 'reboque:9 saiu da lista');
  // A data da primeira vez mantém-se de semana para semana; o novo fica com a de hoje.
  assert.deepEqual(c.fotografia, { 'camiao:1': '2026-11-02', 'camiao:2': '2026-12-07', 'camiao:3': '2026-12-14' });
});

test('delta — sem termo de comparação devolve null', async () => {
  const { delta } = await carregar();
  assert.equal(delta(10, null), null);
  assert.equal(delta(10, 7), 3);
});
