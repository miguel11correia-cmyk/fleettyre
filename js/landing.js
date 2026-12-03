// Landing pública (index.html): carrossel do hero e formulário de contacto.
// Em ficheiro próprio (não <script> inline) para a CSP não precisar de
// 'unsafe-inline' em script-src.

(function () {
  var slides = document.querySelectorAll('.lp-slide');
  var dots = document.querySelectorAll('.lp-hero-dot');
  if (slides.length < 2) return;
  var i = 0;

  function irPara(n) {
    slides[i].classList.remove('active');
    dots[i].classList.remove('active');
    i = n;
    slides[i].classList.add('active');
    dots[i].classList.add('active');
  }

  dots.forEach(function (dot, n) {
    dot.addEventListener('click', function () { irPara(n); });
  });

  setInterval(function () { irPara((i + 1) % slides.length); }, 5000);
})();

// Secções abaixo da dobra aparecem suavemente ao entrar no ecrã. A
// classe .js só é posta aqui, por isso sem JavaScript o conteúdo fica
// sempre visível (ver .js .revela no <style> de index.html).
(function () {
  var els = document.querySelectorAll('.revela');
  if (!els.length) return;
  if (!('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('js');
  var io = new IntersectionObserver(function (entradas) {
    entradas.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add('visivel'); io.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  els.forEach(function (el) {
    // O que já está no ecrã ao carregar aparece logo, sem animação.
    var r = el.getBoundingClientRect();
    if (r.top < window.innerHeight) el.classList.add('visivel');
    else io.observe(el);
  });
})();

document.getElementById('contacto-form').addEventListener('submit', enviarContacto);

async function enviarContacto(event) {
  event.preventDefault();

  var btn      = document.getElementById('c-submit');
  var feedback = document.getElementById('c-feedback');
  feedback.className = 'lp-contact-feedback';
  feedback.textContent = '';

  var dados = {
    nome:     document.getElementById('c-nome').value.trim(),
    empresa:  document.getElementById('c-empresa').value.trim(),
    email:    document.getElementById('c-email').value.trim(),
    mensagem: document.getElementById('c-mensagem').value.trim(),
    website:  document.getElementById('c-website').value.trim(),
  };

  btn.disabled = true;
  btn.textContent = 'A enviar…';

  try {
    var resp = await fetch('/api/contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
    });
    var resultado = await resp.json();

    if (resultado.ok) {
      feedback.className = 'lp-contact-feedback success';
      feedback.textContent = 'Mensagem enviada! Entraremos em contacto brevemente.';
      document.getElementById('contacto-form').reset();
    } else {
      feedback.className = 'lp-contact-feedback error';
      feedback.textContent = resultado.erro || 'Erro ao enviar. Tenta novamente.';
    }
  } catch (e) {
    feedback.className = 'lp-contact-feedback error';
    feedback.textContent = 'Erro de ligação. Tenta novamente.';
  }

  btn.disabled = false;
  btn.textContent = 'Enviar mensagem';
  return false;
}
