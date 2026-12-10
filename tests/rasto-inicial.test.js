// Pneu desmontado com 8 mm, guardado em stock e montado noutro camião:
// o desgaste tem de partir dos 8 mm registados na montagem, não dos 16 mm
// de um "Novo" (antes voltava sempre ao valor do tipo).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAppScripts } = require('./helpers/load-app-scripts');

test('rastoInicial — usa o rasto registado na montagem; sem registo, o do tipo', () => {
  const ctx = loadAppScripts(['js/utils.js']);
  assert.equal(ctx.rastoInicial({ tipo: 'Novo', rasto_inicial: 8 }), 8);
  assert.equal(ctx.rastoInicial({ tipo: 'Novo', rasto_inicial: null }), 16);
  assert.equal(ctx.rastoInicial({ tipo: 'Remix' }), 14);
  assert.equal(ctx.rastoInicial({ tipo: 'Novo', rasto_inicial: 0 }), 16, '0 mm não é um rasto de montagem válido');
  assert.equal(ctx.rastoInicial({ tipo: 'Novo', rasto_inicial: 40 }), 16, 'valor absurdo é ignorado');
});

test('taxaDesgaste — pneu que voltou do stock com 8 mm não infla a taxa', () => {
  const ctx = loadAppScripts(['js/utils.js']);
  const r = { tipo: 'Novo', rasto_inicial: 8, rasto_final: 3, kms_mont: 100000, kms_desmont: 200000 };
  // (8 − 3) ÷ 100 000 km × 1000 = 0,05 mm/1000 km (antes: (16 − 3) → 0,13)
  assert.ok(Math.abs(ctx.taxaDesgaste(r) - 0.05) < 1e-9);
});

test('calcularEstimativasDesgaste — rasto estimado parte do rasto à montagem', () => {
  const ctx = loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/orcamento.js']);
  const hoje = ctx.mesAtual();
  const base = { matricula: 'AA-00-AA', posicao: 'Tração Esq', marca: 'X', tipo: 'Novo', mes_mont: ctx.somarMeses(hoje, -4), kms_mont: 500000, mes_desmont: null };
  const doStock = { ...base, id: 1, rasto_inicial: 8 };
  const novo = { ...base, id: 2, posicao: 'Tração Drt' };
  // 20 000 km a 0,08 mm/1000 km (sem histórico) = 1,6 mm gastos.
  const est = ctx.calcularEstimativasDesgaste([doStock, novo], { 'AA-00-AA': 520000 });
  const porId = Object.fromEntries(est.map(e => [e.id, e.escEstimada]));
  assert.equal(porId[1], 6.4);
  assert.equal(porId[2], 14.4);
});
