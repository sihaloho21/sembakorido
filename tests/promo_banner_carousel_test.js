const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const carouselSource = read('assets/js/promo-banner-carousel.js');
const homepage = read('index.html');
const homepageStyles = read('assets/css/homepage-priority-p0.css');
const storefrontSource = read('assets/js/script.js');

const context = vm.createContext({
    window: { innerWidth: 1024, addEventListener() {} },
    document: {
        readyState: 'loading',
        getElementById: () => null,
        addEventListener() {},
        querySelectorAll: () => []
    },
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout
});

vm.runInContext(`${carouselSource}\nglobalThis.testEscapeHtml = escapeHtml;\nglobalThis.testSanitizeUrl = sanitizeUrl;\nglobalThis.TestCarousel = PromotionalBannerCarousel;`, context);

assert.equal(context.testEscapeHtml('<img src="x" onerror="alert(1)">'), '&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;&gt;');
assert.equal(context.testSanitizeUrl('javascript:alert(1)', '#'), '#');
assert.equal(context.testSanitizeUrl('//untrusted.example/path', '#'), '#');
assert.equal(context.testSanitizeUrl('#product-grid', '#'), '#product-grid');

const carousel = Object.create(context.TestCarousel.prototype);
carousel.banners = [
    { title: '<script>alert(1)</script>', subtitle: '', cta_text: 'Lihat produk', cta_url: 'javascript:alert(1)', image_url: 'https://example.com/banner.webp' },
    { title: 'Promo kedua', subtitle: '', cta_text: 'Belanja', cta_url: '#product-grid', image_url: 'https://example.com/banner-2.webp' }
];
const activeSlide = carousel.renderBannerSlide(carousel.banners[0], 0);
const inactiveSlide = carousel.renderBannerSlide(carousel.banners[1], 1);
assert.match(activeSlide, /role="group" aria-roledescription="slide"/);
assert.match(activeSlide, /aria-hidden="false"/);
assert.match(activeSlide, /<span class="promo-cta-button">Lihat produk<\/span>/);
assert.doesNotMatch(activeSlide, /<button class="promo-cta-button"/);
assert.doesNotMatch(activeSlide, /href="javascript:/);
assert.match(activeSlide, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
assert.match(inactiveSlide, /aria-hidden="true" inert/);

const sanitizeScriptIndex = homepage.indexOf('assets/js/sanitize.min.js');
const carouselScriptIndex = homepage.indexOf('assets/js/promo-banner-carousel.js');
assert.ok(sanitizeScriptIndex >= 0 && sanitizeScriptIndex < carouselScriptIndex, 'Sanitizer must load before the banner carousel.');
assert.match(homepage, /id="promo-banner-carousel-container"[^>]*role="region"[^>]*aria-roledescription="carousel"/);
assert.match(homepage, /href="#product-grid" class="promo-banner-link"/);
assert.match(homepage, /id="product-grid"[^>]*tabindex="-1"/);
assert.match(homepageStyles, /\.promo-carousel-dot\s*\{[^}]*min-width:\s*2\.75rem/s);
assert.match(homepageStyles, /#product-grid\s*\{[^}]*scroll-margin-top:/s);

const helperStart = storefrontSource.indexOf('function scrollToProductGridFallback() {');
const helperEnd = storefrontSource.indexOf('\n}\n\n/**', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Product-grid fallback helper must exist.');
const helperSource = storefrontSource.slice(helperStart, helperEnd + 2);
const fallbackCalls = [];
const productGrid = {
    id: 'product-grid',
    scrollIntoView(options) { fallbackCalls.push(['scroll', options]); },
    focus(options) { fallbackCalls.push(['focus', options]); }
};
const fallbackContext = vm.createContext({
    document: { getElementById: (id) => id === 'product-grid' ? productGrid : null },
    window: {
        matchMedia: () => ({ matches: true }),
        history: { replaceState: (...args) => fallbackCalls.push(['replaceState', ...args]) },
        location: { pathname: '/shop', search: '?ref=home' }
    }
});
vm.runInContext(`${helperSource}\nscrollToProductGridFallback();`, fallbackContext);
assert.deepEqual(JSON.parse(JSON.stringify(fallbackCalls[0])), ['scroll', { behavior: 'auto', block: 'start' }]);
assert.deepEqual(JSON.parse(JSON.stringify(fallbackCalls[1])), ['focus', { preventScroll: true }]);
assert.equal(fallbackCalls[2][0], 'replaceState');
assert.equal(fallbackCalls[2][3], '/shop?ref=home#product-grid');
assert.match(storefrontSource, /Product with slug not found:[\s\S]{0,180}scrollToProductGridFallback\(\)/);

console.log('Promo banner carousel regression tests passed.');
