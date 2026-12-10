// A Edge Function resumo-semanal usa uma cópia do cálculo de desgaste/
// alertas/previsão (supabase/functions/_shared/previsao-calculo.mjs),
// porque corre no servidor e o código do frontend são scripts globais
// do browser. Este teste garante que as duas versões dão SEMPRE os
// mesmos resultados — se alguém mudar a lógica só num dos lados, falha.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadAppScripts } = require('./helpers/load-app-scripts');

// Gerador pseudo-aleatório determinístico (os dados são sempre os mesmos).
function rng(seed) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

function gerarFrota(hoje, somarMeses) {
  const r = rng(42);
  const escolher = arr => arr[Math.floor(r() * arr.length)];
  const marcas = ['MICHELIN', 'HANKOOK', 'CONTINENTAL', 'BRIDGESTONE'];
  const tipos = ['Novo', 'Novo', 'Remix', 'Rechapado', 'Piso Aberto'];
  const posicoes = ['Direção Esq', 'Direção Dir', 'Tração Esquerda Exterior', 'Tração Direita Interior', 'Pusher Esq'];
  const medidas = ['315/80 R22.5', '315/70R22.5', '385/65 R22.5'];
  const pneus = [];
  let id = 1;
  for (let v = 0; v < 12; v++) {
    const mat = 'AA-' + String(v).padStart(2, '0') + '-ZZ';
    for (let k = 0; k < 8; k++) {
      const mesesAtras = 1 + Math.floor(r() * 40);
      const kmsMont = Math.floor(r() * 800000);
      const desmont = r() < 0.4;
      pneus.push({
        id: id++, matricula: mat, posicao: escolher(posicoes), marca: escolher(marcas), tipo: escolher(tipos),
        medida: escolher(medidas), mes_mont: somarMeses(hoje, -mesesAtras), kms_mont: kmsMont,
        custo_pneu: r() < 0.3 ? Math.round(300 + r() * 300) : null,
        mes_desmont: desmont ? somarMeses(hoje, -Math.floor(mesesAtras / 2)) : null,
        kms_desmont: desmont ? kmsMont + Math.floor(40000 + r() * 150000) : null,
        rasto_final: desmont && r() < 0.8 ? Math.round(r() * 10 * 10) / 10 : null,
      });
    }
  }
  // Camiões com 1 só pneu (sem outros KMs conhecidos -> fallback 7500 km/mês)
  // e com 2 pneus montados em alturas diferentes (-> média km/mês entre montagens).
  for (let v = 0; v < 4; v++) {
    pneus.push({ id: id++, matricula: 'SO-' + v, posicao: escolher(posicoes), marca: escolher(marcas), tipo: escolher(tipos),
      medida: escolher(medidas), mes_mont: somarMeses(hoje, -(3 + v * 5)), kms_mont: 100000 + v, custo_pneu: null, mes_desmont: null });
    pneus.push({ id: id++, matricula: 'DOIS-' + v, posicao: 'Direção Esq', marca: 'MICHELIN', tipo: 'Novo', medida: medidas[0],
      mes_mont: somarMeses(hoje, -(20 + v)), kms_mont: 300000, custo_pneu: 500, mes_desmont: somarMeses(hoje, -10), kms_desmont: 300000 });
    pneus.push({ id: id++, matricula: 'DOIS-' + v, posicao: 'Direção Dir', marca: 'MICHELIN', tipo: 'Novo', medida: medidas[0],
      mes_mont: somarMeses(hoje, -(10 + v)), kms_mont: 300000 + 90000 * (v + 1), custo_pneu: null, mes_desmont: null });
  }
  // Pneus que voltaram do stock com rasto registado à montagem (e um
  // deles já desmontado de novo, para entrar no cálculo da taxa).
  pneus.push({ id: id++, matricula: 'AA-01-ZZ', posicao: 'Tração Esq', marca: 'MICHELIN', tipo: 'Novo', medida: medidas[0],
    mes_mont: somarMeses(hoje, -6), kms_mont: 500000, rasto_inicial: 8, custo_pneu: null, mes_desmont: null });
  pneus.push({ id: id++, matricula: 'AA-02-ZZ', posicao: 'Direção Esq', marca: 'HANKOOK', tipo: 'Novo', medida: medidas[0],
    mes_mont: somarMeses(hoje, -12), kms_mont: 200000, rasto_inicial: 9.5, custo_pneu: 450,
    mes_desmont: somarMeses(hoje, -2), kms_desmont: 280000, rasto_final: 3 });
  const reboques = [];
  for (let v = 0; v < 8; v++) {
    for (let k = 0; k < 6; k++) {
      const eixo = escolher([1, 2, 3, null]);
      const mesesAtras = Math.floor(r() * 30);
      reboques.push({
        id: id++, matricula: 'R-' + v, eixo, posicao: eixo ? 'Eixo ' + eixo + ' Esq' : null, marca: escolher(marcas),
        tipo: escolher(tipos), medida: '385/65 R22.5', mes_mont: somarMeses(hoje, -mesesAtras),
        mes_desmont: r() < 0.2 ? somarMeses(hoje, -1) : null, custo_pneu: r() < 0.3 ? Math.round(300 + r() * 200) : null,
      });
    }
  }
  const kmAtual = { 'AA-00-ZZ': 900000, 'AA-03-ZZ': 950000 };
  return { pneus, reboques, kmAtual };
}

test('previsao-calculo.mjs (servidor) dá exactamente os mesmos resultados que o frontend', async () => {
  const servidor = await import(pathToFileURL(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'previsao-calculo.mjs')).href);
  const ctx = loadAppScripts(['js/utils.js', 'js/alertas.js', 'js/reboques/alertas_r.js', 'js/orcamento.js']);
  const hoje = ctx.mesAtual();
  const { pneus, reboques, kmAtual } = gerarFrota(hoje, ctx.somarMeses);

  const json = v => JSON.stringify(v);
  assert.equal(json(servidor.calcularEstimativasDesgaste(pneus, kmAtual, hoje)), json(ctx.calcularEstimativasDesgaste(pneus, kmAtual)), 'estimativas de desgaste (camiões)');
  assert.equal(json(servidor.calcularAlertasReboques(reboques, hoje)), json(ctx.calcularAlertasReboques(reboques)), 'alertas de reboques');
  assert.equal(json(servidor.calcularPrevisaoOrcamento(pneus, reboques, kmAtual, hoje)), json(ctx.calcularPrevisaoOrcamento(pneus, reboques, kmAtual, hoje)), 'previsão de orçamento');
});
