const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAppScripts } = require('./helpers/load-app-scripts');

function carregar() {
  return loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/reboques/alertas_r.js', 'js/orcamento.js']);
}

test('somarMeses — atravessa a mudança de ano', () => {
  const ctx = carregar();
  assert.equal(ctx.somarMeses('2026-12', 1), '2027-01');
  assert.equal(ctx.somarMeses('2026-01', 11), '2026-12');
  assert.equal(ctx.somarMeses('2026-05', 0), '2026-05');
});

test('precoEstimadoTroca — do mais específico (medida+marca+tipo) para o mais genérico', () => {
  const ctx = carregar();
  const historico = [
    { medida: '315/80 R22.5', marca: 'MICHELIN', tipo: 'Novo', custo_pneu: 500, mes_mont: '2026-01' },
    { medida: '315/80R22.5', marca: 'HANKOOK', tipo: 'Novo', custo_pneu: 300, mes_mont: '2026-02' },
    { medida: '385/65 R22.5', marca: 'MICHELIN', tipo: 'Remix', custo_pneu: 400, mes_mont: '2026-03' },
  ];
  const tabela = ctx.construirTabelaPrecos(historico);

  // Medida normalizada (espaços ignorados) + marca + tipo iguais.
  assert.deepEqual({ ...ctx.precoEstimadoTroca({ medida: '315/80R22.5', marca: 'michelin', tipo: 'Novo' }, tabela) }, { preco: 500, fonte: 'exato' });
  // Mesma medida e tipo, outra marca -> média da medida+tipo.
  assert.deepEqual({ ...ctx.precoEstimadoTroca({ medida: '315/80 R22.5', marca: 'CONTINENTAL', tipo: 'Novo' }, tabela) }, { preco: 400, fonte: 'medida' });
  // Medida desconhecida -> média do tipo (geral).
  assert.deepEqual({ ...ctx.precoEstimadoTroca({ medida: '295/80 R22.5', marca: 'X', tipo: 'Remix' }, tabela) }, { preco: 400, fonte: 'geral' });
  // Sem nenhum custo registado -> 0, fonte 'sem'.
  assert.equal(ctx.precoEstimadoTroca({ medida: 'X', tipo: 'Novo' }, ctx.construirTabelaPrecos([])).fonte, 'sem');
});

test('calcularPrevisaoOrcamento — crítico conta como em atraso; reboque entra no mês em que chega ao limite do eixo', () => {
  const ctx = carregar();
  const hoje = ctx.mesAtual();
  const mesesAtras = n => ctx.somarMeses(hoje, -n);

  const pneus = [
    // Camião com km actual conhecido: andou 150 000 km num Novo (16mm) a
    // 0.08mm/1000km (fallback) -> 16 - 12 = 4mm, ainda não crítico.
    { id: 1, matricula: 'AA', posicao: 'Direção Esq', marca: 'MICHELIN', medida: '315/80 R22.5', tipo: 'Novo', mes_mont: mesesAtras(15), kms_mont: 100000, custo_pneu: 500 },
    // Mesmo camião: 200 000 km -> 0mm, crítico -> em atraso.
    { id: 2, matricula: 'AA', posicao: 'Tração Esq', marca: 'MICHELIN', medida: '315/80 R22.5', tipo: 'Novo', mes_mont: mesesAtras(20), kms_mont: 50000, custo_pneu: 500 },
  ];
  const reboques = [
    // Eixo 1 (crítico aos 14 meses), montado há 10 -> troca daqui a 4 meses.
    { id: 10, matricula: 'R1', eixo: 1, posicao: 'Eixo 1 Esq', marca: 'HANKOOK', medida: '385/65 R22.5', tipo: 'Novo', mes_mont: mesesAtras(10), mes_desmont: null, custo_pneu: 400 },
  ];

  const p = ctx.calcularPrevisaoOrcamento(pneus, reboques, { AA: 250000 }, hoje);

  const critico = p.itens.find(i => i.posicao === 'Tração Esq');
  assert.equal(critico.atraso, true);
  assert.equal(critico.meses, 0);
  assert.equal(critico.preco, 500);

  const naoCritico = p.itens.find(i => i.posicao === 'Direção Esq');
  assert.equal(naoCritico.atraso, false);
  // 1mm de margem até aos 3mm a 0.08mm/1000km = 12 500 km; ritmo do
  // próprio pneu = 150 000 km / 15 meses = 10 000 km/mês -> 1 mês.
  assert.equal(naoCritico.meses, 1);

  const reb = p.itens.find(i => i.origem === 'reboque');
  assert.equal(reb.meses, 4);
  assert.equal(reb.mes, ctx.somarMeses(hoje, 4));

  assert.equal(p.meses.length, 12);
  assert.equal(p.meses[0].n, 1, 'mês actual: só o crítico');
  assert.equal(p.meses[4].nReboque, 1);
  assert.equal(p.atraso.n, 1);
  assert.equal(p.ate3.n, 2);
  assert.equal(p.ate6.n, 3);
  assert.equal(Math.round(p.ate12.valor), 1400);
});

test('gerarCSV — formato para o Excel em português (; e vírgula decimal, aspas quando preciso)', () => {
  const ctx = carregar();
  const csv = ctx.gerarCSV(['Nome', 'Valor'], [['A; B', 12.5], ['Diz "olá"', 3], [null, undefined]]);
  assert.equal(csv, 'Nome;Valor\r\n"A; B";12,5\r\n"Diz ""olá""";3\r\n;');
});

test('previsaoParaVista — camiões/reboques recalculam os totais só com essa frota; unificada fica igual', () => {
  const ctx = carregar();
  const hoje = ctx.mesAtual();
  const atras = n => ctx.somarMeses(hoje, -n);
  const pneus = [
    { id: 1, matricula: 'AA', posicao: 'Tração Esq', marca: 'MICHELIN', medida: '315/80 R22.5', tipo: 'Novo', mes_mont: atras(20), kms_mont: 50000, custo_pneu: 500 },
  ];
  const reboques = [
    { id: 10, matricula: 'R1', eixo: 1, posicao: 'Eixo 1 Esq', marca: 'HANKOOK', medida: '385/65 R22.5', tipo: 'Novo', mes_mont: atras(10), mes_desmont: null, custo_pneu: 400 },
  ];
  const p = ctx.calcularPrevisaoOrcamento(pneus, reboques, { AA: 250000 }, hoje);

  assert.equal(ctx.previsaoParaVista(p, 'unificada'), p);
  const cam = ctx.previsaoParaVista(p, 'camioes');
  const reb = ctx.previsaoParaVista(p, 'reboques');
  assert.equal(cam.itens.length, 1);
  assert.equal(cam.itens[0].origem, 'camiao');
  assert.equal(Math.round(cam.ate12.valor), 500);
  assert.equal(reb.itens[0].origem, 'reboque');
  assert.equal(Math.round(reb.ate12.valor), 400);
  assert.equal(cam.ate12.n + reb.ate12.n, p.ate12.n, 'as duas vistas somam a unificada');
  assert.equal(reb.meses[4].nReboque, 1);
  assert.equal(cam.meses[4].n, 0);
});
