// ── COMPRAS (Fornecedores + Marcas) ──────────────────────────────────
// Página fundida (Camiões/Reboques/Visão unificada), já que um
// fornecedor ou uma marca são os mesmos independentemente de o pneu
// ir para camião ou reboque — mesmo raciocínio aplicado ao
// Início/Dashboard. A eficiência por marca (€/km em camiões, €/mês
// em reboques) não é combinável entre si, por isso só aparece nas
// vistas individuais, nunca na unificada — mesmo padrão usado na
// análise por posição/eixo do Início.

let comprasVista  = 'unificada'; // 'veiculos' | 'reboques' | 'unificada'
let fornDadosVeic = [];
let fornDadosReb  = [];
let fornCmpMarca  = '';
let fornCmpTipo   = '';

async function loadCompras(vistaInicial) {
  if (vistaInicial) comprasVista = vistaInicial;
  const sel = document.getElementById('compras-vista');
  if (sel) sel.value = comprasVista;

  loading(true);
  const [{ data: pneus }, { data: reboques }] = await Promise.all([
    fetchAllRows(() => sb.from('pneus').select('*').eq('empresa_id', currentEmpresaId).order('id')),
    fetchAllRows(() => sb.from('reboques').select('*').eq('empresa_id', currentEmpresaId).order('id')),
  ]);
  loading(false);

  fornDadosVeic = pneus || [];
  fornDadosReb  = reboques || [];

  renderComprasVista();
  loadPrevisaoOrcamento(fornDadosVeic, fornDadosReb);
}

function escolherVistaCompras(v) {
  comprasVista = v;
  renderComprasVista();
}

function dadosComprasVista() {
  if (comprasVista === 'veiculos') return fornDadosVeic;
  if (comprasVista === 'reboques') return fornDadosReb;
  return [...fornDadosVeic, ...fornDadosReb];
}

function renderComprasVista() {
  renderComparacaoFornecedores();
  renderDesempenhoMarcas();
}

// ── COMPARAÇÃO DE PREÇOS POR MARCA E MODELO ─────────────────────────
// Por modelo (subtipo) da marca escolhida, ordena os fornecedores do
// mais barato ao mais caro. A percentagem compara sempre contra o
// fornecedor mais barato NESSE MOMENTO, não contra uma média de todo
// o histórico — uma média destas desloca-se para baixo à medida que
// se compra mais ao fornecedor mais barato, o que tornaria a
// percentagem cada vez menos informativa com o tempo.

function escolherMarcaComparacaoFornecedores(v) {
  fornCmpMarca = v;
  renderComparacaoFornecedores();
}

function escolherTipoComparacaoFornecedores(v) {
  fornCmpTipo = v;
  renderComparacaoFornecedores();
}

