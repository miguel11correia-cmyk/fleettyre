// ── SUPABASE ──────────────────────────────────────────────────────

// O Supabase nunca devolve mais do que isto de uma vez (limite por
// pedido, configurável no projecto mas 1000 por omissão) — sem
// paginar, uma tabela com mais linhas do que isto ficava com o resto
// silenciosamente em falta, sem erro nenhum.
const SUPABASE_PAGE_SIZE = 1000;

// Corre uma query Supabase paginando automaticamente em blocos de
// SUPABASE_PAGE_SIZE, até não vir mais nenhuma linha, e devolve a
// lista completa — para listagens que podem um dia crescer além do
// limite por pedido. `construirQuery` é chamada de novo a cada página
// (os query builders do Supabase não são reutilizáveis), por isso
// recebe uma função, não a query já construída.
async function fetchAllRows(construirQuery) {
  let todas = [];
  let desde = 0;
  while (true) {
    const { data, error } = await construirQuery().range(desde, desde + SUPABASE_PAGE_SIZE - 1);
    if (error) return { data: null, error };
    todas = todas.concat(data || []);
    if (!data || data.length < SUPABASE_PAGE_SIZE) break;
    desde += SUPABASE_PAGE_SIZE;
  }
  return { data: todas, error: null };
}

// ── SEGURANÇA ─────────────────────────────────────────────────────

