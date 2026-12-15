/* UI/UX batch 2026-12-15: pendamping tampilan, tidak mengubah data/harga. */
(function () {
  'use strict';
  var rp = function (n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function injectChrome() {
    if (document.getElementById('main-header') || document.querySelector('.uiux-topnav')) return;
    if (/\/admin\//.test(location.pathname)) return;
    var nav = document.createElement('div');
    nav.className = 'uiux-topnav';
    nav.innerHTML = '<div class="uiux-topnav-inner"><a class="uiux-brand" href="/">Paket Sembako</a>' +
      '<a href="/#katalog">Katalog</a><a href="/cara-belanja.html">Cara Belanja</a>' +
      '<a href="/blog.html">Blog</a><a href="/faq.html">FAQ</a><a href="/akun.html">Akun</a>' +
      '<a href="https://wa.me/628993370200" target="_blank" rel="noopener noreferrer">WhatsApp 0899-3370-200</a></div>';
    document.body.insertBefore(nav, document.body.firstChild);
    var foot = document.createElement('footer');
    foot.className = 'uiux-footer';
    foot.innerHTML = '<p>&copy; 2026 Paket Sembako. Semua hak dilindungi.</p>' +
      '<p><a href="/">Beranda</a><a href="/#katalog">Katalog</a><a href="/blog.html">Blog</a>' +
      '<a href="/returns.html">Pengembalian</a><a href="mailto:online@paketsembako.com">online@paketsembako.com</a></p>';
    document.body.appendChild(foot);
  }

  function fixBlog() {
    var total = document.getElementById('hero-total');
    if (!total) return;
    var staticCards = document.querySelectorAll('.pk-card').length;
    if (staticCards > 0) {
      total.textContent = String(staticCards);
      var empty = document.getElementById('empty-state');
      if (empty) empty.classList.add('hidden');
      var gridTitle = document.getElementById('all-articles-title');
      if (gridTitle) gridTitle.style.display = 'none';
    }
  }

  function isLoggedIn() {
    try {
      return !!(localStorage.getItem('gosembako_user'));
    } catch (e) { return false; }
  }

  function guardCredit() {
    ['Bayar Gajian', 'PayLater'].forEach(function (value) {
      var input = document.querySelector('input[name="pay-method"][value="' + value + '"]');
      if (!input) return;
      if (!isLoggedIn()) {
        input.disabled = true;
        var small = input.closest('label') && input.closest('label').querySelector('small');
        if (small) small.textContent = '[CONTOH] Khusus akun terdaftar — masuk dulu';
      }
    });
  }

  function clearExampleAddress() {
    var addr = document.getElementById('customer-address');
    if (addr && /\[CONTOH\]|Alamat utama/i.test(addr.value)) addr.value = '';
  }

  function renderSummaryLines() {
    var box = document.getElementById('order-summary-lines');
    if (!box) return;
    var cart = [];
    try { cart = JSON.parse(localStorage.getItem('sembako_cart')) || []; } catch (e) { cart = []; }
    if (!cart.length) { box.innerHTML = ''; return; }
    box.innerHTML = cart.map(function (item) {
      var qty = Number(item.qty || item.quantity || item.jumlah || 1);
      var price = Number(item.harga || item.price || 0);
      return '<div class="order-summary-line"><span>' + esc(item.nama || item.name || 'Produk') +
        ' &times; ' + qty + '</span><strong>' + rp(price * qty) + '</strong></div>';
    }).join('');
  }

  function ctaReason() {
    var btn = document.getElementById('send-order-btn');
    var reason = document.getElementById('checkout-cta-reason');
    if (!btn || !reason) return;
    var totalEl = document.getElementById('payment-summary-total');
    var total = totalEl ? totalEl.textContent.trim() : '';
    if (btn.disabled) {
      var pay = document.querySelector('input[name="pay-method"]:checked');
      reason.textContent = !pay
        ? 'Pilih metode pembayaran dulu untuk melanjutkan.'
        : 'Lengkapi nama, nomor WhatsApp, dan alamat pengiriman dulu.';
    } else {
      reason.textContent = '';
      var label = btn.querySelector('span') || btn;
      if (total && total !== 'Rp 0' && !/Rp/.test(btn.textContent)) {
        btn.setAttribute('aria-label', 'Kirim pesanan ke WhatsApp, total sementara ' + total);
      }
    }
  }

  function markNegatives() {
    document.querySelectorAll('[id^="stat-"],[id^="summary-"]').forEach(function (el) {
      if (/^-|Rp\s*-/.test(el.textContent.trim())) el.classList.add('uiux-negative');
    });
  }

  function run() {
    injectChrome(); fixBlog(); guardCredit(); clearExampleAddress();
    renderSummaryLines(); ctaReason(); markNegatives();
  }
  document.addEventListener('DOMContentLoaded', run);
  document.addEventListener('click', function (e) {
    var chip = e.target.closest && e.target.closest('[data-uiux-search]');
    if (chip) {
      var input = document.getElementById('search-input') || document.getElementById('search-input-header');
      if (input) { input.value = chip.getAttribute('data-uiux-search'); input.dispatchEvent(new Event('input', { bubbles: true })); }
      var k = document.getElementById('katalog-produk'); if (k) k.scrollIntoView({ behavior: 'smooth' });
    }
    setTimeout(run, 350);
  });
  document.addEventListener('change', function () { setTimeout(run, 150); });
  setInterval(function () { renderSummaryLines(); ctaReason(); markNegatives(); }, 2500);
})();
