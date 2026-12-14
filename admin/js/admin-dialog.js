/*
 * Dialog konfirmasi & prompt di dalam halaman admin.
 *
 * Menggantikan dialog bawaan browser yang dapat ter-batal otomatis di
 * sebagian lingkungan browser, sehingga aksi penting (hapus produk,
 * simpan massal, ganti nama kategori) tetap bisa dikonfirmasi pengguna.
 *
 * Pemakaian:
 *   const ok = await AdminDialog.ask('Hapus produk ini?');
 *   const nama = await AdminDialog.input('Nama Kategori:', namaLama);
 * ask() menghasilkan true/false, input() menghasilkan string atau null
 * bila dibatalkan — sama seperti perilaku dialog bawaan sebelumnya.
 */
(function (window, document) {
    'use strict';

    var queue = Promise.resolve();

    function whenDomReady() {
        if (document.body) return Promise.resolve();
        return new Promise(function (resolve) {
            document.addEventListener('DOMContentLoaded', resolve, { once: true });
        });
    }

    function buildDialog(config) {
        var previouslyFocused = document.activeElement;

        var backdrop = document.createElement('div');
        backdrop.setAttribute('data-admin-dialog', '');
        backdrop.style.cssText = [
            'position:fixed', 'inset:0', 'z-index:9999',
            'background:rgba(17,24,39,0.55)',
            'display:flex', 'align-items:center', 'justify-content:center',
            'padding:16px', 'box-sizing:border-box'
        ].join(';');

        var box = document.createElement('div');
        box.setAttribute('role', config.isPrompt ? 'dialog' : 'alertdialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-label', config.title);
        box.style.cssText = [
            'background:#ffffff', 'color:#111827', 'border-radius:16px',
            'box-shadow:0 24px 60px rgba(0,0,0,0.35)',
            'width:100%', 'max-width:440px', 'padding:24px',
            'box-sizing:border-box', 'font-family:inherit'
        ].join(';');

        var title = document.createElement('div');
        title.textContent = config.title;
        title.style.cssText = 'font-size:18px;font-weight:700;margin-bottom:10px;';

        var message = document.createElement('div');
        // textContent (bukan innerHTML) agar pesan tidak bisa menyuntikkan HTML.
        message.textContent = config.message;
        message.style.cssText = 'font-size:15px;line-height:1.55;white-space:pre-line;word-break:break-word;';

        box.appendChild(title);
        box.appendChild(message);

        var input = null;
        if (config.isPrompt) {
            input = document.createElement('input');
            input.type = 'text';
            input.value = config.defaultValue == null ? '' : String(config.defaultValue);
            input.setAttribute('aria-label', config.message);
            input.style.cssText = [
                'width:100%', 'margin-top:16px', 'padding:11px 14px',
                'border:1px solid #d1d5db', 'border-radius:10px',
                'font-size:15px', 'box-sizing:border-box', 'outline:none'
            ].join(';');
            box.appendChild(input);
        }

        var actions = document.createElement('div');
        actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;margin-top:22px;flex-wrap:wrap;';

        var cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.textContent = config.cancelLabel;
        cancelButton.style.cssText = [
            'padding:10px 20px', 'border-radius:10px', 'border:1px solid #d1d5db',
            'background:#ffffff', 'color:#374151', 'font-size:15px',
            'font-weight:600', 'cursor:pointer'
        ].join(';');

        var confirmButton = document.createElement('button');
        confirmButton.type = 'button';
        confirmButton.textContent = config.confirmLabel;
        confirmButton.style.cssText = [
            'padding:10px 20px', 'border-radius:10px', 'border:1px solid transparent',
            'background:' + (config.danger ? '#dc2626' : '#16a34a'),
            'color:#ffffff', 'font-size:15px', 'font-weight:700', 'cursor:pointer'
        ].join(';');

        actions.appendChild(cancelButton);
        actions.appendChild(confirmButton);
        box.appendChild(actions);
        backdrop.appendChild(box);

        return new Promise(function (resolve) {
            var settled = false;

            function finish(value) {
                if (settled) return;
                settled = true;
                document.removeEventListener('keydown', onKeydown, true);
                if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
                if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
                    try { previouslyFocused.focus(); } catch (e) { /* abaikan */ }
                }
                resolve(value);
            }

            function cancel() {
                finish(config.isPrompt ? null : false);
            }

            function accept() {
                finish(config.isPrompt ? input.value : true);
            }

            function onKeydown(event) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    cancel();
                } else if (event.key === 'Enter' && config.isPrompt && document.activeElement === input) {
                    event.preventDefault();
                    accept();
                } else if (event.key === 'Tab') {
                    // Jaga fokus tetap di dalam dialog.
                    var focusables = config.isPrompt
                        ? [input, cancelButton, confirmButton]
                        : [cancelButton, confirmButton];
                    var index = focusables.indexOf(document.activeElement);
                    event.preventDefault();
                    if (event.shiftKey) {
                        focusables[(index <= 0 ? focusables.length : index) - 1].focus();
                    } else {
                        focusables[(index + 1) % focusables.length].focus();
                    }
                }
            }

            cancelButton.addEventListener('click', cancel);
            confirmButton.addEventListener('click', accept);
            backdrop.addEventListener('click', function (event) {
                if (event.target === backdrop) cancel();
            });
            document.addEventListener('keydown', onKeydown, true);

            document.body.appendChild(backdrop);

            // Fokus awal yang aman: Batal untuk aksi berbahaya, kolom isian
            // untuk prompt, dan tombol Ya untuk konfirmasi biasa.
            if (config.isPrompt) {
                input.focus();
                input.select();
            } else if (config.danger) {
                cancelButton.focus();
            } else {
                confirmButton.focus();
            }
        });
    }

    function enqueue(config) {
        var result = queue.then(function () {
            return whenDomReady().then(function () {
                return buildDialog(config);
            });
        });
        // Antrean tetap berjalan walau satu dialog gagal.
        queue = result.then(function () {}, function () {});
        return result;
    }

    function isDangerous(message, options) {
        if (options && typeof options.danger === 'boolean') return options.danger;
        return /hapus|delete/i.test(String(message || ''));
    }

    window.AdminDialog = {
        ask: function (message, options) {
            options = options || {};
            return enqueue({
                isPrompt: false,
                title: options.title || 'Konfirmasi',
                message: String(message == null ? '' : message),
                confirmLabel: options.confirmLabel || 'Ya',
                cancelLabel: options.cancelLabel || 'Batal',
                danger: isDangerous(message, options)
            });
        },
        input: function (message, defaultValue, options) {
            options = options || {};
            return enqueue({
                isPrompt: true,
                title: options.title || 'Isi Data',
                message: String(message == null ? '' : message),
                defaultValue: defaultValue,
                confirmLabel: options.confirmLabel || 'Simpan',
                cancelLabel: options.cancelLabel || 'Batal',
                danger: false
            });
        }
    };
})(window, document);