// Escapa texto antes de o meter em innerHTML — sem isto, um nome de
// empresa/fornecedor, observação, matrícula, etc. com "<script>" ou
// algo tipo onerror= ficava a correr no ecrã de quem vir esse registo
// (outro utilizador da mesma empresa, ou o admin a ver dados de
// qualquer empresa). Usar sempre que se interpola texto vindo da BD ou
// de um input nalgum template literal de innerHTML.
function escapeHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Para texto interpolado dentro do argumento de um onclick="func('...')"
// — duas camadas de escape independentes: primeiro para a string JS
// (aspa simples/barra invertida, para não terminar o argumento mais
// cedo), depois para o próprio atributo HTML. Sem isto, uma matrícula
// ou nome com aspas corre JS arbitrário assim que o botão é desenhado.
function escapeJsAttr(valor) {
  const paraJs = String(valor ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return escapeHtml(paraJs);
}

// Gera o atributo data-args (JSON escapado para HTML) para o
// despachante de eventos em js/acoes.js — ex.:
//   `<button data-onclick="apagarMarca" ${argsAttr(m.id, m.nome)}>`
// Os valores passam tal como são (sem escapeJsAttr): o JSON + o escape
// HTML já impedem que um texto termine o atributo.
function argsAttr(...args) {
  return 'data-args="' + escapeHtml(JSON.stringify(args)) + '"';
}

// ── FORMATAÇÃO ────────────────────────────────────────────────────

// Separador de milhares forçado a espaço — toLocaleString('pt-PT')
// dava resultados inconsistentes consoante o motor do browser (ponto,
// espaço fino ou nada), por isso agrupa-se à mão em vez de depender
// dos dados de locale.
function fmt(n) {
  if (n == null) return '—';
  const num = Math.round(Number(n));
  const neg = num < 0;
  const str = String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (neg ? '-' : '') + str;
}

// Campos de KMs são <input type="text"> (não "number", que não aceita
// espaços) com uma máscara ao escrever — "10000" -> "10 000", mesmo
// separador do fmt() — para ficarem legíveis à medida que se digita.
// O valor numérico lê-se sempre com kmsInputValue(), nunca directamente
// de .value.
function maskKmsInput(el) {
  const digitos = el.value.replace(/\D/g, '');
  el.value = digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function kmsInputValue(elOuId) {
  const el = typeof elOuId === 'string' ? document.getElementById(elOuId) : elOuId;
  if (!el || el.value === '') return NaN;
  return parseInt(el.value.replace(/\D/g, ''), 10);
}

function setKmsInputValue(elOuId, n) {
  const el = typeof elOuId === 'string' ? document.getElementById(elOuId) : elOuId;
  if (!el) return;
  el.value = (n == null || n === '') ? '' : String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// Mesmo agrupamento de milhares do fmt() (espaço sempre, também nos
// valores de 4 dígitos — o toLocaleString('pt-PT') não os agrupava:
// "€ 3903,00" ao lado de "€ 147 031,00").
function fmtEur(n) {
  if (n == null || n === '') return '—';
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  const [inteiro, dec] = Math.abs(v).toFixed(2).split('.');
  return '€\u202f' + (v < 0 ? '-' : '') + inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + dec;
}

// Esconde a coluna de mão de obra (células .col-mo) de uma tabela quando
// nenhum dos registos mostrados a tem preenchida — é quase sempre vazia.
function ajustarColunaMaoObra(tbodyId, registos) {
  const tabela = document.getElementById(tbodyId)?.closest('table');
  if (!tabela) return;
  const semMo = !registos.some(r => Number(r.custo_mo) > 0);
  tabela.classList.toggle('sem-mo', semMo);
  // Linhas de lugar vazio: a célula "— vazio —" ocupa uma coluna a menos
  // quando a M.Obra está escondida, para o botão Montar ficar em "Ação".
  tabela.querySelectorAll('td[data-colspan-base]').forEach(td => {
    td.colSpan = Number(td.dataset.colspanBase) - (semMo ? 1 : 0);
  });
}

function tipoBadge(t) {
  if (!t) return '';
  if (t === 'Novo')        return `<span class="badge b-novo">Novo</span>`;
  if (t === 'Remix')       return `<span class="badge b-remix">Remix</span>`;
  if (t === 'Piso Aberto') return `<span class="badge b-piso">Piso Aberto</span>`;
  if (t === 'Rechapado')   return `<span class="badge b-rechapado">Rechapado</span>`;
  return `<span class="badge">${t}</span>`;
}

// Auto-formata um campo de mês enquanto se escreve: só dígitos, com o
// traço inserido sozinho a partir do 5º ("202611" → "2026-11"), para
// facilitar o formato AAAA-MM sem precisar de um seletor/calendário.
function maskMesInput(el) {
  let v = el.value.replace(/[^\d]/g, '').slice(0, 6);
  if (v.length > 4) v = v.slice(0, 4) + '-' + v.slice(4);
  el.value = v;
}

function countBy(arr, key) {
  return arr.reduce((m, r) => {
    const k = r[key] || '(sem registo)';
    m[k] = (m[k] || 0) + 1;
    return m;
  }, {});
}

// ── CÁLCULOS DE DESGASTE ──────────────────────────────────────────

function escIni(tipo) {
  if (tipo === 'Remix')       return 14;
  if (tipo === 'Rechapado')   return 14;
  if (tipo === 'Piso Aberto') return 8;
  return 16;
}

// Rasto com que o pneu foi montado: o registado na montagem (ex.: pneu
// que voltou do stock com 8 mm) ou, sem registo, o valor do tipo.
function rastoInicial(r) {
  const v = Number(r.rasto_inicial);
  return (r.rasto_inicial != null && r.rasto_inicial !== '' && v > 0 && v <= 25) ? v : escIni(r.tipo);
}

// Acima disto, um "Novo" (16mm) chegaria a crítico (3mm, 13mm de
// desgaste) em menos de 50 000km — mínimo aceitável para desgaste
// normal de pneus de pesados. Quase sempre é um erro de registo (ex:
// KMs trocados) ou um evento catastrófico (rebentamento, picada
// grande) que levou à desmontagem antecipada, não desgaste gradual —
// por isso não deve entrar nas médias usadas para estimar o desgaste
// de outros pneus (ver taxaEstimada/calcularTaxasPor, js/alertas.js).
// Ajustável aqui se a experiência real da frota mostrar que devia ser
// mais alto/baixo.
const TAXA_DESGASTE_MAX = 0.26;

function taxaDesgaste(r) {
  const kmsEf = (r.kms_desmont || 0) - (r.kms_mont || 0);
  if (kmsEf <= 0) return null;
  const efinal = r.rasto_final;
  if (efinal == null || efinal < 0 || efinal > 20) return null;
  const eini = rastoInicial(r);
  const desgaste = eini - efinal;
  if (desgaste < 0) return null;
  const taxa = (desgaste / kmsEf) * 1000;
  if (taxa > TAXA_DESGASTE_MAX) return null;
  return taxa;
}

// Kms efetuados por um registo de pneu — real quando já foi desmontado
// (kms_desmont - kms_mont, como sempre), ou estimado a partir do km
// atual do veículo (integração Cartrack) quando ainda está montado e
// essa informação existe. Devolve null quando não há forma de saber —
// mantém o comportamento antigo para veículos/frotas sem essa integração.
function kmsEfectuados(r, kmAtualVeiculo) {
  if (r.kms_desmont && r.kms_mont && r.kms_desmont > r.kms_mont) {
    return { km: r.kms_desmont - r.kms_mont, estimado: false };
  }
  if (!r.mes_desmont && kmAtualVeiculo != null && r.kms_mont && kmAtualVeiculo > r.kms_mont) {
    return { km: kmAtualVeiculo - r.kms_mont, estimado: true };
  }
  return null;
}

// Ao selecionar a matrícula num formulário de montagem, sugere o KM
// atual do veículo (Cartrack ou o último KM conhecido) no campo de
// KMs. Ao trocar de matrícula o valor sugerido atualiza-se — mas
// assim que o utilizador escreve algo à mão no campo, deixa de ser
// substituído (marcado via data-auto, limpo no primeiro input manual).
function autoPreencherKms(matSelectId, kmsInputId) {
  const selMat = document.getElementById(matSelectId);
  const inpKms = document.getElementById(kmsInputId);
  if (!selMat || !inpKms) return;
  if (inpKms.value && inpKms.dataset.auto !== '1') return;

  if (!inpKms.dataset.autoBind) {
    inpKms.dataset.autoBind = '1';
    inpKms.addEventListener('input', () => { delete inpKms.dataset.auto; });
  }

  const veiculo = (listaVeiculos || []).find(v => v.matricula === selMat.value);
  if (veiculo && veiculo.km_atual != null) {
    setKmsInputValue(inpKms, veiculo.km_atual);
    inpKms.dataset.auto = '1';
  } else {
    inpKms.value = '';
    delete inpKms.dataset.auto;
  }
}

function mesesEntre(mesInicio, mesFim) {
  if (!mesInicio || !mesFim) return 0;
  const [aI, mI] = mesInicio.split('-').map(Number);
  const [aF, mF] = mesFim.split('-').map(Number);
  return (aF - aI) * 12 + (mF - mI);
}

function mesAtual() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// ── LUGARES FIXOS (posição/eixo) ─────────────────────────────────
//
// Lista fixa de lugares de pneu por configuração de eixos. Cada
// veículo/reboque com uma configuração conhecida mostra sempre estas
// linhas em "Por veículo"/"Por reboque" — preenchidas ou vazias.
// A ordem de cada lista é também a ordem em que a quantidade do
// registo é distribuída pelos lugares livres dessa categoria.

const SLOTS_VEICULO = {
  '4x2': [
    'Direção Esq', 'Direção Drt',
    'Tração Esq Int', 'Tração Esq Ext',
    'Tração Drt Int', 'Tração Drt Ext',
  ],
  '6x2 Pusher': [
    'Direção Esq', 'Direção Drt',
    'Pusher Esq Int', 'Pusher Esq Ext',
    'Pusher Drt Int', 'Pusher Drt Ext',
    'Tração Esq Int', 'Tração Esq Ext',
    'Tração Drt Int', 'Tração Drt Ext',
  ],
  '6x2 Tag': [
    'Direção Esq', 'Direção Drt',
    'Tração Esq Int', 'Tração Esq Ext',
    'Tração Drt Int', 'Tração Drt Ext',
    'Tag Esq Int', 'Tag Esq Ext',
    'Tag Drt Int', 'Tag Drt Ext',
  ],
};

const SLOTS_REBOQUE = {
  '2x2': [
    'Eixo 1 Esq', 'Eixo 1 Drt',
    'Eixo 2 Esq', 'Eixo 2 Drt',
  ],
  '2x2x2': [
    'Eixo 1 Esq', 'Eixo 1 Drt',
    'Eixo 2 Esq', 'Eixo 2 Drt',
    'Eixo 3 Esq', 'Eixo 3 Drt',
  ],
  '2x2x2 (rodado duplo)': [
    'Eixo 1 Esq Int', 'Eixo 1 Esq Ext',
    'Eixo 1 Drt Int', 'Eixo 1 Drt Ext',
    'Eixo 2 Esq Int', 'Eixo 2 Esq Ext',
    'Eixo 2 Drt Int', 'Eixo 2 Drt Ext',
    'Eixo 3 Esq Int', 'Eixo 3 Esq Ext',
    'Eixo 3 Drt Int', 'Eixo 3 Drt Ext',
  ],
};

// Família de um lugar granular ("Tração Esquerda Interior" → "Tração",
// "Eixo 2 Esquerda" → "Eixo 2"). Usado para agrupar por eixo/categoria
// em vez de por lugar exacto (registo, dashboard, taxa de desgaste).
function categoriaPosicao(pos) {
  if (!pos) return null;
  const partes = pos.split(' ');
  return partes[0] === 'Eixo' ? partes.slice(0, 2).join(' ') : partes[0];
}

// Categorias distintas de uma lista de lugares, pela ordem em que
// aparecem (ex: SLOTS_VEICULO['6x2 Pusher'] → ['Direção','Pusher','Tração']).
function categoriasDeConfig(lista) {
  if (!lista) return [];
  return [...new Set(lista.map(categoriaPosicao))];
}

// Lugares de uma categoria, pela ordem fixa da lista.
function lugaresDaCategoria(lista, categoria) {
  if (!lista) return [];
  return lista.filter(p => categoriaPosicao(p) === categoria);
}

// Deriva o nº de eixo (inteiro) a partir de um lugar granular de
// reboque, para continuar a alimentar LIMITES_EIXO sem alterações lá.
function eixoDoLugar(pos) {
  if (!pos) return null;
  const m = /^Eixo (\d+)/.exec(pos);
  return m ? parseInt(m[1], 10) : null;
}

// Popula um <select> de categoria (posição/eixo) consoante a
// configuração do veículo/reboque escolhido noutro <select> de
// matrícula. Guarda as opções originais do próprio <select> (definidas
// no HTML) na primeira vez que corre, e usa-as como "fallback" quando
// a matrícula não tem ficha ou a configuração é "Outro" — mantendo o
// comportamento actual nesses casos.
const _opcoesPosicaoFallback = {};
function atualizarCategoriasPosicao(selMatId, selPosId, lista, slotsConfig) {
  const selMat = document.getElementById(selMatId);
  const selPos = document.getElementById(selPosId);
  if (!selMat || !selPos) return;

  if (!(selPosId in _opcoesPosicaoFallback)) {
    _opcoesPosicaoFallback[selPosId] = selPos.innerHTML;
  }

  const item   = (lista || []).find(v => v.matricula === selMat.value);
  const slots  = item ? slotsConfig[item.num_eixos] : null;
  const val    = selPos.value;

  selPos.innerHTML = slots
    ? '<option value="">— selecionar —</option>' +
      categoriasDeConfig(slots).map(c => `<option value="${c}">${c}</option>`).join('')
    : _opcoesPosicaoFallback[selPosId];

  if ([...selPos.options].some(o => o.value === val)) selPos.value = val;
}

// Popula o <select> de lugar do painel de edição (um pneu de cada
// vez): mostra os lugares livres dessa categoria + o lugar actual do
// próprio pneu (para poder ficar como está), pela ordem fixa da
// configuração. Sem configuração conhecida, mantém as opções estáticas
// já existentes no <select> (Direção/Tração ou Eixo 1/2/3) e só
// selecciona o valor actual.
async function atualizarLugaresEdicao(selPosId, tabela, matricula, posAtual, numEixos, slotsConfig, idExcluir) {
  const sel = document.getElementById(selPosId);
  if (!sel) return;

  if (!(selPosId in _opcoesPosicaoFallback)) {
    _opcoesPosicaoFallback[selPosId] = sel.innerHTML;
  }

  const slots = slotsConfig[numEixos];
  if (!slots) {
    sel.innerHTML = _opcoesPosicaoFallback[selPosId];
    if (posAtual && [...sel.options].every(o => o.value !== posAtual)) {
      sel.innerHTML += `<option value="${posAtual}">${posAtual}</option>`;
    }
    sel.value = posAtual || '';
    return;
  }

  const { data } = await sb.from(tabela).select('id,posicao')
    .eq('matricula', matricula).eq('empresa_id', currentEmpresaId).is('mes_desmont', null);
  const ocupados = new Set((data || []).filter(r => r.id !== idExcluir).map(r => r.posicao));
  const opcoes = slots.filter(p => !ocupados.has(p) || p === posAtual);

  sel.innerHTML = '<option value="">— selecionar —</option>' +
    opcoes.map(p => `<option value="${p}">${p}</option>`).join('');
  sel.value = posAtual || '';
}

// Calcula os lugares a atribuir num registo em massa (categoria +
// quantidade): se a configuração tiver lugares definidos para a
// categoria escolhida, distribui a quantidade pelos lugares livres
// dessa categoria (por ordem fixa); caso contrário devolve a
// categoria repetida (comportamento actual, sem lugar granular).
async function resolverLugaresRegisto(tabela, matricula, categoria, quantidade, numEixos, slotsConfig) {
  const lista = slotsConfig[numEixos];
  const lugaresCategoria = lista ? lugaresDaCategoria(lista, categoria) : [];

  if (!categoria || lugaresCategoria.length === 0) {
    return { ok: true, posicoes: Array(quantidade).fill(categoria || null) };
  }

  const { data } = await sb.from(tabela).select('posicao')
    .eq('matricula', matricula).eq('empresa_id', currentEmpresaId).is('mes_desmont', null);
  const ocupados = new Set((data || []).map(r => r.posicao));
  const livres = lugaresCategoria.filter(p => !ocupados.has(p));

  if (livres.length < quantidade) {
    return { ok: false, erro: `Só há ${livres.length} lugar(es) livre(s) em "${categoria}" para ${matricula}.` };
  }
  return { ok: true, posicoes: livres.slice(0, quantidade) };
}

// ── EDIÇÃO EM MASSA (vários registos de uma vez) ──────────────────
// Partilhada entre "Por veículo" e "Por reboque" (ver abrirEdicaoBulkFrota/
// abrirEdicaoBulkReboque) — só os campos preenchidos aqui são
// aplicados a todos os ids selecionados; os deixados em branco
// mantêm o valor que cada registo já tinha. Matrícula/posição/mês de
// montagem/KMs ficam de fora de propósito — são sempre individuais.
let bulkEditTabela = null;
let bulkEditIds = [];

function abrirEdicaoBulk(ids, tabela) {
  if (!ids || ids.length === 0) return;
  bulkEditTabela = tabela;
  bulkEditIds = ids;

  document.getElementById('be-info').innerHTML = `<strong>${ids.length}</strong> registos selecionados`;
  ['be-marca', 'be-medida', 'be-forn', 'be-tipo', 'be-custo', 'be-mo'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  popularSelectorSubtipo('be-marca', 'be-subtipo');
  document.getElementById('be-feedback').classList.add('hidden');
  document.getElementById('painel-editar-bulk').classList.add('open');
}

function fecharEdicaoBulk() {
  document.getElementById('painel-editar-bulk').classList.remove('open');
  bulkEditTabela = null;
  bulkEditIds = [];
}

async function guardarEdicaoBulk() {
  if (!bulkEditTabela || bulkEditIds.length === 0) return;

  const marca   = document.getElementById('be-marca').value.trim().toUpperCase();
  const subtipo = document.getElementById('be-subtipo').value;
  const medida  = document.getElementById('be-medida').value.trim();
  const forn    = document.getElementById('be-forn').value.trim().toUpperCase();
  const tipo    = document.getElementById('be-tipo').value;
  const custoStr= document.getElementById('be-custo').value;
  const moStr   = document.getElementById('be-mo').value;
  const custo   = custoStr !== '' ? parseFloat(custoStr) : undefined;
  const mo      = moStr    !== '' ? parseFloat(moStr)    : undefined;

  if (!marca && !medida && !forn && !tipo && custo === undefined && mo === undefined) {
    showFeedback('be-feedback', 'Preenche pelo menos um campo para aplicar.', true);
    return;
  }

  loading(true);
  const ids = bulkEditIds;
  const tabela = bulkEditTabela;
  const { data: atuais } = await sb.from(tabela).select('id,custo_pneu,custo_mo').in('id', ids).eq('empresa_id', currentEmpresaId);
  const mapaAtuais = {};
  (atuais || []).forEach(r => { mapaAtuais[r.id] = r; });

  let erros = 0;
  for (const id of ids) {
    const updates = {};
    if (marca)  { updates.marca = marca; updates.subtipo = subtipo || null; }
    if (medida) updates.medida = medida;
    if (forn)   updates.fornecedor = forn;
    if (tipo)   updates.tipo = tipo;
    if (custo !== undefined || mo !== undefined) {
      const base = mapaAtuais[id] || {};
      const custoFinal = custo !== undefined ? custo : (base.custo_pneu || 0);
      const moFinal     = mo    !== undefined ? mo    : (base.custo_mo    || 0);
      if (custo !== undefined) updates.custo_pneu = custo;
      if (mo    !== undefined) updates.custo_mo    = mo;
      updates.custo_total = (custoFinal + moFinal) || null;
    }
    const { error } = await sb.from(tabela).update(updates).eq('id', id);
    if (error) erros++;
  }
  loading(false);

  if (erros === 0) {
    showFeedback('be-feedback', ids.length + ' registos atualizados.');
    setTimeout(() => {
      fecharEdicaoBulk();
      if (tabela === 'pneus') loadFrota(); else loadFrotaReboques();
    }, 800);
  } else {
    showFeedback('be-feedback', 'Erro em ' + erros + ' de ' + ids.length + ' registos.', true);
  }
}

// ── UI HELPERS ────────────────────────────────────────────────────

// Só mostra o ecrã de carregar se a operação demorar mais do que isto —
// a maioria das queries volta antes disso e nunca chega a aparecer nada,
// o que evita o "piscar" em ações rápidas (trocar de aba, guardar, etc.).
const LOADING_DELAY_MS = 200;
let loadingTimer = null;

function loading(show) {
  const el = document.getElementById('loading');
  clearTimeout(loadingTimer);
  if (show) {
    loadingTimer = setTimeout(() => el.classList.remove('hidden'), LOADING_DELAY_MS);
  } else {
    el.classList.add('hidden');
  }
}

// `duracaoMs` = quanto tempo a mensagem fica visível (3,5 s por omissão;
// 0 = fica até ser substituída). Cada chamada cancela o temporizador da
// anterior no mesmo elemento — sem isto, o temporizador de uma mensagem
// antiga escondia a nova antes do tempo.
function showFeedback(id, msg, isError = false, duracaoMs = 3500) {
  const el = document.getElementById(id);
  if (!el) return;
  clearTimeout(el._feedbackTimer);
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg;
  el.className = 'feedback ' + (isError ? 'error' : 'success');
  el.classList.remove('hidden');
  if (duracaoMs > 0) el._feedbackTimer = setTimeout(() => el.classList.add('hidden'), duracaoMs);
}

// ── REMIX = SÓ MICHELIN ───────────────────────────────────────────
// O Remix é um serviço exclusivo da Michelin, só para pneus Michelin;
// os restantes vão para recauchutagem normal (Rechapar).
function ehMichelin(marca) {
  return String(marca || '').toUpperCase().includes('MICHELIN');
}

// Destino sugerido ao abrir a desmontagem: Remix se forem todos Michelin.
function destinoPorOmissao(marcas) {
  return marcas.length > 0 && marcas.every(ehMichelin) ? 'Remix' : 'Rechapar';
}

// Mensagem de erro (ou null) se o destino for Remix com pneus de outra marca.
function erroDestinoRemix(destino, marcas) {
  if (destino !== 'Remix') return null;
  const outras = [...new Set(marcas.filter(m => !ehMichelin(m)).map(m => m || 'sem marca'))];
  if (outras.length === 0) return null;
  return 'O Remix é um serviço só para pneus Michelin (' + outras.join(', ') + ' não é). Escolhe "Rechapar" para recauchutagem normal.';
}

// ── EXPORTAR (Excel/PDF) ──────────────────────────────────────────

// Descarrega uma tabela como CSV pronto a abrir no Excel em português:
// separador ';', vírgula decimal e BOM UTF-8 (sem o BOM, o Excel lê os
// acentos mal). `linhas` = array de arrays (números ficam números).
function valorCSV(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace('.', ',') : '';
  const s = String(v);
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function gerarCSV(cabecalhos, linhas) {
  return [cabecalhos, ...linhas].map(l => l.map(valorCSV).join(';')).join('\r\n');
}

function exportarCSV(nomeFicheiro, cabecalhos, linhas) {
  const blob = new Blob(['\ufeff' + gerarCSV(cabecalhos, linhas)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeFicheiro;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Imprime (ou "Guardar como PDF", no diálogo do browser) só um bloco
// da página — ver @media print em style.css. Junta um cabeçalho com o
// nome da empresa/app e a data, retirado depois de imprimir.
function imprimirSecao(id) {
  const alvo = document.getElementById(id);
  if (!alvo) return;
  const titulo = alvo.querySelector('.page-header h2') || alvo.querySelector('.ct span, .ct');
  const cab = document.createElement('div');
  cab.className = 'print-cabecalho';
  cab.textContent = 'FleetTyre · ' + (titulo ? titulo.textContent.trim() : '') + ' · ' + new Date().toLocaleDateString('pt-PT');
  alvo.prepend(cab);
  alvo.classList.add('print-alvo');
  document.body.classList.add('imprimindo');
  const limpar = () => {
    cab.remove();
    alvo.classList.remove('print-alvo');
    document.body.classList.remove('imprimindo');
    window.removeEventListener('afterprint', limpar);
  };
  window.addEventListener('afterprint', limpar);
  window.print();
}

// ── GRÁFICOS ──────────────────────────────────────────────────────

function truncarRotuloGrafico(s, max = 14) {
  s = String(s ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// Desenha o nome de cada categoria em pequeno, na diagonal, mesmo por
// cima da respetiva barra — usado nos gráficos que substituíram os
// circulares (ver mkChart, extraOpts.topLabels), para não precisarem
// de legenda à parte.
const barTopLabelsPlugin = {
  id: 'barTopLabels',
  afterDatasetsDraw(chart) {
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data) return;
    const { ctx } = chart;
    const labels = chart.data.labels;

    ctx.save();
    ctx.font = "10px 'Inter', -apple-system, sans-serif";
    ctx.fillStyle = '#5b6770';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    meta.data.forEach((bar, i) => {
      const label = truncarRotuloGrafico(labels[i]);
      if (!label) return;
      ctx.save();
      ctx.translate(bar.x, bar.y - 6);
      ctx.rotate(-Math.PI / 4);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });

    ctx.restore();
  },
};

function mkChart(id, type, labels, data, colors, extraOpts = {}) {
  if (charts[id]) { charts[id].destroy(); }
  const el = document.getElementById(id);
  if (!el) return;
  const gridC = '#e5e4df';
  const tickC = '#8a8884';

  const baseOpts = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
  };

  const scalesBar = {
    x: { grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 }, maxRotation: 40, autoSkip: false } },
    y: { grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 } } },
  };
  const scalesBarH = {
    x: { grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 } } },
    y: { grid: { display: false }, ticks: { color: tickC, font: { size: 10 } } },
  };

  let opts = { ...baseOpts };
  if (type === 'bar')      opts.scales = extraOpts.indexAxis === 'y' ? scalesBarH : scalesBar;
  if (type === 'line')     opts.scales = scalesBar;
  if (type === 'doughnut') opts.cutout = '62%';

  // Barras que substituem gráficos circulares: rótulo em cima de cada
  // barra em vez de eixo X + legenda à parte.
  if (type === 'bar' && extraOpts.topLabels) {
    // Os rótulos sobem na diagonal a partir do topo da barra: a folga no
    // eixo (grace) e à direita evita que os nomes fiquem cortados na barra
    // mais alta e na última barra.
    opts.layout = { padding: { top: 24, left: 22, right: 56 } };
    opts.scales = {
      x: { grid: { display: false }, ticks: { display: false } },
      y: { grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 } }, grace: '45%', beginAtZero: true },
    };
  }

  const dataset = {
    data,
    borderWidth: type === 'line' ? 2 : 0,
    borderRadius: type === 'bar' ? 4 : 0,
  };

  // Barras com rótulo em cima (substitutas dos circulares): quanto menos
  // categorias, mais grossas (menos espaço vazio); com muitas, afinam
  // progressivamente e, a partir de LIMIAR_SCROLL, o gráfico ganha
  // scroll horizontal com uma largura mínima por barra — ver
  // prepararCanvasBarras — em vez de espremer tudo até ficar ilegível.
  const LIMIAR_SCROLL = 14;
  const PX_POR_BARRA_SCROLL = 46;
  if (type === 'bar' && extraOpts.topLabels) {
    const n = labels.length;
    if      (n <= 4)  { dataset.barPercentage = 0.6;  dataset.categoryPercentage = 0.9; }
    else if (n <= 8)  { dataset.barPercentage = 0.6;  dataset.categoryPercentage = 0.8; }
    else if (n <= LIMIAR_SCROLL) { dataset.barPercentage = 0.55; dataset.categoryPercentage = 0.7; }
    else              { dataset.barPercentage = 0.6;  dataset.categoryPercentage = 0.7; }
  }

  if (type === 'line') {
    dataset.borderColor         = colors[0];
    dataset.backgroundColor     = 'transparent';
    dataset.tension             = 0.3;
    dataset.fill                = false;
    dataset.pointBackgroundColor = colors[0];
    dataset.pointRadius         = 3;
  } else {
    dataset.backgroundColor = colors;
  }

  if (type === 'bar' && extraOpts.topLabels) {
    prepararCanvasBarras(el, labels.length, LIMIAR_SCROLL, PX_POR_BARRA_SCROLL);
  }

  charts[id] = new Chart(el, {
    type,
    data: { labels, datasets: [dataset] },
    options: { ...opts, ...extraOpts },
    plugins: extraOpts.topLabels ? [barTopLabelsPlugin] : [],
  });
}

