const assert = require('node:assert/strict');
const fs = require('node:fs');

// Backend GAS menolak CRUD generik sheet categories
// (CATEGORY_TREE_ACTION_REQUIRED); panel admin harus memakai
// category_tree_save / category_tree_delete.
const adminScript = fs.readFileSync('admin/js/admin-script.js', 'utf8');
assert.doesNotMatch(
    adminScript,
    /GASActions\.(?:create|update|delete)\s*\(\s*CATEGORIES_SHEET/,
    'admin-script.js tidak boleh memakai CRUD generik untuk categories'
);
assert.match(adminScript, /GASActions\.saveCategory\s*\(/, 'admin-script.js harus memakai saveCategory');
assert.match(adminScript, /GASActions\.deleteCategory\s*\(/, 'admin-script.js harus memakai deleteCategory');
// parent_id saat ini wajib dikirim saat edit agar kategori tidak pindah ke root.
assert.match(adminScript, /parent_id:\s*current\.parent_id/, 'edit kategori harus mengirim parent_id saat ini');

const gasActions = fs.readFileSync('assets/js/gas-actions.js', 'utf8');
assert.match(gasActions, /async saveCategory\s*\(/, 'gas-actions.js harus punya saveCategory');
assert.match(gasActions, /action:\s*'category_tree_save'/, 'saveCategory harus memakai category_tree_save');
// Backend GAS doPost mewajibkan sheet:'categories' sebelum handler
// category_tree_save/delete; tanpa field ini rename kategori ditolak.
assert.match(
    gasActions,
    /async saveCategory[\s\S]*?action:\s*'category_tree_save',\s*sheet:\s*'categories'/,
    "saveCategory harus mengirim sheet:'categories'"
);
assert.match(gasActions, /async deleteCategory\s*\(/, 'gas-actions.js harus punya deleteCategory');
assert.match(gasActions, /action:\s*'category_tree_delete'/, 'deleteCategory harus memakai category_tree_delete');
assert.match(
    gasActions,
    /async deleteCategory[\s\S]*?action:\s*'category_tree_delete',\s*sheet:\s*'categories'/,
    "deleteCategory harus mengirim sheet:'categories'"
);

// Cache-busting halaman admin harus menunjuk versi baru kedua script.
const adminIndex = fs.readFileSync('admin/index.html', 'utf8');
assert.match(adminIndex, /gas-actions\.js\?v=20261222m/, 'admin/index.html harus memuat gas-actions versi baru');
assert.match(adminIndex, /admin-script\.js\?v=20261222m/, 'admin/index.html harus memuat admin-script versi baru');

console.log('category_crud_test: OK');
