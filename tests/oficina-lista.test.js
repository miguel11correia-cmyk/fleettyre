// Oficina no Stock (js/oficina-lista.js): etapas, filtros, grupos para
// preparar envios e as linhas de cada etapa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAppScripts } = require('./helpers/load-app-scripts');
const { criarDomStub } = require('./helpers/dom-stub');

const carregar = () => loadAppScripts(
  ['js/utils.js', 'js/frota.js', 'js/compras.js', 'js/pdf-anexo.js', 'js/stock.js', 'js/oficina.js', 'js/oficina-lista.js'],
  { document: criarDomStub().document }
);

const p = (id, extra) => ({ id, _tabela: 'pneus', matricula: 'AA-' + id, posicao: 'Tração Esq', marca: 'MICHELIN', medida: '315/70', destino: 'Remix', pronto: false, envio_id: null, ...extra });

test('etapaOficina / contarEtapasOficina — por tratar, no fornecedor, prontos', () => {
  const ctx = carregar();
  const pneus = [p(1), p(2, { envio_id: 7 }), p(3, { pronto: true }), p(4, { pronto: true, envio_id: 7 })];
  assert.equal(JSON.stringify(pneus.map(ctx.etapaOficina)), JSON.stringify(['tratar', 'fornecedor', 'prontos', 'prontos']));
  assert.equal(JSON.stringify(ctx.contarEtapasOficina(pneus)), JSON.stringify({ tratar: 1, fornecedor: 1, prontos: 2 }));
});

test('filtrarOficina — pesquisa sem acentos/maiúsculas em vários campos e filtros exatos', () => {
  const ctx = carregar();
  const pneus = [
    p(1, { matricula: 'AO-73-QQ', mat_pneu: 'HLZ22889B' }),
    p(2, { marca: 'CONTINENTAL', medida: '385/65', destino: 'Rechapar', posicao: 'Direção Drt' }),
    p(3, { destino: 'Abrir Piso' }),
  ];
  assert.equal(JSON.stringify(ctx.filtrarOficina(pneus, { q: 'ao-73', destino: '', marca: '', medida: '' }).map(x => x.id)), JSON.stringify([1]));
  assert.equal(JSON.stringify(ctx.filtrarOficina(pneus, { q: 'hlz2', destino: '', marca: '', medida: '' }).map(x => x.id)), JSON.stringify([1]));
  assert.equal(JSON.stringify(ctx.filtrarOficina(pneus, { q: 'direcao continental', destino: '', marca: '', medida: '' }).map(x => x.id)), JSON.stringify([2]));
  assert.equal(JSON.stringify(ctx.filtrarOficina(pneus, { q: '', destino: 'Abrir Piso', marca: '', medida: '' }).map(x => x.id)), JSON.stringify([3]));
  assert.equal(JSON.stringify(ctx.filtrarOficina(pneus, { q: '', destino: '', marca: 'MICHELIN', medida: '315/70' }).map(x => x.id)), JSON.stringify([1, 3]));
});

test('gruposEnvioOficina — destino · marca · medida, do maior para o menor; Stock fica de fora (não vai a envio)', () => {
  const ctx = carregar();
  const pneus = [p(1), p(2), p(3), p(4, { destino: 'Rechapar', marca: 'HANKOOK' }), p(5, { destino: 'Stock' }), p(6, { destino: 'Stock' })];
  const g = ctx.gruposEnvioOficina(pneus);
  assert.equal(JSON.stringify(g.map(x => [x.destino, x.marca, x.pneus.length])), JSON.stringify([['Remix', 'MICHELIN', 3], ['Rechapar', 'HANKOOK', 1]]));
});

test('linhaTratarOficina — Remix/Rechapar só por envio (caixa, sem Pronto); Abrir Piso tem os dois; Stock só Pronto', () => {
  const ctx = carregar();
  for (const destino of ['Remix', 'Rechapar']) {
    const h = ctx.linhaTratarOficina(p(1, { destino }));
    assert.match(h, /oficina-chk/, destino + ': caixa para o envio');
    assert.doesNotMatch(h, /abrirProntoOficina/, destino + ': sem Pronto direto');
  }
  const piso = ctx.linhaTratarOficina(p(1, { destino: 'Abrir Piso' }));
  assert.match(piso, /oficina-chk/);
  assert.match(piso, /abrirProntoOficina/);
  const stock = ctx.linhaTratarOficina(p(1, { destino: 'Stock' }));
  assert.doesNotMatch(stock, /oficina-chk/);
  assert.match(stock, /abrirProntoOficina/);
  for (const h of [piso, stock]) assert.equal((h.match(/<span/g) || []).length, (h.match(/<\/span>/g) || []).length, 'HTML equilibrado');
});

test('texto vindo do utilizador passa por escapeHtml nas linhas', () => {
  const ctx = carregar();
  const h = ctx.linhaTratarOficina(p(1, { matricula: '<img src=x>', marca: '<b>' }));
  assert.doesNotMatch(h, /<img src=x>/);
  assert.doesNotMatch(h, /<b>MICHELIN|<b>\s/);
});