// Com muitas categorias, em vez de espremer as barras até ficarem
// ilegíveis, o gráfico ganha scroll horizontal: envolve o canvas num
// wrapper com uma largura mínima por barra, dentro de um contentor com
// overflow-x. Idempotente — reutiliza o wrapper se já existir (o mesmo
// gráfico é recriado sempre que a página recarrega).
function prepararCanvasBarras(canvas, numCategorias, limiarScroll, pxPorBarra) {
  let inner = canvas.parentElement;
  let outer;

  if (inner.classList.contains('bar-scroll-inner')) {
    outer = inner.parentElement;
  } else {
    outer = inner;
    inner = document.createElement('div');
    inner.className = 'bar-scroll-inner';
    outer.insertBefore(inner, canvas);
    inner.appendChild(canvas);
  }

  const precisaScroll = numCategorias > limiarScroll;
  outer.classList.toggle('bar-scroll-outer', precisaScroll);
  inner.style.width = precisaScroll ? (numCategorias * pxPorBarra) + 'px' : '100%';
}

// ── VALORES DOS CARTÕES (KPI) ─────────────────────────────────────
// Um valor grande (ex.: "€ 105 144,28") partia em duas linhas no cartão.
// Agora fica sempre numa linha: se não couber, a letra desse valor
// encolhe o necessário (até um mínimo legível); os que cabem ficam no
// tamanho normal. Reage a mudanças de texto e de largura da janela.
const KPI_FONTE_MIN = 13;
function encaixarValorKpi(el) {
  if (!el || el.style.fontSize && !el.dataset.kpiAuto) return; // tamanho fixo definido à mão no HTML
  el.style.fontSize = '';
  delete el.dataset.kpiAuto;
  if (!el.clientWidth) return; // escondido: volta a medir quando aparecer
  // Largura real do texto (com fração de píxel): scrollWidth arredonda e
  // deixava passar textos meio píxel maiores, que apareciam com "…".
  const larguraTexto = () => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  };
  let tam = parseFloat(getComputedStyle(el).fontSize);
  while (larguraTexto() > el.clientWidth - 1 && tam > KPI_FONTE_MIN) {
    tam -= 1;
    el.style.fontSize = tam + 'px';
    el.dataset.kpiAuto = '1';
  }
}
function encaixarValoresKpi() {
  document.querySelectorAll('.kpi-v').forEach(encaixarValorKpi);
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && document.addEventListener) {
  document.addEventListener('DOMContentLoaded', () => {
    const obs = new MutationObserver(muts => {
      const alvos = new Set();
      muts.forEach(m => {
        const n = m.target.nodeType === 3 ? m.target.parentElement : m.target;
        const kv = n && n.closest && n.closest('.kpi-v');
        if (kv) alvos.add(kv);
        else if (m.type === 'attributes' && n && n.classList) n.querySelectorAll('.kpi-v').forEach(e => alvos.add(e));
      });
      alvos.forEach(encaixarValorKpi);
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(encaixarValoresKpi, 120); });
    // A fonte da app (Inter) chega depois do primeiro desenho e é mais larga.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(encaixarValoresKpi);
  });
}
