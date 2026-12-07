// Camião sem km atual (sem telemetria): os KMs feitos de cada pneu são
// estimados a partir das leituras registadas. Caso real que estava mal:
// direção montada aos 645 000 km e tração dois meses depois aos 679 741 km.
// Antes, a direção ficava só com 34 741 km (como se o camião tivesse
// parado na última montagem) e a tração era extrapolada pelo ritmo
// dessas duas leituras (≈17 000 km/mês) até chegar a 0 mm.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAppScripts } = require('./helpers/load-app-scripts');

function cenario(ctx) {
  const hoje = ctx.mesAtual();
  const mesTracao = ctx.somarMeses(hoje, -16);
  const mesDirecao = ctx.somarMeses(hoje, -18);
  const p = (id, posicao, mes, km) => ({ id, matricula: '21-ZA-19', posicao, marca: 'CONTINENTAL', tipo: 'Novo', mes_mont: mes, kms_mont: km, mes_desmont: null });
  return [
    p(1, 'Direção Esq', mesDirecao, 645000), p(2, 'Direção Drt', mesDirecao, 645000),
    p(3, 'Tração Esq Int', mesTracao, 679741), p(4, 'Tração Drt Ext', mesTracao, 679741),
  ];
}

test('kmsReaisOuEstimados — sem km atual, estima o km de hoje a partir da última leitura e do ritmo do camião', () => {
  const ctx = loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/orcamento.js']);
  const pneus = cenario(ctx);
  const direcao = ctx.kmsReaisOuEstimados(pneus[0], pneus, undefined);
  const tracao = ctx.kmsReaisOuEstimados(pneus[2], pneus, undefined);
  // Coerência: a direção fez exatamente mais 34 741 km do que a tração.
  assert.equal(direcao - tracao, 34741);
  // Ritmo de 2 meses de histórico pesa pouco (2/14) face aos 7 500 km/mês.
  const ritmo = (2 / 14) * (34741 / 2) + (12 / 14) * 7500;
  assert.equal(tracao, Math.round(16 * ritmo));
  // Nunca o comportamento antigo: tração a ≈17 000 km/mês nem direção parada.
  assert.ok(tracao < 16 * 12000, 'tração não pode ser extrapolada pelo ritmo de duas leituras');
  assert.ok(direcao > 100000, 'direção não pode ficar só com os km até à última montagem');
});

test('kmsReaisOuEstimados — com km atual do camião, usa esse valor', () => {
  const ctx = loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/orcamento.js']);
  const pneus = cenario(ctx);
  assert.equal(ctx.kmsReaisOuEstimados(pneus[2], pneus, 800000), 800000 - 679741);
});

test('kmsReaisOuEstimados — camião sem nenhuma leitura de KMs usa 7 500 km/mês', () => {
  const ctx = loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/orcamento.js']);
  const r = { id: 1, matricula: 'X', posicao: 'Tração Esq', tipo: 'Novo', mes_mont: ctx.somarMeses(ctx.mesAtual(), -4), kms_mont: null };
  assert.equal(ctx.kmsReaisOuEstimados(r, [r], undefined), 30000);
});
