const fs=require('fs'),assert=require('assert');
const js=fs.readFileSync('assets/js/script.js','utf8');
const showcase=fs.readFileSync('assets/js/category-showcase.js','utf8');
const index=fs.readFileSync('index.html','utf8');
// Regresi PR #75: pointer capture di pointerdown mengalihkan target klik
// ke rail, klik biasa tidak mencapai tombol kartu. Capture hanya boleh
// setelah ambang drag (>6px) terlampaui.
function check(src,name,rail){
  const down=src.indexOf("addEventListener('pointerdown'");
  assert(down>=0,name+' pointerdown ada');
  const downBlock=src.slice(down,src.indexOf("addEventListener('pointermove'",down));
  assert(!downBlock.includes('setPointerCapture'),name+' klik biasa: tanpa capture di pointerdown');
  const threshold=src.indexOf('Math.abs(delta) > 6',down);
  const capture=src.indexOf(rail+'.setPointerCapture(event.pointerId)',down);
  assert(threshold>down&&capture>threshold,name+' capture hanya sesudah ambang drag');
  // Penahan klik hanya untuk drag nyata
  const click=src.indexOf("addEventListener('click'",down);
  assert(src.slice(click,click+200).includes('if (!moved) return;'),name+' klik biasa tidak ditahan');
  assert(src.slice(click,click+300).includes('stopPropagation'),name+' klik sesudah drag ditahan');
}
check(js,'p2','grid');
check(showcase,'kategori','track');
assert(index.includes('script.min.js?v=20261216f'),'versi script');
assert(index.includes('category-showcase.min.js?v=20261216f'),'versi showcase js');
console.log('rail_klik_biasa_test ok');
