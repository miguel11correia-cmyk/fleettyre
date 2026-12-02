// Envios ao recauchutador e faturas de serviço (js/oficina.js) — lógica pura.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAppScripts } = require('./helpers/load-app-scripts');

const carregar = () => loadAppScripts(['js/utils.js', 'js/oficina.js']);
const json = v => JSON.stringify(v);

test('erroDestinoRemix — Remix só para pneus Michelin', () => {
  const ctx = carregar();
  assert.equal(ctx.erroDestinoRemix('Remix', ['MICHELIN', 'Michelin X Multi']), null);
  assert.match(ctx.erroDestinoRemix('Remix', ['MICHELIN', 'HANKOOK']), /só para pneus Michelin \(HANKOOK/);
  assert.equal(ctx.erroDestinoRemix('Rechapar', ['HANKOOK']), null);
  assert.equal(ctx.destinoPorOmissao(['MICHELIN']), 'Remix');
  assert.equal(ctx.destinoPorOmissao(['MICHELIN', 'BRIDGESTONE']), 'Rechapar');
});

test('validarSelecaoEnvio — Remix não se mistura com outros serviços', () => {
  const ctx = carregar();
  assert.match(ctx.validarSelecaoEnvio([]), /pelo menos um/);
  assert.match(ctx.validarSelecaoEnvio([{ destino: 'Remix', marca: 'MICHELIN' }, { destino: 'Rechapar', marca: 'HANKOOK' }]), /separado/);
  assert.match(ctx.validarSelecaoEnvio([{ destino: 'Remix', marca: 'HANKOOK' }]), /não são Michelin/);
  assert.equal(ctx.validarSelecaoEnvio([{ destino: 'Rechapar', marca: 'HANKOOK' }, { destino: 'Abrir Piso', marca: 'MICHELIN' }]), null);
});

test('resumoEnvio — contagens por estado e "por faturar"', () => {
  const ctx = carregar();
  const pneus = [{}, { pronto: true }, { pronto: true, remontado: true }, { recusado: true }];
  const r = ctx.resumoEnvio({ fatura_num: null }, pneus);
  assert.equal(json([r.total, r.fornecedor, r.pronto, r.montado, r.recusado, r.porFaturar]), json([4, 1, 1, 1, 1, true]));
  assert.equal(ctx.resumoEnvio({ fatura_num: 'FT1' }, pneus).porFaturar, false);
  assert.equal(ctx.resumoEnvio({ fatura_num: null }, [{ recusado: true }]).porFaturar, false, 'só recusados: nada a faturar');
});

test('distribuirPrecosServico — preço por destino; recusados a 0; sem preço fica null', () => {
  const ctx = carregar();
  const v = ctx.distribuirPrecosServico(
    [{ destino: 'Rechapar' }, { destino: 'Abrir Piso' }, { destino: 'Rechapar', recusado: true }, { destino: 'Remix' }],
    { Rechapar: 150, 'Abrir Piso': 40 });
  assert.equal(json(v), json([150, 40, 0, null]));
});

test('deveAtualizarCustoMontagem — só sem custo ou com o valor provisório (não sobrepõe correções manuais)', () => {
  const ctx = carregar();
  assert.equal(ctx.deveAtualizarCustoMontagem(null, null), true);
  assert.equal(ctx.deveAtualizarCustoMontagem(0, 120), true);
  assert.equal(ctx.deveAtualizarCustoMontagem(120, 120), true);
  assert.equal(ctx.deveAtualizarCustoMontagem(135, 120), false);
  assert.equal(ctx.deveAtualizarCustoMontagem(135, null), false);
});

test('diasDesde', () => {
  const ctx = carregar();
  assert.equal(ctx.diasDesde('2026-12-01', '2026-12-15'), 14);
});
