// ── DESPACHANTE DE EVENTOS (sem handlers inline) ────────────────────
// Em vez de onclick="fn(1,'x')" (que obriga a CSP a aceitar
// 'unsafe-inline' em script-src — porta aberta a XSS), os elementos
// declaram a acção em atributos de dados:
//
//   <button data-onclick="apagarMarca" data-args='[3,"MICHELIN"]'>
//
// e um único listener por tipo de evento, aqui, chama a função global
// com esses argumentos. Tipos suportados: click, input, change,
// keydown, submit. Valores especiais em data-args:
//   "$this"  → o próprio elemento (o antigo `this`)
//   "$event" → o evento
//   "$value" → elemento.value
// Outros atributos:
//   data-prevent   → faz preventDefault() (o antigo `return false`)
//   data-maiusculas → converte o texto escrito para maiúsculas
//
// Nos templates JS usa-se argsAttr(...) (utils.js) para gerar o
// data-args já escapado.
//
// Tem de carregar ANTES dos outros scripts que registam listeners em
// `document` (custom-select, pdf-anexo): quando um handler chama
// event.stopPropagation(), aqui também se pára a propagação imediata,
// para esses listeners continuarem a não receber o evento — como
// acontecia com os handlers inline.

(function () {
  const TIPOS = ['click', 'input', 'change', 'keydown', 'submit'];

  function resolverArgs(raw, el, ev) {
    if (!raw) return [];
    let args;
    try {
      args = JSON.parse(raw);
    } catch (e) {
      console.error('data-args inválido:', raw, el);
      return [];
    }
    return args.map(a => a === '$this' ? el : a === '$event' ? ev : a === '$value' ? el.value : a);
  }

  function despachar(ev) {
    const attr = 'data-on' + ev.type;
    const seletor = '[' + attr + ']';
    let el = ev.target instanceof Element ? ev.target.closest(seletor) : null;

    // Percorre os antepassados com acção para o mesmo evento, como a
    // propagação dos handlers inline (o de dentro primeiro).
    while (el) {
      const nome = el.getAttribute(attr);
      const fn = window[nome];
      if (typeof fn === 'function') {
        const resultado = fn.apply(el, resolverArgs(el.getAttribute('data-args'), el, ev));
        if (resultado === false || el.hasAttribute('data-prevent')) ev.preventDefault();
      } else {
        console.error('Função inexistente em ' + attr + ':', nome);
      }
      if (ev.cancelBubble) {
        ev.stopImmediatePropagation();
        break;
      }
      el = el.parentElement ? el.parentElement.closest(seletor) : null;
    }
  }

  TIPOS.forEach(t => document.addEventListener(t, despachar));

  // Em captura, para o valor já estar em maiúsculas quando qualquer
  // outro listener de input o ler.
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (el instanceof Element && el.hasAttribute('data-maiusculas')) {
      el.value = el.value.toUpperCase();
    }
  }, true);
})();
