// ── PREVISÃO DE ORÇAMENTO (Compras) ─────────────────────────────────
// Quantos pneus vão ter de ser trocados nos próximos 12 meses e quanto
// isso deve custar, a partir do que a app já sabe de cada pneu activo:
//   - Camiões: rasto estimado e taxa de desgaste (mesma cascata dos
//     Alertas — calcularEstimativasDesgaste, js/alertas.js) + ritmo de
//     km/mês do próprio pneu → meses até chegar ao rasto crítico (3mm).
//   - Reboques: meses montado vs. limite crítico do próprio eixo
//     (calcularAlertasReboques, js/reboques/alertas_r.js).
// Pneus que já estão em nível crítico contam como "em atraso" (troca
// no mês actual). O preço de cada troca é estimado a partir das compras
// registadas (ver precoEstimadoTroca) — só o pneu, sem mão de obra.

const RASTO_CRITICO_MM = 3;
const HORIZONTE_ORCAMENTO_MESES = 12;
const KM_MES_FALLBACK = 7500;
const KM_MES_MIN = 2000;
const KM_MES_MAX = 25000;
// Nº de compras mais recentes usadas para a média de preço de cada nível.
const PRECO_ULTIMAS_N = 10;

// 'AAAA-MM' + n meses → 'AAAA-MM'
function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return Math.floor(total / 12) + '-' + String(total % 12 + 1).padStart(2, '0');
}

function normMedida(m) {
  return String(m || '').replace(/\s+/g, '').toUpperCase();
}

// Tabela de preços a partir de todos os registos com custo (camiões e
// reboques juntos — o preço de uma medida é o mesmo seja qual for o
// destino). Cada nível guarda a média das últimas PRECO_ULTIMAS_N compras.
function construirTabelaPrecos(registos) {
  const comCusto = registos
    .filter(r => Number(r.custo_pneu) > 0)
    .sort((a, b) => String(b.mes_mont || '').localeCompare(String(a.mes_mont || '')));

  const niveis = { mmt: {}, mt: {}, m: {}, t: {} };
  const todos = [];
  const juntar = (mapa, chave, v) => {
    if (!mapa[chave]) mapa[chave] = [];
    if (mapa[chave].length < PRECO_ULTIMAS_N) mapa[chave].push(v);
  };
  comCusto.forEach(r => {
    const v = Number(r.custo_pneu);
    const med = normMedida(r.medida);
    const tipo = r.tipo || 'Novo';
    const marca = (r.marca || '').toUpperCase();
    if (med) {
      juntar(niveis.mmt, med + '|' + marca + '|' + tipo, v);
      juntar(niveis.mt, med + '|' + tipo, v);
      juntar(niveis.m, med, v);
    }
    juntar(niveis.t, tipo, v);
    if (todos.length < PRECO_ULTIMAS_N * 5) todos.push(v);
  });

  const media = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
  const resumir = mapa => Object.fromEntries(Object.entries(mapa).map(([k, arr]) => [k, media(arr)]));
  return {
    mmt: resumir(niveis.mmt),
    mt: resumir(niveis.mt),
    m: resumir(niveis.m),
    t: resumir(niveis.t),
    global: todos.length ? media(todos) : null,
  };
}

// Preço estimado de trocar este pneu por um equivalente, do mais
// específico para o mais genérico. `fonte` diz quão fiável é:
//   'exato'  — mesma medida, marca e tipo
//   'medida' — mesma medida (qualquer marca)
//   'geral'  — média do tipo ou da frota (pouco fiável)
function precoEstimadoTroca(r, tabela) {
  const med = normMedida(r.medida);
  const tipo = r.tipo || 'Novo';
  const marca = (r.marca || '').toUpperCase();
  if (med && tabela.mmt[med + '|' + marca + '|' + tipo] != null) return { preco: tabela.mmt[med + '|' + marca + '|' + tipo], fonte: 'exato' };
  if (med && tabela.mt[med + '|' + tipo] != null) return { preco: tabela.mt[med + '|' + tipo], fonte: 'medida' };
  if (med && tabela.m[med] != null) return { preco: tabela.m[med], fonte: 'medida' };
  if (tabela.t[tipo] != null) return { preco: tabela.t[tipo], fonte: 'geral' };
  if (tabela.global != null) return { preco: tabela.global, fonte: 'geral' };
  return { preco: 0, fonte: 'sem' };
}

