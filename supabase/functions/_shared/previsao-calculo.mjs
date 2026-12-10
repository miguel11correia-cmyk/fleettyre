// ── CÁLCULO DE DESGASTE/ALERTAS/PREVISÃO (cópia para o servidor) ─────
// Cópia FIEL da lógica do frontend, para o resumo semanal por email
// (Edge Function resumo-semanal) dar exactamente os mesmos números que
// a app. Origem de cada função:
//   js/utils.js            — escIni, rastoInicial, taxaDesgaste, mesesEntre, categoriaPosicao
//   js/alertas.js          — calcularTaxasPor, misturarTaxa, taxaEstimada,
//                            kmsReaisOuEstimados, nivelDesgaste,
//                            calcularEstimativasDesgaste
//   js/reboques/alertas_r.js — LIMITES_EIXO, nivelDuracao, calcularAlertasReboques
//   js/orcamento.js        — previsão de orçamento
// Diferença única: `hoje` ('AAAA-MM') é sempre passado como parâmetro,
// em vez de mesAtual() lido por dentro.
//
// SE MUDARES A LÓGICA NUM DOS LADOS, MUDA NO OUTRO: tests/previsao-paridade.test.js
// corre as duas versões sobre os mesmos dados e falha se divergirem.
// Ficheiro .mjs (JS puro, sem tipos) para poder ser importado tanto
// pelo Deno (Edge Function) como pelo Node (testes).

export function escIni(tipo) {
  if (tipo === 'Remix')       return 14;
  if (tipo === 'Rechapado')   return 14;
  if (tipo === 'Piso Aberto') return 8;
  return 16;
}

export function rastoInicial(r) {
  const v = Number(r.rasto_inicial);
  return (r.rasto_inicial != null && r.rasto_inicial !== '' && v > 0 && v <= 25) ? v : escIni(r.tipo);
}

const TAXA_DESGASTE_MAX = 0.26;

export function taxaDesgaste(r) {
  const kmsEf = (r.kms_desmont || 0) - (r.kms_mont || 0);
  if (kmsEf <= 0) return null;
  const efinal = r.rasto_final;
  if (efinal == null || efinal < 0 || efinal > 20) return null;
  const desgaste = rastoInicial(r) - efinal;
  if (desgaste < 0) return null;
  const taxa = (desgaste / kmsEf) * 1000;
  if (taxa > TAXA_DESGASTE_MAX) return null;
  return taxa;
}

export function mesesEntre(mesInicio, mesFim) {
  if (!mesInicio || !mesFim) return 0;
  const [aI, mI] = mesInicio.split('-').map(Number);
  const [aF, mF] = mesFim.split('-').map(Number);
  return (aF - aI) * 12 + (mF - mI);
}

export function categoriaPosicao(pos) {
  if (!pos) return null;
  const partes = pos.split(' ');
  return partes[0] === 'Eixo' ? partes.slice(0, 2).join(' ') : partes[0];
}

function calcularTaxasPor(dados, chaveFn) {
  const taxas = {};
  dados.forEach(r => {
    const t = taxaDesgaste(r);
    if (t === null) return;
    const chave = chaveFn(r);
    if (!taxas[chave]) taxas[chave] = [];
    taxas[chave].push(t);
  });
  const resultado = {};
  Object.keys(taxas).forEach(k => {
    const arr = taxas[k];
    resultado[k] = { media: arr.reduce((s, v) => s + v, 0) / arr.length, n: arr.length };
  });
  return resultado;
}

const CREDIBILIDADE_TAXA_DESGASTE = 5;

function misturarTaxa(n, mediaDoNivel, estimativaMaisGeral) {
  const peso = n / (n + CREDIBILIDADE_TAXA_DESGASTE);
  return peso * mediaDoNivel + (1 - peso) * estimativaMaisGeral;
}

function taxaEstimada(r, taxasPorMTP, taxasPorMT, taxasPorM, todasTaxas) {
  const marca = r.marca    || 'DESCONHECIDA';
  const tipo  = r.tipo     || 'Novo';
  const posic = categoriaPosicao(r.posicao) || 'DESCONHECIDA';
  const FALLBACK_SECTOR = 0.08;
  const global = todasTaxas.length > 0
    ? misturarTaxa(todasTaxas.length, todasTaxas.reduce((s, v) => s + v, 0) / todasTaxas.length, FALLBACK_SECTOR)
    : FALLBACK_SECTOR;
  const porMarca = taxasPorM[marca] ? misturarTaxa(taxasPorM[marca].n, taxasPorM[marca].media, global) : global;
  const chaveMT = `${marca}|${tipo}`;
  const porMarcaTipo = taxasPorMT[chaveMT] ? misturarTaxa(taxasPorMT[chaveMT].n, taxasPorMT[chaveMT].media, porMarca) : porMarca;
  const chaveMTP = `${marca}|${tipo}|${posic}`;
  return taxasPorMTP[chaveMTP] ? misturarTaxa(taxasPorMTP[chaveMTP].n, taxasPorMTP[chaveMTP].media, porMarcaTipo) : porMarcaTipo;
}

