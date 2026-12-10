// ── ALERTAS ──────────────────────────────────────────────

// Marca os KMs/leituras que vêm da telemetria (GPS), não de registo manual.
const ICON_TELEMETRIA = '<span class="ico-telemetria" title="Via telemetria"><svg viewBox="0 0 24 24"><use href="#icon-telemetria"/></svg></span>';

// Agrupa a taxa de desgaste (mm/1000km) de registos históricos por uma
// chave à escolha — devolve a média E o nº de registos de cada chave,
// já que taxaEstimada usa o nº de registos para decidir o quanto
// confiar nessa média (ver CREDIBILIDADE_TAXA_DESGASTE).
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

// Nº de registos a partir do qual a média de um nível (ex: só uma
// marca) passa a pesar tanto quanto a estimativa do nível mais geral a
// seguir — com menos registos do que isto, a mistura fica sobretudo
// presa ao nível mais geral (mais fiável, por ter mais dados); com
// muitos mais, aproxima-se da média desse nível específico. Evita que
// um único registo atípico (ex: um pneu furado, saído cedo) domine por
// completo uma combinação marca+tipo+posição só porque é a mais
// específica disponível — ver README, "Cálculos".
const CREDIBILIDADE_TAXA_DESGASTE = 5;

// Mistura a média de um nível (com `n` registos) com a estimativa do
// nível mais geral a seguir, pesada por quanto esse `n` se aproxima de
// CREDIBILIDADE_TAXA_DESGASTE — nunca troca de repente de um extremo
// para o outro, só desliza gradualmente à medida que `n` cresce.
function misturarTaxa(n, mediaDoNivel, estimativaMaisGeral) {
  const peso = n / (n + CREDIBILIDADE_TAXA_DESGASTE);
  return peso * mediaDoNivel + (1 - peso) * estimativaMaisGeral;
}

// Cascata de fallback pesada por confiança, da estimativa mais
// específica para a mais genérica: marca+tipo+posição → marca+tipo →
// marca → média global → constante fixa do sector (0.08mm/1000km).
// Cada nível mistura-se com o nível mais geral a seguir (nunca
// directamente com a constante fixa, a não ser que não haja dados
// nenhuns em lado nenhum) pesado pelo seu próprio nº de registos — ao
// contrário da versão antiga, que confiava cegamente no primeiro nível
// com pelo menos 1 registo, ficando cada vez mais preciso à medida que
// há mais histórico em vez de poder piorar com uma amostra pequena.
function taxaEstimada(r, taxasPorMTP, taxasPorMT, taxasPorM, todasTaxas) {
  const marca = r.marca    || 'DESCONHECIDA';
  const tipo  = r.tipo     || 'Novo';
  const posic = categoriaPosicao(r.posicao) || 'DESCONHECIDA';
  const FALLBACK_SECTOR = 0.08;

  const global = todasTaxas.length > 0
    ? misturarTaxa(todasTaxas.length, todasTaxas.reduce((s, v) => s + v, 0) / todasTaxas.length, FALLBACK_SECTOR)
    : FALLBACK_SECTOR;

  const porMarca = taxasPorM[marca]
    ? misturarTaxa(taxasPorM[marca].n, taxasPorM[marca].media, global)
    : global;

  const chaveMT = `${marca}|${tipo}`;
  const porMarcaTipo = taxasPorMT[chaveMT]
    ? misturarTaxa(taxasPorMT[chaveMT].n, taxasPorMT[chaveMT].media, porMarca)
    : porMarca;

  const chaveMTP = `${marca}|${tipo}|${posic}`;
  return taxasPorMTP[chaveMTP]
    ? misturarTaxa(taxasPorMTP[chaveMTP].n, taxasPorMTP[chaveMTP].media, porMarcaTipo)
    : porMarcaTipo;
}