// Meses até um pneu de camião chegar ao rasto crítico.
function mesesAteTrocaCamiao(est, hoje) {
  if (est.escEstimada <= RASTO_CRITICO_MM) return 0;
  const mesesMontado = mesesEntre(est.mes_mont, hoje);
  let kmMes = mesesMontado >= 1 ? est.kmsFeitos / mesesMontado : KM_MES_FALLBACK;
  if (!(kmMes > 0)) kmMes = KM_MES_FALLBACK;
  kmMes = Math.min(KM_MES_MAX, Math.max(KM_MES_MIN, kmMes));
  const kmAteCritico = (est.escEstimada - RASTO_CRITICO_MM) / est.taxa * 1000;
  return Math.max(0, Math.floor(kmAteCritico / kmMes));
}

// pneus/reboques: todos os registos (activos e históricos) de cada
// tabela; kmAtualPorMat: km actual por matrícula (telemetria); hoje:
// 'AAAA-MM' (normalmente mesAtual()).
function calcularPrevisaoOrcamento(pneus, reboques, kmAtualPorMat, hoje) {
  const tabela = construirTabelaPrecos([...pneus, ...reboques]);
  const itens = [];

  calcularEstimativasDesgaste(pneus, kmAtualPorMat || {}).forEach(est => {
    const meses = mesesAteTrocaCamiao(est, hoje);
    const { preco, fonte } = precoEstimadoTroca(est, tabela);
    itens.push({
      origem: 'camiao', matricula: est.matricula, posicao: est.posicao, marca: est.marca,
      medida: est.medida, tipo: est.tipo, meses, mes: somarMeses(hoje, meses),
      atraso: est.escEstimada <= RASTO_CRITICO_MM, preco, fonte,
      detalhe: est.escEstimada + ' mm',
    });
  });

  calcularAlertasReboques(reboques).forEach(r => {
    const meses = Math.max(0, r.lim.critico - r.mesesActivo);
    const { preco, fonte } = precoEstimadoTroca(r, tabela);
    itens.push({
      origem: 'reboque', matricula: r.matricula, posicao: r.posicao || (r.eixo ? 'Eixo ' + r.eixo : null),
      marca: r.marca, medida: r.medida, tipo: r.tipo, meses, mes: somarMeses(hoje, meses),
      atraso: r.mesesActivo >= r.lim.critico, preco, fonte,
      detalhe: r.mesesActivo + ' meses',
    });
  });

  itens.sort((a, b) => a.meses - b.meses || String(a.matricula).localeCompare(String(b.matricula)));

  const noHorizonte = itens.filter(i => i.meses < HORIZONTE_ORCAMENTO_MESES);
  const meses = Array.from({ length: HORIZONTE_ORCAMENTO_MESES }, (_, i) => ({
    mes: somarMeses(hoje, i), n: 0, valor: 0, nCamiao: 0, nReboque: 0,
  }));
  noHorizonte.forEach(i => {
    const m = meses[i.meses];
    m.n++;
    m.valor += i.preco;
    if (i.origem === 'camiao') m.nCamiao++; else m.nReboque++;
  });

  const somar = lista => ({ n: lista.length, valor: lista.reduce((s, i) => s + i.preco, 0) });
  const valorPorFonte = { exato: 0, medida: 0, geral: 0, sem: 0 };
  noHorizonte.forEach(i => { valorPorFonte[i.fonte] += i.preco; });

  return {
    itens,
    meses,
    atraso: somar(itens.filter(i => i.atraso)),
    ate3: somar(noHorizonte.filter(i => i.meses < 3)),
    ate6: somar(noHorizonte.filter(i => i.meses < 6)),
    ate12: somar(noHorizonte),
    depois: itens.length - noHorizonte.length,
    valorPorFonte,
    semPrecoNenhum: tabela.global == null,
  };
}

