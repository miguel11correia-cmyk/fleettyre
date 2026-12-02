// ── NAVEGAÇÃO ─────────────────────────────────────────────────────

let secaoActiva = 'veiculos';

// Sidebar em mobile (≤768px) passa a um painel deslizante em vez de
// coluna permanente — ver .sidebar.mobile-open em style.css.
function toggleMobileSidebar(force) {
  const sidebar = document.querySelector('.sidebar');
  const scrim = document.querySelector('.sidebar-scrim');
  if (!sidebar) return;
  const open = typeof force === 'boolean' ? force : !sidebar.classList.contains('mobile-open');
  sidebar.classList.toggle('mobile-open', open);
  if (scrim) scrim.classList.toggle('visible', open);
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { toggleMobileSidebar(false); fecharPainelTopo(); }
});

// Fecha todos os painéis laterais/centrais abertos, cada um pelo seu
// próprio botão ✕ (que já faz a limpeza certa de cada painel — estado,
// seleção, etc.). Chamada ao clicar no fundo (#scrim-paineis), com Esc
// e ao mudar de página.
function fecharPaineisAbertos() {
  document.querySelectorAll('.panel.open').forEach(fecharPainelEl);
}

function fecharPainelEl(p) {
  const btn = p.querySelector('.panel-head .btn-close');
  if (btn) btn.click(); else p.classList.remove('open');
}

// Clique no fundo / Esc: fecha só o painel de cima (o último no DOM —
// ex.: o painel "Editar veículo" aberto por cima da janela de Registos).
function fecharPainelTopo() {
  const abertos = [...document.querySelectorAll('.panel.open')];
  if (abertos.length) fecharPainelEl(abertos[abertos.length - 1]);
}

// Só a troca de estado da barra lateral (menu visível + botão realçado),
// sem carregar a página por omissão de cada secção — usada quando se quer
// ir direto a uma página específica dessa secção (ver inicio.js).
function toggleSecaoSemCarregar(secao) {
  secaoActiva = secao;
  document.getElementById('menu-registos')?.classList.toggle('hidden', secao !== 'registos');
  document.getElementById('menu-veiculos').classList.toggle('hidden', secao !== 'veiculos');
  document.getElementById('menu-reboques').classList.toggle('hidden', secao !== 'reboques');
  document.getElementById('btn-registos').classList.toggle('active', secao === 'registos');
  document.getElementById('btn-veiculos').classList.toggle('secao-active', secao === 'veiculos');
  document.getElementById('btn-reboques').classList.toggle('secao-active', secao === 'reboques');
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
}

function toggleSecao(secao) {
  toggleSecaoSemCarregar(secao);
  if (secao === 'registos') {
    navRegistos();
  } else if (secao === 'veiculos') {
    nav('frota', document.querySelector('[data-page="frota"]'));
  } else {
    navR('frota-r', document.querySelector('[data-page="frota-r"]'));
  }
}