function kmsReaisOuEstimados(pneu, todosDoCamiao, kmAtualVeiculo) {
  // 0. Km atual real do veículo (integração Cartrack), quando existe —
  // substitui as estimativas abaixo por um valor conhecido em vez de
  // inferido. Sem esta informação (veículo ou frota sem integração),
  // segue-se exactamente a lógica antiga sem qualquer alteração.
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
  const mesesDesde = mes => Math.max(0, mesesEntre(mes, mesAtual()));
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

function nivelDesgaste(escEstimada) {
  if (escEstimada <= 3) return 'critico';
  if (escEstimada <= 5) return 'medio';
  return 'ok';
}

const ALERTAS_NIVEL_INFO = {
  critico: { label: 'crítico', badgeCls: 'b-alert', tituloIcone: '🔴', tituloTxt: 'Veículos com pneus críticos' },
  medio:   { label: 'médio',   badgeCls: 'b-warn',  tituloIcone: '🟡', tituloTxt: 'Veículos com pneus em atenção' },
  ok:      { label: 'ok',      badgeCls: 'b-ok',    tituloIcone: '🟢', tituloTxt: 'Veículos com pneus em bom estado' },
};

let alertasFiltro = 'critico';
let alertasPorVeiculo = [];
let alertasEstimativas = [];

// Exporta para Excel todos os pneus activos com o rasto estimado,
// do mais gasto para o menos gasto (a mesma ordem da tabela completa).
function exportarAlertas() {
  exportarCSV('alertas-camioes-' + mesAtual() + '.csv',
    ['Matrícula', 'Posição', 'Marca', 'Medida', 'Tipo', 'Montado em', 'KMs efectuados', 'KMs via telemetria', 'Rasto estimado (mm)', 'Nível', 'Taxa (mm/1000km)'],
    alertasEstimativas.map(r => [
      r.matricula, r.posicao || '', r.marca || '', r.medida || '', r.tipo || '', r.mes_mont || '',
      r.kmsFeitos, r.kmReal ? 'sim' : 'não', r.escEstimada, ALERTAS_NIVEL_INFO[r.nivel].label, Math.round(r.taxa * 1000) / 1000,
    ]));
}

// Estimativa de rasto actual de cada pneu activo, pela mesma cascata
// usada em toda a app (ver taxaEstimada/kmsReaisOuEstimados). Extraído de
// loadAlertas() para ser reutilizável — o Dashboard usa a mesma função,
// em vez de uma contagem diferente, para que o número de alertas nunca
// mude consoante a página onde é mostrado.
function calcularEstimativasDesgaste(data, kmAtualPorMat) {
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
    const kmsFeitos = kmsReaisOuEstimados(r, porMat[r.matricula] || [r], kmAtualV);
    const kmReal    = kmAtualV != null && r.kms_mont && kmAtualV > r.kms_mont;
    const taxa      = taxaEstimada(r, taxasPorMTP, taxasPorMT, taxasPorM, todasTaxas);
    const escInicial = rastoInicial(r);
    const escEstimada = Math.max(0, Math.round((escInicial - (kmsFeitos / 1000 * taxa)) * 10) / 10);
    const nivel = nivelDesgaste(escEstimada);
    return { ...r, kmsFeitos, kmReal, taxa, escEstimada, nivel };
  });

  estimativas.sort((a, b) => a.escEstimada - b.escEstimada);
  return estimativas;
}

async function loadAlertas() {
  loading(true);
  const [{ data, error }, { data: veiculosData }] = await Promise.all([
    fetchAllRows(() => sb.from('pneus').select('*').eq('empresa_id', currentEmpresaId).order('id')),
    sb.from('veiculos').select('matricula, km_atual').eq('empresa_id', currentEmpresaId),
  ]);
  loading(false);
  if (error || !data) return;

  const kmAtualPorMat = {};
  (veiculosData || []).forEach(v => { if (v.km_atual != null) kmAtualPorMat[v.matricula] = v.km_atual; });

  const estimativas = calcularEstimativasDesgaste(data, kmAtualPorMat);
  alertasEstimativas = estimativas;

  const criticos = estimativas.filter(r => r.nivel === 'critico');
  const medios   = estimativas.filter(r => r.nivel === 'medio');
  const oks      = estimativas.filter(r => r.nivel === 'ok');

  // Badge da barra lateral — nº de veículos com pelo menos um pneu
  // crítico, não o nº de pneus (evita um número grande e pouco legível).
  const veiculosCriticos = new Set(criticos.map(r => r.matricula)).size;
  const badge = document.getElementById('badge-alertas');
  badge.textContent = veiculosCriticos;
  badge.classList.toggle('hidden', veiculosCriticos === 0);
  document.getElementById('k-alerts').textContent = criticos.length;

  // Agrupar por veículo — cada veículo aparece em todos os níveis onde tem pelo menos um pneu
  const porMatEstim = {};
  estimativas.forEach(r => {
    if (!porMatEstim[r.matricula]) porMatEstim[r.matricula] = [];
    porMatEstim[r.matricula].push(r);
  });
  alertasPorVeiculo = Object.keys(porMatEstim).map(mat => {
    const pneus = porMatEstim[mat];
    const pior = pneus.some(p => p.nivel === 'critico') ? 'critico'
               : pneus.some(p => p.nivel === 'medio')   ? 'medio'
               : 'ok';
    return { matricula: mat, pneus, pior };
  });

  // Cartões-resumo
  const stats = {
    critico: { pneus: criticos.length, veiculos: alertasPorVeiculo.filter(v => v.pneus.some(p => p.nivel === 'critico')).length },
    medio:   { pneus: medios.length,   veiculos: alertasPorVeiculo.filter(v => v.pneus.some(p => p.nivel === 'medio')).length },
    ok:      { pneus: oks.length,      veiculos: alertasPorVeiculo.filter(v => v.pneus.some(p => p.nivel === 'ok')).length },
  };
  Object.keys(stats).forEach(n => {
    const v = document.getElementById('al-n-' + n);
    const s = document.getElementById('al-s-' + n);
    if (v) v.textContent = stats[n].pneus;
    if (s) s.textContent = `pneus em ${stats[n].veiculos} veículo${stats[n].veiculos === 1 ? '' : 's'}`;
  });

  renderAlertasVeiculos();

  // Tabela completa
  const tbody = document.getElementById('desgaste-tbody');
  if (tbody) {
    tbody.innerHTML = estimativas.map(r => {
      const escCls = 'badge ' + ALERTAS_NIVEL_INFO[r.nivel].badgeCls;
      return `<tr>
        <td>${escapeHtml(r.matricula)}</td>
        <td>${escapeHtml(r.posicao) || '—'}</td>
        <td>${escapeHtml(r.marca)   || '—'}</td>
        <td>${tipoBadge(r.tipo)}</td>
        <td style="text-align:right">${fmt(r.kmsFeitos)}${r.kmReal ? ICON_TELEMETRIA : ''}</td>
        <td><span class="${escCls}">${r.escEstimada} mm</span></td>
        <td style="text-align:right">${r.taxa.toFixed(3)} mm/1000km</td>
      </tr>`;
    }).join('');
  }

  // Histórico de taxas
  const tbody2 = document.getElementById('rasto-tbody');
  const comDesgaste = data.filter(r => taxaDesgaste(r) !== null);
  if (tbody2) {
    if (comDesgaste.length === 0) {
      tbody2.innerHTML = '<tr><td colspan="7" class="empty-msg" style="text-align:center;padding:12px">Sem registos históricos com rasto final ainda.</td></tr>';
    } else {
      tbody2.innerHTML = comDesgaste.map(r => {
        const taxa = taxaDesgaste(r).toFixed(3);
        const kmsEf = r.kms_desmont - r.kms_mont;
        return `<tr>
          <td>${escapeHtml(r.matricula)}</td>
          <td>${escapeHtml(r.posicao) || '—'}</td>
          <td>${escapeHtml(r.marca)   || '—'}</td>
          <td>${tipoBadge(r.tipo)}</td>
          <td style="text-align:right">${fmt(kmsEf)}</td>
          <td style="text-align:right">${r.rasto_final} mm</td>
          <td style="text-align:right">${taxa} mm/1000km</td>
        </tr>`;
      }).join('');
    }
  }
}