// Vista da previsão só com camiões ou só com reboques ('unificada' devolve
// tudo). Recalcula os totais a partir dos itens da previsão completa — os
// preços continuam a vir das compras das duas frotas (a mesma medida
// custa o mesmo seja qual for o destino).
function previsaoParaVista(p, vista) {
  if (!p || vista === 'unificada' || !vista) return p;
  const origem = vista === 'reboques' ? 'reboque' : 'camiao';
  const itens = p.itens.filter(i => i.origem === origem);
  const noHorizonte = itens.filter(i => i.meses < HORIZONTE_ORCAMENTO_MESES);
  const meses = p.meses.map(m => ({ mes: m.mes, n: 0, valor: 0, nCamiao: 0, nReboque: 0 }));
  noHorizonte.forEach(i => {
    const m = meses[i.meses];
    m.n++;
    m.valor += i.preco;
    if (i.origem === 'camiao') m.nCamiao++; else m.nReboque++;
  });
  const somar = lista => ({ n: lista.length, valor: lista.reduce((s, i) => s + i.preco, 0) });
  const valorPorFonte = { exato: 0, medida: 0, geral: 0, sem: 0 };
  noHorizonte.forEach(i => { valorPorFonte[i.fonte] += i.preco; });
  return {
    itens, meses,
    atraso: somar(itens.filter(i => i.atraso)),
    ate3: somar(noHorizonte.filter(i => i.meses < 3)),
    ate6: somar(noHorizonte.filter(i => i.meses < 6)),
    ate12: somar(noHorizonte),
    depois: itens.length - noHorizonte.length,
    valorPorFonte,
    semPrecoNenhum: p.semPrecoNenhum,
  };
}

// ── RENDER ──────────────────────────────────────────────────────────

let previsaoOrcamento = null;
let orcamentoVista = 'unificada'; // 'unificada' | 'camioes' | 'reboques'

const ORCAMENTO_VISTA_LABEL = { unificada: 'Camiões e reboques', camioes: 'Camiões', reboques: 'Reboques' };

function escolherVistaOrcamento(v) {
  orcamentoVista = v;
  renderPrevisaoOrcamento();
}

const FONTE_PRECO_LABEL = { exato: 'mesma medida, marca e tipo', medida: 'mesma medida', geral: 'média geral', sem: 'sem preço' };

// Euros sem cêntimos e com o separador de milhares da app (fmt) —
// num orçamento a 12 meses os cêntimos só fazem ruído.
function fmtEurInteiro(n) {
  return '€\u202f' + fmt(Math.round(n || 0));
}

function rotuloMes(mes) {
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const [a, m] = mes.split('-').map(Number);
  return nomes[m - 1] + ' ' + String(a).slice(2);
}

async function loadPrevisaoOrcamento(pneus, reboques) {
  const { data: veiculos } = await sb.from('veiculos').select('matricula, km_atual').eq('empresa_id', currentEmpresaId);
  const kmAtualPorMat = {};
  (veiculos || []).forEach(v => { if (v.km_atual != null) kmAtualPorMat[v.matricula] = v.km_atual; });
  previsaoOrcamento = calcularPrevisaoOrcamento(pneus, reboques, kmAtualPorMat, mesAtual());
  renderPrevisaoOrcamento();
}