function renderComparacaoFornecedores() {
  const sel = document.getElementById('forn-cmp-marca');
  const cont = document.getElementById('forn-cmp-resultado');
  if (!sel || !cont) return;

  // Esta comparação olha sempre para a frota toda (camiões + reboques),
  // seja qual for a "Visão geral" escolhida em cima — o preço de um
  // fornecedor é o mesmo preço quer o pneu vá para um camião ou um
  // reboque, ao contrário do "Desempenho por marca" (onde a eficiência
  // km/duração é mesmo diferente consoante o tipo de veículo).
  const dados  = [...fornDadosVeic, ...fornDadosReb];
  const marcas = [...new Set(dados.filter(r => r.marca).map(r => r.marca))].sort();
  const val = fornCmpMarca;
  sel.innerHTML = '<option value="">— selecionar —</option>' +
    marcas.map(m => `<option value="${escapeHtml(m)}"${m === val ? ' selected' : ''}>${escapeHtml(m)}</option>`).join('');

  if (!fornCmpMarca) {
    cont.innerHTML = '<p class="empty-msg">Escolhe uma marca para comparar preços entre fornecedores.</p>';
    return;
  }

  const doMarca = dados.filter(r =>
    r.marca === fornCmpMarca && r.fornecedor && r.fornecedor !== 'PARQUE' && r.custo_pneu > 0 &&
    (!fornCmpTipo || r.tipo === fornCmpTipo)
  );
  if (doMarca.length === 0) {
    cont.innerHTML = '<p class="empty-msg">Sem registos com custo registado para esta marca.</p>';
    return;
  }

  const porSubtipo = {};
  doMarca.forEach(r => {
    const sub = r.subtipo || '(sem modelo registado)';
    if (!porSubtipo[sub]) porSubtipo[sub] = {};
    if (!porSubtipo[sub][r.fornecedor]) porSubtipo[sub][r.fornecedor] = [];
    porSubtipo[sub][r.fornecedor].push(Number(r.custo_pneu));
  });

  const subtipos = Object.keys(porSubtipo).sort();
  cont.innerHTML = subtipos.map(sub => {
    const linhas = Object.keys(porSubtipo[sub])
      .map(f => {
        const custos = porSubtipo[sub][f];
        const media  = custos.reduce((s, v) => s + v, 0) / custos.length;
        return { fornecedor: f, media, n: custos.length };
      })
      .sort((a, b) => a.media - b.media);

    const min = linhas[0].media;
    const linhasHtml = linhas.map(l => {
      const pct = min > 0 ? Math.round(((l.media - min) / min) * 100) : 0;
      const pctHtml = pct === 0
        ? '<span style="color:var(--green);font-size:11px;font-weight:600">mais barato</span>'
        : `<span style="color:var(--red);font-size:11px;font-weight:600">+${pct}%</span>`;
      return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:0.5px solid var(--border)">
        <span>${escapeHtml(l.fornecedor)} <span style="color:var(--text3);font-size:11px">(${l.n} ${l.n === 1 ? 'compra' : 'compras'})</span></span>
        <span style="display:flex;gap:10px;align-items:center">
          <strong>${fmtEur(l.media)}</strong>
          ${pctHtml}
        </span>
      </div>`;
    }).join('');

    return `<div style="margin-top:14px">
      <div style="font-size:12px;font-weight:600;color:var(--text2);margin-bottom:2px">${escapeHtml(sub)}</div>
      ${linhasHtml}
    </div>`;
  }).join('');
}

// ── DESEMPENHO POR MARCA ──────────────────────────────────────────────
// Na vista unificada mostra só contagens e custo, combináveis entre
// camiões e reboques. Nas vistas individuais acrescenta a eficiência
// (€/km nos camiões, via odómetro; €/mês nos reboques, via duração —
// não há odómetro de reboque) e o ranking por essa eficiência.

// Só entram registos desmontados com toda a informação necessária —
// um pneu ainda montado não tem KMs/duração "final", por isso
// qualquer média com ele misturado seria uma estimativa a menos, não
// um valor real fechado.
function registosCompletosVeiculos() {
  return fornDadosVeic.filter(r =>
    r.marca && r.mes_desmont && r.kms_mont != null && r.kms_desmont != null &&
    r.kms_desmont > r.kms_mont && r.custo_pneu > 0
  );
}

function registosCompletosReboques() {
  return fornDadosReb.filter(r =>
    r.marca && r.mes_mont && r.mes_desmont && r.custo_pneu > 0
  );
}

function renderDesempenhoMarcas() {
  const thead = document.getElementById('marc-thead');
  const tbody = document.getElementById('marc-tbody');
  if (!thead || !tbody) return;

  if (comprasVista === 'veiculos') {
    renderDesempenhoMarcasDetalhe(thead, tbody, registosCompletosVeiculos(), 'km');
  } else if (comprasVista === 'reboques') {
    renderDesempenhoMarcasDetalhe(thead, tbody, registosCompletosReboques(), 'mes');
  } else {
    renderDesempenhoMarcasDetalhe(thead, tbody, [...registosCompletosVeiculos(), ...registosCompletosReboques()], null);
  }
  renderResumoMarcas();
}

// Eficiência de um registo completo: €/1000km (camiões) ou €/mês (reboques).
function eficienciaRegisto(r, modo) {
  if (modo === 'km') {
    const km = r.kms_desmont - r.kms_mont;
    return km > 0 ? Number(r.custo_pneu) / (km / 1000) : null;
  }
  if (modo === 'mes') {
    const meses = mesesEntre(r.mes_mont, r.mes_desmont);
    return meses > 0 ? Number(r.custo_pneu) / meses : null;
  }
  return null;
}

// Agrega por Marca → Modelo → Tipo. `vsMedia` = diferença (%) entre a
// eficiência da combinação e a média de TODOS os registos da vista
// (negativo = mais barato por km/mês do que a média da frota).
function agregarDesempenhoMarcas(dados, modo) {
  const agg = {};
  const todasEf = [];
  dados.forEach(r => {
    const chave = r.marca + '|||' + (r.subtipo || '(sem modelo)') + '|||' + (r.tipo || '(sem tipo)');
    if (!agg[chave]) agg[chave] = { marca: r.marca, modelo: r.subtipo || '(sem modelo)', tipo: r.tipo || '—', custos: [], efArr: [] };
    agg[chave].custos.push(Number(r.custo_pneu));
    const ef = eficienciaRegisto(r, modo);
    if (ef != null) { agg[chave].efArr.push(ef); todasEf.push(ef); }
  });
  const mediaFrota = todasEf.length ? todasEf.reduce((s, v) => s + v, 0) / todasEf.length : null;

  const linhas = Object.values(agg).map(g => {
    const efM = g.efArr.length > 0 ? g.efArr.reduce((s, v) => s + v, 0) / g.efArr.length : null;
    return {
      ...g,
      n: g.custos.length,
      custoM: g.custos.reduce((s, v) => s + v, 0) / g.custos.length,
      efM,
      vsMedia: efM != null && mediaFrota ? Math.round((efM / mediaFrota - 1) * 100) : null,
    };
  });

  if (modo) {
    // Ranking: combinações com eficiência calculável primeiro (mais
    // barata/eficiente primeiro), as restantes no fim por nº de registos.
    linhas.sort((a, b) => {
      if (a.efM != null && b.efM != null) return a.efM - b.efM;
      if (a.efM != null) return -1;
      if (b.efM != null) return 1;
      return b.n - a.n;
    });
  } else {
    linhas.sort((a, b) => b.n - a.n);
  }
  return { linhas, mediaFrota };
}

// Novo vs Remix vs Rechapado...: eficiência média por tipo de pneu —
// responde a "compensa recauchutar?" com os dados da própria frota.
function eficienciaPorTipo(dados, modo) {
  const porTipo = {};
  dados.forEach(r => {
    const ef = eficienciaRegisto(r, modo);
    if (ef == null) return;
    const t = r.tipo || 'Novo';
    (porTipo[t] = porTipo[t] || []).push(ef);
  });
  return Object.entries(porTipo)
    .map(([tipo, arr]) => ({ tipo, n: arr.length, media: arr.reduce((s, v) => s + v, 0) / arr.length }))
    .sort((a, b) => a.media - b.media);
}

let desempenhoMarcasLinhas = [];
let desempenhoMarcasModo = null;

// Detalhe por Marca → Modelo (subtipo) → Tipo, com custo médio e,
// nas vistas individuais, a eficiência (€/1000km nos camiões, via
// odómetro; €/mês nos reboques, via duração — não combinável entre
// si, por isso ausente na vista unificada).
function renderDesempenhoMarcasDetalhe(thead, tbody, dados, modo) {
  const { linhas } = agregarDesempenhoMarcas(dados, modo);
  desempenhoMarcasLinhas = linhas;
  desempenhoMarcasModo = modo;

  const efLabel = modo === 'km' ? '€/1000km' : modo === 'mes' ? '€/mês' : null;
  thead.innerHTML = `<tr>
    ${modo ? '<th>#</th>' : ''}
    <th>Marca</th><th>Modelo</th><th>Tipo</th>
    <th style="text-align:center">Nº registos</th><th style="text-align:right">Custo médio (€)</th>
    ${efLabel ? `<th style="text-align:right">${efLabel}</th><th style="text-align:right">vs média</th>` : ''}
  </tr>`;

  const vsHtml = v => v == null ? '—'
    : v === 0 ? '<span style="color:var(--text3)">= média</span>'
    : `<span style="color:var(${v < 0 ? '--green' : '--red'});font-weight:600">${v > 0 ? '+' : '−'}${Math.abs(v)}%</span>`;

  tbody.innerHTML = linhas.length === 0
    ? `<tr><td colspan="${modo ? 8 : 5}" class="empty-msg" style="text-align:center;padding:12px">Sem registos desmontados com toda a informação necessária ainda.</td></tr>`
    : linhas.map((l, i) => `<tr>
        ${modo ? `<td>${l.efM != null ? i + 1 : '—'}</td>` : ''}
        <td><strong>${escapeHtml(l.marca)}</strong></td>
        <td>${escapeHtml(l.modelo)}</td>
        <td>${escapeHtml(l.tipo)}</td>
        <td style="text-align:center">${l.n}</td>
        <td style="text-align:right">${fmtEur(l.custoM)}</td>
        ${efLabel ? `<td style="text-align:right">${l.efM != null ? fmtEur(l.efM) : '—'}</td><td style="text-align:right">${vsHtml(l.vsMedia)}</td>` : ''}
      </tr>`).join('');
}

// Qualidade dos dados — quanto da frota alimenta estas análises.
// Com poucos registos completos, o ranking não é fiável; dizê-lo
// explicitamente é melhor do que mostrar uma tabela que parece certa.
function qualidadeDadosCompras(dadosVeic, dadosReb) {
  const todos = [...dadosVeic, ...dadosReb];
  const comCusto = todos.filter(r => Number(r.custo_pneu) > 0).length;
  const desmontVeic = dadosVeic.filter(r => r.mes_desmont);
  const completosVeic = desmontVeic.filter(r => r.custo_pneu > 0 && r.kms_desmont > r.kms_mont).length;
  const comRasto = desmontVeic.filter(r => r.rasto_final != null).length;
  return {
    total: todos.length,
    pctCusto: todos.length ? Math.round(comCusto / todos.length * 100) : 0,
    completosVeic,
    completosReb: dadosReb.filter(r => r.mes_desmont && r.mes_mont && r.custo_pneu > 0).length,
    pctRastoDesmont: desmontVeic.length ? Math.round(comRasto / desmontVeic.length * 100) : null,
  };
}

function renderResumoMarcas() {
  const el = document.getElementById('marc-resumo');
  if (!el) return;
  const q = qualidadeDadosCompras(fornDadosVeic, fornDadosReb);
  const modo = desempenhoMarcasModo;

  let tiposHtml = '';
  if (modo) {
    const dados = modo === 'km' ? registosCompletosVeiculos() : registosCompletosReboques();
    const porTipo = eficienciaPorTipo(dados, modo);
    const un = modo === 'km' ? '/1000km' : '/mês';
    if (porTipo.length) {
      tiposHtml = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        ${porTipo.map((t, i) => `<div class="chip" style="height:auto;padding:6px 10px;${i === 0 ? 'border-color:var(--green)' : ''}">
          ${tipoBadge(t.tipo)} <strong style="margin-left:6px">${fmtEur(t.media)}${un}</strong>
          <span style="color:var(--text3);font-size:10px;margin-left:4px">${t.n} reg.</span></div>`).join('')}
      </div>`;
    }
  }

  const poucos = (modo === 'km' ? q.completosVeic : modo === 'mes' ? q.completosReb : q.completosVeic + q.completosReb) < 20;
  el.innerHTML = tiposHtml + `<p style="font-size:11px;color:var(--text3);margin-bottom:10px">
    Base de dados: ${q.completosVeic} pneus de camião e ${q.completosReb} de reboque desmontados com custo e duração registados ·
    ${q.pctCusto}% de todos os pneus têm custo registado${q.pctRastoDesmont != null ? ` · ${q.pctRastoDesmont}% das desmontagens de camião têm rasto final` : ''}.
    ${poucos ? '<br><strong style="color:var(--amber)">Ainda são poucos registos para um ranking fiável</strong> — registar o custo na montagem e os KMs/rasto na desmontagem melhora esta análise, a previsão de orçamento e os alertas.' : ''}
  </p>`;
}

function exportarDesempenhoMarcas() {
  const modo = desempenhoMarcasModo;
  const efLabel = modo === 'km' ? '€/1000km' : modo === 'mes' ? '€/mês' : null;
  const vista = { veiculos: 'camioes', reboques: 'reboques', unificada: 'todos' }[comprasVista] || comprasVista;
  exportarCSV('desempenho-marcas-' + vista + '-' + mesAtual() + '.csv',
    ['Marca', 'Modelo', 'Tipo', 'Nº registos', 'Custo médio (€)', ...(efLabel ? [efLabel, 'vs média (%)'] : [])],
    desempenhoMarcasLinhas.map(l => [
      l.marca, l.modelo, l.tipo, l.n, Math.round(l.custoM * 100) / 100,
      ...(efLabel ? [l.efM != null ? Math.round(l.efM * 100) / 100 : '', l.vsMedia != null ? l.vsMedia : ''] : []),
    ]));
}

// ── APLICAR PREÇO DE FATURA ANTIGA A PNEUS JÁ MONTADOS ──────────────
// Fluxo: o utilizador tem uma fatura em papel (marca/medida/fornecedor/
// mês) sem veículo associado, porque foi comprada avulso. Em vez de
// procurar manualmente em "Por veículo" pneu a pneu, pesquisa aqui
// os registos de montagem que batem com essas condições e aplica o
// preço da fatura a todos os selecionados de uma só vez. Vive aqui
// (não em Stock) porque não mexe em armazém — é atribuição de custo a
// pneus JÁ montados/activos.

let alocTipo = 'veiculos'; // 'veiculos' | 'reboques' -- qual tabela pesquisar
let alocResultados = [];
let alocSelecionados = new Set();

// Tecto intencional de resultados — isto é uma pesquisa para
// selecionar à mão, não uma listagem que tenha de estar sempre
// completa (ao contrário dos gráficos/totais do Dashboard). Mas se o
// tecto for mesmo atingido, é preciso avisar — ver renderAlocResultados.
const ALOC_LIMITE_RESULTADOS = 300;

function escolherTipoAlocacao(v, btn) {
  alocTipo = v;
  if (btn) {
    btn.parentElement.querySelectorAll('.alo-tipo-btn').forEach(b => b.classList.toggle('active', b === btn));
  }
  cancelarAlocacao();
}

function cancelarAlocacao() {
  ['alo-marca', 'alo-subtipo', 'alo-medida', 'alo-forn', 'alo-tipo', 'alo-mes-de', 'alo-mes-ate'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  alocResultados = [];
  alocSelecionados = new Set();
  document.getElementById('alo-resultados').innerHTML = '';
  document.getElementById('alo-feedback').classList.add('hidden');
}

async function procurarPneusAlocar() {
  const marca   = document.getElementById('alo-marca').value.trim();
  const subtipo = document.getElementById('alo-subtipo').value;
  const medida  = document.getElementById('alo-medida').value.trim();
  const forn    = document.getElementById('alo-forn').value.trim();
  const tipo    = document.getElementById('alo-tipo').value;
  const mesDe   = document.getElementById('alo-mes-de').value.trim();
  const mesAte  = document.getElementById('alo-mes-ate').value.trim();

  if (!marca && !subtipo && !medida && !forn && !tipo && !mesDe && !mesAte) {
    showFeedback('alo-feedback', 'Preenche pelo menos um critério de pesquisa.', true);
    return;
  }
  if (mesDe && !/^\d{4}-\d{2}$/.test(mesDe)) {
    showFeedback('alo-feedback', 'Mês (de) inválido. Usa o formato AAAA-MM.', true);
    return;
  }
  if (mesAte && !/^\d{4}-\d{2}$/.test(mesAte)) {
    showFeedback('alo-feedback', 'Mês (até) inválido. Usa o formato AAAA-MM.', true);
    return;
  }

  const tabela = alocTipo === 'reboques' ? 'reboques' : 'pneus';
  let query = sb.from(tabela).select('*').eq('empresa_id', currentEmpresaId);
  if (marca)   query = query.ilike('marca', marca);
  if (subtipo) query = query.eq('subtipo', subtipo);
  if (medida)  query = query.ilike('medida', '%' + medida + '%');
  if (forn)    query = query.ilike('fornecedor', forn);
  if (tipo)    query = query.eq('tipo', tipo);
  // Intervalo inclusivo [de, até]. Sem "até", vai até ao mês atual em
  // vez de ficar preso ao mês "de" (era esse o bug: sem data final,
  // aplicava-se gte(de) E lte(de), o que só devolvia esse mês exato).
  if (mesDe || mesAte) {
    query = query.gte('mes_mont', mesDe || '0000-01');
    query = query.lte('mes_mont', mesAte || mesAtual());
  }

  loading(true);
  const { data, error } = await query.order('mes_mont', { ascending: false }).limit(ALOC_LIMITE_RESULTADOS);
  loading(false);

  if (error) { showFeedback('alo-feedback', 'Erro na pesquisa.', true); return; }

  alocResultados = data || [];
  alocSelecionados = new Set();
  renderAlocResultados();
}

function renderAlocResultados() {
  const container = document.getElementById('alo-resultados');
  if (alocResultados.length === 0) {
    container.innerHTML = '<p class="empty-msg">Nenhum pneu montado corresponde a estes critérios.</p>';
    return;
  }

  const count = alocSelecionados.size;
  const atingiuTecto = alocResultados.length >= ALOC_LIMITE_RESULTADOS;
  let html = atingiuTecto
    ? '<div class="alo-summary alo-summary-aviso">⚠ ' + alocResultados.length + '+ pneus encontrados — a mostrar só os ' + ALOC_LIMITE_RESULTADOS + ' mais recentes. Restringe a pesquisa (ex: um intervalo de meses mais curto) para veres os restantes.</div>'
    : '<div class="alo-summary">' + alocResultados.length + ' pneu' + (alocResultados.length === 1 ? '' : 's') + ' encontrado' + (alocResultados.length === 1 ? '' : 's') + ': seleciona os que correspondem à fatura</div>';
  html += '<div class="alo-list">';
  alocResultados.forEach(r => {
    const sel = alocSelecionados.has(r.id);
    const pos = escapeHtml(r.posicao) || (r.eixo ? 'Eixo ' + escapeHtml(r.eixo) : '—');
    const custoTxt = r.custo_pneu > 0
      ? '<span class="alo-custo alo-custo-atual">' + fmtEur(r.custo_pneu) + '</span>'
      : '<span class="alo-custo alo-custo-vazio">sem custo</span>';
    html += '<div class="alo-row' + (sel ? ' selected' : '') + '" data-id="' + r.id + '" data-onclick="toggleAlocSel" ' + argsAttr(r.id) + '>'
      + '<span class="alo-check"><svg viewBox="0 0 24 24"><use href="#icon-check"/></svg></span>'
      + '<span class="alo-info"><strong>' + escapeHtml(r.matricula) + '</strong> · ' + pos + ' · ' + (escapeHtml(r.marca) || '—') + ' ' + escapeHtml(r.medida) + (r.subtipo ? ' ' + escapeHtml(r.subtipo) : '') + ' · ' + tipoBadge(r.tipo) + ' · ' + (r.mes_mont || '—') + (r.fornecedor ? ' · ' + escapeHtml(r.fornecedor) : '') + '</span>'
      + custoTxt
      + '</div>';
  });
  html += '</div>';
  html += '<div class="alo-apply">'
    + '<div class="frow" style="margin:0"><label>Preço unitário do pneu (€)</label><input type="number" id="alo-preco" min="0" step="0.01" placeholder="ex: 320"></div>'
    + '<div class="frow" style="margin:0"><label>Custo mão de obra (€, opcional)</label><input type="number" id="alo-mo" min="0" step="0.01" placeholder="ex: 15"></div>'
    + '<button class="btn btn-p" id="alo-btn-aplicar" data-onclick="aplicarPrecoAosSelecionados"' + (count === 0 ? ' disabled' : '') + '><svg viewBox="0 0 24 24"><use href="#icon-save"/></svg> Aplicar a <span id="alo-count">' + count + '</span> selecionados</button>'
    + '</div>';
  container.innerHTML = html;
}

function toggleAlocSel(id) {
  const row = document.querySelector('.alo-row[data-id="' + id + '"]');
  if (alocSelecionados.has(id)) { alocSelecionados.delete(id); row.classList.remove('selected'); }
  else { alocSelecionados.add(id); row.classList.add('selected'); }
  const count = alocSelecionados.size;
  document.getElementById('alo-count').textContent = count;
  document.getElementById('alo-btn-aplicar').disabled = count === 0;
}

async function aplicarPrecoAosSelecionados() {
  const preco = parseFloat(document.getElementById('alo-preco').value);
  const mo = parseFloat(document.getElementById('alo-mo').value) || 0;

  if (!Number.isFinite(preco) || preco <= 0) {
    showFeedback('alo-feedback', 'Indica um preço unitário válido.', true);
    return;
  }
  if (alocSelecionados.size === 0) return;

  const ids = Array.from(alocSelecionados);
  const aviso = 'Aplicar ' + fmtEur(preco) + (mo > 0 ? ' + ' + fmtEur(mo) + ' de mão de obra' : '') + ' a ' + ids.length + ' pneu' + (ids.length === 1 ? '' : 's') + '? Isto substitui o custo atual, se já existir algum.';
  if (!confirm(aviso)) return;

  const tabela = alocTipo === 'reboques' ? 'reboques' : 'pneus';
  const updates = { custo_pneu: preco };
  if (mo > 0) updates.custo_mo = mo;

  loading(true);
  const { error } = await sb.from(tabela).update(updates).in('id', ids);
  loading(false);

  if (error) { showFeedback('alo-feedback', 'Erro ao aplicar o preço.', true); return; }

  alocResultados.forEach(r => { if (alocSelecionados.has(r.id)) { r.custo_pneu = preco; if (mo > 0) r.custo_mo = mo; } });
  alocSelecionados = new Set();
  showFeedback('alo-feedback', 'Preço aplicado a ' + ids.length + ' pneu' + (ids.length === 1 ? '' : 's') + '.');
  renderAlocResultados();
}

// ── GESTÃO (Configuração > Fornecedores) ─────────────────────────────

let listaFornecedores = [];
let listaMarcas = [];
let fornGestaoExpandida = false;

// Carregar fornecedores e marcas para os selectores
async function carregarListasFornMarca() {
  const [resForn, resMarca] = await Promise.all([
    sb.from('fornecedores').select('*').eq('empresa_id', currentEmpresaId).order('codigo'),
    sb.from('marcas').select('*').eq('empresa_id', currentEmpresaId).order('codigo')
  ]);
  listaFornecedores = resForn.data || [];
  listaMarcas       = resMarca.data || [];
  preencherSelectores();
}

function preencherSelectores() {
  // Selectores de veículos e da fatura de stock
  ['g-forn', 'f-forn', 'e-forn', 're-forn', 'alo-forn', 'be-forn'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const val = el.value;
    const placeholder = id === 'alo-forn' ? 'Fornecedor' : id === 'be-forn' ? '— manter —' : '— selecionar —';
    // "PARQUE" é uma opção fixa da app (não um fornecedor registado) —
    // indica que o pneu já estava na frota antes de haver registo de
    // fornecedor, por isso aparece sempre, a cinzento, e não entra na
    // lista editável de fornecedores nem na análise (ver renderComparacaoFornecedores).
    el.innerHTML = `<option value="">${placeholder}</option>` +
      `<option value="PARQUE" data-muted="true" ${val === 'PARQUE' ? 'selected' : ''}>Parque (já na frota)</option>` +
      listaFornecedores.map(f => `<option value="${escapeHtml(f.nome)}" ${f.nome === val ? 'selected' : ''}>${escapeHtml(f.codigo)} · ${escapeHtml(f.nome)}</option>`).join('');
  });

  ['g-marca', 'e-marca', 're-marca', 'alo-marca', 'be-marca'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const val = el.value;
    const placeholder = id === 'alo-marca' ? 'Marca' : id === 'be-marca' ? '— manter —' : '— selecionar —';
    el.innerHTML = `<option value="">${placeholder}</option>` +
      listaMarcas.map(m => `<option value="${escapeHtml(m.nome)}" ${m.nome === val ? 'selected' : ''}>${escapeHtml(m.codigo)} · ${escapeHtml(m.nome)}</option>`).join('');
  });
}

async function renderGestaoFornecedores() {
  const { data } = await sb.from('fornecedores').select('*').eq('empresa_id', currentEmpresaId).order('codigo');
  const container = document.getElementById('gestao-fornecedores');
  if (!container) return;

  const proximoCodigo = data && data.length > 0
    ? String(Math.max(...data.map(f => parseInt(f.codigo))) + 1).padStart(2, '0')
    : '01';

  container.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:12px;align-items:flex-end">
      <div class="frow" style="margin:0;flex:0 0 80px">
        <label>Código</label>
        <input type="text" id="novo-forn-cod" value="${proximoCodigo}" style="width:80px" maxlength="3">
      </div>
      <div class="frow" style="margin:0;flex:1">
        <label>Nome do fornecedor</label>
        <input type="text" id="novo-forn-nome" placeholder="ex: JOSE LOURENCO" data-maiusculas>
      </div>
      <div class="frow" style="margin:0;flex:1">
        <label>Domínios/emails (opcional)</label>
        <input type="text" id="novo-forn-dominio" placeholder="ex: fornecedor.pt ou jose@gmail.com">
      </div>
      <button class="btn btn-p" data-onclick="adicionarFornecedor" style="flex-shrink:0"><svg viewBox="0 0 24 24"><use href="#icon-plus"/></svg> Adicionar</button>
    </div>
    <div data-onclick="toggleGestaoFornecedores" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;padding:6px 0;border-top:0.5px solid var(--border)">
      <span style="font-size:11px;color:var(--text2);font-weight:500">Lista de fornecedores (${(data || []).length})</span>
      <span style="font-size:11px;color:var(--text3)">${fornGestaoExpandida ? '▾ Recolher' : '▸ Expandir'}</span>
    </div>
    <div class="table-wrap${fornGestaoExpandida ? '' : ' hidden'}" style="margin-top:8px">
      <table>
        <thead><tr><th>Código</th><th>Nome</th><th>Domínios/emails <span style="font-weight:400;color:var(--text3)">(usa o email completo para gmail.com, outlook.pt, etc.)</span></th><th>Ação</th></tr></thead>
        <tbody>
          ${(data || []).map(f => `<tr>
            <td><strong>${escapeHtml(f.codigo)}</strong></td>
            <td>${escapeHtml(f.nome)}</td>
            <td>
              <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px">
                ${(f.dominios_email || []).map(d => `<span class="chip">${escapeHtml(d)}<button data-onclick="removerDominioFornecedor" ${argsAttr(f.id, d)} title="Remover">×</button></span>`).join('')}
              </div>
              <input type="text" id="dom-input-${f.id}" placeholder="+ domínio ou email" style="height:24px;font-size:11px;padding:0 6px;border:0.5px solid var(--border2);border-radius:4px;width:170px" data-onkeydown="teclaDominioFornecedor" ${argsAttr('$event', f.id)}>
            </td>
            <td><button class="btn btn-sm btn-icon btn-danger" data-onclick="apagarFornecedor" ${argsAttr(f.id, f.nome)} title="Apagar"><svg viewBox="0 0 24 24"><use href="#icon-trash"/></svg></button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div id="forn-gestao-feedback" class="feedback hidden"></div>`;
}

function toggleGestaoFornecedores() {
  fornGestaoExpandida = !fornGestaoExpandida;
  renderGestaoFornecedores();
}

// Separa por vírgula, tira espaços, baixa para minúsculas, ignora
// entradas vazias — devolve null (não array vazio) quando não sobra
// nada, para bater certo com o filtro (.not('dominios_email', 'is', null)).
function parseDominios(valor) {
  const lista = valor.split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
  return lista.length > 0 ? lista : null;
}

async function adicionarFornecedor() {
  const cod     = document.getElementById('novo-forn-cod').value.trim();
  const nome    = document.getElementById('novo-forn-nome').value.trim().toUpperCase();
  const dominios = parseDominios(document.getElementById('novo-forn-dominio').value);
  if (!cod || !nome) { showFeedback('forn-gestao-feedback', 'Preencha o código e o nome.', true); return; }

  loading(true);
  const { error } = await sb.from('fornecedores').insert([{ empresa_id: currentEmpresaId, codigo: cod, nome, dominios_email: dominios }]);
  loading(false);

  if (error) { showFeedback('forn-gestao-feedback', 'Erro: ' + error.message, true); return; }
  showFeedback('forn-gestao-feedback', 'Fornecedor adicionado.');
  await carregarListasFornMarca();
  await renderGestaoFornecedores();
}

// Enter no campo de domínio = adicionar (sem submeter nada).
function teclaDominioFornecedor(event, id) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  adicionarDominioFornecedor(id);
}

async function adicionarDominioFornecedor(id) {
  const input = document.getElementById(`dom-input-${id}`);
  const novo = input.value.trim().toLowerCase();
  if (!novo) return;

  const { data: atual } = await sb.from('fornecedores').select('dominios_email').eq('id', id).eq('empresa_id', currentEmpresaId).single();
  const atuais = atual?.dominios_email || [];
  if (atuais.includes(novo)) { input.value = ''; return; }

  const { error } = await sb.from('fornecedores').update({ dominios_email: [...atuais, novo] }).eq('id', id);
  if (error) { alert('Erro ao guardar o domínio: ' + error.message); return; }
  await renderGestaoFornecedores();
}

async function removerDominioFornecedor(id, dominio) {
  const { data: atual } = await sb.from('fornecedores').select('dominios_email').eq('id', id).eq('empresa_id', currentEmpresaId).single();
  const restantes = (atual?.dominios_email || []).filter(d => d !== dominio);

  const { error } = await sb.from('fornecedores').update({ dominios_email: restantes.length ? restantes : null }).eq('id', id);
  if (error) { alert('Erro ao remover o domínio: ' + error.message); return; }
  await renderGestaoFornecedores();
}

async function apagarFornecedor(id, nome) {
  if (!confirm(`Apagar fornecedor "${nome}"?`)) return;
  loading(true);
  const { error } = await sb.from('fornecedores').delete().eq('id', id);
  loading(false);
  if (error) { alert('Erro: ' + error.message); return; }
  await carregarListasFornMarca();
  await renderGestaoFornecedores();
}