function kmsReaisOuEstimados(pneu, todosDoCamiao, kmAtualVeiculo, hoje) {
  if (kmAtualVeiculo != null && pneu.kms_mont && kmAtualVeiculo > pneu.kms_mont) {
    return kmAtualVeiculo - pneu.kms_mont;
  }
  // 1. Sem km atual: estima-se o km atual do camião a partir das leituras
  // registadas (KMs de montagem e de desmontagem, com o mês). Parte-se da
  // leitura mais recente e somam-se os meses desde então ao ritmo
  // km/mês do camião. Antes usava-se essa leitura como se fosse o km de
  // hoje (os pneus montados antes dela ficavam com poucos km) e os pneus
  // da última montagem eram extrapolados pelo ritmo de só duas leituras
  // (podiam chegar a 0 mm) — o mesmo camião dava valores incoerentes.
  const leituras = leiturasKmCamiao(todosDoCamiao);
  const kmsMes = kmsMesCamiao(leituras);
  const mesesDesde = mes => Math.max(0, mesesEntre(mes, hoje));
  if (pneu.kms_mont && leituras.length > 0) {
    const ultima = leituras[leituras.length - 1];
    const kmEstimado = ultima.km + mesesDesde(ultima.mes) * kmsMes;
    return Math.max(0, Math.round(kmEstimado - pneu.kms_mont));
  }

  // 2. Sem KMs de montagem: meses montado × ritmo do camião.
  return Math.round(mesesDesde(pneu.mes_mont) * kmsMes);
}

// Leituras de conta-quilómetros conhecidas de um camião, por ordem de km.
function leiturasKmCamiao(registos) {
  const leituras = [];
  registos.forEach(r => {
    if (r.kms_mont > 0 && r.mes_mont) leituras.push({ km: r.kms_mont, mes: r.mes_mont });
    if (r.kms_desmont > 0 && r.mes_desmont) leituras.push({ km: r.kms_desmont, mes: r.mes_desmont });
  });
  return leituras.sort((a, b) => a.km - b.km);
}

// Ritmo km/mês do camião entre a primeira e a última leitura. Com pouco
// tempo de histórico o ritmo medido é pouco fiável (ex.: duas montagens
// com 1-2 meses de diferença), por isso mistura-se com o valor de
// referência (KM_MES_REFERENCIA) — tanto mais quanto mais curto o período.
const KM_MES_REFERENCIA = 7500;
const KM_MES_MAXIMO = 25000;
const MESES_CREDIBILIDADE_KM_MES = 12;
function kmsMesCamiao(leituras) {
  if (leituras.length < 2) return KM_MES_REFERENCIA;
  const primeira = leituras[0], ultima = leituras[leituras.length - 1];
  const meses = mesesEntre(primeira.mes, ultima.mes);
  const kms = ultima.km - primeira.km;
  if (!(meses > 0) || !(kms > 0) || kms / meses > KM_MES_MAXIMO) return KM_MES_REFERENCIA;
  const peso = meses / (meses + MESES_CREDIBILIDADE_KM_MES);
  return peso * (kms / meses) + (1 - peso) * KM_MES_REFERENCIA;
}

export function nivelDesgaste(escEstimada) {
  if (escEstimada <= 3) return 'critico';
  if (escEstimada <= 5) return 'medio';
  return 'ok';
}

export function calcularEstimativasDesgaste(data, kmAtualPorMat, hoje) {
  const taxasPorMTP = calcularTaxasPor(data, r => `${r.marca || 'DESCONHECIDA'}|${r.tipo || 'Novo'}|${categoriaPosicao(r.posicao) || 'DESCONHECIDA'}`);
  const taxasPorMT  = calcularTaxasPor(data, r => `${r.marca || 'DESCONHECIDA'}|${r.tipo || 'Novo'}`);
  const taxasPorM   = calcularTaxasPor(data, r => r.marca || 'DESCONHECIDA');
  const todasTaxas  = data.map(r => taxaDesgaste(r)).filter(t => t !== null);

  const porMat = {};
  data.forEach(r => {
    if (!porMat[r.matricula]) porMat[r.matricula] = [];
    porMat[r.matricula].push(r);
  });

  const activos = data.filter(r => !r.mes_desmont && r.mes_mont && r.kms_mont);
  const estimativas = activos.map(r => {
    const kmAtualV  = kmAtualPorMat[r.matricula];
    const kmsFeitos = kmsReaisOuEstimados(r, porMat[r.matricula] || [r], kmAtualV, hoje);
    const kmReal    = kmAtualV != null && r.kms_mont && kmAtualV > r.kms_mont;
    const taxa      = taxaEstimada(r, taxasPorMTP, taxasPorMT, taxasPorM, todasTaxas);
    const escEstimada = Math.max(0, Math.round((rastoInicial(r) - (kmsFeitos / 1000 * taxa)) * 10) / 10);
    return { ...r, kmsFeitos, kmReal, taxa, escEstimada, nivel: nivelDesgaste(escEstimada) };
  });
  estimativas.sort((a, b) => a.escEstimada - b.escEstimada);
  return estimativas;
}