function renderPrevisaoOrcamento() {
  const p = previsaoParaVista(previsaoOrcamento, orcamentoVista);
  if (!p) return;
  const cab = document.getElementById('orc-print-vista');
  if (cab) cab.textContent = ' · ' + (ORCAMENTO_VISTA_LABEL[orcamentoVista] || '');
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  const plural = n => n + (n === 1 ? ' pneu' : ' pneus');

  set('orc-atraso-v', fmtEurInteiro(p.atraso.valor));
  set('orc-atraso-s', plural(p.atraso.n) + ' já em nível crítico');
  set('orc-3-v', fmtEurInteiro(p.ate3.valor));
  set('orc-3-s', plural(p.ate3.n) + ' (inclui em atraso)');
  set('orc-6-v', fmtEurInteiro(p.ate6.valor));
  set('orc-6-s', plural(p.ate6.n));
  set('orc-12-v', fmtEurInteiro(p.ate12.valor));
  set('orc-12-s', plural(p.ate12.n) + (p.depois ? ' · ' + p.depois + ' só depois' : ''));

  mkChart('c-orcamento', 'bar', p.meses.map(m => rotuloMes(m.mes)), p.meses.map(m => Math.round(m.valor)), p.meses.map((m, i) => i === 0 ? '#E7101A' : '#9a9893'), {
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: ctx => {
        const m = p.meses[ctx.dataIndex];
        return fmtEurInteiro(m.valor) + ' · ' + m.n + ' pneus (' + m.nCamiao + ' camião, ' + m.nReboque + ' reboque)';
      } } },
    },
  });

  // Fiabilidade da estimativa de preço — a maioria dos pneus não tem
  // custo registado, por isso mostra-se quanto do valor vem de compras
  // comparáveis e quanto é média genérica.
  const total = p.ate12.valor || 1;
  const pct = k => Math.round(p.valorPorFonte[k] / total * 100);
  const nota = document.getElementById('orc-nota');
  if (nota) {
    nota.textContent = p.semPrecoNenhum
      ? 'Sem custos registados: não é possível estimar valores.'
      : `Preço estimado: ${pct('exato') + pct('medida')}% com base em compras da mesma medida, ${pct('geral')}% por média geral.`;
  }

  const lista = document.getElementById('orc-lista-print');
  if (lista) {
    const itens = p.itens.filter(i => i.meses < HORIZONTE_ORCAMENTO_MESES);
    lista.innerHTML = '<table style="margin-top:8px"><thead><tr><th>Quando</th><th>Matrícula</th><th>Posição</th><th>Marca</th><th>Medida</th><th>Tipo</th><th>Estado</th><th style="text-align:right">Preço est.</th></tr></thead><tbody>'
      + itens.map(i => '<tr><td>' + (i.atraso ? 'em atraso' : rotuloMes(i.mes)) + '</td><td>' + escapeHtml(i.matricula) + ' (' + (i.origem === 'camiao' ? 'camião' : 'reboque') + ')</td><td>'
        + (escapeHtml(i.posicao) || '—') + '</td><td>' + (escapeHtml(i.marca) || '—') + '</td><td>' + (escapeHtml(i.medida) || '—') + '</td><td>' + (escapeHtml(i.tipo) || '—')
        + '</td><td>' + escapeHtml(i.detalhe) + '</td><td style="text-align:right">' + (i.preco ? fmtEur(i.preco) : '—') + '</td></tr>').join('')
      + '</tbody></table>';
  }
}

function exportarPrevisaoOrcamento() {
  const p = previsaoParaVista(previsaoOrcamento, orcamentoVista);
  if (!p) return;
  const sufixo = orcamentoVista === 'unificada' ? '' : '-' + orcamentoVista;
  exportarCSV('previsao-orcamento' + sufixo + '-' + mesAtual() + '.csv',
    ['Mês previsto', 'Em atraso', 'Matrícula', 'Camião/Reboque', 'Posição', 'Marca', 'Medida', 'Tipo', 'Estado actual', 'Preço estimado (€)', 'Base do preço'],
    p.itens.filter(i => i.meses < HORIZONTE_ORCAMENTO_MESES).map(i => [
      i.mes, i.atraso ? 'sim' : 'não', i.matricula, i.origem === 'camiao' ? 'Camião' : 'Reboque', i.posicao || '',
      i.marca || '', i.medida || '', i.tipo || '', i.detalhe, Math.round(i.preco * 100) / 100, FONTE_PRECO_LABEL[i.fonte],
    ]));
}
