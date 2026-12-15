const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Regresi CI: bundle akun menggabungkan script.min.js dan akun.min.js dalam
// satu scope. Keduanya mendeklarasikan addressIndexToDelete, jadi deklarasi
// itu harus satu binding bersama (var, boleh dideklarasikan ulang), bukan
// let di kedua file yang membuat esbuild menolak bundle.
for (const file of ['assets/js/script.js', 'assets/js/akun.js']) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
        source,
        /\b(?:let|const)\s+addressIndexToDelete\b/,
        `${file} tidak boleh mendeklarasikan addressIndexToDelete dengan let/const`
    );
    assert.match(
        source,
        /\bvar\s+addressIndexToDelete\s*=\s*null;/,
        `${file} harus mendeklarasikan var addressIndexToDelete = null`
    );
}

// File bundle hasil generate yang ikut ter-commit harus bisa di-parse:
// deklarasi ganda let/const dalam satu scope akan gagal di sini.
for (const file of [
    'assets/js/akun.bundle.js',
    'assets/js/akun.bundle.min.js',
    'assets/js/index.bundle.js',
    'assets/js/index.bundle.min.js'
]) {
    assert.doesNotThrow(
        () => new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }),
        `${file} harus valid sebagai satu script`
    );
}

console.log('ci_bundle_test: ok');