export const LIMITES_EIXO = {
  1: { aviso: 12, critico: 14 },
  2: { aviso: 20, critico: 24 },
  3: { aviso: 12, critico: 14 },
  null: { aviso: 12, critico: 14 },
};

export function nivelDuracao(mesesActivo, lim) {
  if (mesesActivo >= lim.critico) return 'critico';
  if (mesesActivo >= lim.aviso)   return 'medio';
  return 'ok';
}

export function calcularAlertasReboques(data, hoje) {
  const activos = data.filter(r => !r.mes_desmont && r.mes_mont);
  return activos.map(r => {
    const meses = mesesEntre(r.mes_mont, hoje);
    const lim   = LIMITES_EIXO[r.eixo] || LIMITES_EIXO[null];
    return { ...r, mesesActivo: meses, lim, nivel: nivelDuracao(meses, lim) };
  }).sort((a, b) => b.mesesActivo - a.mesesActivo);
}

// ── Previsão de orçamento (js/orcamento.js) ─────────────────────────

const RASTO_CRITICO_MM = 3;
const HORIZONTE_ORCAMENTO_MESES = 12;
const KM_MES_FALLBACK = 7500;
const KM_MES_MIN = 2000;
const KM_MES_MAX = 25000;
const PRECO_ULTIMAS_N = 10;

export function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return Math.floor(total / 12) + '-' + String(total % 12 + 1).padStart(2, '0');
}

function normMedida(m) {
  return String(m || '').replace(/\s+/g, '').toUpperCase();
}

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
  return { mmt: resumir(niveis.mmt), mt: resumir(niveis.mt), m: resumir(niveis.m), t: resumir(niveis.t), global: todos.length ? media(todos) : null };
}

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

function mesesAteTrocaCamiao(est, hoje) {
  if (est.escEstimada <= RASTO_CRITICO_MM) return 0;
  const mesesMontado = mesesEntre(est.mes_mont, hoje);
  let kmMes = mesesMontado >= 1 ? est.kmsFeitos / mesesMontado : KM_MES_FALLBACK;
  if (!(kmMes > 0)) kmMes = KM_MES_FALLBACK;
  kmMes = Math.min(KM_MES_MAX, Math.max(KM_MES_MIN, kmMes));
  const kmAteCritico = (est.escEstimada - RASTO_CRITICO_MM) / est.taxa * 1000;
  return Math.max(0, Math.floor(kmAteCritico / kmMes));
}

export function calcularPrevisaoOrcamento(pneus, reboques, kmAtualPorMat, hoje) {
  const tabela = construirTabelaPrecos([...pneus, ...reboques]);
  const itens = [];

  calcularEstimativasDesgaste(pneus, kmAtualPorMat || {}, hoje).forEach(est => {
    const meses = mesesAteTrocaCamiao(est, hoje);
    const { preco, fonte } = precoEstimadoTroca(est, tabela);
    itens.push({
      origem: 'camiao', matricula: est.matricula, posicao: est.posicao, marca: est.marca,
      medida: est.medida, tipo: est.tipo, meses, mes: somarMeses(hoje, meses),
      atraso: est.escEstimada <= RASTO_CRITICO_MM, preco, fonte, detalhe: est.escEstimada + ' mm',
    });
  });

  calcularAlertasReboques(reboques, hoje).forEach(r => {
    const meses = Math.max(0, r.lim.critico - r.mesesActivo);
    const { preco, fonte } = precoEstimadoTroca(r, tabela);
    itens.push({
      origem: 'reboque', matricula: r.matricula, posicao: r.posicao || (r.eixo ? 'Eixo ' + r.eixo : null),
      marca: r.marca, medida: r.medida, tipo: r.tipo, meses, mes: somarMeses(hoje, meses),
      atraso: r.mesesActivo >= r.lim.critico, preco, fonte, detalhe: r.mesesActivo + ' meses',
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
    itens, meses,
    atraso: somar(itens.filter(i => i.atraso)),
    ate3: somar(noHorizonte.filter(i => i.meses < 3)),
    ate6: somar(noHorizonte.filter(i => i.meses < 6)),
    ate12: somar(noHorizonte),
    depois: itens.length - noHorizonte.length,
    valorPorFonte,
    semPrecoNenhum: tabela.global == null,
  };
}