// Página central, fora da troca Registos/Camiões/Reboques — sempre
// acessível, independentemente da secção onde se está.
function navInicio() {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  toggleMobileSidebar(false);
  fecharPainel();
  fecharPainelRegistoGeral();
  document.getElementById('btn-inicio').classList.add('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  // Início não pertence a nenhuma das secções — esconde sempre o
  // submenu de quem quer que tenha sido a última visitada.
  document.getElementById('menu-registos')?.classList.add('hidden');
  document.getElementById('menu-veiculos').classList.add('hidden');
  document.getElementById('menu-reboques').classList.add('hidden');
  document.getElementById('btn-veiculos').classList.remove('secao-active');
  document.getElementById('btn-reboques').classList.remove('secao-active');
  document.getElementById('page-inicio').classList.remove('hidden');
  loadInicio();
}

// Página "Compras" (Fornecedores + Marcas) — tal como o Início, fora
// das três secções, sempre acessível independentemente de onde se está.
function navCompras() {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  toggleMobileSidebar(false);
  fecharPainel();
  fecharPainelRegistoGeral();
  document.getElementById('btn-compras').classList.add('active');
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('menu-registos')?.classList.add('hidden');
  document.getElementById('menu-veiculos').classList.add('hidden');
  document.getElementById('menu-reboques').classList.add('hidden');
  document.getElementById('btn-veiculos').classList.remove('secao-active');
  document.getElementById('btn-reboques').classList.remove('secao-active');
  document.getElementById('page-compras').classList.remove('hidden');
  loadCompras();
}

// Página "Stock" — tal como Início/Compras, fora das três secções,
// sempre acessível independentemente de onde se está (uma fatura de
// stock não é mais ou menos "de camião" do que "de reboque" enquanto
// conceito de navegação — ver "Visão geral" dentro da própria página).
function navStock() {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  toggleMobileSidebar(false);
  fecharPainel();
  fecharPainelRegistoGeral();
  document.getElementById('btn-stock').classList.add('active');
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('menu-registos')?.classList.add('hidden');
  document.getElementById('menu-veiculos').classList.add('hidden');
  document.getElementById('menu-reboques').classList.add('hidden');
  document.getElementById('btn-veiculos').classList.remove('secao-active');
  document.getElementById('btn-reboques').classList.remove('secao-active');
  document.getElementById('page-stock').classList.remove('hidden');
  loadStock();
}

// Secção "Registos" — partilhada entre veículos e reboques (fornecedores,
// marcas, e as fichas de frota), para não ficar escondida dentro de um
// dos dois modos.
function navReg(id, el) {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
  toggleMobileSidebar(false);
  fecharPainelRegistoGeral();
  const page = document.getElementById('page-' + id);
  if (!page) return;
  page.classList.remove('hidden');
  if (el) el.classList.add('active');

  if      (id === 'fornecedores-registo') renderGestaoFornecedores();
  else if (id === 'marcas-registo')       renderGestaoMarcas();
  else if (id === 'frota-cadastro')       initFrotaCadastro();
  else if (id === 'frota-cadastro-r')     initFrotaCadastroReboques();
  else if (id === 'telemetria')           initTelemetria();
  else if (id === 'email-integracao')     initEmailIntegracao();
  else if (id === 'utilizadores')         initUtilizadores();
}

function nav(id, el) {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
  toggleMobileSidebar(false);
  const page = document.getElementById('page-' + id);
  if (!page) return;
  page.classList.remove('hidden');
  if (el) el.classList.add('active');
  fecharPainel();
  fecharPainelRegistoGeral();

  if      (id === 'frota')         initFrotaSelect();
  else if (id === 'alertas')       loadAlertas();
  else if (id === 'analytics')     loadAnalytics();
}

function navR(id, el) {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  document.getElementById('btn-inicio')?.classList.remove('active');
  document.getElementById('btn-registos')?.classList.remove('active');
  document.getElementById('btn-definicoes')?.classList.remove('active');
  document.getElementById('btn-compras')?.classList.remove('active');
  document.getElementById('btn-stock')?.classList.remove('active');
  toggleMobileSidebar(false);
  fecharPainelRegistoGeral();

  const page = document.getElementById('page-' + id);
  if (!page) return;
  page.classList.remove('hidden');
  if (el) el.classList.add('active');

  if      (id === 'frota-r')        initFrotaSelectReboques();
  else if (id === 'alertas-r')      loadAlertasReboques();
  else if (id === 'analytics-r')    loadAnalyticsReboques();
}


// ── REGISTOS E DEFINIÇÕES ─────────────────────────────────────────
// Páginas "soltas", fora das secções Camiões/Reboques (como Início).
function mostrarPaginaSolta(pageId, btnId) {
  fecharPaineisAbertos();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.ni').forEach(n => n.classList.remove('active'));
  ['btn-inicio', 'btn-compras', 'btn-stock', 'btn-registos', 'btn-definicoes'].forEach(id => document.getElementById(id)?.classList.toggle('active', id === btnId));
  toggleMobileSidebar(false);
  ['menu-veiculos', 'menu-reboques'].forEach(id => document.getElementById(id)?.classList.add('hidden'));
  document.getElementById('btn-veiculos')?.classList.remove('secao-active');
  document.getElementById('btn-reboques')?.classList.remove('secao-active');
  document.getElementById(pageId).classList.remove('hidden');
}

const REGISTOS = {
  'fornecedores-registo': { titulo: 'Fornecedores', init: () => renderGestaoFornecedores() },
  'marcas-registo':       { titulo: 'Marcas',       init: () => renderGestaoMarcas() },
  'frota-cadastro':       { titulo: 'Veículos',     init: () => initFrotaCadastro() },
  'frota-cadastro-r':     { titulo: 'Reboques',     init: () => initFrotaCadastroReboques() },
};
let registosPreparados = false;

// Na primeira vez, move as páginas de cada registo para dentro da janela
// central, e os painéis que elas tinham lá dentro (ex.: "Editar veículo")
// para a raiz da app — um elemento fixo dentro de uma janela com
// transform ficaria preso a ela.
function prepararRegistos() {
  if (registosPreparados) return;
  registosPreparados = true;
  const corpo = document.getElementById('modal-registo-body');
  const app = document.getElementById('app');
  Object.keys(REGISTOS).forEach(id => {
    const pg = document.getElementById('page-' + id);
    if (!pg) return;
    pg.querySelectorAll('.panel').forEach(painel => app.appendChild(painel));
    pg.classList.add('hidden', 'registo-embutido');
    corpo.appendChild(pg);
  });
}

function atualizarContagensRegistos() {
  const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
  set('reg-n-forn', (listaFornecedores || []).length);
  set('reg-n-marcas', (listaMarcas || []).length);
  set('reg-n-veic', (listaVeiculos || []).length);
  set('reg-n-reb', (listaReboquesFrota || []).length);
}

function navRegistos() {
  prepararRegistos();
  mostrarPaginaSolta('page-registos', 'btn-registos');
  atualizarContagensRegistos();
}

function abrirRegisto(id) {
  const reg = REGISTOS[id];
  if (!reg) return;
  prepararRegistos();
  Object.keys(REGISTOS).forEach(k => document.getElementById('page-' + k)?.classList.toggle('hidden', k !== id));
  document.getElementById('modal-registo-titulo').textContent = reg.titulo;
  document.getElementById('modal-registo').classList.add('open');
  reg.init();
}

async function fecharRegisto() {
  document.getElementById('modal-registo').classList.remove('open');
  // O que se acrescentou/apagou lá dentro reflecte-se nas contagens
  // dos cartões e nas listas usadas no resto da app.
  await Promise.all([carregarListasFornMarca(), carregarListaVeiculos(), carregarListaReboquesFrota()]);
  atualizarContagensRegistos();
}

const SECOES_DEFINICOES = {
  conta:        'def-sec-conta',
  telemetria:   'page-telemetria',
  email:        'page-email-integracao',
  utilizadores: 'page-utilizadores',
};
let definicoesPreparadas = false;

function prepararDefinicoes() {
  if (definicoesPreparadas) return;
  definicoesPreparadas = true;
  const conteudo = document.getElementById('def-conteudo');
  ['page-telemetria', 'page-email-integracao', 'page-utilizadores'].forEach(id => {
    const pg = document.getElementById(id);
    if (!pg) return;
    pg.classList.add('hidden', 'def-sec');
    pg.classList.remove('page');
    conteudo.appendChild(pg);
  });
}

// sec opcional: abre directamente essa secção (ex.: 'email' ao voltar
// de ligar o Outlook). Sem sec: em ecrã largo abre "A minha conta"; no
// telemóvel mostra só a lista, como nos Ajustes do iPhone.
function navDefinicoes(sec) {
  prepararDefinicoes();
  mostrarPaginaSolta('page-definicoes', 'btn-definicoes');
  const estreito = window.matchMedia('(max-width: 768px)').matches;
  if (typeof sec === 'string') abrirSecaoDefinicoes(sec);
  else if (estreito) voltarListaDefinicoes();
  else abrirSecaoDefinicoes('conta');
}

function abrirSecaoDefinicoes(sec) {
  const alvo = SECOES_DEFINICOES[sec];
  if (!alvo) return;
  if (sec === 'utilizadores' && !isAdmin) return;
  Object.values(SECOES_DEFINICOES).forEach(id => document.getElementById(id)?.classList.toggle('hidden', id !== alvo));
  document.querySelectorAll('.def-item').forEach(b => b.classList.toggle('active', b.dataset.sec === sec));
  document.getElementById('def-layout').classList.add('mostrar-conteudo');
  if (sec === 'conta') abrirContaDefinicoes();
  else if (sec === 'telemetria') initTelemetria();
  else if (sec === 'email') initEmailIntegracao();
  else if (sec === 'utilizadores') initUtilizadores();
}

function voltarListaDefinicoes() {
  document.getElementById('def-layout').classList.remove('mostrar-conteudo');
}
