const assert = require('node:assert/strict');
const fs = require('node:fs');

const script = fs.readFileSync('assets/js/script.js', 'utf8');
const showcase = fs.readFileSync('assets/js/category-showcase.js', 'utf8');
const css = fs.readFileSync('assets/css/category-showcase.css', 'utf8');
const uiuxCss = fs.readFileSync('assets/css/uiux-20261215.css', 'utf8');
const p0Css = fs.readFileSync('assets/css/homepage-priority-p0.css', 'utf8');
const rendererStart = script.indexOf('function renderProducts(products) {');
const rendererEnd = script.indexOf('\nfunction sortProductsByAvailability', rendererStart);
assert.notEqual(rendererStart, -1, 'renderProducts should exist');
assert.notEqual(rendererEnd, -1, 'renderProducts should have a clear end');
const renderer = script.slice(rendererStart, rendererEnd);
const quickViewStart = script.indexOf('function openQuickView(product) {');
const quickViewEnd = script.indexOf('\nfunction closeQuickView', quickViewStart);
const quickView = script.slice(quickViewStart, quickViewEnd);

const imageWrapperStart = renderer.indexOf('<div class="lazy-image-wrapper');
const imageContentStart = renderer.indexOf('<div class="product-card-info', imageWrapperStart);
const overlaySlotStart = renderer.indexOf('class="product-card-cart-slot"');
const titleStart = renderer.indexOf('<h4 class="product-card-name', imageContentStart);
const rewardBadgePosition = renderer.indexOf('${rewardPointsBadge}');
const priceRowStart = renderer.indexOf('product-card-price-row', titleStart);
assert.ok(imageWrapperStart >= 0 && imageContentStart > imageWrapperStart, 'image wrapper and product content should exist');
assert.ok(overlaySlotStart > imageContentStart, 'Desain B: cart slot sits in the info footer, not over the photo');
assert.ok(rewardBadgePosition >= 0 && rewardBadgePosition < imageWrapperStart, 'Desain B: reward points badge stays upper-left, clear of eye and plus');
assert.match(renderer, /product-card-badges absolute z-10 flex flex-col items-start gap-1/, 'B1: badge wrapper at card corner');
assert.match(renderer, /product-card-points-badge" role="img" aria-label="\+\$\{rewardPoints\} poin rewards"/, 'B1: points badge keeps accessible label');
assert.doesNotMatch(renderer, /\+\$\{rewardPoints\} poin</, 'B1: points badge shows star + number only, no poin text');
assert.ok(titleStart > imageContentStart && priceRowStart > titleStart, 'product title should remain above the price');
assert.doesNotMatch(renderer.slice(imageWrapperStart, imageContentStart), /rewardPointsBadge/, 'reward badge should not be duplicated in the image content');
assert.doesNotMatch(renderer, /product-card-meta/, 'B1: no stock/category text under the title');
assert.match(renderer, /product-card-unit">\$\{Number\(p\.stok\) > 0 \? 'Stok ' \+ Number\(p\.stok\)[\s\S]*?per pcs/, 'B1: stock joined with per-pcs line under price');
assert.doesNotMatch(quickView, /p2-stock-indicator|stock\.text|stock\.detail|getP2StockLabel/, 'homepage quick view should not display stock availability status');
assert.equal((renderer.match(/data-product-cart-slot/g) || []).length, 1, 'the shared renderer should emit one cart slot only');
assert.match(renderer, /!isHiddenProd\s*&&\s*!hasVariations[\s\S]*?product-card-cart-slot/, 'only available simple products should render the cart slot');
assert.match(renderer, /!isHiddenProd\s*&&\s*hasVariations[\s\S]*?aria-label="Lihat Pilihan"/, 'variation products should retain the existing choice action');
assert.match(renderer, /const imageActionAttrs = isHiddenProd \? '' : `data-action="show-detail"/, 'the image should retain its detail action');
assert.match(renderer, /data-cart-mode="\$\{inlineCartState\.mode\}" data-cart-qty="\$\{inlineCartState\.quantity\}"/, 'slot state attributes must remain available to cart synchronization');
assert.match(renderer, /product-card-footer[\s\S]*?product-card-cart-slot/, 'Desain B: plus sits bottom-right of the info area');

assert.match(script, /querySelectorAll\('\[data-product-cart-slot\]'\)/, 'cart synchronization must continue to find every slot');
assert.match(script, /case 'add-to-cart':[\s\S]*?case 'update-product-card-qty'/, 'delegated cart actions must remain handled by the product grid');
assert.match(showcase, /host\.addEventListener\('click',[\s\S]*?handleAction\(event\)/, 'carousel cards must keep delegated action handling');
assert.match(showcase, /'show-detail', 'add-to-cart', 'update-product-card-qty'/, 'carousel delegation must support detail and cart controls');

assert.match(script, /<button type="button" data-action="add-to-cart"/, 'add control must be a semantic button');
assert.match(script, /focus-visible:ring-2/, 'cart buttons must retain visible keyboard focus');
assert.match(css, /\.product-card-cart-slot--overlay\s*\{[^}]*bottom:\s*\.5rem;[^}]*position:\s*absolute;[^}]*right:/s, 'cart overlay should sit at the image lower-right corner, away from the quick-view eye');
assert.doesNotMatch(css, /\.product-card-cart-slot--overlay\s*\{[^}]*top:/s, 'cart overlay must not return to the top corner occupied by the eye');
assert.match(p0Css, /#product-grid \.product-card-cart-slot--overlay\s*\{[^}]*bottom:[^}]*top:\s*auto;/s, 'catalog grid cart overlay stays bottom-right');
assert.match(uiuxCss, /\.p2-quick-view-trigger\{top:\.5rem;right:\.5rem;width:44px;height:44px\}/, 'quick-view eye stays top-right with a 44px target');
assert.match(uiuxCss, /\.product-card--desain-b\{border-radius:18px!important/, 'B1: 18px rounded card');
assert.match(uiuxCss, /\.product-card--desain-b \.lazy-image-wrapper\{margin:0;border-radius:0/, 'B1: full-bleed photo, no inset margin');
assert.match(uiuxCss, /\.product-card--desain-b \.product-card-cart-add-button\{background:#14532d!important;width:44px!important;height:44px!important/, 'Desain B: dark green 44px plus circle');
assert.match(uiuxCss, /\.product-card--desain-b \.product-card-badges\{top:0;left:0/, 'B1: points badge flush top-left edge');
assert.match(uiuxCss, /\.product-card-points-badge\{[^}]*background:#facc15[^}]*border-radius:0 0 12px 0/, 'B1: yellow points badge curved bottom-right');
assert.match(uiuxCss, /\.product-card--desain-b \.p2-quick-view-trigger\{top:0;right:0;width:44px;height:44px;background:#14532d;color:#fff;border:0;border-radius:0 0 0 14px/, 'B1: dark green eye tab flush top-right');
assert.match(renderer, /data-action="quick-view"[^>]*class="p2-quick-view-trigger"/, 'eye button keeps quick-view action');
assert.match(css, /z-index:\s*20/, 'overlay should appear above image and non-interactive badges');
assert.match(css, /@media\s*\(max-width:\s*420px\)/, 'stepper sizing should adapt for narrow phones');
assert.match(css, /@media\s*\(max-width:\s*359px\)/, 'controls should fit the narrowest supported phone layout');
assert.match(css, /min-height:\s*2\.5rem;\s*min-width:\s*2\.5rem/, 'add target should reach 40px where the viewport permits');
assert.match(css, /product-card-cart-slot--overlay\s+\.product-card-cart-step-button\s*\{[^}]*flex:\s*0 0 2\.25rem;[^}]*height:\s*2\.25rem;[^}]*width:\s*2\.25rem/s, 'desktop stepper buttons should be reduced to 36px');
assert.match(css, /flex-basis:\s*1\.875rem;\s*height:\s*1\.875rem;\s*width:\s*1\.875rem/, 'mobile stepper buttons should be reduced to 30px');
assert.match(css, /min-width:\s*min\(5\.75rem,\s*100%\)/, 'stepper minimum width should be reduced to 92px');
assert.doesNotMatch(css, /product-card-reward-badge/, 'unused reward badge CSS should be removed after restoring the original overlay');

assert.doesNotMatch(script, /\+ Keranjang/, 'add button shows only the plus icon, no text label');
assert.match(script, /data-action="add-to-cart"[\s\S]*?aria-label="Tambah ke Keranjang" title="Tambah ke keranjang"/, 'plus-only button keeps accessible label');
assert.match(uiuxCss, /\.product-card-cart-add-button\{width:44px!important;height:44px!important/, 'plus button is a 44px circle');

console.log('product card cart overlay tests: PASS');

assert(!script.includes('unitPriceText'), 'harga satuan Rp/L kg dihapus dari kartu');
assert(!/Rp[^<]*\/(L|kg)/.test(renderer), 'tidak ada keterangan Rp/L atau Rp/kg di kartu');
