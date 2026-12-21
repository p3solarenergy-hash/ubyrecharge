/* Compartilhar/anexar um ponto UBY: bottom sheet com cartão do ponto, prévia de como o link
   aparece no WhatsApp, e opções WhatsApp, copiar link e compartilhar nativo.
   Sem biblioteca. Dados em window.UBY_PONTOS (assets/pontos/dados.js). */
(function () {
  'use strict';
  var P = window.UBY_PONTOS || {};
  var calmo = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var temNativo = typeof navigator.share === 'function';
  var dlg, painel, atual, origem, avisoT;

  var IC = {
    bolt: '<svg viewBox="0 0 24 24"><path d="M14 1 4 14h7l-2 9 11-14h-7z" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    wa: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.5-.3z"/></svg>',
    cp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
    ok: '<svg viewBox="0 0 24 24" class="ub-tick"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    erro: '<svg viewBox="0 0 24 24"><path d="M12 7v6m0 4h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    nt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>'
  };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function $(s) { return dlg.querySelector(s); }

  function montar() {
    dlg = document.createElement('dialog');
    dlg.className = 'ub-sheet';
    dlg.setAttribute('aria-labelledby', 'ub-tit');
    dlg.innerHTML =
      '<div class="ub-fundo" data-fechar></div>' +
      '<div class="ub-painel" role="document">' +
        '<span class="ub-alca" aria-hidden="true"></span>' +
        '<div class="ub-topo"><h2 id="ub-tit">Compartilhar ponto</h2><button type="button" class="ub-fechar" data-fechar aria-label="Fechar">' + IC.x + '</button></div>' +
        '<div class="ub-cartao"><span class="ub-ic">' + IC.bolt + '</span><span><b class="ub-nome"></b><span class="ub-end"></span><span class="ub-chips"></span></span></div>' +
        '<div class="ub-acoes">' +
          '<a class="ub-acao ub-wa" style="--d:.06s" target="_blank" rel="noopener"><i>' + IC.wa + '</i>WhatsApp</a>' +
          '<button type="button" class="ub-acao ub-cp" style="--d:.11s"><i>' + IC.cp + '</i><span>Copiar link</span></button>' +
          '<button type="button" class="ub-acao ub-nt" style="--d:.16s"><i>' + IC.nt + '</i>Mais opções</button>' +
        '</div>' +
        '<input class="ub-campo" readonly aria-label="Link do ponto">' +
        '<div class="ub-rot">Prévia ao anexar o link</div>' +
        '<div class="ub-bolha"><div class="ub-prev" aria-busy="true">' +
          '<div class="ub-prev-img"><img alt="" decoding="async"><div class="ub-esq"></div>' +
            '<div class="ub-prev-erro"><div>Não foi possível montar a prévia.<br><button type="button" class="ub-tentar">Tentar de novo</button></div></div></div>' +
          '<div class="ub-prev-txt"><b class="ub-p-tit"></b><p class="ub-p-desc"></p><small>ubyrecharge.net.br</small></div>' +
        '</div><a class="ub-bolha-url" target="_blank" rel="noopener"></a></div>' +
        '<div class="ub-status" role="status" aria-live="polite"></div>' +
      '</div>';
    document.body.appendChild(dlg);
    painel = $('.ub-painel');
    if (!temNativo) { $('.ub-nt').remove(); $('.ub-acoes').classList.add('ub-sem-nativo'); }

    dlg.addEventListener('click', function (e) { if (e.target.closest('[data-fechar]')) fechar(); });
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); fechar(); });
    $('.ub-cp').addEventListener('click', copiar);
    $('.ub-wa').addEventListener('click', function () { marcar($('.ub-wa'), true); });
    if (temNativo) $('.ub-nt').addEventListener('click', nativo);
    $('.ub-tentar').addEventListener('click', function () { carregarPrevia(true); });
    arrastar();
  }

  function abrir(slug, botao) {
    var p = P[slug];
    if (!p) return;
    if (!dlg) montar();
    atual = p; origem = botao || document.activeElement;
    var texto = p.nome + ' · eletroposto UBY em Londrina';
    $('.ub-nome').textContent = p.nome;
    $('.ub-end').textContent = p.endereco + ' · ' + p.cidade;
    $('.ub-chips').textContent = p.chips.join(' · ');
    $('.ub-p-tit').textContent = p.titulo;
    $('.ub-p-desc').textContent = p.descricao;
    $('.ub-bolha-url').textContent = p.url;
    $('.ub-bolha-url').href = p.url;
    $('.ub-wa').href = 'https://wa.me/?text=' + encodeURIComponent(texto + '\n' + p.url);
    $('.ub-campo').value = p.url;
    $('.ub-campo').classList.remove('ub-ver');
    $('.ub-status').textContent = '';
    [].forEach.call(dlg.querySelectorAll('.ub-acao'), function (b) { b.classList.remove('ub-ok', 'ub-erro'); });
    $('.ub-cp span').textContent = 'Copiar link';
    carregarPrevia(false);

    document.documentElement.style.overflow = 'hidden';
    dlg.showModal();
    painel.style.transform = '';
    // dois quadros: o navegador pinta o estado fechado antes de animar a subida
    requestAnimationFrame(function () { requestAnimationFrame(function () { dlg.classList.add('ub-aberto'); }); });
    setTimeout(function () { $('.ub-fechar').focus({ preventScroll: true }); }, calmo ? 0 : 60);
  }

  function fechar() {
    if (!dlg || !dlg.open) return;
    dlg.classList.remove('ub-aberto', 'ub-arrastando');
    painel.style.transform = '';
    var fim = function () {
      if (dlg.classList.contains('ub-aberto')) return;
      dlg.close();
      document.documentElement.style.overflow = '';
      if (origem && origem.focus) origem.focus({ preventScroll: true });
    };
    if (calmo) fim(); else setTimeout(fim, 300);
  }

  function carregarPrevia(denovo) {
    var prev = $('.ub-prev'), img = $('.ub-prev-img img');
    prev.classList.remove('ub-pronta', 'ub-falhou');
    prev.setAttribute('aria-busy', 'true');
    $('.ub-status').textContent = 'Montando a prévia…';
    var src = atual.imagem + (denovo ? (atual.imagem.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now() : '');
    var ok = function () {
      prev.classList.add('ub-pronta'); prev.setAttribute('aria-busy', 'false');
      $('.ub-status').textContent = 'Prévia pronta';
    };
    var falhou = function () {
      prev.classList.add('ub-falhou'); prev.setAttribute('aria-busy', 'false');
      $('.ub-status').textContent = 'Sem prévia agora, mas o link funciona normalmente.';
    };
    img.onload = function () { (img.decode ? img.decode().catch(function () {}) : Promise.resolve()).then(ok); };
    img.onerror = falhou;
    img.alt = 'Prévia: ' + atual.nome;
    if (img.getAttribute('src') === src && img.complete && img.naturalWidth) ok(); else img.src = src;
  }

  function marcar(btn, ok, rotulo) {
    btn.classList.remove('ub-ok', 'ub-erro');
    void btn.offsetWidth; // reinicia a animação
    btn.classList.add(ok ? 'ub-ok' : 'ub-erro');
    if (rotulo && btn.querySelector('span')) btn.querySelector('span').textContent = rotulo;
  }

  function aviso(txt, ok) {
    var a = document.querySelector('.ub-aviso');
    if (!a) { a = document.createElement('div'); a.className = 'ub-aviso'; a.setAttribute('role', 'status'); a.setAttribute('aria-live', 'polite'); }
    // o aviso precisa ficar dentro do dialog aberto (top layer) para aparecer por cima
    (dlg && dlg.open ? dlg : document.body).appendChild(a);
    a.className = 'ub-aviso' + (ok ? '' : ' ub-aviso-erro');
    a.innerHTML = (ok ? IC.ok : IC.erro) + '<span>' + esc(txt) + '</span>';
    requestAnimationFrame(function () { a.classList.add('ub-ver'); });
    clearTimeout(avisoT);
    avisoT = setTimeout(function () { a.classList.remove('ub-ver'); }, 2400);
  }

  function copiaAntiga(txt) {
    var t = document.createElement('textarea');
    t.value = txt; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    (dlg || document.body).appendChild(t); t.select(); t.setSelectionRange(0, txt.length);
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    t.remove(); return ok;
  }

  function copiar() {
    var btn = $('.ub-cp'), url = atual.url;
    var sucesso = function () {
      marcar(btn, true, 'Link copiado');
      aviso('Link copiado. É só colar no WhatsApp.', true);
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
    };
    var erro = function () {
      marcar(btn, false, 'Não copiou');
      var c = $('.ub-campo'); c.classList.add('ub-ver'); c.focus(); c.select();
      aviso('Não deu para copiar. Toque e segure o link abaixo.', false);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(sucesso, function () { copiaAntiga(url) ? sucesso() : erro(); });
    } else if (copiaAntiga(url)) sucesso(); else erro();
  }

  function nativo() {
    var btn = $('.ub-nt');
    navigator.share({ title: atual.titulo, text: atual.nome + ' · eletroposto UBY em Londrina', url: atual.url })
      .then(function () { marcar(btn, true); aviso('Compartilhado.', true); })
      .catch(function (e) { if (e && e.name === 'AbortError') return; marcar(btn, false); aviso('Não foi possível abrir o compartilhamento.', false); });
  }

  // arrastar o painel para baixo fecha
  function arrastar() {
    var y0 = null, dy = 0, t0 = 0;
    painel.addEventListener('pointerdown', function (e) {
      if (!e.target.closest('.ub-alca,.ub-topo') || e.target.closest('button')) return;
      y0 = e.clientY; dy = 0; t0 = Date.now();
    });
    window.addEventListener('pointermove', function (e) {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      if (dy > 4) { dlg.classList.add('ub-arrastando'); painel.style.transform = 'translateY(' + dy + 'px)'; }
    });
    var solta = function () {
      if (y0 === null) return;
      var v = dy / Math.max(1, Date.now() - t0);
      y0 = null; dlg.classList.remove('ub-arrastando');
      if (dy > 110 || v > 0.6) fechar(); else painel.style.transform = '';
    };
    window.addEventListener('pointerup', solta);
    window.addEventListener('pointercancel', solta);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-compartilhar]');
    if (!b) return;
    e.preventDefault();
    abrir(b.getAttribute('data-compartilhar'), b);
  });

  // entrada suave das seções da página do ponto
  var rv = document.querySelectorAll('.pt-rv');
  if (rv.length) {
    if ('IntersectionObserver' in window && !calmo) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in-view'); io.unobserve(x.target); } });
      }, { threshold: 0.12 });
      [].forEach.call(rv, function (el) { io.observe(el); });
    } else [].forEach.call(rv, function (el) { el.classList.add('in-view'); });
  }

  // home: chegada por âncora antiga (#robert-koch etc.) destaca o cartão certo
  function destacar() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!P[id]) return;
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.add('in-view');
    el.scrollIntoView({ behavior: calmo ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('st-destaque'); void el.offsetWidth; el.classList.add('st-destaque');
  }
  window.addEventListener('hashchange', destacar);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', destacar); else destacar();

  window.UBYCompartilhar = { abrir: abrir, fechar: fechar };
})();