function filtrarAlertas(nivel) {
  alertasFiltro = nivel;
  renderAlertasVeiculos();
}

function renderAlertasVeiculos() {
  document.querySelectorAll('#page-alertas .alertas-stat').forEach(el => {
    el.classList.toggle('selected', el.dataset.nivel === alertasFiltro);
  });

  const info = ALERTAS_NIVEL_INFO[alertasFiltro];
  const titulo = document.getElementById('alertas-lista-titulo');
  if (titulo) titulo.textContent = `${info.tituloIcone} ${info.tituloTxt}`;

  const cont = document.getElementById('alertas-veiculos');
  if (!cont) return;

  const visiveis = alertasPorVeiculo
    .filter(v => v.pneus.some(p => p.nivel === alertasFiltro))
    .sort((a, b) => Math.min(...a.pneus.map(p => p.escEstimada)) - Math.min(...b.pneus.map(p => p.escEstimada)));

  if (visiveis.length === 0) {
    cont.innerHTML = `<p class="empty-msg">Nenhum veículo com pneus no nível ${info.label}.</p>`;
    return;
  }

  cont.innerHTML = visiveis.map(v => {
    const temLeituraReal = v.pneus.some(p => p.kmReal);
    return `
    <div class="alerta-veic ${v.pior}" data-onclick="irParaVeiculo" ${argsAttr(v.matricula)}>
      <div>
        <div class="alerta-veic-mat">${escapeHtml(v.matricula)}${temLeituraReal ? ICON_TELEMETRIA : ''}</div>
        <span class="badge ${ALERTAS_NIVEL_INFO[v.pior].badgeCls}">${ALERTAS_NIVEL_INFO[v.pior].label}</span>
      </div>
      <div class="alerta-veic-pneus">
        ${v.pneus.map(p => `<span class="badge ${ALERTAS_NIVEL_INFO[p.nivel].badgeCls}">${escapeHtml(p.posicao) || '—'} · ${p.escEstimada}mm</span>`).join('')}
      </div>
    </div>
  `;
  }).join('');
}

async function irParaVeiculo(mat) {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  document.getElementById('page-frota').classList.remove('hidden');
  const btn = document.querySelector('.ni[data-page="frota"]');
  if (btn) btn.classList.add('active');
  fecharPainel();
  await initFrotaSelect();
  const sel = document.getElementById('sel-mat');
  if (sel) { sel.value = mat; await loadFrota(); }
}

function toggleTabelaDesgaste() {
  const wrap  = document.getElementById('tabela-desgaste-wrap');
  const label = document.getElementById('tabela-desgaste-toggle');
  wrap.classList.toggle('hidden');
  label.textContent = wrap.classList.contains('hidden') ? '▸ Expandir' : '▾ Recolher';
}
