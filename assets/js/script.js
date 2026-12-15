var escapeHtml = (window.FrontendSanitize && window.FrontendSanitize.escapeHtml) || ((value) => String(value || ''));
var sanitizeUrl = (window.FrontendSanitize && window.FrontendSanitize.sanitizeUrl) || ((url) => String(url || ''));
var ensureImageFallbackHandler = (window.FrontendSanitize && window.FrontendSanitize.ensureImageFallbackHandler) || (() => {});

ensureImageFallbackHandler();

/**
 * Get API URL from localStorage (set by admin) or fallback to CONFIG
 * This allows admin to change API dynamically without code changes
 */
function getApiUrl() {
    // Use CONFIG.getMainApiUrl() which handles localStorage with correct key
    const apiUrl = CONFIG.getMainApiUrl();
    console.log('Using API URL:', apiUrl);
    return apiUrl;
}

let API_URL = getApiUrl();

/**
 * Refresh API_URL from localStorage and reload data
 * Call this after admin saves new API settings
 */
function refreshApiUrl() {
    const oldApiUrl = API_URL;
    API_URL = getApiUrl();
    console.log('Old API URL:', oldApiUrl);
    console.log('New API URL:', API_URL);
    
    if (oldApiUrl !== API_URL) {
        console.log('🔄 API URL changed, clearing cache and reloading...');
        // Cache sudah di-clear oleh CONFIG.setMainApiUrl()
        // Tapi kita clear lagi untuk memastikan
        if (typeof ApiService !== 'undefined') {
            ApiService.clearCache();
        }
    }
    
    // Reload products dengan API URL baru
    fetchProducts();
}

let cart = JSON.parse(localStorage.getItem('sembako_cart')) || [];
let allProducts = [];
let allCategories = [];
let currentCategory = 'Semua';
let currentSort = 'relevan';
let currentPage = 1;
const itemsPerPage = 12;
let filteredProducts = [];
let categoryPageMode = false;
let categoryPageReady = false;
let categoryPageRequestedSlug = '';
let categoryPageRequestedName = '';
let categoryPageCategory = '';
let categoryPageCategoryRecord = null;
let categorySearchDebounceTimer = null;
const P2_RECENTLY_VIEWED_KEY = 'sembako_recently_viewed_v1';
const P2_RECENTLY_VIEWED_LIMIT = 6;
let storeClosed = CONFIG.isStoreClosed();
let selectedVariation = null;
let currentModalProduct = null;
let paylaterCheckoutState = {
    loading: false,
    eligible: false,
    reason: 'not_checked',
    message: 'Belum dicek',
    account: null,
    summary: null,
    config: null,
    simulation: null
};
let paylaterCheckoutRequestSeq = 0;
const HEADER_NOTIFICATION_REFRESH_INTERVAL_MS = 60000;
const HEADER_NOTIFICATION_VISIBLE_COUNT = 5;
const HEADER_NOTIFICATION_LIST_FALLBACK_MAX_HEIGHT = 'min(28rem, calc(100vh - 14rem))';
let headerNotificationRefreshTimer = null;
let headerNotificationRefreshInFlight = false;
let headerNotificationState = {
    items: [],
    unreadCount: 0,
    lastSyncedAt: '',
    lastOpenedId: '',
    detailAction: null
};
let headerNotificationOrderCache = Object.create(null);
let homepageNotificationTimer = null;

function getProductShareSlug(product) {
    if (!product) return '';
    return String(product.slug || '').trim() || createSlug(product.nama);
}

function copyShareUrl(url) {
    const text = String(url || '');
    if (!text) return Promise.resolve(false);
    if (navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text)
            .then(() => true)
            .catch(() => copyShareUrlFallback(text));
    }
    return copyShareUrlFallback(text);
}

function copyShareUrlFallback(text) {
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        return Promise.resolve(copied);
    } catch (error) {
        return Promise.resolve(false);
    }
}

function shareP3Product(product) {
    if (!product) return;
    const slug = getProductShareSlug(product);
    if (!slug) return;
    const url = new URL(window.location.href);
    url.hash = `produk-${slug}`;
    const shareData = { title: product.nama, text: `Lihat ${product.nama} di Paket Sembako`, url: url.toString() };
    if (navigator.share) {
        navigator.share(shareData).catch((error) => {
            if (error?.name !== 'AbortError') {
                copyShareUrl(url.toString()).then((copied) => showToast(copied ? 'Tautan produk berhasil disalin.' : 'Tautan produk siap dibagikan.'));
            }
        });
        return;
    }
    copyShareUrl(url.toString()).then((copied) => showToast(copied ? 'Tautan produk berhasil disalin.' : 'Tautan produk siap dibagikan.'));
}

function getRecentlyViewedProductIds() {
    try {
        const value = JSON.parse(localStorage.getItem(P2_RECENTLY_VIEWED_KEY) || '[]');
        return Array.isArray(value) ? value.map(String).slice(0, P2_RECENTLY_VIEWED_LIMIT) : [];
    } catch (error) {
        return [];
    }
}

function rememberRecentlyViewed(product) {
    if (!product) return;
    const id = String(product.productId || product.id || product.sku || product.slug || '').trim();
    if (!id) return;
    const next = [id, ...getRecentlyViewedProductIds().filter((item) => item !== id)].slice(0, P2_RECENTLY_VIEWED_LIMIT);
    try { localStorage.setItem(P2_RECENTLY_VIEWED_KEY, JSON.stringify(next)); } catch (error) { /* storage optional */ }
    scheduleP2PersonalizedSections();
}

function getProductPrice(product) {
    return Number(product?.harga) || 0;
}

function getProductDiscountPercent(product) {
    const current = getProductPrice(product);
    const original = Number(product?.hargaCoret) || 0;
    return original > current && current > 0 ? Math.round(((original - current) / original) * 100) : 0;
}

/**
 * Normalize phone number to standard format (08xxxxxxxxxx)
 * Handles: 8xxx, 08xxx, 628xxx, +628xxx
 */
function normalizePhoneNumber(phone) {
    if (!phone) return null;
    
    // Remove all non-digits
    let cleaned = String(phone).replace(/[^0-9]/g, '');
    
    // Handle 628xxx → 08xxx
    if (cleaned.startsWith('62')) {
        cleaned = '0' + cleaned.substring(2);
    }
    
    // Handle 8xxx → 08xxx
    if (cleaned.startsWith('8') && !cleaned.startsWith('08')) {
        cleaned = '0' + cleaned;
    }
    
    // Validate format
    if (!cleaned.startsWith('08') || cleaned.length < 10 || cleaned.length > 13) {
        return null; // Invalid
    }
    
    return cleaned;
}

// calculateGajianPrice is now handled in assets/js/payment-logic.js

/**
 * Creates a URL-friendly slug from a string.
 * e.g., "Paket Hemat Beras 5kg" -> "paket-hemat-beras-5kg"
 */
function createSlug(text) {
    if (!text) return '';
    return text
        .toLowerCase()
        .replace(/[^\w\s-]/g, '') // Remove special characters
        .trim()
        .replace(/[-\s]+/g, '-'); // Replace spaces and multiple hyphens with single hyphen
}

function optimizeImageUrl(url, width, height) {
    const safeUrl = sanitizeUrl(url, 'https://placehold.co/300x200?text=Produk');
    if (!safeUrl || typeof safeUrl !== 'string') return safeUrl;

    if (safeUrl.includes('ik.imagekit.io')) {
        const transform = `tr=w-${width},h-${height},c-at_max,q-70,f-webp`;
        return safeUrl.includes('?')
            ? `${safeUrl}&${transform}`
            : `${safeUrl}?${transform}`;
    }

    return safeUrl;
}

function ensureProductId(p, index) {
    const base = p.id || p.sku || p.slug || createSlug(p.nama) || 'product';
    const needsSuffix = !(p.id || p.sku);
    return needsSuffix ? `${base}-${index}` : String(base);
}

function findProductById(id) {
    if (!id) return null;
    const target = String(id).trim();
    if (target === '') return null;

    return allProducts.find((p) => {
        const references = [p.productId, p.id, p.sku, p.slug]
            .map((value) => String(value || '').trim())
            .filter((value) => value !== '');
        return references.includes(target);
    }) || null;
}

function isProductInteractionLocked(product) {
    return Boolean(product && product.isHidden === true);
}

function hasProductAvailableStock(product) {
    if (!product) return false;
    const productStock = Number(product.stok);
    if (Number.isFinite(productStock) && productStock > 0) return true;
    return Array.isArray(product.variations) && product.variations.some((variation) => {
        const variationStock = Number(variation && variation.stok);
        return Number.isFinite(variationStock) && variationStock > 0;
    });
}

function normalizeProductStatusValue(primaryValue, fallbackValue) {
    const candidates = [primaryValue, fallbackValue];
    for (let i = 0; i < candidates.length; i += 1) {
        const normalized = String(candidates[i] || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        if (normalized === '') continue;
        if (['sembunyikan', 'disembunyikan', 'hidden', 'off', 'tidak tersedia', 'tidak tersedia saat ini', 'unavailable', 'not available', 'out of stock', 'habis', 'stok habis'].includes(normalized)) {
            return 'sembunyikan';
        }
        if (['tampil', 'ditampilkan', 'show', 'on', 'tersedia', 'available'].includes(normalized)) {
            return 'tampil';
        }
    }
    return 'tampil';
}

function sanitizeTieredPricesValue(value) {
    if (!value) return '';

    if (typeof parseTieredPricesInput === 'function') {
        const parsed = parseTieredPricesInput(value);
        return parsed.length > 0 ? JSON.stringify(parsed) : '';
    }

    const raw = String(value || '').trim();
    if (raw === '' || (!raw.startsWith('[') && !raw.startsWith('{'))) {
        return '';
    }

    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0 ? JSON.stringify(parsed) : '';
    } catch (error) {
        return '';
    }
}

function getProductForCartItem(item) {
    if (!item) return null;
    const targetId = String(item.productId || item.id || '').trim();
    if (!targetId) return null;
    return allProducts.find((p) => String(p.productId || p.id || '').trim() === targetId) || null;
}

function getItemReferenceValues(item) {
    if (!item || typeof item !== 'object') return [];
    return [item.productId, item.id, item.sku, item.slug]
        .map((value) => String(value || '').trim())
        .filter((value) => value !== '');
}

function findSimpleCartItemIndexByProductId(productId) {
    const target = String(productId || '').trim();
    if (!target) return -1;

    return cart.findIndex((item) => (
        !item.selectedVariation &&
        getItemReferenceValues(item).includes(target)
    ));
}

function getSimpleProductCartQty(productId) {
    const itemIndex = findSimpleCartItemIndexByProductId(productId);
    if (itemIndex < 0) return 0;
    return Math.max(0, parseInt(cart[itemIndex].qty, 10) || 0);
}

function prefersReducedMotion() {
    return Boolean(
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}

function getProductCardCartControlState(product) {
    const productId = String(product && (product.productId || product.id || product.sku || product.slug) || '').trim();
    const quantity = getSimpleProductCartQty(productId);
    const maxStock = getItemMaxStock(product);

    return {
        productId,
        quantity,
        maxStock,
        mode: quantity > 0 ? 'stepper' : 'button'
    };
}


function unitPriceText(p) {
    const name = String((p && p.nama) || '').toLowerCase().replace(',', '.');
    const price = Number(p && p.harga);
    if (!price) return '';
    let m = name.match(/(\d+(?:\.\d+)?)\s*(l|liter)\b/);
    if (m) { const v = parseFloat(m[1]); if (v > 0) return 'Rp' + Math.round(price / v).toLocaleString('id-ID') + '/L'; }
    m = name.match(/(\d+(?:\.\d+)?)\s*kg\b/);
    if (m) { const v = parseFloat(m[1]); if (v > 0) return 'Rp' + Math.round(price / v).toLocaleString('id-ID') + '/kg'; }
    return '';
}

function renderProductCardCartControl(product) {
    const state = getProductCardCartControlState(product);
    const { productId, quantity, maxStock, mode } = state;
    const isDisabled = maxStock <= 0;

    if (mode === 'stepper' && quantity > 0) {
        return `
            <div class="product-card-cart-control product-card-cart-stepper product-card-cart-control--added flex items-center justify-between rounded-full bg-green-600 px-1 py-1 shadow-md text-white" data-cart-state="added" role="group" aria-label="${quantity} item di keranjang">
                <button type="button" data-action="update-product-card-qty" data-product-id="${productId}" data-delta="-1" class="product-card-cart-step-button product-card-cart-step-button--decrement flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-green-700" aria-label="Kurangi">
                    <svg class="h-3 w-3 md:h-4 md:w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M20 12H4"></path></svg>
                </button>
                <span class="product-card-cart-count px-1 font-black tabular-nums text-[11px] md:text-sm" aria-live="polite">${quantity}</span>
                <button type="button" data-action="update-product-card-qty" data-product-id="${productId}" data-delta="1" ${quantity >= maxStock ? 'disabled opacity-50' : ''} class="product-card-cart-step-button product-card-cart-step-button--increment flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-green-700" aria-label="Tambah">
                    <svg class="h-3 w-3 md:h-4 md:w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M12 4v16m8-8H4"></path></svg>
                </button>
            </div>
        `;
    }

    return `
        <button type="button" data-action="add-to-cart" data-product-id="${productId}" data-cart-state="idle" ${isDisabled ? 'disabled' : ''} class="product-card-cart-control product-card-cart-add-button flex h-11 w-11 items-center justify-center rounded-full bg-green-600 text-white shadow-md hover:bg-green-700 transition active:scale-95 disabled:bg-gray-300 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-green-700" aria-label="Tambah ke Keranjang" title="Tambah ke keranjang">
            <svg class="w-6 h-6" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M12 4v16m8-8H4"></path></svg>
        </button>
    `;
}

function syncProductGridCartControls() {
    const slots = document.querySelectorAll('[data-product-cart-slot]');
    if (!slots.length) return;

    slots.forEach((slot) => {
        const productId = slot.getAttribute('data-product-id');
        const product = findProductById(productId);
        if (!product) return;

        const nextState = getProductCardCartControlState(product);
        const currentMode = slot.getAttribute('data-cart-mode') || '';
        const currentQty = parseInt(slot.getAttribute('data-cart-qty') || '0', 10) || 0;
        const control = slot.firstElementChild;
        const isCurrentStepper = currentMode === 'stepper' && nextState.mode === 'stepper' && control;
        const updateIncrementAvailability = () => {
            const increment = control?.querySelector('[data-action="update-product-card-qty"][data-delta="1"]');
            if (!increment) return;
            const atMaxStock = nextState.quantity >= nextState.maxStock;
            increment.disabled = atMaxStock;
            increment.classList.toggle('opacity-50', atMaxStock);
        };

        // Keep an unchanged stepper in place. This prevents the minus button
        // from being replaced or re-animated when only another card changes.
        if (currentMode === nextState.mode && currentQty === nextState.quantity) {
            if (isCurrentStepper) updateIncrementAvailability();
            return;
        }

        // For +/- changes within the same stepper, update only the count and
        // preserve both buttons so the clicked minus button remains stable.
        if (isCurrentStepper) {
            const count = control.querySelector('.product-card-cart-count');
            if (count) {
                count.textContent = String(nextState.quantity);
                control.setAttribute('aria-label', `${nextState.quantity} item di keranjang`);
                updateIncrementAvailability();
                slot.setAttribute('data-cart-qty', String(nextState.quantity));

                if (!prefersReducedMotion()) {
                    const directionClass = nextState.quantity > currentQty
                        ? 'product-card-cart-count--increase'
                        : 'product-card-cart-count--decrease';
                    count.classList.remove('product-card-cart-count--increase', 'product-card-cart-count--decrease');
                    void count.offsetWidth;
                    count.classList.add(directionClass);
                }
                return;
            }
        }

        const nextHtml = renderProductCardCartControl(product).trim();
        slot.innerHTML = nextHtml;
        slot.setAttribute('data-cart-mode', nextState.mode);
        slot.setAttribute('data-cart-qty', String(nextState.quantity));

        const nextControl = slot.firstElementChild;
        if (nextControl && !prefersReducedMotion()) {
            nextControl.classList.remove('product-card-cart-control-enter');
            void nextControl.offsetWidth;
            nextControl.classList.add('product-card-cart-control-enter');
        }
    });
}

function updateProductCardQty(productId, delta) {
    const step = parseInt(delta, 10);
    if (!Number.isFinite(step) || step === 0) return;

    const cartIndex = findSimpleCartItemIndexByProductId(productId);
    if (cartIndex < 0) {
        if (step > 0) {
            const product = findProductById(productId);
            if (product) addToCart(product, null, step);
        }
        return;
    }

    updateQty(cartIndex, step);
}

function isCartItemUnavailable(item) {
    const product = getProductForCartItem(item);
    return Boolean(product && isProductInteractionLocked(product));
}

function resolveProductForModal(product) {
    if (!product || typeof product !== 'object') return null;

    const references = [product.productId, product.id, product.sku, product.slug];
    for (let i = 0; i < references.length; i += 1) {
        const matched = findProductById(references[i]);
        if (matched) return matched;
    }

    return product;
}

function getCurrentModalProduct() {
    const modal = document.getElementById('detail-modal');
    const modalRef = modal ? modal.dataset.productId : null;
    const byModalRef = findProductById(modalRef);
    if (byModalRef) return byModalRef;

    return resolveProductForModal(currentModalProduct);
}

function normalizeCategoryLabel(value) {
    return String(value || '').trim();
}

function slugifyCategoryLabel(value) {
    const showcaseSlugifier = window.CategoryShowcase && window.CategoryShowcase.slugifyCategory;
    return typeof showcaseSlugifier === 'function'
        ? showcaseSlugifier(value)
        : createSlug(normalizeCategoryLabel(value));
}

function resolveCategoryNameFromRoute(categories, requestedSlug, requestedName) {
    const candidates = Array.isArray(categories) ? categories : [];
    const normalizeName = (value) => normalizeCategoryLabel(value).replace(/\s+/g, ' ').toLocaleLowerCase('id');
    if (requestedName) {
        const requestedNameKey = normalizeName(requestedName);
        const exactMatch = candidates.find((candidate) => normalizeName(candidate) === requestedNameKey);
        return exactMatch && slugifyCategoryLabel(exactMatch) === requestedSlug ? exactMatch : '';
    }

    const slugMatches = candidates.filter((candidate) => slugifyCategoryLabel(candidate) === requestedSlug);
    const uniqueMatches = new Map();
    slugMatches.forEach((candidate) => {
        const key = normalizeName(candidate);
        if (!uniqueMatches.has(key)) uniqueMatches.set(key, candidate);
    });
    return uniqueMatches.size === 1 ? uniqueMatches.values().next().value : '';
}

function formatCategoryResultsCount(count) {
    const parsedCount = Number(count);
    const safeCount = Number.isFinite(parsedCount) ? Math.max(0, parsedCount) : 0;
    return `Menampilkan ${safeCount.toLocaleString('id-ID')} Produk`;
}

function setCategoryPageMessage(message, showRetry = false) {
    const messageElement = document.getElementById('category-results-message');
    const retryButton = document.getElementById('category-page-retry');
    if (messageElement) {
        messageElement.textContent = message || '';
        messageElement.hidden = !message;
    }
    if (retryButton) retryButton.hidden = !showRetry;
}

function showCategoryPageLoading() {
    if (!categoryPageMode) return;
    const countElement = document.getElementById('category-results-count');
    const grid = document.getElementById('product-grid');
    const pagination = document.getElementById('pagination-container');
    if (countElement) countElement.textContent = 'Memuat produk…';
    if (grid) grid.innerHTML = '<div class="category-results-loading" aria-hidden="true">Memuat produk…</div>';
    if (pagination) pagination.innerHTML = '';
    setCategoryPageMessage('', false);
}

function updateCategoryPageResults(query, count) {
    const countElement = document.getElementById('category-results-count');
    if (countElement) countElement.textContent = formatCategoryResultsCount(count);
    const emptyActions = document.getElementById('category-empty-actions');
    if (count > 0) {
        setCategoryPageMessage('', false);
        if (emptyActions) { emptyActions.hidden = true; emptyActions.style.display = 'none'; }
        return;
    }
    // Kategori dikenal tetapi kosong (mis. Promo / Paket Sembako yang
    // isinya masih [CONTOH] stok 0): jujur, beri jalan keluar, jangan
    // berpura-pura ada promo/paket final.
    setCategoryPageMessage(query
        ? 'Produk tidak ditemukan. Coba kata kunci lain, atau hapus pencarian untuk melihat semua isi kategori ini.'
        : `Belum ada produk tersedia di kategori ${categoryPageCategory || 'ini'} saat ini. Lihat katalog lain, atau tanya ketersediaan via WhatsApp 0899-3370-200.`, false);
    if (emptyActions) { emptyActions.hidden = false; emptyActions.style.display = 'flex'; }
}

function initializeCategoryPageShell() {
    const params = new URLSearchParams(window.location.search || '');
    categoryPageMode = params.get('view') === 'category';
    if (!categoryPageMode) return;

    categoryPageRequestedSlug = String(params.get('category') || '').trim();
    categoryPageRequestedName = String(params.get('category_name') || '').trim();
    document.body.classList.add('category-page-mode');
    const pageView = document.getElementById('category-page-view');
    if (pageView) pageView.hidden = false;
    const countElement = document.getElementById('category-results-count');
    if (countElement) countElement.textContent = 'Memuat produk…';

    const form = document.getElementById('category-product-search-form');
    const input = document.getElementById('category-product-search');
    const clearButton = document.getElementById('category-product-search-clear');
    const retryButton = document.getElementById('category-page-retry');

    if (form) {
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            window.clearTimeout(categorySearchDebounceTimer);
            if (categoryPageReady) filterProducts();
        });
    }
    if (input) {
        input.addEventListener('input', () => {
            if (clearButton) clearButton.hidden = !input.value;
            window.clearTimeout(categorySearchDebounceTimer);
            if (!categoryPageReady) return;
            categorySearchDebounceTimer = window.setTimeout(() => filterProducts(), 160);
        });
    }
    if (clearButton) {
        clearButton.addEventListener('click', () => {
            if (input) {
                input.value = '';
                input.focus();
            }
            clearButton.hidden = true;
            window.clearTimeout(categorySearchDebounceTimer);
            if (categoryPageReady) filterProducts();
        });
    }
    if (retryButton) retryButton.addEventListener('click', () => fetchProducts());
}

function resolveCategoryPageRoute() {
    if (!categoryPageMode) return;
    const params = new URLSearchParams(window.location.search || '');
    const requestedId = String(params.get('category_id') || '').trim();
    const activeCategories = Array.isArray(allCategories) ? allCategories.filter((item) => item && item.active !== false) : [];
    const resolvedName = resolveCategoryNameFromRoute(getAllCategoryNames(), categoryPageRequestedSlug, categoryPageRequestedName);
    const category = (requestedId && activeCategories.find((item) => item.id === requestedId)) ||
        activeCategories.find((item) => item.name.replace(/\s+/g, ' ').toLocaleLowerCase('id') === String(resolvedName).replace(/\s+/g, ' ').toLocaleLowerCase('id')) || null;
    const categoryName = category ? category.name : resolvedName;
    const titleElement = document.getElementById('category-page-title');
    const grid = document.getElementById('product-grid');
    const pagination = document.getElementById('pagination-container');
    const countElement = document.getElementById('category-results-count');
    if (!categoryName) {
        categoryPageCategory = '';
        categoryPageCategoryRecord = null;
        if (titleElement) titleElement.textContent = 'Kategori tidak ditemukan';
        document.title = 'Kategori tidak ditemukan | Paket Sembako';
        if (countElement) countElement.textContent = formatCategoryResultsCount(0);
        if (grid) grid.innerHTML = '';
        if (pagination) pagination.innerHTML = '';
        setCategoryPageMessage('Kategori tidak ditemukan.', false);
        return;
    }
    categoryPageCategoryRecord = category;
    categoryPageCategory = categoryName;
    currentCategory = categoryName;
    if (titleElement) titleElement.textContent = categoryName;
    document.title = `${categoryName} | Paket Sembako`;
    const searchInput = document.getElementById('category-product-search');
    if (searchInput) searchInput.placeholder = `Cari produk di ${categoryName}…`;
    filterProducts();
}
function extractCategoryName(row) {
    if (!row || typeof row !== 'object') return '';
    const candidates = ['nama', 'name', 'kategori', 'category', 'judul', 'title'];
    for (let i = 0; i < candidates.length; i += 1) {
        const name = normalizeCategoryLabel(row[candidates[i]]);
        if (name) return name;
    }
    return '';
}

function extractCategorySortOrder(row, index) {
    if (!row || typeof row !== 'object') return index;
    const candidates = ['sort_order', 'urutan', 'order', 'sort', 'no'];
    for (let i = 0; i < candidates.length; i += 1) {
        const parsed = parseInt(row[candidates[i]], 10);
        if (Number.isFinite(parsed)) return parsed;
    }
    return index;
}

function normalizeFlatCategories(rows) {
    const source = Array.isArray(rows) ? rows : [];
    return source.map((row, index) => {
        const name = extractCategoryName(row);
        if (!name) return null;
        const id = row && (row.id ?? row.category_id ?? row.kategori_id ?? row.ID);
        const activeValue = row && (row.is_active ?? row.active ?? true);
        const activeText = String(activeValue).trim().toLocaleLowerCase('id');
        return {
            id: String(id == null ? '' : id).trim(),
            name,
            order: extractCategorySortOrder(row, index),
            active: activeValue !== false && activeValue !== 0 && !['false', '0', 'no', 'tidak', 'inactive', 'nonaktif'].includes(activeText)
        };
    }).filter((item) => item && item.name).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'id'));
}

function deriveCategoriesFromProducts() {
    const categoriesSet = new Set();
    allProducts.forEach((p) => {
        const category = normalizeCategoryLabel(p.category || p.kategori || '');
        if (category) categoriesSet.add(category);
    });
    return Array.from(categoriesSet).sort((a, b) => a.localeCompare(b, 'id'));
}

function getAllCategoryNames() {
    // Semua kategori dikenal (sheet + produk), termasuk yang kosong.
    // Dipakai resolusi rute agar URL kategori kosong menampilkan keadaan
    // kosong yang jujur, bukan "tidak ditemukan".
    const fromProducts = deriveCategoriesFromProducts();
    const fromSheet = (Array.isArray(allCategories) ? allCategories : [])
        .filter((item) => item && item.active !== false)
        .map((item) => item.name);
    const merged = [];
    const seen = new Set();
    const pushUnique = (name) => {
        const category = normalizeCategoryLabel(name);
        const key = category.toLocaleLowerCase('id');
        if (!category || seen.has(key)) return;
        seen.add(key);
        merged.push(category);
    };
    fromSheet.forEach(pushUnique);
    fromProducts.forEach(pushUnique);
    return merged;
}

function getDisplayCategories() {
    // Chip/menu/sheet hanya kategori yang benar-benar punya produk
    // tersedia (tidak disembunyikan, stok > 0). Kategori kosong seperti
    // Promo dan Paket Sembako/Parsel (bundle [CONTOH] stok 0) tidak
    // ditampilkan agar tidak membingungkan; urutan sheet dipertahankan.
    const availableKeys = new Set();
    const availableIds = new Set();
    (Array.isArray(allProducts) ? allProducts : []).forEach((product) => {
        if (!product || product.isHidden === true || !hasProductAvailableStock(product)) return;
        const key = normalizeCategoryLabel(product.category || product.kategori).toLocaleLowerCase('id');
        if (key) availableKeys.add(key);
        const id = String(product.kategori_id || product.category_id || product.categoryId || '').trim();
        if (id) availableIds.add(id);
    });
    const sheetByKey = new Map();
    (Array.isArray(allCategories) ? allCategories : [])
        .filter((item) => item && item.active !== false)
        .forEach((item) => sheetByKey.set(normalizeCategoryLabel(item.name).toLocaleLowerCase('id'), item));
    return getAllCategoryNames().filter((name) => {
        const key = name.toLocaleLowerCase('id');
        if (availableKeys.has(key)) return true;
        const record = sheetByKey.get(key);
        return Boolean(record && record.id && availableIds.has(String(record.id).trim()));
    });
}

async function fetchCategories() {
    try {
        const rows = await ApiService.get('?sheet=categories', { cacheDuration: 5 * 60 * 1000 });
        return Array.isArray(rows) ? rows : [];
    } catch (error) {
        console.warn('Categories endpoint unavailable, fallback ke kategori produk:', error);
        return [];
    }
}
function getItemMaxStock(item) {
    if (!item) return 0;
    const source = item.selectedVariation || item;
    const parsed = parseInt(source.stok, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getCurrentModalMaxStock() {
    if (selectedVariation) return getItemMaxStock(selectedVariation);
    if (currentModalProduct) return getItemMaxStock(currentModalProduct);
    return 0;
}

function getLatestStockForCartItem(item) {
    if (!item) return 0;
    const product = getProductForCartItem(item);
    if (!product) return getItemMaxStock(item);
    if (isProductInteractionLocked(product)) return 0;

    if (item.selectedVariation && item.selectedVariation.sku && Array.isArray(product.variations)) {
        const targetSku = String(item.selectedVariation.sku || '').trim();
        const matched = product.variations.find((v) => String(v.sku || '').trim() === targetSku);
        if (matched) {
            const variationStock = parseInt(matched.stok, 10);
            return Number.isFinite(variationStock) && variationStock > 0 ? variationStock : 0;
        }
    }

    const productStock = parseInt(product.stok, 10);
    return Number.isFinite(productStock) && productStock > 0 ? productStock : 0;
}

function syncCartWithStockLimits(options) {
    const settings = options || {};
    if (!Array.isArray(cart) || cart.length === 0) return;
    const nextCart = [];
    let adjusted = false;
    let removedUnavailableCount = 0;

    cart.forEach((item) => {
        const product = getProductForCartItem(item);
        if (product && isProductInteractionLocked(product)) {
            adjusted = true;
            removedUnavailableCount += 1;
            return;
        }
        const maxStock = getLatestStockForCartItem(item);
        if (maxStock <= 0) {
            adjusted = true;
            return;
        }

        const currentQty = Math.max(1, parseInt(item.qty, 10) || 1);
        const nextQty = Math.min(currentQty, maxStock);
        const nextItem = {
            ...item,
            stok: maxStock,
            qty: nextQty,
            grosir: sanitizeTieredPricesValue(product ? product.grosir : item.grosir)
        };
        if (product) {
            nextItem.productId = product.productId || nextItem.productId;
            nextItem.slug = product.slug || nextItem.slug;
        }
        if (nextItem.selectedVariation && typeof nextItem.selectedVariation === 'object') {
            let nextVariation = {
                ...nextItem.selectedVariation,
                stok: maxStock,
                grosir: sanitizeTieredPricesValue(nextItem.selectedVariation.grosir)
            };
            if (product && Array.isArray(product.variations)) {
                const targetSku = String(nextItem.selectedVariation.sku || '').trim();
                const matchedVariation = product.variations.find((variation) => String(variation.sku || '').trim() === targetSku);
                if (matchedVariation) {
                    nextVariation = {
                        ...nextVariation,
                        ...matchedVariation,
                        stok: maxStock,
                        grosir: sanitizeTieredPricesValue(matchedVariation.grosir)
                    };
                    nextItem.harga = parseInt(matchedVariation.harga, 10) || nextItem.harga;
                }
            }
            nextItem.selectedVariation = nextVariation;
        } else if (product) {
            nextItem.harga = parseInt(product.harga, 10) || nextItem.harga;
        }
        if (nextItem.grosir !== String(item.grosir || '')) {
            adjusted = true;
        }
        const originalVariationGrosir = item.selectedVariation && item.selectedVariation.grosir
            ? String(item.selectedVariation.grosir)
            : '';
        const nextVariationGrosir = nextItem.selectedVariation && nextItem.selectedVariation.grosir
            ? String(nextItem.selectedVariation.grosir)
            : '';
        if (nextVariationGrosir !== originalVariationGrosir) {
            adjusted = true;
        }
        if (nextQty !== currentQty) {
            adjusted = true;
        }
        nextCart.push(nextItem);
    });

    if (adjusted) {
        cart = nextCart;
        saveCart();
    }

    if (!settings.silent && removedUnavailableCount > 0) {
        showToast(removedUnavailableCount === 1
            ? 'Produk yang sedang tidak tersedia dihapus dari keranjang.'
            : 'Beberapa produk yang sedang tidak tersedia dihapus dari keranjang.');
    }
}


async function fetchProducts() {
    const storeStatusPromise = CONFIG.refreshStoreStatus();
    if (categoryPageMode) {
        categoryPageReady = false;
        showCategoryPageLoading();
    }
    try {
        // Use ApiService with caching (5 minutes)
        const [products, categories] = await Promise.all([
            ApiService.get('?sheet=products', {
                cacheDuration: 5 * 60 * 1000 // 5 minutes cache
            }),
            fetchCategories()
        ]);
        allCategories = normalizeFlatCategories(categories);
        
        allProducts = products.map((p, index) => {
            const cashPrice = parseInt(p.harga) || 0;
            // ✅ Add safety check for calculateGajianPrice
            const gajianInfo = typeof calculateGajianPrice === 'function' 
                ? calculateGajianPrice(cashPrice)
                : { price: cashPrice, daysLeft: 0, markupPercent: 0 };
            
            let category = p.kategori || 'Bahan Pokok';
            if (!p.kategori) {
                if (cashPrice >= 150000) category = 'Paket Lengkap';
                else if (cashPrice >= 50000) category = 'Paket Hemat';
            }
            
            const defaultDesc = "Produk kebutuhan harian Paket Sembako; cek stok dan harga terbaru di katalog.";
            
            // Phase 1 & 2: Parse variations
            let variations = [];
            if (p.variasi) {
                try {
                    variations = JSON.parse(p.variasi);
                } catch (e) {
                    console.error('Error parsing variations for product:', p.id, e);
                }
            }
            if (Array.isArray(variations)) {
                variations = variations.map((variation) => ({
                    ...variation,
                    grosir: sanitizeTieredPricesValue(variation.grosir)
                }));
            }

            const slug = p.slug || createSlug(p.nama);
            const productId = ensureProductId({ ...p, slug }, index);

            // Status visibility: 'tampil' (default) atau 'sembunyikan'
            const statusVal = normalizeProductStatusValue(p.status, p.grosir);
            const isHidden  = statusVal === 'sembunyikan';
            const normalizedGrosir = sanitizeTieredPricesValue(p.grosir);

            return {
                ...p,
                slug,
                productId,
                harga: cashPrice,
                hargaCoret: parseInt(p.harga_coret) || 0,
                hargaGajian: gajianInfo.price,
                stok: parseInt(p.stok) || 0,
                category: category,
                deskripsi: (p.deskripsi && p.deskripsi.trim() !== "") ? p.deskripsi : defaultDesc,
                variations: variations,
                grosir: normalizedGrosir,
                status: statusVal,
                isHidden: isHidden
            };
        });
        window.categoryShowcaseProducts = allProducts;
        window.categoryShowcaseCategories = Array.isArray(allCategories) && allCategories.length ? allCategories : getDisplayCategories();
        syncCartWithStockLimits();
        renderCategoryFilters(); // Render dynamic categories
        categoryPageReady = true;
        if (categoryPageMode) resolveCategoryPageRoute();
        else {
            filterProducts();
            scheduleP2PersonalizedSections();
        }
        if (window.CategoryShowcase) {
            window.CategoryShowcase.loadPublicConfig().then(window.CategoryShowcase.render);
        }
        updateCartUI();
        await storeStatusPromise;
        checkStoreStatus();
        startNotificationLoop();
    } catch (error) {
        console.error('Error fetching products:', error);
        const grid = document.getElementById('product-grid');
        const pagination = document.getElementById('pagination-container');
        if (categoryPageMode) {
            categoryPageReady = false;
            if (grid) grid.innerHTML = '';
            if (pagination) pagination.innerHTML = '';
            const countElement = document.getElementById('category-results-count');
            if (countElement) countElement.textContent = formatCategoryResultsCount(0);
            setCategoryPageMessage('Gagal memuat produk. Periksa koneksi lalu coba lagi.', true);
        } else if (grid) {
            grid.innerHTML = '<p class="text-center col-span-full text-red-500">Gagal memuat produk. Silakan coba lagi nanti.</p>';
        }
    }
}

/**
 * Renders category filter buttons dynamically based on products.
 * Only shows categories that have at least one product.
 */
function getCategoryFilterButtonMarkup(category, isSheet = false) {
    const safeCategory = escapeHtml(category);
    const isActive = currentCategory === category;
    const buttonClass = isSheet
        ? `category-sheet__button${isActive ? ' active' : ''}`
        : `filter-btn snap-start flex-shrink-0${isActive ? ' active' : ''}`;
    const checkMarkup = isActive
        ? `<span class="filter-btn__check" aria-hidden="true"><svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 12l4 4L19 6"></path></svg></span>`
        : '';

    return `<button type="button" data-action="set-category" data-category="${safeCategory}" aria-pressed="${isActive ? 'true' : 'false'}" class="${buttonClass}"><span>${safeCategory}</span>${checkMarkup}</button>`;
}

function renderCategoryFilterSheet(categories) {
    const list = document.getElementById('category-sheet-list');
    if (!list) return;
    list.innerHTML = ['Semua', ...categories]
        .map(category => getCategoryFilterButtonMarkup(category, true))
        .join('');
}

function renderCategoryFilters() {
    const container = document.getElementById('category-filters');
    if (!container || !allProducts || allProducts.length === 0) return;

    console.log('Rendering category filters...');

    const categories = getDisplayCategories();
    console.log('Categories found:', categories);

    if (currentCategory !== 'Semua' && categories.indexOf(currentCategory) === -1) {
        currentCategory = 'Semua';
    }

    const isMobile = window.matchMedia ? window.matchMedia('(max-width: 767px)').matches : window.innerWidth < 768;
    let railCategories = !isMobile || categories.length <= 4 ? [...categories] : categories.slice(0, 3);

    // Keep a selected category visible in the mobile rail after choosing it from the sheet.
    if (isMobile && currentCategory !== 'Semua' && !railCategories.includes(currentCategory)) {
        railCategories = [...railCategories.slice(0, 2), currentCategory];
    }

    container.innerHTML = ['Semua', ...railCategories]
        .map(category => getCategoryFilterButtonMarkup(category))
        .join('');

    renderCategoryFilterSheet(categories);
    console.log('Category filters rendered:', categories.length, 'categories');
    renderHeaderCategoryMenu();

    // Add desktop scroll functionality.
    initCategoryCarouselScroll();
}

let categoryFilterSheetLastFocus = null;

function openCategoryFilterSheet() {
    const sheet = document.getElementById('category-sheet');
    if (!sheet || window.innerWidth >= 768) return;

    categoryFilterSheetLastFocus = document.activeElement;
    sheet.classList.remove('hidden');
    sheet.setAttribute('aria-hidden', 'false');
    document.body.classList.add('category-filter-sheet-open');
    document.querySelectorAll('[data-action="open-category-sheet"]').forEach((trigger) => {
        trigger.setAttribute('aria-expanded', 'true');
        trigger.classList.add('is-open');
    });

    const closeButton = sheet.querySelector('[data-action="close-category-sheet"]:not(.category-sheet__backdrop)');
    if (closeButton) closeButton.focus();
}

function closeCategoryFilterSheet() {
    const sheet = document.getElementById('category-sheet');
    if (!sheet || sheet.classList.contains('hidden')) return;

    sheet.classList.add('hidden');
    sheet.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('category-filter-sheet-open');
    document.querySelectorAll('[data-action="open-category-sheet"]').forEach((trigger) => {
        trigger.setAttribute('aria-expanded', 'false');
        trigger.classList.remove('is-open');
    });

    if (categoryFilterSheetLastFocus && typeof categoryFilterSheetLastFocus.focus === 'function') {
        categoryFilterSheetLastFocus.focus();
    }
    categoryFilterSheetLastFocus = null;
}

function getHeaderCategoryDisplayLabel(category) {
    if (!category || category === 'Semua') return 'Kategori';
    return String(category);
}

function updateHeaderCategoryLabel(category) {
    const labelEl = document.getElementById('header-category-label');
    const trigger = document.getElementById('header-category-trigger');
    const resolvedLabel = getHeaderCategoryDisplayLabel(category || currentCategory);

    if (labelEl) {
        labelEl.textContent = resolvedLabel;
    }
    if (trigger) {
        trigger.setAttribute('title', `Kategori aktif: ${resolvedLabel}`);
    }
}

function getHeaderUserDisplayName() {
    const user = getStoredLoggedInUser();
    return String((user && (user.nama || user.name || user.pelanggan)) || 'Ridho').trim() || 'Ridho';
}

function getHeaderGreetingName() {
    const firstName = getHeaderUserDisplayName().split(/\s+/).filter(Boolean)[0] || 'Ridho';
    return firstName.slice(0, 14);
}

function getHeaderAccountSubtitle() {
    const user = getStoredLoggedInUser();
    if (!user) return 'Pelanggan Paket Sembako';

    const email = String(user.email || user.mail || user.email_address || '').trim();
    if (email) {
        return email.slice(0, 42);
    }

    const phone = String(
        (typeof normalizePhone === 'function'
            ? normalizePhone(user.whatsapp || user.phone || '')
            : (user.whatsapp || user.phone || '')) || ''
    ).trim();

    return phone || 'Pelanggan Paket Sembako';
}

function syncHeaderGreeting() {
    const greetingEl = document.getElementById('header-greeting-name');
    const accountNameEl = document.getElementById('header-account-name');
    const accountSubtitleEl = document.getElementById('header-account-subtitle');

    if (greetingEl) {
        greetingEl.textContent = getHeaderGreetingName();
    }
    if (accountNameEl) {
        accountNameEl.textContent = getHeaderUserDisplayName();
    }
    if (accountSubtitleEl) {
        accountSubtitleEl.textContent = getHeaderAccountSubtitle();
    }
}

function closeHeaderAccountMenu() {
    const menu = document.getElementById('header-account-menu');
    const trigger = document.getElementById('header-account-trigger');
    const chevron = document.getElementById('header-account-chevron');

    if (menu) {
        menu.classList.remove('is-open');
        menu.setAttribute('aria-hidden', 'true');
    }
    if (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
    }
    if (chevron) {
        chevron.classList.remove('rotate-180');
    }
}

function openHeaderAccountMenu() {
    const menu = document.getElementById('header-account-menu');
    const trigger = document.getElementById('header-account-trigger');
    const chevron = document.getElementById('header-account-chevron');

    if (!menu) return;

    closeSearchSuggestions();
    closeHeaderCategoryMenu();
    syncHeaderGreeting();
    menu.classList.add('is-open');
    menu.setAttribute('aria-hidden', 'false');
    if (trigger) {
        trigger.setAttribute('aria-expanded', 'true');
    }
    if (chevron) {
        chevron.classList.add('rotate-180');
    }
}

function toggleHeaderAccountMenu(forceOpen) {
    const menu = document.getElementById('header-account-menu');
    if (!menu) return;

    const shouldOpen = typeof forceOpen === 'boolean'
        ? forceOpen
        : !menu.classList.contains('is-open');

    if (shouldOpen) {
        openHeaderAccountMenu();
    } else {
        closeHeaderAccountMenu();
    }
}

function handleHeaderAccountLogout() {
    try {
        localStorage.removeItem('gosembako_user');
    } catch (error) {
        console.warn('Failed clearing gosembako_user from header:', error);
    }

    closeHeaderAccountMenu();
    syncHeaderAuthState();
    syncPaylaterAvailability();
    showToast('Anda berhasil logout.');
}

function syncHeaderAuthState() {
    const isLoggedIn = hasCheckoutLoginSession();
    const guestActions = document.getElementById('header-guest-actions');
    const authIcons = document.getElementById('header-auth-icons');

    if (guestActions) {
        guestActions.classList.toggle('hidden', isLoggedIn);
        guestActions.setAttribute('aria-hidden', String(isLoggedIn));
    }

    if (authIcons) {
        authIcons.classList.toggle('hidden', !isLoggedIn);
        authIcons.setAttribute('aria-hidden', String(!isLoggedIn));
    }

    if (!isLoggedIn) {
        stopHeaderNotificationAutoRefresh();
        closeHeaderNotificationDropdown();
        closeHeaderNotificationDetailModal();
        closeHeaderOrderTrackingModal();
        headerNotificationState = {
            items: [],
            unreadCount: 0,
            lastSyncedAt: '',
            lastOpenedId: '',
            detailAction: null
        };
        headerNotificationOrderCache = Object.create(null);
        updateHeaderNotificationBadge(0, 0);
        renderHeaderNotificationDropdown();
        closeHeaderAccountMenu();
        return;
    }

    syncHeaderGreeting();
    syncHeaderNotificationState();
    startHeaderNotificationAutoRefresh();
}

function updateHeaderNotificationBadge(unreadCount, totalCount) {
    const trigger = document.getElementById('header-notification-trigger');
    const badge = document.getElementById('header-notification-count');
    if (!trigger || !badge) return;

    const unread = Math.max(0, parseInt(unreadCount, 10) || 0);
    const total = Math.max(unread, parseInt(totalCount, 10) || 0);
    const displayCount = unread > 99 ? '99+' : String(unread);

    badge.textContent = displayCount;
    badge.classList.toggle('hidden', unread <= 0);
    trigger.classList.toggle('text-amber-400', unread <= 0);
    trigger.classList.toggle('text-green-600', unread > 0);

    const label = unread > 0
        ? `Notifikasi, ${displayCount} notifikasi baru`
        : (total > 0 ? 'Notifikasi, semua sudah dibaca' : 'Notifikasi');
    trigger.setAttribute('title', label);
    trigger.setAttribute('aria-label', label);
}

function parseHeaderNotificationSuccess(payload, fallbackMessage) {
    if (payload && payload.success === true) {
        return payload;
    }
    const message = String(
        (payload && (payload.message || payload.error || payload.error_code)) ||
        fallbackMessage ||
        'Gagal memuat notifikasi.'
    ).trim();
    throw new Error(message);
}

function parseHeaderNotificationBool(value) {
    if (value === true) return true;
    const normalized = String(value === undefined ? '' : value).trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function parseHeaderNotificationDate(value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    if (raw.includes('/')) {
        const parts = raw.split(',');
        const dateOnly = parts[0] ? parts[0].trim() : raw;
        const bits = dateOnly.split('/');
        if (bits.length === 3) {
            const day = parseInt(bits[0], 10);
            const month = parseInt(bits[1], 10);
            const year = parseInt(bits[2], 10);
            const fallback = new Date(year, month - 1, day);
            if (!Number.isNaN(fallback.getTime())) return fallback;
        }
    }
    return null;
}

function formatHeaderNotificationDateTime(value) {
    const parsed = parseHeaderNotificationDate(value);
    if (!parsed || Number.isNaN(parsed.getTime())) return '-';
    return parsed.toLocaleString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatHeaderNotificationRelativeTime(value) {
    const parsed = parseHeaderNotificationDate(value);
    if (!parsed) return 'Waktu tidak tersedia';
    const diffMs = Date.now() - parsed.getTime();
    const diffMinutes = Math.round(diffMs / 60000);
    if (diffMinutes <= 1) return 'Baru saja';
    if (diffMinutes < 60) return `${diffMinutes} menit yang lalu`;
    const diffHours = Math.round(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} jam yang lalu`;
    const diffDays = Math.round(diffHours / 24);
    if (diffDays < 7) return `${diffDays} hari yang lalu`;
    return parsed.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
}

function truncateHeaderNotificationText(value, maxLength) {
    const raw = String(value || '').trim();
    const limit = parseInt(maxLength, 10) || 120;
    if (!raw) return '';
    if (raw.length <= limit) return raw;
    return `${raw.slice(0, Math.max(0, limit - 3))}...`;
}

function normalizeHeaderNotificationIcon(iconKey, fallbackType) {
    const normalized = String(iconKey || fallbackType || '').trim().toLowerCase();
    const map = {
        announcement: 'announcement',
        pengumuman: 'announcement',
        promo: 'promo',
        order: 'order',
        pesanan: 'order',
        truck: 'truck',
        shipping: 'truck',
        pengiriman: 'truck',
        feature: 'feature',
        fitur: 'feature',
        maintenance: 'maintenance',
        keamanan: 'security',
        security: 'security'
    };
    return map[normalized] || 'announcement';
}

function getHeaderNotificationIconHtml(iconKey, fallbackType) {
    const icon = normalizeHeaderNotificationIcon(iconKey, fallbackType);
    const map = {
        announcement: {
            bg: 'bg-green-100 text-green-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5.882V19a1 1 0 001.993.117L13 19v-4.382a1 1 0 01.883-.993L14 13.618l4.447-.741A2 2 0 0020 10.903V8.097a2 2 0 00-1.553-1.974L14 5.382a1 1 0 01-.993-.883L13 4.382V3a1 1 0 10-2 0v2.882zM5 10h3m-3 4h4"></path></svg>'
        },
        promo: {
            bg: 'bg-rose-100 text-rose-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"></path></svg>'
        },
        order: {
            bg: 'bg-amber-100 text-amber-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"></path></svg>'
        },
        truck: {
            bg: 'bg-indigo-100 text-indigo-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17h6m-6 0a2 2 0 11-4 0m4 0a2 2 0 104 0m0 0h2a2 2 0 002-2v-3.586a1 1 0 00-.293-.707l-2.414-2.414A1 1 0 0015.586 8H13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v9a2 2 0 002 2h1"></path></svg>'
        },
        feature: {
            bg: 'bg-cyan-100 text-cyan-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"></path></svg>'
        },
        maintenance: {
            bg: 'bg-slate-100 text-slate-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>'
        },
        security: {
            bg: 'bg-emerald-100 text-emerald-700',
            svg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3l7 4v5c0 5-3.438 9.719-7 11-3.562-1.281-7-6-7-11V7l7-4z"></path></svg>'
        }
    };
    const item = map[icon] || map.announcement;
    return `<div class="w-11 h-11 rounded-2xl ${item.bg} flex items-center justify-center shrink-0">${item.svg}</div>`;
}

function normalizeHeaderNotificationRecord(row) {
    const record = row || {};
    const content = String(record.content || record.message || record.body || '').trim();
    const summary = String(record.summary || record.preview || '').trim() || truncateHeaderNotificationText(content, 140);
    return {
        id: String(record.id || record.notification_id || '').trim(),
        type: String(record.type || '').trim().toLowerCase(),
        title: String(record.title || 'Notifikasi').trim(),
        summary: summary || 'Notifikasi baru tersedia.',
        content: content || summary || 'Isi notifikasi belum tersedia.',
        icon: normalizeHeaderNotificationIcon(record.icon || record.category || record.type, record.type),
        updatedAt: String(record.updated_at || record.updatedAt || '').trim(),
        createdAt: String(record.created_at || record.createdAt || '').trim(),
        startAt: String(record.start_at || '').trim(),
        isPinned: parseHeaderNotificationBool(record.is_pinned || record.pinned),
        isRead: parseHeaderNotificationBool(record.is_read || record.isRead),
        referenceType: String(record.reference_type || '').trim().toLowerCase(),
        referenceId: String(record.reference_id || '').trim(),
        actionLabel: String(record.action_label || '').trim(),
        actionUrl: String(record.action_url || '').trim()
    };
}

function sortHeaderNotificationsByNewest(rows) {
    return (Array.isArray(rows) ? rows.slice() : []).sort((a, b) => {
        const dateA = parseHeaderNotificationDate(a.updatedAt || a.createdAt || a.startAt) || new Date(0);
        const dateB = parseHeaderNotificationDate(b.updatedAt || b.createdAt || b.startAt) || new Date(0);
        const dateDelta = dateB - dateA;
        if (dateDelta !== 0) return dateDelta;
        if (a.isPinned !== b.isPinned) return Number(b.isPinned) - Number(a.isPinned);
        return String(b.id || '').localeCompare(String(a.id || ''));
    });
}

function applyHeaderNotificationDropdownViewportLimit() {
    const listEl = document.getElementById('header-notification-list');
    const dropdownEl = document.getElementById('header-notification-dropdown');
    if (!listEl) return;

    const buttons = Array.from(listEl.querySelectorAll('[data-action="open-header-notification"]'));
    listEl.style.maxHeight = HEADER_NOTIFICATION_LIST_FALLBACK_MAX_HEIGHT;

    if (!dropdownEl || dropdownEl.classList.contains('hidden') || buttons.length <= HEADER_NOTIFICATION_VISIBLE_COUNT) {
        return;
    }

    window.requestAnimationFrame(() => {
        const visibleButtons = buttons.slice(0, HEADER_NOTIFICATION_VISIBLE_COUNT);
        const firstButton = visibleButtons[0];
        const lastButton = visibleButtons[visibleButtons.length - 1];
        if (!firstButton || !lastButton) return;

        const measuredHeight = (lastButton.offsetTop - firstButton.offsetTop) + lastButton.offsetHeight;
        if (measuredHeight > 0) {
            listEl.style.maxHeight = `min(${Math.ceil(measuredHeight)}px, calc(100vh - 14rem))`;
        }
    });
}

function createHeaderNotificationItemHtml(notification) {
    const unread = !notification.isRead;
    const summary = truncateHeaderNotificationText(notification.summary || notification.content, 88);
    return `
        <button type="button" data-action="open-header-notification" data-id="${escapeHtml(notification.id)}" class="w-full text-left px-4 py-4 hover:bg-gray-50 transition">
            <div class="flex items-start gap-3">
                ${getHeaderNotificationIconHtml(notification.icon, notification.type)}
                <div class="flex-1 min-w-0">
                    <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                            <p class="text-sm font-bold ${unread ? 'text-gray-900' : 'text-gray-700'}">${escapeHtml(notification.title)}</p>
                            <p class="text-xs ${unread ? 'text-gray-700' : 'text-gray-500'} mt-1 leading-5">${escapeHtml(summary || 'Notifikasi baru tersedia.')}</p>
                        </div>
                        ${unread ? '<span class="shrink-0 inline-flex items-center px-2 py-1 rounded-full bg-green-600 text-white text-[10px] font-black uppercase tracking-wide">Baru</span>' : ''}
                    </div>
                    <div class="flex items-center justify-between gap-3 mt-3">
                        <span class="text-[11px] text-gray-500">${escapeHtml(formatHeaderNotificationRelativeTime(notification.updatedAt || notification.createdAt || notification.startAt))}</span>
                        ${notification.isPinned ? '<span class="inline-flex items-center px-2 py-1 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold uppercase tracking-wide">Pinned</span>' : ''}
                    </div>
                </div>
            </div>
        </button>
    `;
}

function renderHeaderNotificationDropdown() {
    const subtitleEl = document.getElementById('header-notification-subtitle');
    const markAllEl = document.getElementById('header-notification-mark-all');
    const loadingEl = document.getElementById('header-notification-loading');
    const emptyEl = document.getElementById('header-notification-empty');
    const listEl = document.getElementById('header-notification-list');
    if (!subtitleEl || !markAllEl || !loadingEl || !emptyEl || !listEl) return;

    const items = Array.isArray(headerNotificationState.items) ? headerNotificationState.items : [];
    const unreadCount = Math.max(0, parseInt(headerNotificationState.unreadCount, 10) || 0);

    subtitleEl.textContent = unreadCount > 0
        ? `${unreadCount} notifikasi baru menunggu dibaca.`
        : (items.length > 0 ? 'Semua notifikasi sudah dibaca.' : 'Belum ada notifikasi baru.');
    markAllEl.classList.toggle('hidden', unreadCount <= 0);
    loadingEl.classList.add('hidden');

    if (items.length === 0) {
        emptyEl.classList.remove('hidden');
        listEl.classList.add('hidden');
        listEl.innerHTML = '';
        return;
    }

    emptyEl.classList.add('hidden');
    listEl.classList.remove('hidden');
    listEl.innerHTML = items.map((item) => createHeaderNotificationItemHtml(item)).join('');
    applyHeaderNotificationDropdownViewportLimit();
}

function closeHeaderNotificationDropdown() {
    const dropdown = document.getElementById('header-notification-dropdown');
    if (dropdown) dropdown.classList.add('hidden');
}

function normalizeHeaderOrderStatus(status) {
    if (!status) return 'Menunggu';

    const statusLower = String(status).toLowerCase().trim();
    const statusMapping = {
        menunggu: 'Menunggu',
        pending: 'Menunggu',
        diproses: 'Diproses',
        proses: 'Diproses',
        processing: 'Diproses',
        dikirim: 'Dikirim',
        kirim: 'Dikirim',
        shipped: 'Dikirim',
        diterima: 'Diterima',
        terima: 'Diterima',
        selesai: 'Diterima',
        completed: 'Diterima',
        dibatalkan: 'Dibatalkan',
        batal: 'Dibatalkan',
        cancelled: 'Dibatalkan',
        canceled: 'Dibatalkan'
    };

    return statusMapping[statusLower] || String(status).trim() || 'Menunggu';
}

function getHeaderOrderStatusBadge(status) {
    const normalizedStatus = normalizeHeaderOrderStatus(status);
    const statusMap = {
        Menunggu: { bg: 'bg-yellow-100', text: 'text-yellow-700', label: 'Menunggu' },
        Diproses: { bg: 'bg-blue-100', text: 'text-blue-700', label: 'Diproses' },
        Dikirim: { bg: 'bg-purple-100', text: 'text-purple-700', label: 'Dikirim' },
        Diterima: { bg: 'bg-green-100', text: 'text-green-700', label: 'Diterima' },
        Dibatalkan: { bg: 'bg-red-100', text: 'text-red-700', label: 'Dibatalkan' }
    };
    const statusInfo = statusMap[normalizedStatus] || statusMap.Menunggu;
    return `<span class="${statusInfo.bg} ${statusInfo.text} text-xs font-bold px-3 py-1 rounded-full">${statusInfo.label}</span>`;
}

function formatHeaderOrderDate(dateString) {
    if (!dateString || dateString === 'N/A') return 'N/A';

    let date;
    if (typeof dateString === 'number') {
        date = new Date(dateString);
    } else {
        const raw = String(dateString).trim();
        const dateOnly = raw.split(',')[0].trim();
        date = new Date(raw);

        if (Number.isNaN(date.getTime()) && dateOnly.includes('/')) {
            const parts = dateOnly.split('/');
            if (parts.length === 3) {
                const day = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10);
                const year = parseInt(parts[2], 10);
                if (day <= 31 && month <= 12 && year > 1900) {
                    date = new Date(year, month - 1, day);
                }
            }
        }
    }

    if (!date || Number.isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

function parseHeaderOrderCurrencyValue(value) {
    if (typeof value === 'number') return value;
    const cleaned = String(value || '')
        .replace(/[^0-9,-]/g, '')
        .replace(/\./g, '')
        .replace(',', '.');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
}

function formatHeaderOrderCurrency(amount) {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0
    }).format(parseHeaderOrderCurrencyValue(amount));
}

function createHeaderOrderTimeline(currentStatus) {
    const statuses = [
        { name: 'Menunggu', gif: 'wait.gif', key: 'Menunggu' },
        { name: 'Diproses', gif: 'grocery-basket.gif', key: 'Diproses' },
        { name: 'Dikirim', gif: 'grocery.gif', key: 'Dikirim' },
        { name: 'Diterima', gif: 'shipping.gif', key: 'Diterima' }
    ];

    const normalizedStatus = normalizeHeaderOrderStatus(currentStatus);
    let currentIndex = statuses.findIndex((item) => item.key === normalizedStatus);

    if (normalizedStatus === 'Dibatalkan') {
        return `
            <div class="flex items-center justify-center gap-3 py-4">
                <div class="bg-red-500 w-12 h-12 rounded-full flex items-center justify-center animate-pulse">
                    <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                    </svg>
                </div>
                <div>
                    <p class="font-bold text-red-600">Dibatalkan</p>
                    <p class="text-xs text-gray-500">Pesanan telah dibatalkan</p>
                </div>
            </div>
        `;
    }

    if (currentIndex === -1) currentIndex = 0;

    return `
        <div class="flex items-center justify-between gap-2 py-2">
            ${statuses.map((item, index) => {
                const isActive = index <= currentIndex;
                const isCurrent = index === currentIndex;
                const isLast = index === statuses.length - 1;
                const imagePath = `./assets/images/${item.gif}`;
                const safeImage = sanitizeUrl(imagePath, './assets/images/wait.gif');

                return `
                    <div class="flex flex-col items-center flex-1">
                        <div class="${isActive ? 'bg-green-50' : 'bg-gray-100'} w-12 h-12 rounded-full flex items-center justify-center ${isCurrent ? 'ring-2 ring-green-500 ring-offset-2' : ''}">
                            <img src="${safeImage}" alt="${item.name}" loading="lazy" decoding="async" width="32" height="32" class="w-8 h-8 object-contain ${isActive ? '' : 'opacity-40'}" data-fallback-src="${imagePath}">
                        </div>
                        <p class="text-[10px] font-semibold mt-2 text-center ${isActive ? 'text-gray-800' : 'text-gray-600'}">${item.name}</p>
                        ${isCurrent ? '<p class="text-[8px] text-green-600 font-bold mt-0.5">● Saat ini</p>' : '<p class="text-[8px] text-transparent mt-0.5">●</p>'}
                    </div>
                    ${!isLast ? `<div class="flex-shrink-0 w-8 h-0.5 ${isActive && index < currentIndex ? 'bg-green-500' : 'bg-gray-300'} transition-all duration-500 mb-6"></div>` : ''}
                `;
            }).join('')}
        </div>
    `;
}

function closeHeaderOrderTrackingModal() {
    const modal = document.getElementById('order-tracking-modal');
    if (modal) modal.classList.add('hidden');
}

function showHeaderOrderTrackingModal(order) {
    const orderIdEl = document.getElementById('tracking-order-id');
    const orderDateEl = document.getElementById('tracking-order-date');
    const statusBadgeEl = document.getElementById('tracking-status-badge');
    const productsEl = document.getElementById('tracking-products');
    const totalEl = document.getElementById('tracking-total');
    const timelineEl = document.getElementById('tracking-timeline');
    const modal = document.getElementById('order-tracking-modal');

    if (orderIdEl) orderIdEl.textContent = String(order.id || order.order_id || 'N/A').trim() || 'N/A';
    if (orderDateEl) {
        orderDateEl.textContent = formatHeaderOrderDate(
            order.tanggal || order.tanggal_pesanan || order.timestamp || order.date || order.created_at
        );
    }
    if (statusBadgeEl) {
        statusBadgeEl.innerHTML = getHeaderOrderStatusBadge(order.status || 'Menunggu');
    }
    if (productsEl) productsEl.textContent = order.produk || order.items || order.product_name || 'N/A';
    if (totalEl) totalEl.textContent = formatHeaderOrderCurrency(order.total || order.total_bayar || 0);
    if (timelineEl) {
        timelineEl.innerHTML = createHeaderOrderTimeline(order.status || 'Menunggu');
    }

    if (modal) {
        modal.classList.remove('hidden');
        modal.focus();
    }
}

async function fetchHeaderOrderById(orderId, options = {}) {
    const targetId = String(orderId || '').trim();
    if (!targetId) throw new Error('ID pesanan tidak tersedia.');

    const force = Boolean(options && options.force);
    if (!force && headerNotificationOrderCache[targetId]) {
        return headerNotificationOrderCache[targetId];
    }

    const sessionQuery = getSessionQueryFromStoredUser();
    if (!sessionQuery) {
        throw new Error('Session login tidak valid. Silakan login ulang.');
    }

    const payload = parseHeaderNotificationSuccess(
        await ApiService.get(`?action=public_user_orders${sessionQuery}&_t=${Date.now()}`, {
            cache: false,
            maxRetries: 1
        }),
        'Gagal memuat detail pesanan.'
    );

    const orders = Array.isArray(payload && payload.orders) ? payload.orders : [];
    const match = orders.find((item) => {
        const currentId = String(item && (item.id || item.order_id) || '').trim();
        return currentId === targetId;
    });

    if (!match) {
        throw new Error('Detail pesanan tidak ditemukan.');
    }

    headerNotificationOrderCache[targetId] = match;
    return match;
}

async function openHeaderOrderTrackingModal(orderId) {
    const targetId = String(orderId || '').trim();
    if (!targetId) return;

    const order = await fetchHeaderOrderById(targetId, { force: true });
    closeHeaderNotificationDetailModal();
    showHeaderOrderTrackingModal(order);
}

function resolveHeaderNotificationDetailAction(notification) {
    if (!notification) return null;

    if (notification.referenceType === 'order' && notification.referenceId) {
        return {
            type: 'order',
            label: notification.actionLabel || 'Lihat Pesanan',
            orderId: notification.referenceId
        };
    }

    const actionUrl = String(notification.actionUrl || '').trim();
    if (actionUrl) {
        return {
            type: 'url',
            label: notification.actionLabel || 'Buka Tautan',
            url: actionUrl
        };
    }

    return null;
}

function setHeaderNotificationDetailAction(actionConfig) {
    const footerEl = document.getElementById('header-notification-detail-footer');
    const actionBtn = document.getElementById('header-notification-detail-action-btn');
    headerNotificationState.detailAction = actionConfig || null;
    if (!footerEl || !actionBtn) return;

    if (!actionConfig) {
        footerEl.classList.add('hidden');
        actionBtn.textContent = 'Lihat Terkait';
        return;
    }

    footerEl.classList.remove('hidden');
    actionBtn.textContent = actionConfig.label || 'Lihat Terkait';
}

function closeHeaderNotificationDetailModal() {
    const modal = document.getElementById('header-notification-detail-modal');
    if (modal) modal.classList.add('hidden');
    headerNotificationState.lastOpenedId = '';
    setHeaderNotificationDetailAction(null);
}

async function openHeaderNotificationDetailModal(notificationId) {
    const targetId = String(notificationId || '').trim();
    const notification = headerNotificationState.items.find((item) => item.id === targetId);
    if (!notification) return;

    const modal = document.getElementById('header-notification-detail-modal');
    const iconEl = document.getElementById('header-notification-detail-icon');
    const metaEl = document.getElementById('header-notification-detail-meta');
    const titleEl = document.getElementById('header-notification-detail-title');
    const dateEl = document.getElementById('header-notification-detail-date');
    const summaryEl = document.getElementById('header-notification-detail-summary');
    const contentEl = document.getElementById('header-notification-detail-content');

    if (iconEl) iconEl.innerHTML = getHeaderNotificationIconHtml(notification.icon, notification.type);
    if (metaEl) {
        const metaLabel = notification.referenceType === 'order'
            ? 'Status Pesanan'
            : (notification.icon === 'promo' ? 'Promo Publik' : 'Notifikasi');
        metaEl.textContent = metaLabel;
    }
    if (titleEl) titleEl.textContent = notification.title || 'Detail Notifikasi';
    if (dateEl) {
        dateEl.textContent = formatHeaderNotificationDateTime(
            notification.updatedAt || notification.createdAt || notification.startAt
        );
    }
    if (summaryEl) summaryEl.textContent = notification.summary || 'Notifikasi baru tersedia.';
    if (contentEl) contentEl.textContent = notification.content || notification.summary || 'Isi notifikasi belum tersedia.';
    setHeaderNotificationDetailAction(resolveHeaderNotificationDetailAction(notification));

    closeHeaderNotificationDropdown();
    if (modal) {
        modal.classList.remove('hidden');
        modal.focus();
    }
    headerNotificationState.lastOpenedId = targetId;

    if (!notification.isRead) {
        await markHeaderNotificationAsRead(targetId);
    }
}

function runHeaderNotificationDetailAction() {
    const actionConfig = headerNotificationState.detailAction;
    if (!actionConfig) return;

    if (actionConfig.type === 'order') {
        const actionBtn = document.getElementById('header-notification-detail-action-btn');
        const originalLabel = actionBtn ? actionBtn.textContent : '';
        if (actionBtn) {
            actionBtn.disabled = true;
            actionBtn.textContent = 'Memuat...';
        }

        openHeaderOrderTrackingModal(actionConfig.orderId)
            .catch((error) => {
                console.warn('Failed opening order tracking from header notification:', error);
                showToast(String((error && error.message) || 'Gagal memuat detail pesanan.'));
            })
            .finally(() => {
                if (actionBtn) {
                    actionBtn.disabled = false;
                    actionBtn.textContent = originalLabel || actionConfig.label || 'Lihat Terkait';
                }
            });
        return;
    }

    const url = String(actionConfig.url || '').trim();
    if (!url) return;

    closeHeaderNotificationDetailModal();
    if (/^https?:\/\//i.test(url)) {
        const popup = window.open(url, '_blank', 'noopener,noreferrer');
        if (popup) popup.opener = null;
        return;
    }

    window.location.href = url;
}

function toggleHeaderNotificationDropdown() {
    const dropdown = document.getElementById('header-notification-dropdown');
    if (!dropdown) return;
    const shouldOpen = dropdown.classList.contains('hidden');
    closeHeaderNotificationDropdown();
    if (!shouldOpen) return;
    dropdown.classList.remove('hidden');
    applyHeaderNotificationDropdownViewportLimit();
    if (hasCheckoutLoginSession()) {
        syncHeaderNotificationState({ force: true, showLoading: !headerNotificationState.items.length });
    }
}

function markHeaderNotificationReadLocally(notificationId) {
    const targetId = String(notificationId || '').trim();
    if (!targetId) return;
    headerNotificationState.items = headerNotificationState.items.map((item) => {
        if (item.id !== targetId) return item;
        return {
            ...item,
            isRead: true
        };
    });
    headerNotificationState.unreadCount = headerNotificationState.items.filter((item) => !item.isRead).length;
    updateHeaderNotificationBadge(headerNotificationState.unreadCount, headerNotificationState.items.length);
    renderHeaderNotificationDropdown();
}

async function markHeaderNotificationAsRead(notificationId) {
    const targetId = String(notificationId || '').trim();
    const user = getStoredLoggedInUser();
    if (!user || !targetId) return;
    markHeaderNotificationReadLocally(targetId);

    const sessionToken = String(user.session_token || user.sessionToken || user.st || '').trim();
    if (!sessionToken) return;

    try {
        const payload = await ApiService.post('', {
            action: 'public_mark_notification_read',
            data: {
                session_token: sessionToken,
                notification_id: targetId
            }
        }, {
            cache: false,
            maxRetries: 1
        });
        parseHeaderNotificationSuccess(payload, 'Gagal menyimpan status notifikasi.');
    } catch (error) {
        console.warn('Failed syncing header notification read state:', error);
        syncHeaderNotificationState();
    }
}

async function markAllHeaderNotificationsAsRead() {
    const user = getStoredLoggedInUser();
    if (!user) return;
    const unreadItems = headerNotificationState.items.filter((item) => !item.isRead);
    if (!unreadItems.length) return;

    headerNotificationState.items = headerNotificationState.items.map((item) => ({
        ...item,
        isRead: true
    }));
    headerNotificationState.unreadCount = 0;
    updateHeaderNotificationBadge(0, headerNotificationState.items.length);
    renderHeaderNotificationDropdown();

    const sessionToken = String(user.session_token || user.sessionToken || user.st || '').trim();
    if (!sessionToken) return;

    try {
        const payload = await ApiService.post('', {
            action: 'public_mark_all_notifications_read',
            data: {
                session_token: sessionToken
            }
        }, {
            cache: false,
            maxRetries: 1
        });
        parseHeaderNotificationSuccess(payload, 'Gagal menandai semua notifikasi sebagai dibaca.');
    } catch (error) {
        console.warn('Failed syncing header mark-all notification state:', error);
        syncHeaderNotificationState();
    }
}

async function syncHeaderNotificationState(options = {}) {
    const trigger = document.getElementById('header-notification-trigger');
    if (!trigger || headerNotificationRefreshInFlight) return;
    const showLoading = Boolean(options && options.showLoading);
    const loadingEl = document.getElementById('header-notification-loading');
    const emptyEl = document.getElementById('header-notification-empty');
    const listEl = document.getElementById('header-notification-list');

    const sessionQuery = getSessionQueryFromStoredUser();
    if (!sessionQuery) {
        closeHeaderNotificationDetailModal();
        closeHeaderOrderTrackingModal();
        headerNotificationState = {
            items: [],
            unreadCount: 0,
            lastSyncedAt: '',
            lastOpenedId: '',
            detailAction: null
        };
        headerNotificationOrderCache = Object.create(null);
        updateHeaderNotificationBadge(0, 0);
        renderHeaderNotificationDropdown();
        return;
    }

    headerNotificationRefreshInFlight = true;
    if (showLoading && loadingEl) {
        loadingEl.classList.remove('hidden');
        if (emptyEl) emptyEl.classList.add('hidden');
        if (listEl) {
            listEl.classList.add('hidden');
            listEl.innerHTML = '';
        }
    }
    try {
        const payload = parseHeaderNotificationSuccess(
            await ApiService.get(`?action=public_user_notifications${sessionQuery}&limit=20&_t=${Date.now()}`, {
                cache: false,
                maxRetries: 1
            }),
            'Gagal memuat notifikasi.'
        );
        const notifications = Array.isArray(payload && payload.notifications)
            ? sortHeaderNotificationsByNewest(payload.notifications.map((item) => normalizeHeaderNotificationRecord(item)))
            : [];
        const unreadCount = Number(payload && payload.unread_count);
        const computedUnread = Number.isFinite(unreadCount)
            ? unreadCount
            : notifications.filter((item) => {
                return !item.isRead;
            }).length;
        headerNotificationState = {
            items: notifications,
            unreadCount: computedUnread,
            lastSyncedAt: new Date().toISOString(),
            lastOpenedId: headerNotificationState.lastOpenedId,
            detailAction: headerNotificationState.detailAction
        };
        updateHeaderNotificationBadge(computedUnread, notifications.length);
        renderHeaderNotificationDropdown();
    } catch (error) {
        console.warn('Failed syncing header notification badge:', error);
        renderHeaderNotificationDropdown();
    } finally {
        if (loadingEl) loadingEl.classList.add('hidden');
        headerNotificationRefreshInFlight = false;
    }
}

function stopHeaderNotificationAutoRefresh() {
    if (headerNotificationRefreshTimer) {
        window.clearInterval(headerNotificationRefreshTimer);
        headerNotificationRefreshTimer = null;
    }
}

function startHeaderNotificationAutoRefresh() {
    stopHeaderNotificationAutoRefresh();
    if (!hasCheckoutLoginSession()) return;
    headerNotificationRefreshTimer = window.setInterval(() => {
        if (!document.hidden) {
            syncHeaderNotificationState();
        }
    }, HEADER_NOTIFICATION_REFRESH_INTERVAL_MS);
}

function openHeaderNotifications(notificationId) {
    const targetUrl = new URL('akun.html', window.location.href);
    if (hasCheckoutLoginSession()) {
        targetUrl.searchParams.set('section', 'notifications');
        const targetId = String(notificationId || '').trim();
        if (targetId) {
            targetUrl.searchParams.set('notification_id', targetId);
        }
    }
    window.location.href = targetUrl.toString();
}

function renderHeaderCategoryMenu() {
    const list = document.getElementById('header-category-list');
    if (!list) return;
    const items = [{ value: 'Semua', label: 'Semua Produk' }]
        .concat(getDisplayCategories().map((name) => ({ value: name, label: name })));

    list.innerHTML = items.map((item) => {
        const safeValue = escapeHtml(item.value);
        const safeLabel = escapeHtml(item.label);
        const isActive = item.value === currentCategory ? ' is-active' : '';
        return `
            <button type="button" data-action="set-header-category" data-category="${safeValue}" class="header-category-item${isActive} flex w-full items-center border-l-4 border-transparent px-4 py-3 text-left text-sm font-semibold text-gray-700 transition hover:bg-green-50">
                <span>${safeLabel}</span>
            </button>
        `;
    }).join('');

    updateHeaderCategoryLabel(currentCategory);
}

function closeHeaderCategoryMenu() {
    const menu = document.getElementById('header-category-menu');
    const trigger = document.getElementById('header-category-trigger');
    const chevron = document.getElementById('header-category-chevron');

    if (menu) {
        menu.classList.remove('is-open');
        menu.setAttribute('aria-hidden', 'true');
    }
    if (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
    }
    if (chevron) {
        chevron.classList.remove('rotate-180');
    }
}

function openHeaderCategoryMenu() {
    const menu = document.getElementById('header-category-menu');
    const trigger = document.getElementById('header-category-trigger');
    const chevron = document.getElementById('header-category-chevron');

    if (!menu) return;

    closeSearchSuggestions();
    closeHeaderAccountMenu();
    menu.classList.add('is-open');
    menu.setAttribute('aria-hidden', 'false');
    if (trigger) {
        trigger.setAttribute('aria-expanded', 'true');
    }
    if (chevron) {
        chevron.classList.add('rotate-180');
    }
}

function toggleHeaderCategoryMenu(forceOpen) {
    const menu = document.getElementById('header-category-menu');
    if (!menu) return;

    const shouldOpen = typeof forceOpen === 'boolean'
        ? forceOpen
        : !menu.classList.contains('is-open');

    if (shouldOpen) {
        openHeaderCategoryMenu();
    } else {
        closeHeaderCategoryMenu();
    }
}

function syncHeaderCategoryMenuState() {
    document.querySelectorAll('.header-category-item').forEach((item) => {
        const category = item.getAttribute('data-category');
        item.classList.toggle('is-active', category === currentCategory);
    });

    updateHeaderCategoryLabel(currentCategory);
}

/**
 * Initialize carousel scroll functionality for desktop
 * Adds mouse wheel horizontal scroll and drag-to-scroll
 */
function initCategoryCarouselScroll() {
    const container = document.getElementById('category-filters');
    if (!container) return;
    
    if (container.dataset.carouselInitialized === 'true') {
        updateCategoryArrowsVisibility();
        return;
    }
    container.dataset.carouselInitialized = 'true';

    // Mouse wheel horizontal scroll
    container.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
            e.preventDefault();
            container.scrollLeft += e.deltaY;
        }
    }, { passive: false });
    
    // Drag to scroll
    let isDown = false;
    let startX;
    let scrollLeft;
    
    container.addEventListener('mousedown', (e) => {
        // Only enable drag on container, not on buttons
        if (e.target.classList.contains('filter-btn')) return;
        
        isDown = true;
        container.style.cursor = 'grabbing';
        startX = e.pageX - container.offsetLeft;
        scrollLeft = container.scrollLeft;
    });
    
    container.addEventListener('mouseleave', () => {
        isDown = false;
        container.style.cursor = 'grab';
    });
    
    container.addEventListener('mouseup', () => {
        isDown = false;
        container.style.cursor = 'grab';
    });
    
    container.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - container.offsetLeft;
        const walk = (x - startX) * 2; // Scroll speed multiplier
        container.scrollLeft = scrollLeft - walk;
    });
    
    // Set initial cursor
    container.style.cursor = 'grab';
    
    // Update arrow visibility on scroll
    updateCategoryArrowsVisibility();
    container.addEventListener('scroll', updateCategoryArrowsVisibility);
}

/**
 * Scroll category carousel left or right
 * @param {string} direction - 'left' or 'right'
 */
function scrollCategoryCarousel(direction) {
    const container = document.getElementById('category-filters');
    if (!container) return;
    
    const scrollAmount = 300; // Pixels to scroll
    
    if (direction === 'left') {
        container.scrollLeft -= scrollAmount;
    } else if (direction === 'right') {
        container.scrollLeft += scrollAmount;
    }
}

/**
 * Update arrow button visibility based on scroll position
 * Hide left arrow at start, hide right arrow at end
 */
function updateCategoryArrowsVisibility() {
    const container = document.getElementById('category-filters');
    const leftArrow = document.getElementById('category-scroll-left');
    const rightArrow = document.getElementById('category-scroll-right');
    const railWrap = document.getElementById('category-filter-rail-wrap');
    
    if (!container) return;
    
    const isAtStart = container.scrollLeft <= 10;
    const isAtEnd = container.scrollLeft + container.clientWidth >= container.scrollWidth - 10;
    const hasOverflow = container.scrollWidth > container.clientWidth + 10;

    railWrap?.classList.toggle('has-overflow', hasOverflow);
    railWrap?.classList.toggle('at-end', isAtEnd);

    if (!leftArrow || !rightArrow) return;
    
    // Show/hide arrow buttons on desktop.
    if (isAtStart || !hasOverflow) {
        leftArrow.classList.add('opacity-0', 'pointer-events-none');
    } else {
        leftArrow.classList.remove('opacity-0', 'pointer-events-none');
    }
    
    if (isAtEnd || !hasOverflow) {
        rightArrow.classList.add('opacity-0', 'pointer-events-none');
    } else {
        rightArrow.classList.remove('opacity-0', 'pointer-events-none');
    }
}

/**
 * Finds a product in the allProducts array by its slug.
 * @param {string} slug - The URL-friendly slug of the product
 * @returns {Object|null} The product object if found, null otherwise
 */
function findProductBySlug(slug) {
    if (!slug || !allProducts || allProducts.length === 0) {
        return null;
    }
    const normalizedSlug = String(slug).trim().toLowerCase();
    return allProducts.find((product) => {
        const storedSlug = String(product.slug || '').trim().toLowerCase();
        return storedSlug === normalizedSlug || createSlug(product.nama) === normalizedSlug;
    }) || null;
}

function getP2VisibleProducts() {
    return allProducts.filter((product) => product && product.isHidden !== true && hasProductAvailableStock(product));
}

function getP2MiniCard(product) {
    const id = String(product.productId || product.id || product.sku || product.slug || '');
    const image = optimizeImageUrl(sanitizeUrl((product.gambar || '').split(',')[0], 'assets/img/product-placeholder.svg'), 320, 240);
    const discount = getProductDiscountPercent(product);
    return `<article class="p2-mini-card">
        <button type="button" data-action="quick-view" data-product-id="${escapeHtml(id)}" class="p2-mini-card__image" aria-label="Lihat cepat ${escapeHtml(product.nama)}">
            <img src="${image}" alt="Foto produk ${escapeHtml(product.nama)}" loading="lazy" decoding="async" width="320" height="240" data-fallback-src="assets/img/product-placeholder.svg">
            ${discount > 0 ? `<span class="p2-mini-card__discount">-${discount}%</span>` : ''}
        </button>
        <div class="p2-mini-card__body">
            <h3>${escapeHtml(product.nama)}</h3>
            <strong>Rp${getProductPrice(product).toLocaleString('id-ID')}</strong>
        </div>
    </article>`;
}

function renderP2PersonalizedSections() {
    const recommendation = document.getElementById('recommendation-section');
    const recently = document.getElementById('recently-viewed-section');
    if (!recommendation || !recently) return;
    const visible = getP2VisibleProducts();
    const viewedIds = getRecentlyViewedProductIds();
    const viewed = viewedIds.map((id) => findProductById(id)).filter(Boolean);
    const viewedCategories = new Set(viewed.map((p) => normalizeCategoryLabel(p.category || p.kategori)));
    let recommendations = visible
        .filter((p) => !viewedIds.includes(String(p.productId || p.id || p.sku || p.slug || '')))
        .sort((a, b) => {
            const aMatch = viewedCategories.has(normalizeCategoryLabel(a.category || a.kategori));
            const bMatch = viewedCategories.has(normalizeCategoryLabel(b.category || b.kategori));
            return Number(bMatch) - Number(aMatch) || getProductDiscountPercent(b) - getProductDiscountPercent(a);
        }).slice(0, 6);
    if (!viewed.length || !recommendations.length) {
        recommendation.classList.add('hidden');
        recommendation.innerHTML = '';
    } else {
    recommendation.classList.remove('hidden');
    const recommendationCopy = viewed.length ? 'Berdasarkan produk yang Anda lihat.' : 'Pilihan populer untuk mulai belanja.';
    const recommendationCards = recommendations.map(getP2MiniCard).join('');
    recommendation.innerHTML = '<div class="p2-product-rail__head"><div><p class="p2-product-rail__eyebrow">PILIHAN UNTUK ANDA</p><h2>Rekomendasi untuk Anda</h2><p>' + recommendationCopy + '</p></div></div><div class="p2-product-rail__grid">' + recommendationCards + '</div>';
    }
    if (viewed.length) {
        recently.classList.remove('hidden');
        const recentlyCards = viewed.map(getP2MiniCard).join('');
        recently.innerHTML = '<div class="p2-product-rail__head"><div><p class="p2-product-rail__eyebrow">AKTIVITAS ANDA</p><h2>Terakhir Dilihat</h2><p>Lanjutkan melihat produk yang sempat Anda buka.</p></div></div><div class="p2-product-rail__grid">' + recentlyCards + '</div>';
    } else {
        recently.classList.add('hidden');
        recently.innerHTML = '';
    }
}

function scheduleP2PersonalizedSections() {
    const render = () => renderP2PersonalizedSections();
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(render, { timeout: 900 });
    } else {
        window.setTimeout(render, 120);
    }
}

function openQuickView(product) {
    if (!product) return;
    rememberRecentlyViewed(product);
    const modal = document.getElementById('quick-view-modal');
    const content = document.getElementById('quick-view-content');
    if (!modal || !content) return;
    const id = String(product.productId || product.id || product.sku || product.slug || '');
    const safeImage = optimizeImageUrl(sanitizeUrl((product.gambar || '').split(',')[0], 'assets/img/product-placeholder.svg'), 640, 480);
    const discount = getProductDiscountPercent(product);
    content.innerHTML = `<div class="p2-quick-view__media"><img src="${safeImage}" alt="Foto produk ${escapeHtml(product.nama)}" width="640" height="480" decoding="async" data-fallback-src="assets/img/product-placeholder.svg"></div><div class="p2-quick-view__body"><p class="p2-product-rail__eyebrow">QUICK VIEW</p><h2 id="quick-view-title">${escapeHtml(product.nama)}</h2><div class="p2-quick-view__price"><strong>Rp${getProductPrice(product).toLocaleString('id-ID')}</strong>${discount ? `<span>-${discount}%</span>` : ''}</div><p class="p2-quick-view__description">${escapeHtml(product.deskripsi || 'Produk pilihan Paket Sembako untuk kebutuhan harian Anda.')}</p><div class="p3-share-actions"><button type="button" data-action="share-product" data-product-id="${escapeHtml(id)}" class="p3-share-action">Bagikan produk</button></div><div class="p2-quick-view__actions"><button type="button" data-action="show-detail" data-product-id="${escapeHtml(id)}" class="p2-quick-view__secondary">Detail lengkap</button><button type="button" data-action="add-to-cart" data-product-id="${escapeHtml(id)}" class="p2-quick-view__primary">Tambah ke keranjang</button></div></div>`;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('p2-quick-view-open');
    modal.querySelector('.p2-quick-view__close')?.focus();
}

function closeQuickView() {
    const modal = document.getElementById('quick-view-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('p2-quick-view-open');
}

function renderProducts(products) {
    const grid = document.getElementById('product-grid');
    if (!grid) return;
    
    if (products.length === 0) {
        if (categoryPageMode) {
            grid.innerHTML = '';
            const pagination = document.getElementById('pagination-container');
            if (pagination) pagination.innerHTML = '';
            return;
        }
        const searchEl = document.getElementById('search-input');
        const activeQuery = searchEl ? searchEl.value.trim() : '';
        const emptyTitle = activeQuery
            ? `Tidak ada hasil untuk "${activeQuery}"`
            : (currentCategory !== 'Semua'
                ? `Belum ada produk tersedia di kategori ${currentCategory}`
                : 'Belum ada produk tersedia');
        grid.innerHTML = `<div class="col-span-full text-center py-10 px-4" role="status">
            <p class="font-bold text-gray-700 mb-2">${escapeHtml(emptyTitle)}</p>
            <p class="text-sm text-gray-500 mb-5">Coba kata kunci yang lebih umum (mis. beras, minyak, gula), pilih kategori lain, atau tanya ketersediaan via WhatsApp.</p>
            <div class="flex flex-wrap justify-center gap-3">
                <button type="button" data-action="reset-catalog" class="px-5 py-2.5 rounded-xl bg-green-600 text-white text-sm font-bold hover:bg-green-700 transition">Lihat Semua Produk</button>
                <a href="https://wa.me/628993370200" target="_blank" rel="noopener noreferrer" class="px-5 py-2.5 rounded-xl border border-green-600 text-green-700 text-sm font-bold hover:bg-green-50 transition">Tanya via WhatsApp</a>
            </div>
        </div>`;
        document.getElementById('pagination-container').innerHTML = '';
        return;
    }

    // Pagination Logic
    const totalPages = Math.ceil(products.length / itemsPerPage);
    if (currentPage > totalPages) currentPage = totalPages || 1;
    
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const paginatedProducts = products.slice(start, end);
    
    let cardsHtml = '';
    paginatedProducts.forEach(p => {
        // Produk yang disembunyikan admin
        const isHiddenProd = p.isHidden === true;


        const images = p.gambar ? p.gambar.split(',') : [];
        const mainImage = images[0] || 'assets/img/product-placeholder.svg';
        const safeImage = sanitizeUrl(mainImage, 'assets/img/product-placeholder.svg');
        const optimizedImage = optimizeImageUrl(safeImage, 720, 405);

        const rewardPoints = calculateRewardPoints(p.harga, p.nama);
        const rewardPointsBadge = rewardPoints >= 1 ? `<div class="bg-amber-300 text-amber-900 text-[8px] md:text-[10px] font-bold px-1 py-1 md:px-2 md:py-1 rounded-br-lg rounded-tl-lg md:rounded-tl-xl shadow-sm flex items-center gap-1 md:gap-1"><svg class="w-3 h-3 md:w-3 md:h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"></path></svg>+${rewardPoints} poin</div>` : '';
        
        // Parse wholesale pricing
        let grosirGridHtml = '';
        let hasGrosir = false;
        if (p.grosir) {
            try {
                const tiers = JSON.parse(p.grosir);
                if (Array.isArray(tiers) && tiers.length > 0) {
                    hasGrosir = true;
                    const sortedTiers = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
                    const gridItems = sortedTiers.map(t => `
                        <div class="bg-green-50 border border-green-100 rounded-lg p-2 text-center">
                            <p class="text-[8px] text-green-600 font-bold uppercase leading-tight">Min. ${t.min_qty}</p>
                            <p class="text-[10px] text-green-700 font-black">Rp${t.price.toLocaleString('id-ID')}</p>
                        </div>
                    `).join('');
                    grosirGridHtml = `
                        <div class="grid grid-cols-3 gap-2 mb-3">
                            ${gridItems}
                        </div>
                    `;
                }
            } catch (e) {
                console.error('Error parsing grosir data for product:', p.id, e);
            }
        }

        let hargaCoretHtml = '';
        if (p.hargaCoret > p.harga) {
            const diskon = Math.round(((p.hargaCoret - p.harga) / p.hargaCoret) * 100);
            hargaCoretHtml = `
                <span class="product-card-sale-meta inline-flex items-center gap-1.5">
                            <span class="product-card-old-price text-[9px] leading-tight text-gray-400 line-through md:text-xs">Rp${p.hargaCoret.toLocaleString('id-ID')}</span>
                    <span class="product-card-discount-badge inline-flex items-center rounded bg-red-500 px-1.5 py-0.5 text-[6px] font-bold leading-none text-white md:px-2 md:py-1 md:text-[8px]" style="line-height:1;">-${diskon}%</span>
                </span>
            `;
        }

        const hasVariations = p.variations && p.variations.length > 0;

        const productId = p.productId;
        const hiddenCardClass = isHiddenProd ? ' opacity-70 pointer-events-none select-none' : '';
        const imageActionAttrs = isHiddenProd ? '' : `data-action="show-detail" data-product-id="${productId}"`;
        const imageInteractiveClass = isHiddenProd ? 'cursor-default' : 'cursor-pointer hover:opacity-90';
        const inlineCartState = !isHiddenProd && !hasVariations
            ? getProductCardCartControlState(p)
            : null;
        cardsHtml += `
	            <div class="product-card-shell bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg hover:shadow-xl transition duration-300 relative${hiddenCardClass}" data-product-id="${productId}" aria-disabled="${isHiddenProd ? 'true' : 'false'}">
	                    <div class="absolute top-0 left-0 z-10 flex flex-col gap-1">
                        ${rewardPointsBadge}
                        ${hasGrosir ? `
                        <div class="bg-green-600 text-white text-[8px] md:text-[10px] font-bold px-1 py-1 md:px-2 md:py-1 rounded md:rounded-lg shadow-sm flex items-center gap-1 md:gap-1">
                        <svg class="w-3 h-3 md:w-3 md:h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7c.78.78.78 2.047 0 2.828l-7 7c-.78.78-2.047.78-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"></path></svg>
                        Grosir
                        </div>
                        ` : ''}
                    </div>
	                    <div class="lazy-image-wrapper bg-white relative" style="aspect-ratio: 4 / 3;">
                            <div class="skeleton skeleton-product-image"></div>
                            ${!isHiddenProd ? `<button type="button" data-action="quick-view" data-product-id="${productId}" class="p2-quick-view-trigger" aria-label="Lihat cepat ${escapeHtml(p.nama)}" title="Lihat cepat"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M2.5 12s3.4-5 9.5-5 9.5 5 9.5 5-3.4 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg></button>` : ''}
                            <img src="${optimizedImage}" alt="Foto produk ${escapeHtml(p.nama)}" ${imageActionAttrs} class="product-card-image w-full h-full object-contain object-center bg-white transition-opacity ${imageInteractiveClass}" loading="lazy" decoding="async" width="720" height="540" data-fallback-src="assets/img/product-placeholder.svg" onload="this.classList.add('loaded'); this.closest('.lazy-image-wrapper')?.querySelector('.skeleton-product-image')?.style.setProperty('display','none');" onerror="if(!this.dataset.fallbackApplied){this.dataset.fallbackApplied='1';this.src='assets/img/product-placeholder.svg';} this.classList.add('loaded'); this.closest('.lazy-image-wrapper')?.querySelector('.skeleton-product-image')?.style.setProperty('display','none');">
	                    ${!isHiddenProd && !hasVariations ? `
	                    <div class="product-card-cart-slot product-card-cart-slot--overlay" data-product-cart-slot data-product-id="${productId}" data-cart-mode="${inlineCartState.mode}" data-cart-qty="${inlineCartState.quantity}">
	                        ${renderProductCardCartControl(p)}
	                    </div>
	                    ` : ''}
	                </div>
                    <div class="p-2 md:p-3">
                            <div class="mb-1 md:mb-2">
                                <h4 class="text-[11px] md:text-[14px] font-medium text-gray-800 line-clamp-2 mb-1 md:mb-1 min-h-[28px] md:min-h-[40px] leading-tight">${escapeHtml(p.nama)}</h4>
                            </div>
                    <div class="product-card-price-block flex flex-col mb-2 md:mb-3">
                        <div class="product-card-price-row flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 md:gap-x-2">
                            <p class="product-card-sale-price text-[14px] font-bold leading-tight text-green-700 md:text-lg"><span class="price-currency">Rp</span><span class="price-amount">${p.harga.toLocaleString('id-ID')}</span></p>
                            ${hargaCoretHtml}
                        </div>
                        <p class="product-card-stock">${Number(p.stok) > 0 ? 'Stok ' + Number(p.stok) : 'Stok habis'}${unitPriceText(p) ? ' &middot; <span class="product-card-unit">' + unitPriceText(p) + '</span>' : ''}</p>
                        <!-- Bayar Gajian Section Hidden as requested -->
                        <div class="hidden bg-blue-50 p-2 md:p-3 rounded-lg mt-2">
                            <p class="text-[10px] text-blue-600 font-bold uppercase">Bayar Gajian</p>
                            <div class="flex flex-col">
                                <p class="text-[8px] text-blue-700 mb-1">Harga Per Tgl ${new Date().toLocaleDateString('id-ID', {day: '2-digit', month: '2-digit', year: 'numeric'}).replace(/\//g, '-')}</p>
                                <p class="text-lg font-bold text-blue-700">Rp${p.hargaGajian.toLocaleString('id-ID')}</p>
                            </div>
                        </div>
                    </div>
                    ${grosirGridHtml}
	                    ${!isHiddenProd && hasVariations ? `
	                    <div class="flex items-center justify-end px-2 pt-1 pb-2 md:px-3 md:pb-3">
	                        <button data-action="show-detail" data-product-id="${productId}" class="flex h-7 w-7 md:h-8 md:w-8 items-center justify-center rounded-full bg-green-600 text-white shadow-md hover:bg-green-700 transition active:scale-95" aria-label="Lihat Pilihan">
	                            <svg class="w-4 h-4 md:w-5 md:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M12 4v16m8-8H4"></path></svg>
	                        </button>
	                    </div>
	                    ` : ''}

                </div>
            </div>
        `;
    });
    grid.innerHTML = cardsHtml;
}

function sortProductsByAvailability(products) {
    return products
        .map((product, index) => ({ product, index }))
        .sort((a, b) => {
            const aAvailable = !a.product.isHidden && hasProductAvailableStock(a.product);
            const bAvailable = !b.product.isHidden && hasProductAvailableStock(b.product);

            if (aAvailable !== bAvailable) {
                return aAvailable ? -1 : 1;
            }

            // Keep the API order for products with the same availability.
            return a.index - b.index;
        })
        .map(({ product }) => product);
}

function sortCatalogProducts(products, sortValue) {
    const list = Array.isArray(products) ? [...products] : [];
    const priceOf = (product) => {
        const price = Number(product && product.harga);
        return Number.isFinite(price) && price > 0 ? price : null;
    };
    if (sortValue === 'harga-asc' || sortValue === 'harga-desc') {
        const direction = sortValue === 'harga-asc' ? 1 : -1;
        return list
            .map((product, index) => ({ product, index }))
            .sort((a, b) => {
                const priceA = priceOf(a.product);
                const priceB = priceOf(b.product);
                if (priceA === null && priceB === null) return a.index - b.index;
                if (priceA === null) return 1; // harga tak valid selalu terakhir
                if (priceB === null) return -1;
                return (priceA - priceB) * direction || a.index - b.index;
            })
            .map(({ product }) => product);
    }
    if (sortValue === 'nama-az') {
        return list.sort((a, b) => String(a && a.nama || '').localeCompare(String(b && b.nama || ''), 'id'));
    }
    return list; // 'relevan': urutan ketersediaan + urutan katalog
}

function updateCatalogResultsCount(count) {
    const countElement = document.getElementById('catalog-results-count');
    if (!countElement) return;
    const safeCount = Math.max(0, Number(count) || 0);
    const scope = currentCategory !== 'Semua' ? ` di kategori ${currentCategory}` : '';
    countElement.textContent = `Menampilkan ${safeCount.toLocaleString('id-ID')} produk${scope}`;
}

function filterProducts() {
    if (categoryPageMode) {
        if (!categoryPageReady) return;
        const categorySearchInput = document.getElementById('category-product-search');
        const categoryQuery = categorySearchInput ? normalizeSearch(categorySearchInput.value) : '';
        filteredProducts = sortCatalogProducts(sortProductsByAvailability(
            getCategoryPageProducts(allProducts, categoryPageCategory, categoryQuery)
        ), currentSort);
        currentPage = 1;
        renderProducts(filteredProducts);
        renderPagination(filteredProducts.length);
        updateCategoryPageResults(categoryQuery, filteredProducts.length);
        return;
    }
    const searchInput = document.getElementById('search-input');
    const query = searchInput ? normalizeSearch(searchInput.value) : '';
    const availableProducts = window.CategoryShowcase && typeof window.CategoryShowcase.filterAvailableProducts === 'function'
        ? window.CategoryShowcase.filterAvailableProducts(allProducts)
        : allProducts.filter((product) => product && product.isHidden !== true && hasProductAvailableStock(product));
    filteredProducts = availableProducts.filter(p => {
        const matchesSearch = matchesQuery(p, query);
        const selectedCategory = normalizeCategoryLabel(currentCategory);
        const productCategory = normalizeCategoryLabel(p.category || p.kategori);
        const matchesCategory = selectedCategory === 'Semua' ||
            productCategory.toLowerCase() === selectedCategory.toLowerCase();
        return matchesSearch && matchesCategory;
    });

    document.body.classList.toggle('is-searching', Boolean(query));
    filteredProducts = sortCatalogProducts(sortProductsByAvailability(filteredProducts), currentSort);
    currentPage = 1; // Reset to first page on filter
    renderProducts(filteredProducts);
    renderPagination(filteredProducts.length);
    updateCatalogResultsCount(filteredProducts.length);
    renderSearchSuggestions(query);
}

function normalizeSearch(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9\\s]/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim();
}

function tokenize(value) {
    return normalizeSearch(value).split(' ').filter(Boolean);
}

function matchesQuery(product, query, includeVariations = false) {
    if (!query) return true;
    const variationNames = includeVariations && Array.isArray(product.variations)
        ? product.variations.map((variation) => variation && variation.nama).filter(Boolean).join(' ')
        : '';
    const name = normalizeSearch(`${product.nama || ''} ${product.category || product.kategori || ''} ${variationNames}`);
    const desc = normalizeSearch(product.deskripsi || '');
    const haystack = `${name} ${desc}`.trim();
    const compactQuery = query.replace(/\s+/g, '');
    const compactHaystack = haystack.replace(/\s+/g, '');
    if (haystack.includes(query)) return true;
    if (compactQuery && compactHaystack.includes(compactQuery)) return true;
    const tokens = tokenize(query);
    return tokens.every((token) => haystack.includes(token));
}

function getCategoryPageProducts(products, category, query) {
    const categoryKey = normalizeCategoryLabel(category && category.name ? category.name : category).replace(/\s+/g, ' ').toLocaleLowerCase('id');
    if (!categoryKey) return [];
    const source = window.CategoryShowcase && typeof window.CategoryShowcase.filterAvailableProducts === 'function'
        ? window.CategoryShowcase.filterAvailableProducts(products)
        : (Array.isArray(products) ? products.filter((product) => product && product.isHidden !== true && hasProductAvailableStock(product)) : []);
    const normalizedQuery = normalizeSearch(query);
    const categoryId = categoryPageCategoryRecord && categoryPageCategoryRecord.id;
    const scoped = source.filter((product) => {
        const productCategoryId = String(product && (product.kategori_id || product.category_id || product.categoryId) || '').trim();
        if (categoryId && productCategoryId) return productCategoryId === categoryId;
        return normalizeCategoryLabel(product && (product.category || product.kategori)).replace(/\s+/g, ' ').toLocaleLowerCase('id') === categoryKey;
    });
    const unique = new Set();
    return scoped.filter((product, index) => {
        const id = String(product.productId || product.id || product.sku || product.slug || `row:${index}`);
        if (unique.has(id) || !matchesQuery(product, normalizedQuery, true)) return false;
        unique.add(id);
        return true;
    });
}
function renderSearchSuggestions(query) {
    const mainContainer = document.getElementById('search-suggestions');
    const headerContainer = document.getElementById('search-suggestions-header');
    const container = headerContainer && window.innerWidth < 768 ? headerContainer : mainContainer;
    if (!container) return;
    if (!query) {
        container.classList.add('hidden');
        container.innerHTML = '';
        return;
    }
    const suggestions = getSearchSuggestions(query, 6);
    if (suggestions.length === 0) {
        container.classList.add('hidden');
        container.innerHTML = '';
        return;
    }
    container.innerHTML = suggestions.map((item) => `
        <button type=\"button\" class=\"w-full text-left px-4 py-3 text-sm text-gray-700 hover:bg-green-50 transition\" data-action=\"search-suggestion\" data-value=\"${escapeHtml(item)}\">${escapeHtml(item)}</button>
    `).join('');
    container.classList.remove('hidden');
}

function closeSearchSuggestions() {
    const containers = [
        document.getElementById('search-suggestions'),
        document.getElementById('search-suggestions-header')
    ];
    containers.forEach((container) => {
        if (!container) return;
        container.classList.add('hidden');
        container.innerHTML = '';
    });
}

function getSearchSuggestions(query, limit = 6) {
    const tokens = tokenize(query);
    if (tokens.length === 0) return [];
    const scored = allProducts.filter((product) => product && product.isHidden !== true && hasProductAvailableStock(product)).map((product) => {
        const nameTokens = tokenize(product.nama);
        const descTokens = tokenize(product.deskripsi || '');
        const pool = [...nameTokens, ...descTokens];
        let score = 0;
        tokens.forEach((token) => {
            pool.forEach((term) => {
                if (term === token) score = Math.max(score, 3);
                else if (term.includes(token)) score = Math.max(score, 2);
                else if (token.length > 2 && term.length > 2 && levenshtein(term, token) <= 1) score = Math.max(score, 1);
            });
        });
        return { name: product.nama, score };
    }).filter(item => item.score > 0);

    const unique = new Map();
    scored.sort((a, b) => b.score - a.score).forEach((item) => {
        if (!unique.has(item.name)) unique.set(item.name, item);
    });
    return Array.from(unique.values()).slice(0, limit).map(item => item.name);
}

function levenshtein(a, b) {
    const aLen = a.length;
    const bLen = b.length;
    if (aLen === 0) return bLen;
    if (bLen === 0) return aLen;
    const matrix = Array.from({ length: aLen + 1 }, () => new Array(bLen + 1).fill(0));
    for (let i = 0; i <= aLen; i += 1) matrix[i][0] = i;
    for (let j = 0; j <= bLen; j += 1) matrix[0][j] = j;
    for (let i = 1; i <= aLen; i += 1) {
        for (let j = 1; j <= bLen; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }
    return matrix[aLen][bLen];
}

let activePaginationScrollFrame = null;

function easeInOutCubic(progress) {
    if (progress < 0.5) {
        return 4 * progress * progress * progress;
    }
    return 1 - Math.pow(-2 * progress + 2, 3) / 2;
}

function getPaginationScrollAnchor() {
    if (categoryPageMode) {
        return document.getElementById('category-page-view') ||
            document.getElementById('product-grid') ||
            document.getElementById('katalog');
    }
    return document.getElementById('product-grid') ||
        document.getElementById('search-input') ||
        document.getElementById('katalog');
}

function getPaginationScrollGap(anchor) {
    if (!anchor) return 0;
    if (anchor.id === 'product-grid') return 14;
    if (anchor.id === 'search-input') return 18;
    return 28;
}

function getPaginationScrollTop(anchor) {
    if (!anchor) return 0;

    const header = document.getElementById('main-header') || document.querySelector('header');
    const headerHeight = header ? header.offsetHeight : 0;
    const visualGap = getPaginationScrollGap(anchor);
    const anchorTop = anchor.getBoundingClientRect().top + window.scrollY;

    return Math.max(0, Math.round(anchorTop - headerHeight - visualGap));
}

function smoothScrollToPaginationAnchor() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const reducedMotionAnchor = getPaginationScrollAnchor();
        if (reducedMotionAnchor) {
            window.scrollTo(0, getPaginationScrollTop(reducedMotionAnchor));
        }
        return;
    }

    const anchor = getPaginationScrollAnchor();
    if (!anchor) return;

    const startY = window.scrollY || window.pageYOffset || 0;
    const targetY = getPaginationScrollTop(anchor);

    // Avoid nudging the page down if the user is already near the catalog top area.
    if (startY <= targetY + 24) return;

    const distance = targetY - startY;
    if (Math.abs(distance) < 24) return;

    if (activePaginationScrollFrame) {
        cancelAnimationFrame(activePaginationScrollFrame);
        activePaginationScrollFrame = null;
    }

    const duration = Math.min(950, Math.max(650, Math.abs(distance) * 0.45));
    const startTime = performance.now();

    const animateScroll = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeInOutCubic(progress);

        window.scrollTo(0, Math.round(startY + (distance * easedProgress)));

        if (progress < 1) {
            activePaginationScrollFrame = requestAnimationFrame(animateScroll);
            return;
        }

        activePaginationScrollFrame = null;
    };

    activePaginationScrollFrame = requestAnimationFrame(animateScroll);
}

function scrollToCatalogResults() {
    const catalogHeading = document.querySelector('.catalog-results-heading');
    const target = catalogHeading || document.getElementById('product-grid') || document.getElementById('katalog');
    if (!target) return;

    const targetTop = getPaginationScrollTop(target);
    const currentTop = window.scrollY || window.pageYOffset || 0;
    if (Math.abs(currentTop - targetTop) < 24) return;

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: targetTop, behavior: reduceMotion ? 'auto' : 'smooth' });
}

function renderPagination(totalItems) {
    const container = document.getElementById('pagination-container');
    if (!container) return;

    const totalPages = Math.ceil(totalItems / itemsPerPage);
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }

    let html = '';
    
    // Previous Arrow
    html += `
        <button type="button" data-action="change-page" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''} 
            class="w-10 h-10 flex items-center justify-center rounded-lg border-2 border-gray-200 text-gray-600 hover:border-green-500 hover:text-green-600 disabled:opacity-30 disabled:cursor-not-allowed transition"
            aria-label="Halaman sebelumnya"
            title="Halaman sebelumnya">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
        </button>
    `;

    // Page Numbers
    for (let i = 1; i <= totalPages; i++) {
        if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
            html += `
                <button type="button" data-action="change-page" data-page="${i}" 
                    class="w-10 h-10 flex items-center justify-center rounded-lg border-2 font-bold transition ${i === currentPage ? 'bg-green-600 border-green-600 text-white' : 'border-gray-200 text-gray-600 hover:border-green-500 hover:text-green-600'}">
                    ${i}
                </button>
            `;
        } else if (i === currentPage - 2 || i === currentPage + 2) {
            html += `<span class="text-gray-400">...</span>`;
        }
    }

    // Next Arrow
    html += `
        <button type="button" data-action="change-page" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''} 
            class="w-10 h-10 flex items-center justify-center rounded-lg border-2 border-gray-200 text-gray-600 hover:border-green-500 hover:text-green-600 disabled:opacity-30 disabled:cursor-not-allowed transition"
            aria-label="Halaman berikutnya"
            title="Halaman berikutnya">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
        </button>
    `;

    container.innerHTML = html;
}

function changePage(page) {
    const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);
    if (page < 1 || page > totalPages) return;
    
    currentPage = page;
    renderProducts(filteredProducts);
    renderPagination(filteredProducts.length);

    smoothScrollToPaginationAnchor();
}

function setCategory(cat) {
    if (!cat) return;
    currentCategory = cat;

    const rail = document.getElementById('category-filters');
    const activeRailButton = rail
        ? Array.from(rail.querySelectorAll('[data-action="set-category"]')).find(btn => btn.getAttribute('data-category') === cat)
        : null;
    const isMobile = window.matchMedia ? window.matchMedia('(max-width: 767px)').matches : window.innerWidth < 768;

    // Re-render only when a sheet-only category needs to be promoted into the mobile rail.
    if (isMobile && cat !== 'Semua' && !activeRailButton) {
        renderCategoryFilters();
    }

    document.querySelectorAll('[data-action="set-category"]').forEach(btn => {
        const isActive = btn.getAttribute('data-category') === cat;
        btn.classList.toggle('active', isActive);
        btn.classList.toggle('category-sheet__button', btn.closest('#category-sheet') !== null);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        if (isActive && btn.closest('#category-filters')) {
            btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    });

    syncHeaderCategoryMenuState();
    closeHeaderCategoryMenu();
    closeCategoryFilterSheet();
    filterProducts();
    scrollToCatalogResults();
}

function addToCart(p, event, qty = 1) {
    if (isProductInteractionLocked(p)) {
        showToast('Produk sedang tidak tersedia saat ini.');
        return;
    }
    if (isStoreClosedNow()) {
        showStoreClosedNotice();
        return;
    }
    proceedAddToCart(p, event, qty);
}

function getPrimaryCartButton() {
    const cartButtons = Array.from(document.querySelectorAll('[data-action="open-cart"]'));
    return cartButtons.find((button) => button.offsetParent !== null) || cartButtons[0] || null;
}
function resolveCartActionTrigger(event) {
    if (!event) return null;
    const target = event.target instanceof Element ? event.target : null;
    const currentTarget = event.currentTarget instanceof Element ? event.currentTarget : null;
    return currentTarget?.matches('[data-action="add-to-cart"]')
        ? currentTarget
        : target?.closest('[data-action="add-to-cart"]') || null;
}
function proceedAddToCart(p, event, qty = 1) {
    if (isProductInteractionLocked(p)) {
        showToast('Produk sedang tidak tersedia saat ini.');
        return;
    }

    const triggerButton = resolveCartActionTrigger(event);
    const productGrid = triggerButton?.closest('#product-grid');
    const gridCard = productGrid
        ? Array.from(productGrid.children).find((card) => card.contains(triggerButton))
        : null;
    const triggerCard = gridCard || triggerButton?.closest('#detail-modal') || triggerButton?.closest('.bg-white') || document.getElementById('detail-modal');
    const sourceImage = triggerCard ? triggerCard.querySelector('img') : null;
    const cartBtn = getPrimaryCartButton();

    // If product has variations and none selected, show detail
    if (p.variations && p.variations.length > 0 && !selectedVariation) {
        showDetail(p);
        return;
    }

    const itemToAdd = { ...p };
    if (selectedVariation) {
        itemToAdd.selectedVariation = selectedVariation;
        itemToAdd.harga = selectedVariation.harga;
        itemToAdd.sku = selectedVariation.sku;
        itemToAdd.stok = selectedVariation.stok;
        // Recalculate gajian price for variation
        const gajianInfo = typeof calculateGajianPrice === 'function'
            ? calculateGajianPrice(selectedVariation.harga)
            : { price: selectedVariation.harga, daysLeft: 0, markupPercent: 0 };
        itemToAdd.hargaGajian = gajianInfo.price;
    }

    const maxStock = getItemMaxStock(itemToAdd);
    if (maxStock <= 0) {
        showToast('Stok produk habis.');
        return;
    }
    const requestedQty = Math.max(1, parseInt(qty, 10) || 1);

    const existing = cart.find(item => {
        const sameId = item.id === itemToAdd.id;
        const sameVariation = (!item.selectedVariation && !itemToAdd.selectedVariation) || 
                             (item.selectedVariation && itemToAdd.selectedVariation && item.selectedVariation.sku === itemToAdd.selectedVariation.sku);
        return sameId && sameVariation;
    });

    if (existing) {
        const currentQty = Math.max(0, parseInt(existing.qty, 10) || 0);
        const nextQty = Math.min(maxStock, currentQty + requestedQty);
        if (nextQty <= currentQty) {
            showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
            return;
        }
        existing.qty = nextQty;
        if (nextQty < currentQty + requestedQty) {
            showToast(`Qty disesuaikan ke stok maksimal: ${maxStock}`);
        }
    } else {
        const initialQty = Math.min(maxStock, requestedQty);
        cart.push({ ...itemToAdd, qty: initialQty });
        if (initialQty < requestedQty) {
            showToast(`Qty disesuaikan ke stok maksimal: ${maxStock}`);
        }
    }
    
    saveCart();
    updateCartUI();
    
    // Reset selected variation after adding to cart
    selectedVariation = null;

    // Fly to cart animation
    if (triggerButton) {
        if (sourceImage && cartBtn) {
            const imgRect = sourceImage.getBoundingClientRect();
            const cartRect = cartBtn.getBoundingClientRect();
            
            const flyImg = document.createElement('img');
            flyImg.src = sourceImage.src;
            flyImg.className = 'fly-item';
            flyImg.style.top = `${imgRect.top}px`;
            flyImg.style.left = `${imgRect.left}px`;
            flyImg.style.width = `${imgRect.width}px`;
            flyImg.style.height = `${imgRect.height}px`;
            flyImg.style.borderRadius = '12px';
            
            document.body.appendChild(flyImg);
            
            // Trigger animation
            requestAnimationFrame(() => {
                flyImg.style.top = `${cartRect.top + cartRect.height / 2}px`;
                flyImg.style.left = `${cartRect.left + cartRect.width / 2}px`;
                flyImg.style.width = '20px';
                flyImg.style.height = '20px';
                flyImg.style.opacity = '0.5';
                flyImg.style.borderRadius = '50%';
            });
            
            setTimeout(() => {
                flyImg.remove();
                cartBtn.classList.add('cart-pop');
                setTimeout(() => cartBtn.classList.remove('cart-pop'), 400);
            }, 800);
        }
    } else {
        // Fallback if no event (e.g. from modal)
        if (cartBtn) {
            cartBtn.classList.add('cart-pop');
            setTimeout(() => cartBtn.classList.remove('cart-pop'), 400);
        }
    }

    // Show Toast
    showToast(`${itemToAdd.nama}${itemToAdd.selectedVariation ? ' (' + itemToAdd.selectedVariation.nama + ')' : ''} ditambahkan ke keranjang`);
}

function showToast(message) {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        container.setAttribute('role', 'status');
        container.setAttribute('aria-live', 'polite');
        container.setAttribute('aria-atomic', 'true');
        document.body.appendChild(container);
    }
    
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    toast.innerHTML = `
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
        </svg>
        <span>${escapeHtml(message)}</span>
    `;
    
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function getReceiptStoreName() {
    const title = String(document.title || '').trim();
    if (!title) return 'Paket Sembako';

    // e.g. "Paket Sembako – Paket Sembako Murah" -> "Paket Sembako"
    const parts = title.split('–');
    const primary = String(parts[0] || title).trim();
    return primary || 'Paket Sembako';
}

function formatReceiptIdr(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return '0';
    return Math.round(num).toLocaleString('id-ID');
}

function receiptCenterText(text, width) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    if (raw.length >= width) return raw.slice(0, width);
    const padLeft = Math.floor((width - raw.length) / 2);
    const padRight = width - raw.length - padLeft;
    return `${' '.repeat(padLeft)}${raw}${' '.repeat(padRight)}`;
}

function receiptWrapText(text, width) {
    const normalized = String(text || '').replace(/\s+/g, ' ').trim();
    if (!normalized) return [];

    const words = normalized.split(' ');
    const lines = [];
    let current = '';

    function pushChunked(word) {
        for (let i = 0; i < word.length; i += width) {
            lines.push(word.slice(i, i + width));
        }
    }

    for (let i = 0; i < words.length; i += 1) {
        const word = words[i];
        if (!current) {
            if (word.length <= width) {
                current = word;
            } else {
                pushChunked(word);
                current = '';
            }
            continue;
        }

        if ((current.length + 1 + word.length) <= width) {
            current += ` ${word}`;
            continue;
        }

        lines.push(current);
        if (word.length <= width) {
            current = word;
        } else {
            pushChunked(word);
            current = '';
        }
    }

    if (current) lines.push(current);
    return lines;
}

function receiptLineLeftRight(left, right, width) {
    const l = String(left || '');
    const r = String(right || '');

    // Normal case: both fit in one line
    if (l.length + r.length <= width) {
        return `${l}${' '.repeat(Math.max(0, width - l.length - r.length))}${r}`;
    }

    // Fallback: wrap left and place right on the last line if possible
    const leftLines = receiptWrapText(l, width);
    const out = leftLines.length ? leftLines.slice() : [''];
    const lastIndex = out.length - 1;
    const last = out[lastIndex] || '';

    if (last.length + r.length <= width) {
        out[lastIndex] = `${last}${' '.repeat(Math.max(0, width - last.length - r.length))}${r}`;
    } else {
        out.push(`${' '.repeat(Math.max(0, width - r.length))}${r}`);
    }

    return out.join('\n');
}

function receiptDotFill(text, width, dotChar = '.') {
    const raw = String(text || '');
    const w = parseInt(width, 10);
    const maxWidth = Number.isFinite(w) && w > 0 ? w : raw.length;
    if (raw.length >= maxWidth) return raw.slice(0, maxWidth);
    return raw + String(dotChar || '.').repeat(Math.max(0, maxWidth - raw.length));
}

function formatReceiptPrintTimestamp(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return { date: `${dd}/${mm}/${yy}`, time: `${hh}:${min}` };
}

function buildReceiptText(receipt, options) {
    const opts = options || {};
    const width = parseInt(opts.width, 10);
    const lineWidth = Number.isFinite(width) && width > 10 ? width : 32;
    const dash = '-'.repeat(lineWidth);

    const storeName = String((receipt && receipt.storeName) || getReceiptStoreName() || 'Paket Sembako').trim();
    const storeUrlRaw = String((receipt && receipt.storeUrl) || 'https://paketsembako.com').trim();
    const storeUrl = storeUrlRaw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const storeAddressRaw = String((receipt && receipt.storeAddress) || 'Jl. Raya Ciruas, Kaserangan,\nKota Serang').trim();
    const storeAddressLines = storeAddressRaw
        .split(/\r?\n/)
        .map((line) => String(line || '').trim())
        .filter(Boolean);
    const storeWhatsapp = String((receipt && receipt.storeWhatsapp) || '085312846180').trim();

    const orderId = String((receipt && (receipt.orderId || receipt.id)) || '').trim();
    const dateText = String((receipt && receipt.dateText) || '').trim();
    const customerName = String((receipt && receipt.customerName) || '').trim();
    const customerPhone = String((receipt && receipt.customerPhone) || '').trim();
    const paymentMethod = String((receipt && receipt.paymentMethod) || '').trim();
    const status = String((receipt && receipt.status) || '').trim();

    const total = receipt && receipt.total !== undefined ? Number(receipt.total) : null;
    const items = receipt && Array.isArray(receipt.items) ? receipt.items : [];
    const totalQty = items.reduce((sum, item) => {
        const qty = parseInt(item && item.qty, 10);
        return sum + (Number.isFinite(qty) ? qty : 0);
    }, 0);

    const pushCenteredWrapped = (text) => {
        receiptWrapText(text, lineWidth).forEach((line) => lines.push(receiptCenterText(line, lineWidth)));
    };

    const lines = [];
    if (storeName) lines.push(receiptCenterText(storeName.toUpperCase(), lineWidth));
    if (storeUrl) lines.push(receiptCenterText(storeUrl, lineWidth));
    storeAddressLines.forEach((addrLine) => pushCenteredWrapped(addrLine));
    if (storeWhatsapp) pushCenteredWrapped(`No. WA : ${storeWhatsapp}`);
    lines.push(dash);

    lines.push(...receiptWrapText(`Order ID:${orderId ? ` ${orderId}` : ''}`, lineWidth));
    lines.push(...receiptWrapText(`Tanggal:${dateText ? ` ${dateText}` : ''}`, lineWidth));
    lines.push(...receiptWrapText(`Nama:${customerName ? ` ${customerName}` : ''}`, lineWidth));
    lines.push(...receiptWrapText(`WA:${customerPhone ? ` ${customerPhone}` : ''}`, lineWidth));
    lines.push(dash);

    if (items.length > 0) {
        items.forEach((item, idx) => {
            const itemName = String((item && item.name) || '').trim() || 'Item';
            const variation = String((item && item.variation) || '').trim();
            const qty = parseInt(item && item.qty, 10) || 0;

            let title = `${idx + 1}. ${itemName}`;
            if (variation) title += ` (${variation})`;
            lines.push(...receiptWrapText(title, lineWidth));
            lines.push(...receiptWrapText(`Qty : ${qty}`, lineWidth));
        });
    } else {
        lines.push(...receiptWrapText('Tidak ada item.', lineWidth));
    }

    lines.push(dash);
    lines.push(...receiptWrapText(`Total Jumlah : ${totalQty}`, lineWidth));
    lines.push('');

    lines.push(...receiptWrapText(`TOTAL Rp${formatReceiptIdr(total)}`, lineWidth));
    lines.push(...receiptWrapText(`Bayar:${paymentMethod ? ` ${paymentMethod}` : ''}`, lineWidth));
    lines.push(...receiptWrapText(`Status:${status ? ` ${status}` : ''}`, lineWidth));

    lines.push(dash);
    lines.push(receiptCenterText('Terima Kasih telah berbelanja', lineWidth));
    lines.push(dash);
    lines.push(...receiptWrapText('*Tukar poin untuk klaim produk', lineWidth));
    lines.push(...receiptWrapText('reward di menu Akun > Reward *', lineWidth));

    return lines.join('\n');
}

function buildReceiptPrintHtml(receiptText, title) {
    const safeTitle = escapeHtml(title || 'Struk');
    const safeText = escapeHtml(receiptText || '');
    let origin = '';
    try {
        origin = typeof location !== 'undefined' && location.origin ? location.origin : '';
    } catch (e) {
        origin = '';
    }
    const logoSrc = escapeHtml(`${origin}/assets/img/logo-print.png`);

    return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    html, body { margin: 0; padding: 0; background: #fff; }
	    body {
	      width: 58mm;
	      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
	      font-size: 11px;
	      line-height: 1.2;
	      color: #000;
	    }
	    .receipt { padding: 2mm; }
	    .receipt-logo {
	      display: block;
	      margin: 0 auto 1.5mm;
	      width: 28mm;
	      max-width: 100%;
	      height: auto;
	      filter: grayscale(100%) contrast(160%);
	    }
	    pre { margin: 0; white-space: pre; }
	    @media print {
	      @page { margin: 0; }
	      body { margin: 0; }
	    }
	  </style>
</head>
<body>
	  <div class="receipt"><img class="receipt-logo" src="${logoSrc}" alt="GOSEMBAKO" /><pre>${safeText}</pre></div>
	  <script>
	    (function () {
	      function doPrint() {
	        try {
          window.focus();
          window.print();
        } catch (e) {}
      }

      window.addEventListener('load', function () {
        setTimeout(doPrint, 200);
      });

      window.onafterprint = function () {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 200);
      };

      // Fallback close if onafterprint doesn't fire
      setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, 20000);
    })();
  </script>
</body>
</html>`;
}

function printReceipt58mm(receiptData) {
    const text = buildReceiptText(receiptData, { width: 32 });
    const orderId = receiptData && receiptData.orderId ? String(receiptData.orderId) : '';
    const title = orderId ? `Struk ${orderId}` : 'Struk';
    const html = buildReceiptPrintHtml(text, title);

    let blobUrl = '';
    try {
        const blob = new Blob([html], { type: 'text/html' });
        blobUrl = URL.createObjectURL(blob);
    } catch (error) {
        blobUrl = '';
    }

    const printWindow = window.open(blobUrl || '', '_blank', 'width=420,height=650');
    if (!printWindow) {
        if (blobUrl) {
            try {
                URL.revokeObjectURL(blobUrl);
            } catch (e) {}
        }
        alert('Popup diblokir oleh browser. Izinkan popup untuk mencetak struk.');
        return;
    }

    if (blobUrl) {
        setTimeout(() => {
            try {
                URL.revokeObjectURL(blobUrl);
            } catch (e) {}
        }, 60000);
        return;
    }

    try {
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
    } catch (error) {
        console.error('Failed to open print window:', error);
        alert('Gagal membuka jendela cetak. Silakan coba lagi.');
        try {
            printWindow.close();
        } catch (e) {}
    }
}

function canCurrentUserPrintReceipt() {
    const sessionKey = 'sembako_admin_session_v1';
    let session = null;
    try {
        const raw = String(sessionStorage.getItem(sessionKey) || '').trim();
        if (raw) session = JSON.parse(raw);
    } catch (error) {
        session = null;
    }

    const expiresAt = Number(session && session.expires_at);
    if (!expiresAt || expiresAt <= Date.now()) return false;

    const role = String((session && session.role) || sessionStorage.getItem('sembako_admin_role') || localStorage.getItem('sembako_admin_role') || '')
        .trim()
        .toLowerCase();
    if (role !== 'superadmin') return false;

    const tokenKeys = [
        'sembako_admin_api_token',
        'sembako_admin_write_token',
        'sembako_admin_token',
        'admin_token',
        'api_token',
        'sembako_api_token',
        'gos_admin_token',
        'gos_api_token'
    ];

    for (let i = 0; i < tokenKeys.length; i += 1) {
        const key = tokenKeys[i];
        const token = String(sessionStorage.getItem(key) || localStorage.getItem(key) || '').trim();
        if (token) return true;
    }

    return false;
}

function showSuccessNotification(orderId, waUrl, receiptData) {
    // Create modal overlay
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[100] animate-fade-in';
    overlay.style.animation = 'fadeIn 0.3s ease-out';
    
    // Create notification card
    const notification = document.createElement('div');
    notification.className = 'bg-white rounded-2xl shadow-2xl p-8 max-w-sm mx-4 text-center transform scale-95 relative';
    notification.style.animation = 'scaleIn 0.3s ease-out forwards';
    const safeImage = sanitizeUrl('assets/images/success-shield.gif', 'assets/images/success-shield.gif');
    const canPrintReceipt = Boolean(receiptData) && canCurrentUserPrintReceipt();
    const printSectionHtml = canPrintReceipt
        ? `
        <button type="button" data-action="print-receipt" class="block w-full bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold py-3 px-6 rounded-xl transition shadow flex items-center justify-center gap-2 mt-3">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z"/>
            </svg>
            <span>Cetak Struk (58mm)</span>
        </button>
        <p class="text-xs text-gray-500 mt-2">Pastikan printer thermal 58mm sudah terpasang, lalu pilih di dialog cetak.</p>
        `
        : '';
    
    notification.innerHTML = `
        <button type="button" data-action="dismiss-notification" class="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition p-1 rounded-full hover:bg-gray-100">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
            </svg>
        </button>
        <div class="mb-4">
            <div class="w-32 h-32 flex items-center justify-center mx-auto mb-4">
                <img src="${safeImage}" alt="Success" class="w-full h-full object-contain" data-fallback-src="assets/images/success-shield.gif">
            </div>
            <h3 class="text-2xl font-bold text-gray-800 mb-2">Pesanan Tercatat!</h3>
            <p class="text-gray-600 mb-4">Order ID: <span class="font-mono font-semibold text-green-600">${escapeHtml(orderId)}</span></p>
            <p class="text-sm text-gray-500 mb-6">Pesanan tercatat dengan status menunggu konfirmasi WhatsApp. Kirim pesan WhatsApp yang terbuka agar pesanan diproses; bila tab tidak terbuka, gunakan tombol di bawah.</p>
        </div>
        <a href="${waUrl}" target="_blank" class="block w-full bg-green-600 hover:bg-green-700 text-white font-bold py-4 px-6 rounded-xl transition shadow-lg flex items-center justify-center gap-3 mt-4">
            <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L0 24l6.335-1.662c1.72.937 3.659 1.432 5.631 1.433h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
            <span>Lanjut ke WhatsApp</span>
        </a>
        ${printSectionHtml}
    `;
    
    overlay.appendChild(notification);
    document.body.appendChild(overlay);

    const dismissBtn = notification.querySelector('[data-action="dismiss-notification"]');
    if (dismissBtn) {
        dismissBtn.addEventListener('click', () => overlay.remove());
    }

    if (canPrintReceipt) {
        const printBtn = notification.querySelector('[data-action="print-receipt"]');
        if (printBtn) {
            window.__lastReceipt = receiptData;
            printBtn.addEventListener('click', () => {
                try {
                    printReceipt58mm(receiptData);
                } catch (error) {
                    console.error('Failed printing receipt:', error);
                    alert('Gagal mencetak struk. Silakan coba lagi.');
                }
            });
        }
    }
    
    // Add CSS animations if not exist
    if (!document.getElementById('success-notification-styles')) {
        const style = document.createElement('style');
        style.id = 'success-notification-styles';
        style.textContent = `
            @keyframes fadeIn {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes scaleIn {
                from { transform: scale(0.95); opacity: 0; }
                to { transform: scale(1); opacity: 1; }
            }
            @keyframes fadeOut {
                from { opacity: 1; }
                to { opacity: 0; }
            }
            @keyframes successCircle {
                0% {
                    transform: scale(0);
                    opacity: 0;
                }
                50% {
                    transform: scale(1.1);
                }
                100% {
                    transform: scale(1);
                    opacity: 1;
                }
            }
            @keyframes successCheck {
                0% {
                    stroke-dashoffset: 50;
                    opacity: 0;
                }
                50% {
                    opacity: 1;
                }
                100% {
                    stroke-dashoffset: 0;
                }
            }
            @keyframes bounce {
                0%, 100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(-10px);
                }
            }
            .animate-success-circle {
                animation: successCircle 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
            }
            .animate-success-check {
                animation: successCheck 0.6s ease-in-out 0.3s forwards, bounce 0.6s ease-in-out 0.9s;
            }
            .checkmark-path {
                stroke-dasharray: 50;
                stroke-dashoffset: 50;
            }
        `;
        document.head.appendChild(style);
    }
    
    // Allow manual close by clicking overlay
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            overlay.style.animation = 'fadeOut 0.3s ease-out';
            setTimeout(() => overlay.remove(), 300);
        }
    });
}

function saveCart() {
    localStorage.setItem('sembako_cart', JSON.stringify(cart));
}

function updateCartUI() {
    if (Array.isArray(allProducts) && allProducts.length > 0) {
        syncCartWithStockLimits({ silent: true });
    }

    const count = cart.reduce((sum, item) => sum + item.qty, 0);
    const productCount = cart.length;
    const countEl = document.getElementById('cart-count');
    const modalCountEl = document.getElementById('cart-modal-count');
    const itemCountEl = document.getElementById('cart-item-count');
    const productLabel = `${productCount} produk`;
    const itemLabel = `${count} item`;
    
    if (countEl) {
        if (count > 0) {
            countEl.innerText = count;
            countEl.classList.remove('hidden');
        } else {
            countEl.classList.add('hidden');
        }
    }
    if (modalCountEl) modalCountEl.textContent = count > 0 ? `${productLabel} • ${itemLabel}` : 'Belum ada produk';
    if (itemCountEl) itemCountEl.textContent = count > 0 ? itemLabel : 'Belum ada item';

    syncProductGridCartControls();

    const itemsContainer = document.getElementById('cart-items');
    const itemsArea = document.getElementById('cart-items-area');
    const footer = document.getElementById('cart-footer');
    const empty = document.getElementById('cart-empty');

    if (!itemsContainer) return;

    if (cart.length === 0) {
        itemsContainer.innerHTML = '';
        if (itemsArea) itemsArea.classList.add('hidden');
        if (footer) footer.classList.add('hidden');
        if (empty) empty.classList.remove('hidden');
        return;
    }

    if (itemsArea) itemsArea.classList.remove('hidden');
    if (empty) empty.classList.add('hidden');
    if (footer) footer.classList.remove('hidden');

    let total = 0;
    itemsContainer.innerHTML = cart.map((item, index) => {
        const effectivePrice = calculateTieredPrice(item.harga, item.qty, item.grosir);
        const isGrosir = effectivePrice < item.harga;
        const itemTotal = effectivePrice * item.qty;
        total += itemTotal;
        
        const images = item.gambar ? item.gambar.split(',') : [];
        let mainImage = images[0] || 'https://placehold.co/100x100?text=Produk';
        if (item.selectedVariation && item.selectedVariation.gambar) {
            mainImage = item.selectedVariation.gambar;
        }

        const safeImage = sanitizeUrl(mainImage, 'https://placehold.co/100x100?text=Produk');
        const productName = `${item.nama || 'Produk'}${item.selectedVariation ? ` (${item.selectedVariation.nama || ''})` : ''}`;
        const safeProductName = escapeHtml(productName);
        const formattedPrice = effectivePrice.toLocaleString('id-ID');
        const formattedSubtotal = itemTotal.toLocaleString('id-ID');
        const formattedRegularPrice = item.harga.toLocaleString('id-ID');

        return `
            <article class="cart-item">
                <div class="cart-item__media">
                    <img src="${safeImage}" alt="Foto produk ${safeProductName}" loading="lazy" decoding="async" width="100" height="100" data-fallback-src="assets/img/product-placeholder.svg">
                </div>
                <div class="cart-item__content">
                    <div class="cart-item__topline">
                        <h5 class="cart-item__name" title="${safeProductName}">${safeProductName}</h5>
                        <button type="button" data-action="remove-cart-item" data-index="${index}" class="cart-item__remove" aria-label="Hapus ${safeProductName} dari keranjang">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0 1 16.138 21H7.862a2 2 0 0 1-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v3M4 7h16"></path></svg>
                        </button>
                    </div>
                    <div class="cart-item__price-row">
                        ${isGrosir ? `<span class="cart-item__old-price">Rp${formattedRegularPrice}</span>` : ''}
                        <span class="cart-item__price">Rp${formattedPrice}</span>
                        ${isGrosir ? '<span class="cart-item__badge">Harga grosir</span>' : ''}
                    </div>
                    <div class="cart-item__bottom">
                        <div class="cart-quantity-control" aria-label="Jumlah ${safeProductName}">
                            <button type="button" data-action="update-cart-qty" data-index="${index}" data-delta="-1" aria-label="Kurangi jumlah">−</button>
                            <span aria-live="polite">${item.qty}</span>
                            <button type="button" data-action="update-cart-qty" data-index="${index}" data-delta="1" aria-label="Tambah jumlah">+</button>
                        </div>
                        <p class="cart-item__subtotal"><span class="cart-item__subtotal-label">Subtotal</span>Rp${formattedSubtotal}</p>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    const totalEl = document.getElementById('cart-total');
    if (totalEl) totalEl.innerText = `Rp${total.toLocaleString('id-ID')}`;
    const summaryTotalEl = document.getElementById('order-summary-total');
    if (summaryTotalEl) summaryTotalEl.innerText = `Rp${total.toLocaleString('id-ID')}`;
    const stickyTotalEl = document.getElementById('sticky-order-total');
    if (stickyTotalEl) stickyTotalEl.innerText = `Rp${total.toLocaleString('id-ID')}`;
}

function updateQty(index, delta) {
    const item = cart[index];
    if (!item) return;
    if (delta > 0 && isStoreClosedNow()) {
        showStoreClosedNotice(false);
        return;
    }

    const currentQty = parseInt(item.qty, 10) || 0;
    const maxStock = getLatestStockForCartItem(item);
    if (maxStock <= 0) {
        cart.splice(index, 1);
        saveCart();
        updateCartUI();
        showToast('Produk yang sedang tidak tersedia dihapus dari keranjang.');
        return;
    }
    let nextQty = currentQty + delta;

    if (delta > 0 && maxStock > 0 && nextQty > maxStock) {
        nextQty = maxStock;
        showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
    }

    item.qty = nextQty;
    if (item.qty < 1 || (maxStock <= 0 && delta > 0)) {
        cart.splice(index, 1);
    }
    saveCart();
    updateCartUI();
}

function removeItem(index) {
    cart.splice(index, 1);
    saveCart();
    updateCartUI();
}

function setMobileBottomNavigationHidden(isHidden) {
    const navigation = document.getElementById('mobile-bottom-navigation');
    if (!navigation) return;

    navigation.classList.toggle('hidden', isHidden);
    navigation.setAttribute('aria-hidden', isHidden ? 'true' : 'false');
    if (isHidden) {
        navigation.setAttribute('inert', '');
    } else {
        navigation.removeAttribute('inert');
    }
}

function openCartModal() {
    const modal = document.getElementById('cart-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');
        setMobileBottomNavigationHidden(true);
        populateCartShippingInfo();
    }
}

function toggleCartShipOption() {
    const cartModal = document.getElementById('cart-modal');
    const deliverySection = cartModal?.querySelector('#cart-delivery-section');
    const pickupSection = cartModal?.querySelector('#cart-pickup-section');
    const selectedOption = cartModal?.querySelector('input[name="cart-ship-option"]:checked');
    const isPickup = selectedOption?.value === 'pickup';

    deliverySection?.classList.toggle('hidden', isPickup);
    pickupSection?.classList.toggle('hidden', !isPickup);
    deliverySection?.classList.toggle('is-selected', !isPickup);
    pickupSection?.classList.toggle('is-selected', isPickup);
}


function populateCartShippingInfo() {
    const user = getStoredLoggedInUser();
    const shippingSection = document.getElementById('cart-shipping-address');
    
    // Jika tidak login, sembunyikan bagian alamat
    if (!user) {
        if (shippingSection) shippingSection.classList.add('hidden');
        return;
    }
    
    // Jika login, tampilkan dan isi data
    if (shippingSection) shippingSection.classList.remove('hidden');

    // Populate recipient name from stored user data
    const nameEl = document.getElementById('cart-recipient-name');
    const addressEl = document.getElementById('cart-delivery-address');
    const addressDisplayEl = document.getElementById('cart-delivery-address-display');
    const addressNoteEl = document.getElementById('cart-address-note');
    const addressLabelEl = document.getElementById('cart-address-label');
    if (!nameEl || !addressEl) return;
    
    const addresses = getStoredAddresses();
    const selectedIndex = parseInt(localStorage.getItem('selected_address_index') || '0', 10);
    let name = '-';
    let address = '';
    let note = '';
    let label = 'Home';
    
    if (addresses.length > 0 && addresses[selectedIndex]) {
        const addr = addresses[selectedIndex];
        name = addr.name;
        address = addr.detail;
        note = addr.note || '';
        label = addr.label || 'Home';
    } else {
        // Fallback to legacy storage
        name = user.name || user.full_name || user.fullname || user.nama || localStorage.getItem('cart_recipient_name') || '-';
        address = user.alamat || user.address || user.delivery_address || user.alamat_pengiriman || localStorage.getItem('cart_delivery_address') || '';
        note = user.catatan_alamat || user.address_note || localStorage.getItem('cart_address_note') || '';
        
        // Migrate to new address system if we have data but no addresses array
        if (address && addresses.length === 0) {
            const initialAddr = {
                label: 'Home',
                name: name === '-' ? 'Penerima' : name,
                detail: address,
                note: note
            };
            saveStoredAddresses([initialAddr]);
            localStorage.setItem('selected_address_index', '0');
            label = 'Home';
        }
    }
    
    nameEl.textContent = name;
    addressEl.value = address;
    if (addressLabelEl) {
        addressLabelEl.innerHTML = `${escapeHtml(label)}, <span id="cart-recipient-name">${escapeHtml(name)}</span>`;
    }
    
    if (addressDisplayEl) {
        addressDisplayEl.textContent = address || 'Belum ada alamat pengiriman';
    }
    
    if (addressNoteEl) {
        if (note) {
            addressNoteEl.textContent = note;
            addressNoteEl.classList.remove('hidden');
        } else {
            addressNoteEl.classList.add('hidden');
        }
    }

    // Keep the pickup destination explicit and independent from the user's address.
    const pickupAddressEl = document.getElementById('cart-pickup-address-display');
    if (pickupAddressEl) {
        pickupAddressEl.textContent = DEFAULT_PICKUP_ADDRESS;
    }

    // Apply the selected option after the user address has been populated.
    toggleCartShipOption();
}

function getStoredAddresses() {
    try {
        const stored = localStorage.getItem('user_addresses');
        return stored ? JSON.parse(stored) : [];
    } catch (e) {
        return [];
    }
}

function saveStoredAddresses(addresses) {
    localStorage.setItem('user_addresses', JSON.stringify(addresses.slice(0, 3)));
}

function openLocationPickerModal() {
    const modal = document.getElementById('location-picker-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');
        renderAddressList();
        
        // Add backdrop click listener once
        if (!modal.dataset.backdropInit) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closeLocationPickerModal();
            });
            modal.dataset.backdropInit = 'true';
        }
    }
}

function closeLocationPickerModal() {
    const modal = document.getElementById('location-picker-modal');
    if (modal) {
        modal.classList.add('hidden');
        // Only remove modal-active if no other modal is visible
        const visibleModals = Array.from(document.querySelectorAll('[data-modal]')).filter(m => !m.classList.contains('hidden'));
        if (visibleModals.length === 0) {
            document.body.classList.remove('modal-active');
        }
    }
}

function renderAddressList() {
    const listContainer = document.getElementById('address-list');
    if (!listContainer) return;

    const addresses = getStoredAddresses();
    const selectedIndex = parseInt(localStorage.getItem('selected_address_index') || '0', 10);

    if (addresses.length === 0) {
        listContainer.innerHTML = `
            <div class="text-center py-8 text-gray-500">
                <p class="text-sm">Belum ada alamat tersimpan.</p>
            </div>
        `;
        return;
    }

    listContainer.innerHTML = addresses.map((addr, index) => {
        const isSelected = index === selectedIndex;
        return `
            <div class="flex items-start gap-3 group cursor-pointer" onclick="selectAddress(${index})">
                <div class="mt-1 ${isSelected ? 'text-blue-600' : 'text-gray-400'} flex-shrink-0">
                    <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3L4 9v12h5v-7h6v7h5V9l-8-6z"/></svg>
                </div>
                <div class="flex-1 min-w-0 border-b border-gray-100 pb-4">
                    <div class="flex items-center gap-2 mb-1">
                        <p class="text-sm font-bold text-gray-800 truncate">${escapeHtml(addr.label)}, ${escapeHtml(addr.name)}</p>
                        ${isSelected ? '<span class="bg-blue-50 text-blue-600 text-[10px] px-2 py-0.5 rounded font-bold">Terpilih</span>' : ''}
                    </div>
                    <p class="text-xs text-gray-600 line-clamp-2">${escapeHtml(addr.detail)}</p>
                    ${addr.note ? `<p class="text-xs text-gray-400 mt-1">${escapeHtml(addr.note)}</p>` : ''}
                </div>
                <div class="flex items-center gap-1">
                    <button type="button" onclick="event.stopPropagation(); openEditAddressForm(${index})" class="text-gray-400 hover:text-blue-600 p-1.5 transition rounded-lg hover:bg-blue-50" title="Edit Alamat">
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                    </button>
                    <button type="button" onclick="event.stopPropagation(); confirmDeleteAddress(${index})" class="text-gray-400 hover:text-red-600 p-1.5 transition rounded-lg hover:bg-red-50" title="Hapus Alamat">
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function selectAddress(index) {
    const addresses = getStoredAddresses();
    if (addresses[index]) {
        localStorage.setItem('selected_address_index', index);
        localStorage.setItem('cart_recipient_name', addresses[index].name);
        localStorage.setItem('cart_delivery_address', addresses[index].detail);
        localStorage.setItem('cart_address_note', addresses[index].note || '');
        
        populateCartShippingInfo();
        closeLocationPickerModal();
    }
}

function openAddressFormModal() {
    const addresses = getStoredAddresses();
    const index = parseInt(document.getElementById('address-index').value, 10);
    
    // Only limit if adding new (index -1)
    if (index === -1 && addresses.length >= 3) {
        showToast('Maksimal 3 alamat tersimpan. Silakan edit atau hapus alamat yang ada.');
        return;
    }
    
    const modal = document.getElementById('address-form-modal');
    const form = document.getElementById('address-form');
    if (modal && form) {
        if (index === -1) {
            form.reset();
            document.getElementById('address-form-title').textContent = 'Tambah Alamat Baru';
            
            // Pre-fill name if available from user profile
            const user = getStoredLoggedInUser();
            if (user) {
                const name = user.name || user.full_name || user.fullname || user.nama || '';
                if (name) document.getElementById('addr-name').value = name;
            }
        }
        
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');

        // Add backdrop click listener once
        if (!modal.dataset.backdropInit) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closeAddressFormModal();
            });
            modal.dataset.backdropInit = 'true';
        }
    }
}

function openEditAddressForm(index) {
    const addresses = getStoredAddresses();
    const addr = addresses[index];
    if (!addr) return;
    const modal = document.getElementById('address-form-modal');
    if (modal) {
        document.getElementById('addr-label').value = addr.label;
        document.getElementById('addr-name').value = addr.name;
        document.getElementById('addr-detail').value = addr.detail;
        document.getElementById('addr-note').value = addr.note || '';
        document.getElementById('address-index').value = index;
        document.getElementById('address-form-title').textContent = 'Edit Alamat';
        modal.classList.remove('hidden');
    }
}

// var (bukan let): script.js dan akun.js digabung dalam satu scope oleh
// bundle akun (scripts/bundle-akun.js), jadi deklarasi ini harus satu
// binding bersama yang boleh dideklarasikan ulang.
var addressIndexToDelete = null;
function confirmDeleteAddress(index) {
    addressIndexToDelete = index;
    const modal = document.getElementById('delete-address-confirm-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');
    }
}

function closeDeleteAddressModal() {
    const modal = document.getElementById('delete-address-confirm-modal');
    if (modal) {
        modal.classList.add('hidden');
        // Only remove modal-active if no other modal is visible
        const visibleModals = Array.from(document.querySelectorAll('[data-modal]')).filter(m => !m.classList.contains('hidden'));
        if (visibleModals.length === 0) {
            document.body.classList.remove('modal-active');
        }
    }
    addressIndexToDelete = null;
}

function handleDeleteAddress() {
    if (addressIndexToDelete === null) return;
    
    let addresses = getStoredAddresses();
    const selectedIndex = parseInt(localStorage.getItem('selected_address_index') || '0', 10);
    
    // Hapus alamat
    addresses.splice(addressIndexToDelete, 1);
    saveStoredAddresses(addresses);
    
    // Sesuaikan selected_address_index
    if (addressIndexToDelete === selectedIndex) {
        localStorage.setItem('selected_address_index', '0');
    } else if (addressIndexToDelete < selectedIndex) {
        localStorage.setItem('selected_address_index', selectedIndex - 1);
    }
    
    closeDeleteAddressModal();
    renderAddressList();
    showToast('Alamat berhasil dihapus.');
}

function closeAddressFormModal() {
    const modal = document.getElementById('address-form-modal');
    if (modal) {
        modal.classList.add('hidden');
        // Only remove modal-active if no other modal is visible
        const visibleModals = Array.from(document.querySelectorAll('[data-modal]')).filter(m => !m.classList.contains('hidden'));
        if (visibleModals.length === 0) {
            document.body.classList.remove('modal-active');
        }
    }
}

function handleUseCurrentLocation() {
    const addresses = getStoredAddresses();
    if (addresses.length >= 3) {
        showToast('Maksimal 3 alamat tersimpan.');
        return;
    }

    if (!navigator.geolocation) {
        showToast('Browser tidak mendukung akses lokasi.');
        return;
    }

    const btn = document.querySelector('[data-action="use-current-location"]');
    const originalContent = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="text-sm italic">Mengambil lokasi...</span>';

    navigator.geolocation.getCurrentPosition(
        (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            
            // Update button text to show progress
            btn.innerHTML = '<span class="text-sm italic">Mencari alamat...</span>';
            
            // Gunakan Nominatim (OpenStreetMap) untuk reverse geocoding agar mendapatkan alamat teks
            fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`)
                .then(response => response.json())
                .then(data => {
                    const address = data.display_name || `Lat: ${lat}, Lng: ${lng}`;
                    
                    // Set ke mode tambah baru
                    document.getElementById('address-index').value = '-1';
                    // Buka form dengan alamat yang sudah terisi
                    openAddressFormModal();
                    document.getElementById('addr-detail').value = address;
                    document.getElementById('addr-label').value = 'Lokasi Saat Ini';
                    
                    btn.disabled = false;
                    btn.innerHTML = originalContent;
                })
                .catch(error => {
                    console.error('Reverse geocoding error:', error);
                    // Fallback ke koordinat jika gagal
                    const fallbackAddr = `Lokasi (${lat.toFixed(6)}, ${lng.toFixed(6)})`;
                    document.getElementById('address-index').value = '-1';
                    openAddressFormModal();
                    document.getElementById('addr-detail').value = fallbackAddr;
                    document.getElementById('addr-label').value = 'Lokasi Saat Ini';
                    
                    btn.disabled = false;
                    btn.innerHTML = originalContent;
                });
        },
        (error) => {
            showToast('Gagal mengambil lokasi. Pastikan izin lokasi aktif.');
            btn.disabled = false;
            btn.innerHTML = originalContent;
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

// Add form submission handler
function initAddressForm() {
    const addressForm = document.getElementById('address-form');
    if (addressForm) {
        addressForm.onsubmit = (e) => {
            e.preventDefault();
            const index = parseInt(document.getElementById('address-index').value, 10);
            const newAddr = {
                label: document.getElementById('addr-label').value.trim(),
                name: document.getElementById('addr-name').value.trim(),
                detail: document.getElementById('addr-detail').value.trim(),
                note: document.getElementById('addr-note').value.trim()
            };

            let addresses = getStoredAddresses();
            if (index === -1) {
                addresses.push(newAddr);
                localStorage.setItem('selected_address_index', addresses.length - 1);
            } else {
                addresses[index] = newAddr;
            }

            saveStoredAddresses(addresses);
            selectAddress(index === -1 ? addresses.length - 1 : index);
            closeAddressFormModal();
            renderAddressList();
        };
    }
}

// Call this in the main initialization block or at the end of script.js
initAddressForm();

function handleCartUseMyLocation() {
    const btn = document.getElementById('cart-use-my-location-btn');
    const addressEl = document.getElementById('cart-delivery-address');
    const statusEl = document.getElementById('cart-location-status');

    if (!navigator.geolocation) {
        if (statusEl) {
            statusEl.textContent = 'Browser ini tidak mendukung akses lokasi. Silakan isi alamat manual.';
            statusEl.classList.remove('hidden');
        }
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg> Mengambil lokasi...';
    }

    if (statusEl) {
        statusEl.textContent = 'Sedang mengambil lokasi Anda...';
        statusEl.classList.remove('hidden');
        statusEl.className = 'text-[10px] text-blue-600 italic text-center';
    }

    navigator.geolocation.getCurrentPosition(
        (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
            if (addressEl) {
                addressEl.value = mapsUrl;
            }
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg> Lokasi Terambil';
                btn.classList.remove('bg-blue-500');
                btn.classList.add('bg-green-600');
            }
            if (statusEl) {
                statusEl.textContent = 'Lokasi Maps berhasil dibagikan!';
                statusEl.className = 'text-[10px] text-green-600 italic text-center';
            }
            // Save to localStorage for future use
            saveCartDeliveryAddress(addressEl ? addressEl.value : '');
            populateCartShippingInfo();
        },
        (error) => {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg> Gunakan Lokasi Saya';
            }
            if (statusEl) {
                let msg = 'Gagal mengambil lokasi.';
                if (error.code === 1) msg = 'Mohon izinkan akses lokasi di pengaturan browser.';
                if (error.code === 3) msg = 'Waktu habis, silakan coba lagi.';
                statusEl.textContent = msg;
                statusEl.className = 'text-[10px] text-red-500 italic text-center';
            }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

function handleCartShareLocation() {
    const addressEl = document.getElementById('cart-delivery-address');
    const statusEl = document.getElementById('cart-location-status');

    const currentAddress = addressEl ? addressEl.value.trim() : '';
    if (!currentAddress) {
        if (statusEl) {
            statusEl.textContent = 'Masukkan alamat terlebih dahulu.';
            statusEl.classList.remove('hidden');
            statusEl.className = 'text-[10px] text-red-500 italic text-center';
        }
        return;
    }

    // Try Web Share API first, fallback to copy
    const shareData = {
        text: `Alamat Pengiriman: ${currentAddress}`
    };

    if (navigator.share) {
        navigator.share(shareData).then(() => {
            if (statusEl) {
                statusEl.textContent = 'Lokasi berhasil dibagikan!';
                statusEl.className = 'text-[10px] text-green-600 italic text-center';
            }
        }).catch(() => {
            copyAddressToClipboard(addressEl, statusEl);
        });
    } else {
        copyAddressToClipboard(addressEl, statusEl);
    }
}

function copyAddressToClipboard(addressEl, statusEl) {
    const text = addressEl ? addressEl.value.trim() : '';
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
        if (statusEl) {
            statusEl.textContent = 'Alamat berhasil disalin!';
            statusEl.className = 'text-[10px] text-green-600 italic text-center';
        }
        saveCartDeliveryAddress(text);
    }).catch(() => {
        // Fallback for older browsers
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        if (statusEl) {
            statusEl.textContent = 'Alamat berhasil disalin!';
            statusEl.className = 'text-[10px] text-green-600 italic text-center';
        }
        saveCartDeliveryAddress(text);
    });
}

function saveCartDeliveryAddress(address) {
    try {
        localStorage.setItem('cart_delivery_address', address);
    } catch (e) {
        // Ignore storage errors
    }
}

function openCartEditNameModal() {
    const nameEl = document.getElementById('cart-recipient-name');
    if (!nameEl) return;
    const currentName = nameEl.textContent || '';
    const newName = prompt('Masukkan nama penerima:', currentName === '-' ? '' : currentName);
    if (newName !== null && newName.trim()) {
        nameEl.textContent = newName.trim();
        // Save to localStorage
        try {
            localStorage.setItem('cart_recipient_name', newName.trim());
        } catch (e) {
            // Ignore storage errors
        }
    }
}

function closeCartModal() {
    const modal = document.getElementById('cart-modal');
    if (modal) {
        modal.classList.add('hidden');
        document.body.classList.remove('modal-active');
    }
    setMobileBottomNavigationHidden(false);
    // Reset cart ship option to delivery when closing cart
    const deliveryRadio = document.querySelector('input[name="cart-ship-option"][value="delivery"]');
    if (deliveryRadio) {
        deliveryRadio.checked = true;
        toggleCartShipOption();
    }
}

function updateModalQty(delta) {
    const qtyInput = document.getElementById('modal-qty');
    if (!qtyInput) return;
    
    let qty = parseInt(qtyInput.value) || 1;
    qty += delta;
    if (qty < 1) qty = 1;
    const maxStock = getCurrentModalMaxStock();
    if (maxStock > 0 && qty > maxStock) {
        qty = maxStock;
        showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
    }
    qtyInput.value = qty;
    
    // Trigger the oninput handler to update UI
    qtyInput.oninput({ target: qtyInput });
}

function showDetail(p) {

    const resolvedProduct = resolveProductForModal(p);
    if (resolvedProduct) {
        p = resolvedProduct;
    }
    
    console.log('showDetail called for product:', p.nama);
    const modal = document.getElementById('detail-modal');
    if (!modal) return;
    currentModalProduct = p;
    modal.dataset.productId = String(p.productId || p.id || p.sku || p.slug || '');

    // Reset selected variation and quantity when opening modal
    selectedVariation = null;
    const qtyInput = document.getElementById('modal-qty');
    if (qtyInput) qtyInput.value = 1;

    const nameEl = document.getElementById('modal-product-name');
    const imageEl = document.getElementById('modal-product-image');
    const cashPriceEl = document.getElementById('modal-cash-price');
    const gajianPriceEl = document.getElementById('modal-gajian-price');
    const priceDateEl = document.getElementById('modal-price-date');
    const itemsListEl = document.getElementById('modal-items-list');
    const badgesEl = document.getElementById('modal-badges');
    const savingsHighlight = document.getElementById('savings-highlight');
    const savingsAmount = document.getElementById('savings-amount');
    const variationContainer = document.getElementById('modal-variation-container');
    const modalContentEl = document.getElementById('modal-product-content');

    if (modalContentEl) modalContentEl.scrollTop = 0;

    if (nameEl) nameEl.innerText = p.nama;
    
    // 1. Setup Quantity Listener FIRST
    // qtyInput already declared above
    if (qtyInput) {
        qtyInput.oninput = (e) => {
            let qty = parseInt(e.target.value, 10) || 1;
            if (qty < 1) qty = 1;
            const maxStock = getCurrentModalMaxStock();
            if (maxStock > 0 && qty > maxStock) {
                qty = maxStock;
                showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
            }
            e.target.value = qty;
            
            // If variation is selected, use variation price, otherwise use base product price
            const basePrice = selectedVariation ? selectedVariation.harga : p.harga;
            const grosirData = selectedVariation ? selectedVariation.grosir : p.grosir;
            const coretPrice = selectedVariation ? (selectedVariation.harga_coret || 0) : (p.hargaCoret || 0);

            if (typeof updateTieredPricingUI === 'function') {
                updateTieredPricingUI({ ...p, harga: basePrice, grosir: grosirData }, qty);
            }
            
            // Calculate tiered price per unit
            const effectivePricePerUnit = typeof calculateTieredPrice === 'function' ? calculateTieredPrice(basePrice, qty, grosirData) : basePrice;
            
            // Calculate TOTAL prices (unit price × quantity)
            const totalCashPrice = effectivePricePerUnit * qty;
            
            // Calculate gajian price per unit, then multiply by quantity
            const gajianInfo = typeof calculateGajianPrice === 'function' ? calculateGajianPrice(effectivePricePerUnit) : { price: effectivePricePerUnit };
            const totalGajianPrice = gajianInfo.price * qty;
            
            // Update display with TOTAL prices
            updateModalPrices(totalCashPrice, totalGajianPrice, coretPrice * qty);
        };
    }

    // 2. Handle Variations UI
    if (variationContainer) {
        if (p.variations && p.variations.length > 0) {
            variationContainer.classList.remove('hidden');
            const variationList = document.getElementById('modal-variation-list');
            variationList.innerHTML = p.variations.map((v, idx) => `
	                <button type="button" data-action="select-variation" data-index="${idx}" class="variation-btn border-2 border-gray-200 rounded-xl p-3 text-left transition hover:border-green-500 focus:outline-none">
                    <p class="text-xs font-bold text-gray-800">${escapeHtml(v.nama)}</p>
                    <p class="text-[10px] text-green-600 font-bold">Rp${v.harga.toLocaleString('id-ID')}</p>
                    ${v.stok <= 0 ? '<p class="text-[8px] text-red-500 font-bold">Stok Habis</p>' : ''}
                </button>
            `).join('');
            
            // Select first variation by default
            selectVariation(p.variations[0], 0);
        } else {
            variationContainer.classList.add('hidden');
            updateModalPrices(p.harga, p.hargaGajian, p.hargaCoret);
        }
    } else {
        updateModalPrices(p.harga, p.hargaGajian, p.hargaCoret);
    }

    if (priceDateEl) {
        priceDateEl.innerText = `Harga Per Tgl ${new Date().toLocaleDateString('id-ID', {day: '2-digit', month: '2-digit', year: 'numeric'}).replace(/\//g, '-')}`;
    }

    if (badgesEl) {
        badgesEl.innerHTML = `
            <span class="bg-green-100 text-green-700 text-[10px] px-2.5 py-1 rounded-lg font-bold">${escapeHtml(p.category)}</span>
            ${p.stok > 0 ? 
                `<span class="bg-blue-100 text-blue-700 text-[10px] px-2.5 py-1 rounded-lg font-bold">Stok: ${p.stok}</span>` : 
                `<span class="bg-red-100 text-red-700 text-[10px] px-2.5 py-1 rounded-lg font-bold">Stok Habis</span>`
            }
        `;
    }

    // Initialize Image Slider
    const images = p.gambar ? p.gambar.split(',') : [];
    if (typeof initializeSlider === 'function') {
        initializeSlider(images);
    } else if (imageEl) {
        imageEl.src = images.length > 0 ? images[0] : 'https://placehold.co/300x200?text=Produk';
        imageEl.onerror = function() { this.src = 'https://placehold.co/300x200?text=Produk'; };
    }

    if (itemsListEl) {
        const normalizedDescription = String(p.deskripsi || '')
            .replace(/\r\n?/g, '\n')
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n');
        const items = normalizedDescription
            .split('\n')
            .map(i => i.trim())
            .filter(i => i !== '' && !/^isi paket\s*:\s*$/i.test(i))
            .map(i => i.replace(/^[\-•]\s*/, '').trim())
            .filter(i => i !== '');
        const icons = ['🍜', '🍲', '📦', '☕', '🍚', '🍳', '🧂'];
        itemsListEl.innerHTML = items.map((item, idx) => `
            <div class="flex items-center gap-4 bg-gray-50/50 p-3 rounded-xl border border-gray-100/50">
                <span class="text-xl">${icons[idx % icons.length]}</span>
                <span class="text-sm font-medium text-gray-700">•${escapeHtml(item)}</span>
            </div>
        `).join('');
    }

    // 3. Initial UI Update
    if (typeof updateTieredPricingUI === 'function') {
        updateTieredPricingUI(p, 1);
    }

    modal.classList.remove('hidden');
    document.body.classList.add('modal-active');
}

function selectVariation(v, index) {
    selectedVariation = v;
    
    // Update UI for selected button
    document.querySelectorAll('.variation-btn').forEach((btn, i) => {
        if (i === index) {
            btn.classList.add('border-green-500', 'bg-green-50');
            btn.classList.remove('border-gray-200');
        } else {
            btn.classList.remove('border-green-500', 'bg-green-50');
            btn.classList.add('border-gray-200');
        }
    });

    // Update product image if variation has custom image
    if (v.gambar && typeof initializeSlider === 'function') {
        // Re-initialize slider with variant image
        const variantImages = v.gambar.split(',');
        initializeSlider(variantImages);
    }

    // Trigger quantity update to recalculate prices with the new variation
    const qtyInput = document.getElementById('modal-qty');
    if (qtyInput) {
        qtyInput.oninput({ target: qtyInput });
    } else {
        // Fallback if qtyInput is not found
        const gajianInfo = typeof calculateGajianPrice === 'function'
            ? calculateGajianPrice(v.harga)
            : { price: v.harga, daysLeft: 0, markupPercent: 0 };
        updateModalPrices(v.harga, gajianInfo.price, v.harga_coret || 0);
    }
}

function updateModalPrices(cash, gajian, coret) {
    const cashPriceEl = document.getElementById('modal-cash-price');
    const gajianPriceEl = document.getElementById('modal-gajian-price');
    const savingsHighlight = document.getElementById('savings-highlight');
    const savingsAmount = document.getElementById('savings-amount');

    if (cashPriceEl) cashPriceEl.innerText = `Rp${cash.toLocaleString('id-ID')}`;
    if (gajianPriceEl) gajianPriceEl.innerText = `Rp${gajian.toLocaleString('id-ID')}`;

    if (coret > cash) {
        if (savingsHighlight) savingsHighlight.classList.remove('hidden');
        if (savingsAmount) savingsAmount.innerText = `Rp${(coret - cash).toLocaleString('id-ID')}`;
    } else {
        if (savingsHighlight) savingsHighlight.classList.add('hidden');
    }
}

function getModalDescriptionItems(product) {
    const normalizedDescription = String((product && product.deskripsi) || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n');

    return normalizedDescription
        .split('\n')
        .map((item) => String(item || '').trim())
        .filter((item) => item !== '' && !/^isi paket\s*:?\s*$/i.test(item))
        .map((item) => item.replace(/^[\-\*\u2022]+\s*/, '').trim())
        .filter((item) => item !== '');
}

function formatModalCurrency(amount) {
    const value = Number(amount);
    const safeValue = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    return `Rp${safeValue.toLocaleString('id-ID')}`;
}

function getModalPriceDateText() {
    return `Harga per ${new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    })}`;
}

function parseModalWholesaleTiers(value) {
    if (!value) return [];
    try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
}

function getModalSku(product, variation) {
    const directSku = String((variation && variation.sku) || product.sku || '').trim();
    if (directSku) return directSku;

    const baseId = String(product.productId || product.id || product.slug || '').trim();
    if (!baseId) return '-';

    return `SKU-${baseId.slice(-6).toUpperCase()}`;
}

function getModalImageList(product, variation) {
    const preferredSource = (variation && variation.gambar) || product.gambar || '';
    let images = String(preferredSource || '')
        .split(',')
        .map((image) => String(image || '').trim())
        .filter(Boolean);

    if (images.length === 0 && variation && variation.gambar !== product.gambar) {
        images = String(product.gambar || '')
            .split(',')
            .map((image) => String(image || '').trim())
            .filter(Boolean);
    }

    return images.length > 0 ? images : ['https://placehold.co/600x600?text=Produk'];
}

function getModalStockLabel(stock) {
    const safeStock = Math.max(0, parseInt(stock, 10) || 0);
    if (safeStock <= 0) return 'Stok habis';
    if (safeStock <= 5) return `Sisa ${safeStock}`;
    if (safeStock <= 12) return `Stok terbatas (${safeStock})`;
    return `${safeStock} tersedia`;
}

function getModalStockBadgeHtml(stock, product) {
    if (isProductInteractionLocked(product)) {
        return '<span class="detail-modal-badge bg-gray-100 text-gray-700">Produk tidak tersedia</span>';
    }
    const safeStock = Math.max(0, parseInt(stock, 10) || 0);
    if (safeStock <= 0) {
        return '<span class="detail-modal-badge bg-red-100 text-red-700">Stok habis</span>';
    }
    if (safeStock <= 5) {
        return `<span class="detail-modal-badge bg-orange-100 text-orange-700">Sisa ${safeStock}</span>`;
    }
    if (safeStock <= 12) {
        return `<span class="detail-modal-badge bg-amber-100 text-amber-700">Stok terbatas ${safeStock}</span>`;
    }
    return `<span class="detail-modal-badge bg-emerald-100 text-emerald-700">${safeStock} tersedia</span>`;
}

function renderModalDescriptionItems(product) {
    const itemsListEl = document.getElementById('modal-items-list');
    if (!itemsListEl) return;

    const items = getModalDescriptionItems(product);
    const fallbackItems = items.length > 0
        ? items
        : ['Informasi detail produk belum tersedia. Anda tetap bisa langsung menambahkannya ke keranjang.'];

    itemsListEl.innerHTML = fallbackItems.map((item) => `
        <div class="detail-modal-item">
            <span class="detail-modal-item-icon" aria-hidden="true">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" d="M5 13l4 4L19 7"></path>
                </svg>
            </span>
            <span class="detail-modal-item-text">${escapeHtml(item)}</span>
        </div>
    `).join('');
}

function getModalQtyInputs() {
    return [
        document.getElementById('modal-qty'),
        document.getElementById('modal-qty-sticky')
    ].filter(Boolean);
}

function getModalQuantityValue() {
    const inputs = getModalQtyInputs();
    for (let i = 0; i < inputs.length; i += 1) {
        const parsedQty = parseInt(inputs[i].value, 10);
        if (Number.isFinite(parsedQty) && parsedQty > 0) {
            return parsedQty;
        }
    }
    return 1;
}

function setModalQuantityValue(value) {
    const safeQty = Math.max(1, parseInt(value, 10) || 1);
    getModalQtyInputs().forEach((input) => {
        input.value = safeQty;
    });
    return safeQty;
}

function changeModalQuantity(delta) {
    const product = getCurrentModalProduct();
    if (!product) return;

    const maxStock = getCurrentModalMaxStock();
    let nextQty = getModalQuantityValue() + delta;
    if (nextQty < 1) nextQty = 1;

    if (maxStock > 0 && nextQty > maxStock) {
        nextQty = maxStock;
        showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
    }

    setModalQuantityValue(nextQty);
    refreshDetailModal(product);
}

function addCurrentModalProductToCart(event) {
    const product = getCurrentModalProduct();
    if (!product) return;

    const qty = getModalQuantityValue();
    addToCart(product, event, qty);
    closeDetailModal();
}

function buildModalState(product) {
    const quantity = getModalQuantityValue();
    const activeSelection = selectedVariation || product;
    const basePrice = parseInt(activeSelection.harga, 10) || parseInt(product.harga, 10) || 0;
    const coretPrice = parseInt(activeSelection.harga_coret, 10) || parseInt(product.hargaCoret, 10) || 0;
    const grosirData = activeSelection.grosir || product.grosir || '';
    const stock = Math.max(0, parseInt(activeSelection.stok, 10) || 0);
    const effectivePricePerUnit = typeof calculateTieredPrice === 'function'
        ? calculateTieredPrice(basePrice, quantity, grosirData)
        : basePrice;
    const totalCashPrice = effectivePricePerUnit * quantity;
    const gajianInfo = typeof calculateGajianPrice === 'function'
        ? calculateGajianPrice(effectivePricePerUnit)
        : { price: effectivePricePerUnit, daysLeft: 0, markupPercent: 0 };
    const totalGajianPrice = (parseInt(gajianInfo.price, 10) || 0) * quantity;

    return {
        quantity,
        activeSelection,
        basePrice,
        coretPrice,
        grosirData,
        stock,
        effectivePricePerUnit,
        totalCashPrice,
        totalGajianPrice,
        gajianInfo
    };
}

function renderModalBadges(product, modalState) {
    const badgesEl = document.getElementById('modal-badges');
    if (!badgesEl) return;

    const badges = [];
    if (modalState.coretPrice > modalState.basePrice) {
        const percent = Math.round(((modalState.coretPrice - modalState.basePrice) / modalState.coretPrice) * 100);
        badges.push(`<span class="detail-modal-badge bg-rose-100 text-rose-700">Sale ${percent}%</span>`);
    }

    badges.push(`<span class="detail-modal-badge bg-emerald-50 text-emerald-700">${escapeHtml(product.category || product.kategori || 'Produk Pilihan')}</span>`);

    const wholesaleTiers = parseModalWholesaleTiers(modalState.grosirData);
    if (wholesaleTiers.length > 0) {
        badges.push(`<span class="detail-modal-badge bg-cyan-100 text-cyan-700">${wholesaleTiers.length} level grosir</span>`);
    }

    badges.push(getModalStockBadgeHtml(modalState.stock, product));
    badgesEl.innerHTML = badges.join('');
}

function renderModalMeta(product, modalState) {
    const metaListEl = document.getElementById('modal-meta-list');
    if (!metaListEl) return;

    const wholesaleTiers = parseModalWholesaleTiers(modalState.grosirData);
    const rewardPoints = typeof calculateRewardPoints === 'function'
        ? calculateRewardPoints(modalState.totalCashPrice, product.nama)
        : 0;
    const variationName = selectedVariation && selectedVariation.nama
        ? selectedVariation.nama
        : (Array.isArray(product.variations) && product.variations.length > 0 ? 'Belum dipilih' : 'Tidak ada variasi');

    const metaItems = [
        { label: 'Kategori', value: product.category || product.kategori || 'Produk' },
        { label: 'Varian', value: variationName },
        { label: 'SKU', value: getModalSku(product, selectedVariation) },
        { label: 'Stok', value: getModalStockLabel(modalState.stock) },
        { label: 'Reward', value: `+${Math.floor(Number(rewardPoints || 0))} poin (Rp10.000 = 1 poin)` },
        { label: 'Grosir', value: wholesaleTiers.length > 0 ? `${wholesaleTiers.length} level harga` : 'Tidak tersedia' }
    ];

    metaListEl.innerHTML = metaItems.map((item) => `
        <div class="detail-modal-spec-item">
            <p class="detail-modal-spec-label">${escapeHtml(item.label)}</p>
            <p class="detail-modal-spec-value">${escapeHtml(item.value)}</p>
        </div>
    `).join('');
}

function updateModalActionState(product, modalState) {
    const unavailable = isProductInteractionLocked(product) || modalState.stock <= 0;
    const unavailableLabel = isProductInteractionLocked(product) ? 'Tidak tersedia' : 'Stok habis';
    const addCartButtons = [
        document.getElementById('modal-add-cart'),
        document.getElementById('modal-add-cart-sticky')
    ].filter(Boolean);
    const buyNowButtons = [
        document.getElementById('modal-buy-now'),
        document.getElementById('modal-buy-now-sticky')
    ].filter(Boolean);

    setModalQuantityValue(modalState.quantity);

    addCartButtons.forEach((button) => {
        button.disabled = unavailable;
        button.innerHTML = unavailable
            ? unavailableLabel
            : `
                <svg aria-hidden="true" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13l-1.5 4h11.5M9 19.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm10 0a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z"></path>
                </svg>
                Tambah ke keranjang
            `;
    });

    buyNowButtons.forEach((button) => {
        button.disabled = unavailable;
        button.textContent = unavailable ? unavailableLabel : 'Beli sekarang';
    });

    getModalQtyInputs().forEach((input) => {
        input.disabled = unavailable;
    });

    document.querySelectorAll('[data-action="update-modal-qty"], [data-action="update-modal-qty-sticky"]').forEach((button) => {
        button.disabled = unavailable;
    });
}

function syncModalSliderImages(product) {
    const images = getModalImageList(product, selectedVariation);
    if (typeof initializeSlider === 'function') {
        initializeSlider(images);
    }
}

function renderModalRelatedProducts(product) {
    const relatedSection = document.getElementById('modal-related-section');
    const relatedProductsEl = document.getElementById('modal-related-products');
    if (!relatedSection || !relatedProductsEl) return;

    const productId = String(product.productId || product.id || product.sku || product.slug || '').trim();
    const currentCategoryValue = normalizeCategoryLabel(product.category || product.kategori || '');
    const visibleProducts = allProducts.filter((item) => (
        item &&
        String(item.productId || item.id || item.sku || item.slug || '').trim() !== productId &&
        !isProductInteractionLocked(item)
    ));

    const sameCategory = visibleProducts.filter((item) => (
        normalizeCategoryLabel(item.category || item.kategori || '') === currentCategoryValue
    ));
    const fallbackProducts = visibleProducts.filter((item) => (
        normalizeCategoryLabel(item.category || item.kategori || '') !== currentCategoryValue
    ));
    const relatedProducts = sameCategory.concat(fallbackProducts).slice(0, 3);

    if (relatedProducts.length === 0) {
        relatedSection.classList.add('hidden');
        relatedProductsEl.innerHTML = '';
        return;
    }

    relatedProductsEl.innerHTML = relatedProducts.map((item) => {
        const itemImages = getModalImageList(item, null);
        const mainImage = optimizeImageUrl(sanitizeUrl(itemImages[0], 'https://placehold.co/300x300?text=Produk'), 480, 480);
        const stockLabel = getModalStockLabel(item.stok);
        const hasDiscount = item.hargaCoret > item.harga;
        const discountPercent = hasDiscount
            ? Math.round(((item.hargaCoret - item.harga) / item.hargaCoret) * 100)
            : 0;

        return `
            <article class="detail-related-card">
                <div class="detail-related-media">
                    ${hasDiscount ? `<span class="detail-related-badge">${discountPercent}%</span>` : ''}
                    <img src="${mainImage}" alt="Foto produk ${escapeHtml(item.nama)}" loading="lazy" decoding="async" width="300" height="300" data-fallback-src="assets/img/product-placeholder.svg">
                </div>
                <div class="detail-related-body">
                    <p class="detail-related-category">${escapeHtml(item.category || item.kategori || 'Produk')}</p>
                    <h5 class="detail-related-name">${escapeHtml(item.nama)}</h5>
                    <div class="detail-related-price-row">
                        <span class="detail-related-price">${formatModalCurrency(item.harga)}</span>
                        ${hasDiscount ? `<span class="detail-related-price-old">${formatModalCurrency(item.hargaCoret)}</span>` : ''}
                    </div>
                    <div class="detail-related-footer">
                        <span class="detail-related-stock">${escapeHtml(stockLabel)}</span>
                        <button type="button" data-action="show-related-product" data-product-id="${escapeHtml(item.productId)}" class="detail-related-link">
                            Lihat detail
                        </button>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    relatedSection.classList.remove('hidden');
}

function refreshDetailModal(product) {
    if (!product) return;

    const modalState = buildModalState(product);
    const priceDateEl = document.getElementById('modal-price-date');

    if (priceDateEl) {
        const gajianText = modalState.gajianInfo && Number.isFinite(Number(modalState.gajianInfo.daysLeft))
            ? `${getModalPriceDateText()} | jatuh tempo ${modalState.gajianInfo.daysLeft} hari`
            : getModalPriceDateText();
        priceDateEl.textContent = gajianText;
    }

    renderModalBadges(product, modalState);
    renderModalMeta(product, modalState);
    updateModalActionState(product, modalState);
    updateModalPrices(
        modalState.totalCashPrice,
        modalState.totalGajianPrice,
        modalState.coretPrice * modalState.quantity
    );

    if (typeof updateTieredPricingUI === 'function') {
        updateTieredPricingUI({
            ...product,
            harga: modalState.basePrice,
            grosir: modalState.grosirData
        }, modalState.quantity);
    }
}

function setDetailDisclosureState(section, expanded, options = {}) {
    const sectionEl = document.querySelector(`[data-detail-disclosure="${section}"]`);
    if (!sectionEl) return;

    const trigger = sectionEl.querySelector('[data-action="toggle-detail-section"]');
    const content = trigger ? document.getElementById(trigger.getAttribute('aria-controls')) : null;
    if (!trigger || !content) return;

    trigger.setAttribute('aria-expanded', String(expanded));

    const toggle = trigger.querySelector('.detail-modal-disclosure__toggle');
    if (toggle) toggle.textContent = expanded ? '−' : '+';

    if (options.immediate) {
        sectionEl.classList.toggle('is-open', expanded);
        content.hidden = !expanded;
        return;
    }

    if (expanded) {
        content.hidden = false;
        window.requestAnimationFrame(() => sectionEl.classList.add('is-open'));
        return;
    }

    sectionEl.classList.remove('is-open');
    if (content.hidden) return;

    let finished = false;
    const finishCollapse = () => {
        if (finished) return;
        finished = true;
        content.hidden = true;
        content.removeEventListener('transitionend', finishCollapse);
    };
    content.addEventListener('transitionend', finishCollapse);
    window.setTimeout(finishCollapse, 380);
}

function toggleDetailDisclosure(section) {
    const sectionEl = document.querySelector(`[data-detail-disclosure="${section}"]`);
    const trigger = sectionEl?.querySelector('[data-action="toggle-detail-section"]');
    if (!trigger) return;

    setDetailDisclosureState(section, trigger.getAttribute('aria-expanded') !== 'true');
}

function resetDetailDisclosureSections() {
    document.querySelectorAll('[data-detail-disclosure]').forEach((sectionEl) => {
        setDetailDisclosureState(sectionEl.getAttribute('data-detail-disclosure'), false, { immediate: true });
    });
}

function showDetail(p) {
    const resolvedProduct = resolveProductForModal(p);
    if (resolvedProduct) {
        p = resolvedProduct;
    }

    console.log('showDetail called for product:', p.nama);
    const modal = document.getElementById('detail-modal');
    if (!modal) return;

    currentModalProduct = p;
    modal.dataset.productId = String(p.productId || p.id || p.sku || p.slug || '');

    selectedVariation = null;
    const qtyInput = document.getElementById('modal-qty');
    if (qtyInput) {
        setModalQuantityValue(1);
    }

    const nameEl = document.getElementById('modal-product-name');
    const variationContainer = document.getElementById('modal-variation-container');
    const modalContentEl = document.getElementById('modal-product-content');

    if (modalContentEl) {
        modalContentEl.scrollTop = 0;
    }
    resetDetailDisclosureSections();

    if (nameEl) {
        nameEl.textContent = p.nama;
    }

    renderModalDescriptionItems(p);
    renderModalRelatedProducts(p);
    syncModalSliderImages(p);

    if (qtyInput) {
        qtyInput.oninput = (event) => {
            let nextQty = parseInt(event.target.value, 10) || 1;
            if (nextQty < 1) nextQty = 1;

            const maxStock = getCurrentModalMaxStock();
            if (maxStock > 0 && nextQty > maxStock) {
                nextQty = maxStock;
                showToast(`Maksimal stok untuk produk ini: ${maxStock}`);
            }

            event.target.value = nextQty;
            refreshDetailModal(p);
        };
    }

    if (variationContainer) {
        if (Array.isArray(p.variations) && p.variations.length > 0) {
            variationContainer.classList.remove('hidden');
            const variationList = document.getElementById('modal-variation-list');
            if (variationList) {
                variationList.innerHTML = p.variations.map((variation, index) => {
                    const variationStock = Math.max(0, parseInt(variation.stok, 10) || 0);
                    const isDisabled = variationStock <= 0;
                    return `
                        <button
                            type="button"
                            data-action="select-variation"
                            data-index="${index}"
                            ${isDisabled ? 'disabled aria-disabled="true"' : ''}
                            class="variation-btn border-2 border-gray-200 rounded-2xl p-3 text-left transition focus:outline-none ${isDisabled ? 'cursor-not-allowed opacity-50 bg-gray-50' : 'hover:border-green-500 hover:bg-green-50/60'}"
                        >
                            <p class="text-sm font-bold text-gray-800">${escapeHtml(variation.nama)}</p>
                            <div class="mt-2 flex items-center justify-between gap-2">
                                <p class="text-xs text-green-600 font-bold">${formatModalCurrency(variation.harga)}</p>
                                <span class="text-[10px] font-bold ${variationStock > 0 ? 'text-emerald-600' : 'text-red-500'}">
                                    ${variationStock > 0 ? `${variationStock} stok` : 'Stok habis'}
                                </span>
                            </div>
                        </button>
                    `;
                }).join('');
            }

            const firstAvailableIndex = p.variations.findIndex((variation) => (parseInt(variation.stok, 10) || 0) > 0);
            const defaultVariationIndex = firstAvailableIndex >= 0 ? firstAvailableIndex : 0;
            selectVariation(p.variations[defaultVariationIndex], defaultVariationIndex);
        } else {
            variationContainer.classList.add('hidden');
            refreshDetailModal(p);
        }
    } else {
        refreshDetailModal(p);
    }

    modal.classList.remove('hidden');
    document.body.classList.add('modal-active');
}

function selectVariation(v, index) {
    selectedVariation = v;

    document.querySelectorAll('.variation-btn').forEach((button, buttonIndex) => {
        if (buttonIndex === index) {
            button.classList.add('border-green-500', 'bg-green-50');
            button.classList.remove('border-gray-200');
        } else {
            button.classList.remove('border-green-500', 'bg-green-50');
            button.classList.add('border-gray-200');
        }
    });

    if (currentModalProduct) {
        syncModalSliderImages(currentModalProduct);
        refreshDetailModal(currentModalProduct);
    }
}

function updateModalPrices(cash, gajian, coret) {
    const cashPriceEl = document.getElementById('modal-cash-price');
    const gajianPriceEl = document.getElementById('modal-gajian-price');
    const originalPriceEl = document.getElementById('modal-original-price');
    const discountBadgeEl = document.getElementById('modal-discount-badge');
    const savingsHighlight = document.getElementById('savings-highlight');
    const savingsAmount = document.getElementById('savings-amount');

    if (cashPriceEl) cashPriceEl.textContent = formatModalCurrency(cash);
    if (gajianPriceEl) gajianPriceEl.textContent = formatModalCurrency(gajian);

    if (coret > cash) {
        const discountPercent = Math.round(((coret - cash) / coret) * 100);

        if (originalPriceEl) {
            originalPriceEl.textContent = formatModalCurrency(coret);
            originalPriceEl.classList.remove('hidden');
        }
        if (discountBadgeEl) {
            discountBadgeEl.textContent = `${discountPercent}% OFF`;
            discountBadgeEl.classList.remove('hidden');
        }
        if (savingsHighlight) savingsHighlight.classList.remove('hidden');
        if (savingsAmount) savingsAmount.textContent = formatModalCurrency(coret - cash);
    } else {
        if (originalPriceEl) {
            originalPriceEl.textContent = '';
            originalPriceEl.classList.add('hidden');
        }
        if (discountBadgeEl) {
            discountBadgeEl.textContent = '';
            discountBadgeEl.classList.add('hidden');
        }
        if (savingsHighlight) savingsHighlight.classList.add('hidden');
    }
}

function closeDetailModal() {
    const modal = document.getElementById('detail-modal');
    const content = document.getElementById('modal-product-content');
    const skeletonLoader = document.getElementById('slider-skeleton');
    const hasOtherOpenModal = Array.from(document.querySelectorAll('[data-modal]'))
        .some((item) => item !== modal && !item.classList.contains('hidden'));
    if (modal) {
        modal.classList.add('hidden');
        delete modal.dataset.productId;
    }
    if (content) content.scrollTop = 0;
    if (skeletonLoader) skeletonLoader.classList.remove('hidden');
    document.body.classList.toggle('modal-active', hasOtherOpenModal);
    selectedVariation = null;
    currentModalProduct = null;
}

function directOrder(p) {
    if (isProductInteractionLocked(p)) {
        showToast('Produk sedang tidak tersedia saat ini.');
        return;
    }
    if (isStoreClosedNow()) {
        showStoreClosedNotice();
        return;
    }
    proceedDirectOrder(p);
}

function proceedDirectOrder(p) {
    if (isProductInteractionLocked(p)) {
        showToast('Produk sedang tidak tersedia saat ini.');
        return;
    }
    // If product has variations and none selected, show detail
    if (p.variations && p.variations.length > 0 && !selectedVariation) {
        showDetail(p);
        return;
    }

    const itemToAdd = { ...p };
    if (selectedVariation) {
        itemToAdd.selectedVariation = selectedVariation;
        itemToAdd.harga = selectedVariation.harga;
        itemToAdd.sku = selectedVariation.sku;
        itemToAdd.stok = selectedVariation.stok;
        const gajianInfo = typeof calculateGajianPrice === 'function'
            ? calculateGajianPrice(selectedVariation.harga)
            : { price: selectedVariation.harga, daysLeft: 0, markupPercent: 0 };
        itemToAdd.hargaGajian = gajianInfo.price;
    }

    const maxStock = getItemMaxStock(itemToAdd);
    if (maxStock <= 0) {
        showToast('Stok produk habis.');
        return;
    }

    // Get quantity from modal input (default to 1 if not found)
    const requestedQty = getModalQuantityValue();
    const quantity = Math.min(maxStock, Math.max(1, requestedQty));
    if (quantity < requestedQty) {
        showToast(`Qty disesuaikan ke stok maksimal: ${maxStock}`);
    }

    cart = [{ ...itemToAdd, qty: quantity }];
    saveCart();
    updateCartUI();
    openOrderModal();
    selectedVariation = null;
}

function directOrderFromModal() {
    const product = getCurrentModalProduct();
    if (product) {
        directOrder(product);
        closeDetailModal();
    }
}

// ============ STORE CLOSED LOGIC ============
// Satu sumber kebenaran: settings `store_closed` di backend (dibaca lewat
// CONFIG.refreshStoreStatus -> localStorage). Switch admin ON = toko buka
// menulis store_closed=false; publik membaca nilai yang sama di sini.
function isStoreClosedNow() {
    if (typeof CONFIG !== 'undefined' && typeof CONFIG.isStoreClosed === 'function') {
        storeClosed = CONFIG.isStoreClosed();
    }
    return storeClosed === true;
}

function showStoreClosedNotice(showModal = true) {
    checkStoreStatus();
    showToast('Toko sedang tutup dan tidak menerima pesanan. Hubungi WhatsApp 0899-3370-200 untuk informasi.');
    if (showModal) {
        const modal = document.getElementById('store-warning-modal');
        if (modal) modal.classList.remove('hidden');
    }
}

function checkStoreStatus() {
    storeClosed = CONFIG.isStoreClosed();
    document.querySelectorAll('[data-store-closed-notice]').forEach((notice) => {
        notice.classList.toggle('hidden', !storeClosed);
    });
    const banner = document.getElementById('store-closed-banner');
    const header = document.getElementById('main-header');
    
    if (storeClosed) {
        if (banner) banner.classList.remove('hidden');
        if (header) header.style.top = '36px';
        
        // Show modal only once per session
        if (!sessionStorage.getItem('store_closed_modal_shown')) {
            setTimeout(() => {
                document.getElementById('store-closed-modal').classList.remove('hidden');
                sessionStorage.setItem('store_closed_modal_shown', 'true');
            }, 1000);
        }
    } else {
        if (banner) banner.classList.add('hidden');
        if (header) header.style.top = '0';
    }
}

function closeStoreClosedModal() {
    document.getElementById('store-closed-modal').classList.add('hidden');
}

// Kompatibilitas pemanggil lama: saat toko tutup tidak ada jalur "lanjutkan
// pesanan"; tampilkan pemberitahuan saja.
function showStoreWarning() {
    showStoreClosedNotice();
}

function closeStoreWarningModal() {
    document.getElementById('store-warning-modal').classList.add('hidden');
}

function openOrderModal() {
    if (isStoreClosedNow()) {
        showStoreClosedNotice(false);
        return;
    }
    // Checkout tamu: login opsional, tidak menghalangi pemesanan.
    const guestNotice = document.getElementById('guest-checkout-notice');
    if (guestNotice) guestNotice.classList.toggle('hidden', Boolean(getStoredLoggedInUser()));
    if (Array.isArray(allProducts) && allProducts.length > 0) {
        syncCartWithStockLimits();
    }
    if (cart.length === 0) {
        showToast('Keranjang kosong atau produk sedang tidak tersedia untuk dipesan.');
        return;
    }

    // Ambil pilihan dari Cart sebelum modal keranjang ditutup karena kontrolnya
    // akan diatur ulang ke opsi antar saat Cart dibuka kembali.
    const cartShipOption = document.querySelector('input[name="cart-ship-option"]:checked');
    const selectedShipMethod = cartShipOption?.value === 'pickup' ? 'Ambil Ditempat' : 'Antar Kerumah';
    closeCartModal();

    // Modal Order tidak menampilkan opsi metode penerimaan; nilai dari Cart
    // disimpan untuk perhitungan ongkir, ringkasan, dan data pesanan.
    const orderShipMethod = document.getElementById('order-ship-method');
    if (orderShipMethod) {
        orderShipMethod.value = selectedShipMethod;
    }

    resetOrderValidationState();
    syncPaylaterAvailability();
    prefillCustomerInfo();
    updateOrderTotal();
    updateOrderCTAState();
    const modal = document.getElementById('order-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');
    }
}

function prefillCustomerInfo() {
    const nameEl = document.getElementById('customer-name');
    const phoneEl = document.getElementById('customer-phone');
    if (!nameEl || !phoneEl) return;

    const addressElEarly = document.getElementById('customer-address');
    if (addressElEarly && !addressElEarly.value.trim()) {
        const savedAddress = getSelectedDeliveryAddress();
        if (savedAddress && savedAddress.detail) addressElEarly.value = savedAddress.detail;
    }

    const user = getStoredLoggedInUser();
    if (!user) return;

    const savedName = (user.nama || '').trim();
    const savedPhone = normalizePhoneNumber(user.whatsapp || user.phone || '');

    if (!nameEl.value.trim() && savedName) {
        nameEl.value = savedName;
    }
    if (!phoneEl.value.trim() && savedPhone) {
        phoneEl.value = savedPhone;
    }
    const addressEl = document.getElementById('customer-address');
    if (addressEl && !addressEl.value.trim()) {
        const saved = getSelectedDeliveryAddress();
        if (saved && saved.detail) addressEl.value = saved.detail;
    }
}

function closeOrderModal() {
    const modal = document.getElementById('order-modal');
    if (modal) {
        modal.classList.add('hidden');
        document.body.classList.remove('modal-active');
    }
    resetOrderValidationState();
}

const DEFAULT_PICKUP_ADDRESS = 'Jl. Raya Ciruas, Kaserangan, Kota Serang';

const SHIPPING_METHOD_META = {
    'Antar Nikomas': {
        label: 'Diantar Nikomas',
        areaLabel: 'Gratis ongkir radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan',
        fee: 0,
        showLocationField: false,
        showDeliveryUI: false,
        showPickupUI: false,
        includeLocationLink: false,
        locationLabel: 'Gratis ongkir radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan'
    },
    'Antar Kerumah': {
        label: 'Diantar ke rumah',
        areaLabel: 'Gratis ongkir radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan',
        fee: 0,
        showLocationField: true,
        showDeliveryUI: true,
        showPickupUI: false,
        includeLocationLink: true,
        locationLabel: 'Gratis ongkir radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan'
    },
    'Ambil Ditempat': {
        label: 'Ambil di toko',
        areaLabel: DEFAULT_PICKUP_ADDRESS,
        fee: 0,
        showLocationField: true,
        showDeliveryUI: false,
        showPickupUI: true,
        includeLocationLink: false,
        locationLabel: DEFAULT_PICKUP_ADDRESS
    }
};

const PAYMENT_METHOD_META = {
    'Cash / Transfer': {
        label: 'Tunai/COD',
        sheetCode: 'cash'
    },
    'QRIS': {
        label: 'QRIS',
        sheetCode: 'qris'
    },
    'Bayar Gajian': {
        label: 'Bayar Gajian [CONTOH]',
        sheetCode: 'gajian'
    },
    'PayLater': {
        label: 'PayLater [CONTOH]',
        sheetCode: 'paylater'
    }
};

function formatOrderCurrency(amount) {
    return `Rp${Number(amount || 0).toLocaleString('id-ID')}`;
}

const SHIPPING_FEE_CONFIRM_TEXT = 'Dihitung saat konfirmasi WhatsApp (gratis radius 500 meter Kota Serang, min. belanja Rp50.000)';

function formatShippingFeeText(amount, shipMethod) {
    // Keputusan RIDO: ongkir tidak memakai nominal karangan. Total perkiraan
    // = subtotal; ongkir final dikonfirmasi toko via WhatsApp.
    if (String(shipMethod || '').trim() === 'Ambil Ditempat') {
        return 'Rp0 (ambil di toko)';
    }
    return SHIPPING_FEE_CONFIRM_TEXT;
}

function getSelectedShipMethodValue() {
    const shipEl = document.getElementById('order-ship-method');
    return shipEl ? String(shipEl.value || '').trim() : 'Antar Kerumah';
}

function getShippingMethodMeta(shipMethod) {
    const key = String(shipMethod || '').trim();
    if (Object.prototype.hasOwnProperty.call(SHIPPING_METHOD_META, key)) {
        return SHIPPING_METHOD_META[key];
    }
    return {
        label: key,
        areaLabel: '',
        fee: 0,
        showLocationField: false,
        showDeliveryUI: false,
        showPickupUI: false,
        includeLocationLink: false,
        locationLabel: ''
    };
}

function getSelectedDeliveryAddress() {
    const addresses = getStoredAddresses();
    const selectedIndex = parseInt(localStorage.getItem('selected_address_index') || '0', 10);
    const selectedAddress = addresses[selectedIndex];

    if (selectedAddress && selectedAddress.detail) {
        return {
            label: String(selectedAddress.label || 'Alamat pengiriman').trim(),
            recipient: String(selectedAddress.name || 'Penerima').trim(),
            detail: String(selectedAddress.detail || '').trim(),
            note: String(selectedAddress.note || '').trim()
        };
    }

    const user = (typeof getStoredLoggedInUser === 'function') ? getStoredLoggedInUser() : null;
    return {
        label: 'Alamat pengiriman',
        recipient: String((user && (user.name || user.full_name || user.fullname || user.nama)) || localStorage.getItem('cart_recipient_name') || 'Penerima').trim(),
        detail: String((user && (user.alamat || user.address || user.delivery_address || user.alamat_pengiriman)) || localStorage.getItem('cart_delivery_address') || '').trim(),
        note: String((user && (user.catatan_alamat || user.address_note)) || localStorage.getItem('cart_address_note') || '').trim()
    };
}

function closeDeliveryAddressConfirmation() {
    const modal = document.getElementById('delivery-address-confirmation-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    const visibleModals = Array.from(document.querySelectorAll('[data-modal]')).filter((item) => !item.classList.contains('hidden'));
    if (visibleModals.length === 0) document.body.classList.remove('modal-active');
}

function openDeliveryAddressConfirmation(address) {
    const modal = document.getElementById('delivery-address-confirmation-modal');
    if (!modal) return;

    const labelEl = document.getElementById('delivery-address-confirm-label');
    const recipientEl = document.getElementById('delivery-address-confirm-recipient');
    const detailEl = document.getElementById('delivery-address-confirm-detail');
    const noteEl = document.getElementById('delivery-address-confirm-note');
    if (labelEl) labelEl.textContent = address.label || 'Alamat pengiriman';
    if (recipientEl) recipientEl.textContent = address.recipient || 'Penerima';
    if (detailEl) detailEl.textContent = address.detail || 'Belum ada alamat pengiriman';
    if (noteEl) {
        noteEl.textContent = address.note || '';
        noteEl.classList.toggle('hidden', !address.note);
    }

    modal.classList.remove('hidden');
    document.body.classList.add('modal-active');
    if (!modal.dataset.backdropInit) {
        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeDeliveryAddressConfirmation();
        });
        modal.dataset.backdropInit = 'true';
    }
    window.setTimeout(() => document.getElementById('confirm-delivery-address-btn')?.focus(), 0);
}

function openCartAddressEditorFromConfirmation() {
    closeDeliveryAddressConfirmation();
    closeOrderModal();
    openCartModal();
    window.setTimeout(() => openLocationPickerModal(), 0);
}

function confirmDeliveryAddressAndSend() {
    closeDeliveryAddressConfirmation();
    sendToWA(true);
}

function getOrderSubmitButton() {
    return document.getElementById('send-order-btn') || document.querySelector('[data-action="send-wa"]');
}

function setOrderSubmitLoading(isLoading) {
    const sendButton = getOrderSubmitButton();
    if (!sendButton) return;

    if (!sendButton.dataset.idleMarkup) sendButton.dataset.idleMarkup = sendButton.innerHTML;
    sendButton.disabled = Boolean(isLoading);
    sendButton.setAttribute('aria-busy', isLoading ? 'true' : 'false');
    sendButton.classList.toggle('is-submitting', Boolean(isLoading));
    sendButton.classList.toggle('opacity-75', Boolean(isLoading));
    sendButton.classList.toggle('cursor-not-allowed', Boolean(isLoading));
    if (isLoading) {
        sendButton.innerHTML = '<span class="order-submit-spinner" aria-hidden="true"></span><span>Memproses pesanan...</span>';
    } else {
        sendButton.innerHTML = sendButton.dataset.idleMarkup;
    }
}

function getPaymentMethodMeta(payMethod) {
    const key = String(payMethod || '').trim();
    if (Object.prototype.hasOwnProperty.call(PAYMENT_METHOD_META, key)) {
        return PAYMENT_METHOD_META[key];
    }
    return {
        label: key,
        sheetCode: 'cash'
    };
}

let orderValidationTouched = {
    name: false,
    phone: false,
    address: false,
    payment: false
};

function setOrderInputErrorState(inputId, errorId, message) {
    const inputEl = document.getElementById(inputId);
    const errorEl = document.getElementById(errorId);
    const hasError = Boolean(message);

    if (inputEl) {
        inputEl.classList.toggle('border-red-300', hasError);
        inputEl.classList.toggle('bg-red-50', hasError);
        inputEl.setAttribute('aria-invalid', hasError ? 'true' : 'false');
    }
    if (errorEl) {
        errorEl.textContent = hasError ? String(message) : '';
        errorEl.classList.toggle('hidden', !hasError);
    }
}

function setOrderGroupErrorState(errorId, message) {
    const errorEl = document.getElementById(errorId);
    if (!errorEl) return;
    errorEl.textContent = message ? String(message) : '';
    errorEl.classList.toggle('hidden', !message);
}

function resetOrderValidationUI() {
    setOrderInputErrorState('customer-name', 'customer-name-error', '');
    setOrderInputErrorState('customer-phone', 'customer-phone-error', '');
    setOrderInputErrorState('customer-address', 'customer-address-error', '');
    setOrderGroupErrorState('payment-method-error', '');
}

function resetOrderValidationState() {
    orderValidationTouched = {
        name: false,
        phone: false,
        address: false,
        payment: false
    };
    resetOrderValidationUI();
}

function markOrderFieldTouched(fieldKey) {
    if (!fieldKey) return;
    if (Object.prototype.hasOwnProperty.call(orderValidationTouched, fieldKey)) {
        orderValidationTouched[fieldKey] = true;
    }
}

function getOrderNameValidationMessage(name) {
    const trimmedName = String(name || '').trim();
    if (!trimmedName) return 'Nama lengkap wajib diisi.';

    const nameWithoutSpaces = trimmedName.replace(/\s/g, '');
    if (nameWithoutSpaces.length < 4) {
        return 'Masukkan nama lengkap minimal 4 karakter.';
    }

    const nameLower = nameWithoutSpaces.toLowerCase();
    const invalidNamePatterns = [
        /^(.)\1{3,}$/,
        /^(.{2})\1{2,}$/,
        /^(.{3})\1{2,}$/,
        /^([a-z])([a-z])\1\2{2,}$/
    ];

    for (const pattern of invalidNamePatterns) {
        if (pattern.test(nameLower)) {
            return 'Masukkan nama lengkap yang valid, bukan huruf berulang.';
        }
    }

    return '';
}

function getOrderPhoneValidationMessage(phone) {
    const rawPhone = String(phone || '').trim();
    if (!rawPhone) return 'Nomor WhatsApp wajib diisi.';

    const cleanPhone = normalizePhoneNumber(rawPhone);
    if (!cleanPhone) {
        return 'Masukkan nomor WhatsApp Indonesia yang valid (08xxxxxxxxxx, 10-13 digit).';
    }

    const invalidPatterns = [
        /^(\d)\1{9,}$/,
        /^08(\d)\1{7,}$/,
        /^(\d{2})\1{4,}$/,
        /^(\d{3})\1{3,}$/
    ];

    for (const pattern of invalidPatterns) {
        if (pattern.test(cleanPhone)) {
            return 'Masukkan nomor WhatsApp yang valid.';
        }
    }

    return '';
}

function getOrderAddressValidationMessage(address, shipMethod) {
    if (shipMethod !== 'Antar Kerumah') return '';
    const trimmed = String(address || '').trim();
    if (!trimmed) return 'Alamat pengiriman wajib diisi.';
    if (trimmed.length < 10) return 'Alamat pengiriman terlalu singkat; tulis jalan, nomor rumah, dan area.';
    return '';
}

function getOrderFormValidationState() {
    const nameEl = document.getElementById('customer-name');
    const phoneEl = document.getElementById('customer-phone');
    const payMethod = getSelectedPayMethodValue();
    const addressEl = document.getElementById('customer-address');
    const errors = {
        name: '',
        phone: '',
        address: '',
        payment: ''
    };

    errors.name = getOrderNameValidationMessage(nameEl ? nameEl.value : '');
    errors.phone = getOrderPhoneValidationMessage(phoneEl ? phoneEl.value : '');
    errors.address = getOrderAddressValidationMessage(addressEl ? addressEl.value : '', getSelectedShipMethodValue());

    if (!payMethod) {
        errors.payment = 'Pilih metode pembayaran terlebih dahulu.';
    } else if (payMethod === 'PayLater') {
        if (paylaterCheckoutState && paylaterCheckoutState.loading) {
            errors.payment = 'Tunggu pengecekan PayLater selesai.';
        } else if (!paylaterCheckoutState || !paylaterCheckoutState.eligible) {
            errors.payment = (paylaterCheckoutState && paylaterCheckoutState.message) || 'PayLater belum memenuhi syarat untuk pesanan ini.';
        }
    }

    const order = ['name', 'phone', 'address', 'payment'];
    const firstInvalidField = order.find((field) => Boolean(errors[field])) || '';

    return {
        errors: errors,
        firstInvalidField: firstInvalidField,
        isValid: !firstInvalidField
    };
}

function applyOrderValidationState(validationState, options) {
    const settings = options || {};
    const showInlineErrors = Boolean(settings.showInlineErrors || settings.forceShowAllErrors);
    const forceShowAllErrors = Boolean(settings.forceShowAllErrors);
    const shouldShow = (fieldKey) => showInlineErrors && (forceShowAllErrors || orderValidationTouched[fieldKey]);

    setOrderInputErrorState(
        'customer-name',
        'customer-name-error',
        shouldShow('name') ? validationState.errors.name : ''
    );
    setOrderInputErrorState(
        'customer-phone',
        'customer-phone-error',
        shouldShow('phone') ? validationState.errors.phone : ''
    );
    setOrderInputErrorState(
        'customer-address',
        'customer-address-error',
        shouldShow('address') ? validationState.errors.address : ''
    );
    setOrderGroupErrorState(
        'payment-method-error',
        shouldShow('payment') ? validationState.errors.payment : ''
    );
}

function focusOrderField(fieldKey) {
    let target = null;

    if (fieldKey === 'name') {
        target = document.getElementById('customer-name');
    } else if (fieldKey === 'phone') {
        target = document.getElementById('customer-phone');
    } else if (fieldKey === 'address') {
        target = document.getElementById('customer-address');
    } else if (fieldKey === 'payment') {
        target = document.querySelector('input[name="pay-method"]:checked') || document.querySelector('input[name="pay-method"]');
    }

    if (target && typeof target.focus === 'function') {
        target.focus();
    }
}

function getOrderItemsForPayMethod(payMethod) {
    const selectedPayMethod = String(payMethod || '').trim();
    const isGajian = selectedPayMethod === 'Bayar Gajian';

    return cart
        .filter((item) => {
            if (isCartItemUnavailable(item)) return false;
            if ((parseInt(item.qty, 10) || 0) < 1) return false;
            const stockSource = item.selectedVariation || item;
            const knownStock = parseInt(stockSource && stockSource.stok, 10);
            return !(Number.isFinite(knownStock) && knownStock <= 0);
        })
        .map((item) => {
        const basePrice = isGajian ? item.hargaGajian : item.harga;
        const effectivePrice = calculateTieredPrice(basePrice, item.qty, item.grosir);
        const itemTotal = effectivePrice * item.qty;
        const itemPoints = calculateRewardPoints(item.harga, item.nama) * item.qty;

        return {
            item: item,
            qty: item.qty,
            basePrice: basePrice,
            effectivePrice: effectivePrice,
            itemTotal: itemTotal,
            isGrosir: effectivePrice < basePrice,
            itemPoints: itemPoints
        };
        });
}

function getOrderSnapshot(payMethod, shipMethod) {
    const items = getOrderItemsForPayMethod(payMethod);
    const shipMeta = getShippingMethodMeta(shipMethod);
    const paymentMeta = getPaymentMethodMeta(payMethod);
    const subtotal = items.reduce((sum, entry) => sum + entry.itemTotal, 0);
    const shippingFee = Number(shipMeta.fee || 0);
    const total = subtotal + shippingFee;
    const totalQty = items.reduce((sum, entry) => sum + (parseInt(entry.qty, 10) || 0), 0);
    const totalPoints = items.reduce((sum, entry) => sum + entry.itemPoints, 0);

    return {
        items: items,
        shipMethod: shipMethod,
        shipMeta: shipMeta,
        paymentMeta: paymentMeta,
        subtotal: subtotal,
        shippingFee: shippingFee,
        total: total,
        totalQty: totalQty,
        totalPoints: totalPoints
    };
}

function renderOrderSummary() {
    const summaryEl = document.getElementById('order-summary');
    const photosEl = document.getElementById('order-summary-photos');
    const detailContentEl = document.getElementById('order-detail-content');
    
    if (!summaryEl || !photosEl) return;
    
    const payMethod = getSelectedPayMethodValue();
    const shipMethod = getSelectedShipMethodValue();
    const snapshot = getOrderSnapshot(payMethod, shipMethod);
    
    // Update order summary title with total quantity
    const titleEl = document.getElementById('order-summary-title-text');
    if (titleEl) {
        if (!snapshot.items.length) {
            titleEl.textContent = 'Ringkasan Pesanan';
        } else {
            titleEl.textContent = `Ringkasan Pesanan ( ${snapshot.totalQty} Produk )`;
        }
    }
    
    if (!snapshot.items.length) {
        summaryEl.innerHTML = '<p class="text-sm text-gray-500">Keranjang Anda masih kosong.</p>';
        photosEl.innerHTML = '';
        return;
    }

    // Render Photos Gallery (max 4 per row, with +N for overflow)
    const maxVisible = 4;
    const items = snapshot.items;
    let photosHtml = '';
    
    items.slice(0, maxVisible).forEach((entry, idx) => {
        const item = entry.item;
        const isLastVisible = idx === maxVisible - 1 && items.length > maxVisible;
        
        const images = item.gambar ? item.gambar.split(',') : [];
        let mainImage = images[0] || 'https://placehold.co/100x100?text=Produk';
        if (item.selectedVariation && item.selectedVariation.gambar) {
            mainImage = item.selectedVariation.gambar;
        }
        const safeImage = sanitizeUrl(mainImage, 'https://placehold.co/100x100?text=Produk');

        photosHtml += `
            <div class="relative w-12 h-12 rounded-lg border border-gray-200 overflow-hidden bg-white">
                <img src="${safeImage}" alt="Foto produk ${escapeHtml(item.nama)}" loading="lazy" decoding="async" width="400" height="400" data-fallback-src="assets/img/product-placeholder.svg" class="w-full h-full object-cover">
                ${isLastVisible ? `
                    <div class="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-xs font-bold">
                        +${items.length - (maxVisible - 1)}
                    </div>
                ` : ''}
            </div>
        `;
    });
    photosEl.innerHTML = photosHtml;

    // Render Hidden Summary for script compatibility
    summaryEl.innerHTML = snapshot.items.map((entry) => {
        const item = entry.item;
        return `<div class="flex justify-between items-center py-1">
                    <span>${escapeHtml(item.nama)} (x${item.qty})</span>
                    <span>${formatOrderCurrency(entry.itemTotal)}</span>
                </div>`;
    }).join('');

    // Prepare Detail Content
    if (detailContentEl) {
        detailContentEl.innerHTML = snapshot.items.map((entry) => {
            const item = entry.item;
            const images = item.gambar ? item.gambar.split(',') : [];
            let mainImage = images[0] || 'https://placehold.co/100x100?text=Produk';
            if (item.selectedVariation && item.selectedVariation.gambar) {
                mainImage = item.selectedVariation.gambar;
            }
            const safeImage = sanitizeUrl(mainImage, 'https://placehold.co/100x100?text=Produk');

            return `
                <div class="flex gap-3 items-center border-b border-gray-100 pb-3 last:border-0">
                    <img src="${safeImage}" class="w-16 h-16 rounded-lg object-cover border border-gray-100" alt="Foto produk ${escapeHtml(item.nama)}" loading="lazy" decoding="async" width="64" height="64" data-fallback-src="assets/img/product-placeholder.svg">
                    <div class="flex-1 min-w-0">
                        <p class="font-bold text-gray-800 text-sm truncate">${escapeHtml(item.nama)}${item.selectedVariation ? ' (' + escapeHtml(item.selectedVariation.nama) + ')' : ''}</p>
                        <p class="text-xs text-gray-500">${item.qty} x ${formatOrderCurrency(entry.effectivePrice)}</p>
                        <div class="flex items-center gap-2 mt-1">
                            <span class="text-[10px] text-amber-600 font-bold flex items-center gap-1">
                                <svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"></path></svg>
                                +${entry.itemPoints.toFixed(1)} Poin
                            </span>
                            ${entry.isGrosir ? '<span class="bg-green-100 text-green-700 text-[8px] px-1 rounded font-bold">Harga Grosir</span>' : ''}
                        </div>
                    </div>
                    <div class="text-right">
                        <p class="font-bold text-green-700 text-sm">${formatOrderCurrency(entry.itemTotal)}</p>
                    </div>
                </div>
            `;
        }).join('');
    }
}

function toggleOrderDetailModal() {
    const modal = document.getElementById('order-detail-modal');
    if (modal) {
        const isOpening = modal.classList.contains('hidden');
        modal.classList.toggle('hidden');
        if (isOpening) {
            modal.focus();
            // Ensure it's on top of other modals
            modal.style.zIndex = '10000';
        }
    }
}

function startNotificationLoop() {
    // Dilarang menampilkan notifikasi pembelian palsu (nama/produk acak
    // pembelian acak). Hanya notifikasi nyata dari backend yang boleh
    // tampil; loop contoh lama dinonaktifkan.
    if (homepageNotificationTimer) window.clearInterval(homepageNotificationTimer);
    homepageNotificationTimer = null;
}

function showNotification(text) {
    const toast = document.createElement('div');
    toast.className = 'fixed bottom-24 left-4 bg-white/90 backdrop-blur shadow-lg rounded-xl p-3 flex items-center gap-3 border border-green-100 z-50 animate-bounce';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    toast.innerHTML = `
            <div class="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center text-green-600">
                <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M10 2a8 8 0 100 16 8 8 0 000-16zm1 11H9v-2h2v2zm0-4H9V5h2v4z"></path></svg>
            </div>
        <p class="text-xs font-medium text-gray-700">${escapeHtml(text)}</p>
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 5000);
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    initializeCategoryPageShell();
    fetchProducts();
    fetchTukarPoin();

    // Product card event delegation
    const productGrid = document.getElementById('product-grid');
    if (productGrid) {
        productGrid.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action]');
            if (!actionEl || actionEl.disabled) return;

            const action = actionEl.getAttribute('data-action');
            const productId = actionEl.getAttribute('data-product-id') ||
                actionEl.closest('[data-product-id]')?.getAttribute('data-product-id');
            const product = findProductById(productId);
            if (isProductInteractionLocked(product)) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }

            switch (action) {
                case 'show-detail':
                    if (product) { rememberRecentlyViewed(product); showDetail(product); }
                    break;
                case 'quick-view':
                    if (product) { event.stopPropagation(); openQuickView(product); }
                    break;
                case 'close-quick-view':
                    closeQuickView();
                    break;
                case 'add-to-cart':
                    if (product) addToCart(product, event);
                    break;
                case 'update-product-card-qty': {
                    const delta = parseInt(actionEl.getAttribute('data-delta'), 10);
                    if (productId && !Number.isNaN(delta)) updateProductCardQty(productId, delta);
                    break;
                }
                case 'direct-order':
                    if (product) directOrder(product);
                    break;
                default:
                    break;
            }
        });
    }

    document.addEventListener('click', (event) => {
        const actionEl = event.target.closest('[data-action="quick-view"], [data-action="close-quick-view"], [data-action="share-product"], #quick-view-content [data-action="show-detail"], #quick-view-content [data-action="add-to-cart"]');
        if (!actionEl) return;
        const action = actionEl.getAttribute('data-action');
        if (action === 'close-quick-view') return closeQuickView();
        const product = findProductById(actionEl.getAttribute('data-product-id'));
        if (!product) return;
        if (action === 'quick-view') openQuickView(product);
        if (action === 'share-product') shareP3Product(product);
        if (action === 'show-detail') { closeQuickView(); showDetail(product); }
        if (action === 'add-to-cart') { addToCart(product, event); closeQuickView(); }
    });

    document.getElementById('quick-view-modal')?.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeQuickView();
    });

    // Category filters delegation
    const categoryFilters = document.getElementById('category-filters');
    if (categoryFilters) {
        categoryFilters.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action="set-category"]');
            if (!actionEl) return;
            const category = actionEl.getAttribute('data-category');
            if (category) setCategory(category);
        });
    }

    document.querySelectorAll('[data-action="open-category-sheet"]').forEach((trigger) => {
        trigger.addEventListener('click', (event) => {
            event.preventDefault();
            openCategoryFilterSheet();
        });
    });

    const categorySheet = document.getElementById('category-sheet');
    if (categorySheet) {
        categorySheet.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action]');
            if (!actionEl) return;

            const action = actionEl.getAttribute('data-action');
            if (action === 'close-category-sheet') {
                event.preventDefault();
                closeCategoryFilterSheet();
                return;
            }
            if (action === 'set-category') {
                const category = actionEl.getAttribute('data-category');
                if (category) setCategory(category);
            }
        });
    }

    document.addEventListener('click', (event) => {
        if (!event.target.closest('[data-action="reset-catalog"]')) return;
        ['search-input', 'search-input-header', 'category-product-search'].forEach((id) => {
            const input = document.getElementById(id);
            if (input) input.value = '';
        });
        closeSearchSuggestions();
        if (categoryPageMode) filterProducts();
        else setCategory('Semua');
    });

    const sortSelect = document.getElementById('catalog-sort');
    if (sortSelect) {
        sortSelect.addEventListener('change', () => {
            currentSort = sortSelect.value || 'relevan';
            filterProducts();
        });
    }

    renderHeaderCategoryMenu();
    syncHeaderAuthState();

    const headerCategoryTrigger = document.getElementById('header-category-trigger');
    if (headerCategoryTrigger) {
        headerCategoryTrigger.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleHeaderCategoryMenu();
        });
    }

    const headerAccountTrigger = document.getElementById('header-account-trigger');
    if (headerAccountTrigger) {
        headerAccountTrigger.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleHeaderAccountMenu();
        });
    }

    const headerNotificationTrigger = document.getElementById('header-notification-trigger');
    if (headerNotificationTrigger) {
        headerNotificationTrigger.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleHeaderNotificationDropdown();
        });
    }

    const headerNotificationDropdown = document.getElementById('header-notification-dropdown');
    if (headerNotificationDropdown) {
        headerNotificationDropdown.addEventListener('click', (event) => {
            event.stopPropagation();

            const openTrigger = event.target.closest('[data-action="open-header-notification"]');
            if (openTrigger) {
                const notificationId = String(openTrigger.getAttribute('data-id') || '').trim();
                openHeaderNotificationDetailModal(notificationId);
                return;
            }

            const markAllTrigger = event.target.closest('[data-action="mark-all-header-notifications-read"]');
            if (markAllTrigger) {
                markAllHeaderNotificationsAsRead();
                return;
            }

            const viewAllTrigger = event.target.closest('[data-action="view-all-header-notifications"]');
            if (viewAllTrigger) {
                closeHeaderNotificationDropdown();
                openHeaderNotifications();
            }
        });
    }

    window.addEventListener('resize', applyHeaderNotificationDropdownViewportLimit);

    const headerNotificationDetailModal = document.getElementById('header-notification-detail-modal');
    if (headerNotificationDetailModal) {
        headerNotificationDetailModal.addEventListener('click', (event) => {
            if (event.target === headerNotificationDetailModal) {
                closeHeaderNotificationDetailModal();
                return;
            }

            const closeTrigger = event.target.closest('[data-action="close-header-notification-detail"]');
            if (closeTrigger) {
                closeHeaderNotificationDetailModal();
                return;
            }

            const actionTrigger = event.target.closest('[data-action="header-notification-detail-action"]');
            if (actionTrigger) {
                runHeaderNotificationDetailAction();
            }
        });
    }

    const orderTrackingModal = document.getElementById('order-tracking-modal');
    if (orderTrackingModal) {
        orderTrackingModal.addEventListener('click', (event) => {
            if (event.target === orderTrackingModal) {
                closeHeaderOrderTrackingModal();
                return;
            }

            const closeTrigger = event.target.closest('[data-action="close-order-tracking"]');
            if (closeTrigger) {
                closeHeaderOrderTrackingModal();
            }
        });
    }

    const headerAccountMenu = document.getElementById('header-account-menu');
    if (headerAccountMenu) {
        headerAccountMenu.addEventListener('click', (event) => {
            const logoutTrigger = event.target.closest('#header-account-logout');
            if (logoutTrigger) {
                event.preventDefault();
                handleHeaderAccountLogout();
                return;
            }

            const closeTrigger = event.target.closest('[data-close-account-menu="true"]');
            if (closeTrigger) {
                closeHeaderAccountMenu();
            }
        });
    }

    const headerCategoryList = document.getElementById('header-category-list');
    if (headerCategoryList) {
        headerCategoryList.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action="set-header-category"]');
            if (!actionEl) return;
            const category = actionEl.getAttribute('data-category');
            if (category) {
                setCategory(category);
            }
        });
    }

    const headerSearchSubmit = document.getElementById('header-search-submit');
    if (headerSearchSubmit) {
        headerSearchSubmit.addEventListener('click', () => {
            filterProducts();
            closeSearchSuggestions();
            const target = getPaginationScrollAnchor();
            if (target) {
                window.scrollTo({
                    top: getPaginationScrollTop(target),
                    behavior: 'smooth'
                });
            }
        });
    }

    window.addEventListener('pageshow', syncHeaderAuthState);
    window.addEventListener('storage', syncHeaderAuthState);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            syncHeaderAuthState();
        }
    });

    // Pagination delegation
    const pagination = document.getElementById('pagination-container');
    if (pagination) {
        pagination.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action="change-page"]');
            if (!actionEl || actionEl.disabled) return;
            const page = parseInt(actionEl.getAttribute('data-page'), 10);
            if (!Number.isNaN(page)) changePage(page);
        });
    }

    // Add event listener for detail modal add to cart button
    const modalAddCartBtn = document.getElementById('modal-add-cart');
    if (modalAddCartBtn) {
        modalAddCartBtn.addEventListener('click', (event) => {
            addCurrentModalProductToCart(event);
        });
    }

    const orderModal = document.getElementById('order-modal');
    if (orderModal) {
        const orderInputs = orderModal.querySelectorAll(
            'input[name="pay-method"], #customer-name, #customer-phone, #customer-address'
        );
        orderInputs.forEach((input) => {
            const eventName = input.type === 'radio' ? 'change' : 'input';
            input.addEventListener(eventName, () => {
                if (input.id === 'customer-name') {
                    markOrderFieldTouched('name');
                } else if (input.id === 'customer-phone') {
                    markOrderFieldTouched('phone');
                } else if (input.id === 'customer-address') {
                    markOrderFieldTouched('address');
                } else if (input.name === 'pay-method') {
                    markOrderFieldTouched('payment');
                }
                updateOrderCTAState({ showInlineErrors: true });
            });
        });
        const phoneInput = document.getElementById('customer-phone');
        if (phoneInput) {
            phoneInput.addEventListener('input', () => {
                if (isPaylaterSelected()) refreshPaylaterCheckoutState();
            });
        }
        const paylaterTenorEl = document.getElementById('paylater-tenor');
        if (paylaterTenorEl) {
            paylaterTenorEl.addEventListener('change', () => {
                if (isPaylaterSelected()) refreshPaylaterCheckoutState(true);
            });
        }
        syncPaylaterAvailability();
        updateOrderCTAState();
    }

    // Modal variation delegation
    const detailModal = document.getElementById('detail-modal');
    if (detailModal) {
        detailModal.addEventListener('click', (event) => {
            if (event.target === detailModal) {
                closeDetailModal();
                return;
            }

            const actionEl = event.target.closest('[data-action]');
            if (!actionEl || actionEl.disabled) return;

            const action = actionEl.getAttribute('data-action');
            if (action === 'close-detail') {
                event.preventDefault();
                closeDetailModal();
                return;
            }

            if (action === 'show-related-product') {
                const productId = actionEl.getAttribute('data-product-id');
                const product = findProductById(productId);
                if (product) {
                    event.preventDefault();
                    showDetail(product);
                }
                return;
            }

            if (action === 'add-to-cart-sticky') {
                event.preventDefault();
                addCurrentModalProductToCart(event);
                return;
            }

            if (action === 'buy-now' || action === 'buy-now-sticky') {
                event.preventDefault();
                directOrderFromModal();
                return;
            }

            if (action === 'update-modal-qty' || action === 'update-modal-qty-sticky') {
                event.preventDefault();
                const delta = parseInt(actionEl.getAttribute('data-qty'), 10);
                if (!Number.isNaN(delta)) changeModalQuantity(delta);
                return;
            }

            if (action === 'toggle-detail-section') {
                event.preventDefault();
                toggleDetailDisclosure(actionEl.getAttribute('data-section'));
                return;
            }

            if (action !== 'select-variation') return;

            const index = parseInt(actionEl.getAttribute('data-index'), 10);
            if (!currentModalProduct || !currentModalProduct.variations || Number.isNaN(index)) return;
            const variation = currentModalProduct.variations[index];
            if (variation) selectVariation(variation, index);
        });
    }
    // Reward "Tukar" button delegation (items rendered dynamically)
    const rewardItemsList = document.getElementById('reward-items-list');
    if (rewardItemsList) {
        rewardItemsList.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action="show-confirm-tukar"]');
            if (!actionEl || actionEl.disabled) return;

            const rewardId = actionEl.getAttribute('data-reward-id');
            if (!rewardId) return;

            showConfirmTukarModal(rewardId);
        });
    }

    // Cart controls delegation
    const cartItems = document.getElementById('cart-items');
    if (cartItems) {
        cartItems.addEventListener('click', (event) => {
            const actionEl = event.target.closest('[data-action]');
            if (!actionEl || actionEl.disabled) return;
            const action = actionEl.getAttribute('data-action');
            const index = parseInt(actionEl.getAttribute('data-index'), 10);
            const delta = parseInt(actionEl.getAttribute('data-delta'), 10);

            if (action === 'update-cart-qty' && !Number.isNaN(index) && !Number.isNaN(delta)) {
                updateQty(index, delta);
            }
            if (action === 'remove-cart-item' && !Number.isNaN(index)) {
                removeItem(index);
            }
        });
    }

    const searchSuggestions = document.getElementById('search-suggestions');
    if (searchSuggestions) {
        searchSuggestions.addEventListener('click', (event) => {
            const btn = event.target.closest('[data-action="search-suggestion"]');
            if (!btn) return;
            const value = btn.getAttribute('data-value') || '';
            const input = document.getElementById('search-input');
            if (input) {
                input.value = value;
                filterProducts();
            }
            closeSearchSuggestions();
        });
    }
    const searchSuggestionsHeader = document.getElementById('search-suggestions-header');
    if (searchSuggestionsHeader) {
        searchSuggestionsHeader.addEventListener('click', (event) => {
            const btn = event.target.closest('[data-action="search-suggestion"]');
            if (!btn) return;
            const value = btn.getAttribute('data-value') || '';
            const input = document.getElementById('search-input-header');
            const mainInput = document.getElementById('search-input');
            if (input) {
                input.value = value;
            }
            if (mainInput) {
                mainInput.value = value;
            }
            filterProducts();
            closeSearchSuggestions();
        });
    }

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const mobileInput = document.getElementById('search-input-header');
            if (mobileInput && mobileInput.value !== searchInput.value) {
                mobileInput.value = searchInput.value;
            }
        });
        searchInput.addEventListener('focus', () => {
            closeHeaderCategoryMenu();
            closeHeaderAccountMenu();
        });
        searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                closeSearchSuggestions();
            }
            if (event.key === 'Enter') {
                closeSearchSuggestions();
                event.preventDefault();
                searchInput.blur();
            }
        });
    }
    const headerInput = document.getElementById('search-input-header');
    if (headerInput) {
        headerInput.addEventListener('focus', () => {
            closeHeaderCategoryMenu();
            closeHeaderAccountMenu();
        });
        headerInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                closeSearchSuggestions();
            }
            if (event.key === 'Enter') {
                closeSearchSuggestions();
                event.preventDefault();
                headerInput.blur();
            }
        });
    }

    document.addEventListener('click', (event) => {
        const isInsideSearch = event.target.closest('#search-input') ||
            event.target.closest('#search-suggestions') ||
            event.target.closest('#search-input-header') ||
            event.target.closest('#search-suggestions-header');
        const isInsideHeaderCategory = event.target.closest('#header-category-trigger') ||
            event.target.closest('#header-category-menu');
        const isInsideHeaderAccount = event.target.closest('#header-account-trigger') ||
            event.target.closest('#header-account-menu');
        const isInsideHeaderNotification = event.target.closest('#header-notification-wrap');
        if (!isInsideSearch) {
            closeSearchSuggestions();
        }
        if (!isInsideHeaderCategory) {
            closeHeaderCategoryMenu();
        }
        if (!isInsideHeaderAccount) {
            closeHeaderAccountMenu();
        }
        if (!isInsideHeaderNotification) {
            closeHeaderNotificationDropdown();
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        closeSearchSuggestions();
        closeHeaderCategoryMenu();
        closeHeaderAccountMenu();
        closeHeaderNotificationDropdown();
        closeHeaderNotificationDetailModal();
        closeHeaderOrderTrackingModal();
        closeCategoryFilterSheet();
    });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !hasCheckoutLoginSession()) return;
        syncHeaderNotificationState();
    });

    window.addEventListener('focus', () => {
        if (!hasCheckoutLoginSession()) return;
        syncHeaderNotificationState();
    });


    const headerSearch = document.getElementById('search-input-header');
    if (headerSearch) {
        headerSearch.addEventListener('input', (event) => {
            const value = event.target.value || '';
            const mainSearch = document.getElementById('search-input');
            if (mainSearch) {
                mainSearch.value = value;
            }
            filterProducts();
        });
        headerSearch.addEventListener('focus', () => {
            const header = document.getElementById('main-header');
            if (header) header.classList.add('header-search-active');
        });
        headerSearch.addEventListener('blur', () => {
            const header = document.getElementById('main-header');
            if (!header) return;
            setTimeout(() => header.classList.remove('header-search-active'), 120);
        });
    }
});



function getSelectedPayMethodValue() {
    const payEl = document.querySelector('input[name="pay-method"]:checked');
    return payEl ? String(payEl.value || '').trim() : '';
}

function isPaylaterSelected() {
    return getSelectedPayMethodValue() === 'PayLater';
}

function getOrderSubtotalByPayMethod(payMethod) {
    return getOrderSnapshot(payMethod, getSelectedShipMethodValue()).subtotal;
}

function getShippingFeeBySelection() {
    return getShippingMethodMeta(getSelectedShipMethodValue()).fee;
}

function getCurrentOrderGrandTotal() {
    const payMethod = getSelectedPayMethodValue();
    return getOrderSubtotalByPayMethod(payMethod) + getShippingFeeBySelection();
}

function getStoredLoggedInUser() {
    const raw = localStorage.getItem('gosembako_user');
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;

        const normalizedPhone = normalizePhone(parsed.whatsapp || parsed.phone || '');
        const resolvedPhone = normalizedPhone || String(parsed.whatsapp || parsed.phone || '').trim();
        const sessionToken = String(parsed.session_token || parsed.sessionToken || parsed.st || '').trim();

        return {
            ...parsed,
            whatsapp: resolvedPhone,
            phone: resolvedPhone,
            session_token: sessionToken
        };
    } catch (error) {
        return null;
    }
}

function getSessionQueryFromStoredUser() {
    const user = getStoredLoggedInUser();
    if (!user) return '';
    const token = String(user.session_token || user.sessionToken || user.st || '').trim();
    if (!token) return '';
    return '&session_token=' + encodeURIComponent(token);
}

function hasCheckoutLoginSession() {
    return Boolean(getSessionQueryFromStoredUser());
}

function syncPaylaterAvailability() {
    const paylaterInput = document.getElementById('paylater-method');
    const paylaterCard = document.getElementById('paylater-method-card');
    const paylaterSubtitle = document.getElementById('paylater-method-subtitle');
    const paymentInfo = document.getElementById('payment-method-info');
    const qrisDisplay = document.getElementById('qris-display');
    const paylaterPanel = document.getElementById('paylater-checkout-panel');
    const isLoggedIn = hasCheckoutLoginSession();

    if (!paylaterInput || !paylaterCard || !paylaterSubtitle) {
        return isLoggedIn;
    }

    paylaterInput.disabled = !isLoggedIn;
    paylaterInput.setAttribute('aria-disabled', String(!isLoggedIn));

    paylaterCard.classList.toggle('opacity-60', !isLoggedIn);
    paylaterCard.classList.toggle('cursor-not-allowed', !isLoggedIn);
    paylaterCard.classList.toggle('border-dashed', !isLoggedIn);
    paylaterCard.classList.toggle('border-amber-200', !isLoggedIn);

    const cardLabel = paylaterInput.closest('label');
    if (cardLabel) {
        cardLabel.classList.toggle('cursor-pointer', isLoggedIn);
        cardLabel.classList.toggle('cursor-not-allowed', !isLoggedIn);
        cardLabel.title = isLoggedIn ? 'PayLater' : 'Login akun dulu untuk mengaktifkan PayLater';
    }

    paylaterSubtitle.textContent = isLoggedIn ? '[CONTOH] Bayar bertahap' : '[CONTOH] Login dulu untuk aktifkan';

    if (!isLoggedIn && paylaterInput.checked) {
        paylaterInput.checked = false;
        if (paymentInfo) {
            paymentInfo.classList.add('hidden', 'opacity-0', 'scale-95');
        }
        if (qrisDisplay) {
            qrisDisplay.classList.add('hidden', 'opacity-0', 'scale-95');
        }
        if (paylaterPanel) {
            paylaterPanel.classList.add('hidden');
        }
    }

    return isLoggedIn;
}

function getOrCreatePublicClientId() {
    const key = 'gosembako_public_client_id';

    const storages = [];
    try { storages.push(localStorage); } catch (error) { /* ignore */ }
    try { storages.push(sessionStorage); } catch (error) { /* ignore */ }

    for (let i = 0; i < storages.length; i++) {
        try {
            const storage = storages[i];
            const existing = storage.getItem(key);
            if (existing && String(existing).length >= 16) return String(existing);
        } catch (error) {
            // ignore storage read errors
        }
    }

    let id = '';
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            id = crypto.randomUUID();
        }
    } catch (error) {
        // ignore
    }

    if (!id) {
        id = 'cid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    }

    for (let i = 0; i < storages.length; i++) {
        try {
            storages[i].setItem(key, id);
            break;
        } catch (error) {
            // ignore storage write errors
        }
    }

    return id;
}

function getPaylaterEligibilityMessage(reason) {
    const key = String(reason || '').toLowerCase();
    const map = {
        ok: 'PayLater bisa dipakai untuk pesanan ini.',
        loading: 'Sedang cek eligibility PayLater...',
        not_checked: 'Belum dicek.',
        login_required: 'Login akun dulu untuk memakai PayLater.',
        phone_mismatch: 'Nomor checkout harus sama dengan nomor akun yang login.',
        session_invalid: 'Session login tidak valid. Silakan login ulang.',
        paylater_disabled: 'PayLater sedang nonaktif.',
        pilot_not_included: 'PayLater masih tahap pilot. Akun Anda belum termasuk whitelist.',
        account_not_found: 'Akun kredit belum tersedia untuk nomor ini.',
        account_frozen: 'Akun kredit sedang freeze.',
        account_locked: 'Akun kredit sedang lock.',
        account_inactive: 'Akun kredit belum aktif.',
        active_invoice_exists: 'Masih ada tagihan aktif/overdue.',
        below_min_order: 'Total belanja belum memenuhi minimum PayLater.',
        insufficient_limit: 'Limit tersedia tidak mencukupi.',
        fetch_failed: 'Gagal cek data PayLater, coba lagi.'
    };
    return map[key] || 'PayLater belum memenuhi syarat.';
}

function getPaylaterCheckoutConfigFallback() {
    try {
        return (typeof CONFIG !== 'undefined' && typeof CONFIG.getPaylaterConfig === 'function')
            ? CONFIG.getPaylaterConfig()
            : {
                enabled: false,
                tenorFees: { 1: 5, 2: 10, 3: 15, 4: 20 },
                dailyPenaltyPercent: 0.5,
                penaltyCapPercent: 15,
                maxActiveInvoices: 1,
                minOrderAmount: 0
            };
    } catch (error) {
        return {
            enabled: false,
            tenorFees: { 1: 5, 2: 10, 3: 15, 4: 20 },
            dailyPenaltyPercent: 0.5,
            penaltyCapPercent: 15,
            maxActiveInvoices: 1,
            minOrderAmount: 0
        };
    }
}

async function fetchPublicPaylaterConfig() {
    try {
        const resp = await ApiService.get('?action=public_paylater_config', { cache: false });
        if (resp && resp.success) {
            return {
                enabled: String(resp.paylater_enabled || 'false').toLowerCase() === 'true',
                tenorFees: {
                    1: parseFloat(resp.fee_week_1 || 5) || 5,
                    2: parseFloat(resp.fee_week_2 || 10) || 10,
                    3: parseFloat(resp.fee_week_3 || 15) || 15,
                    4: parseFloat(resp.fee_week_4 || 20) || 20
                },
                dailyPenaltyPercent: parseFloat(resp.daily_penalty_percent || 0.5) || 0.5,
                penaltyCapPercent: parseFloat(resp.penalty_cap_percent || 15) || 15,
                maxActiveInvoices: parseInt(resp.max_active_invoices || 1, 10) || 1,
                minOrderAmount: parseInt(resp.min_order_amount || 0, 10) || 0
            };
        }
    } catch (error) {
        console.warn('public_paylater_config unavailable, fallback to local config:', error);
    }
    return getPaylaterCheckoutConfigFallback();
}

function renderPaylaterCheckoutState() {
    const panel = document.getElementById('paylater-checkout-panel');
    const badge = document.getElementById('paylater-eligibility-badge');
    const msg = document.getElementById('paylater-eligibility-message');
    const limitAvailableEl = document.getElementById('paylater-limit-available');
    const activeInvoicesEl = document.getElementById('paylater-active-invoices');
    const simPrincipalEl = document.getElementById('paylater-sim-principal');
    const simFeeEl = document.getElementById('paylater-sim-fee');
    const simPenaltyDailyEl = document.getElementById('paylater-sim-penalty-daily');
    const simPenaltyCapEl = document.getElementById('paylater-sim-penalty-cap');
    const simTotalDueEl = document.getElementById('paylater-sim-total-due');
    if (!panel) {
        updateOrderCTAState();
        return;
    }

    if (!isPaylaterSelected()) {
        panel.classList.add('hidden');
        updateOrderCTAState();
        return;
    }
    panel.classList.remove('hidden');

    const state = paylaterCheckoutState || {};
    const eligibilityReason = state.loading ? 'loading' : (state.reason || 'not_checked');
    const isEligible = Boolean(state.eligible);
    const statusLabel = state.loading ? 'Mengecek...' : (isEligible ? 'Eligible' : 'Tidak Eligible');
    const badgeClass = state.loading
        ? 'bg-amber-100 text-amber-700'
        : (isEligible ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700');

    if (badge) {
        badge.className = `text-[10px] font-bold px-2 py-1 rounded-full ${badgeClass}`;
        badge.textContent = statusLabel;
    }
    if (msg) {
        msg.textContent = state.message || getPaylaterEligibilityMessage(eligibilityReason);
    }

    const account = state.account || {};
    const summary = state.summary || {};
    const sim = state.simulation || {};

    if (limitAvailableEl) {
        limitAvailableEl.textContent = `Rp${((parseInt(account.available_limit || 0, 10) || 0)).toLocaleString('id-ID')}`;
    }
    if (activeInvoicesEl) {
        activeInvoicesEl.textContent = String(parseInt(summary.invoice_count_active || 0, 10) || 0);
    }
    if (simPrincipalEl) simPrincipalEl.textContent = `Rp${((parseInt(sim.principal || 0, 10) || 0)).toLocaleString('id-ID')}`;
    if (simFeeEl) simFeeEl.textContent = `Rp${((parseInt(sim.feeAmount || 0, 10) || 0)).toLocaleString('id-ID')}`;
    if (simPenaltyDailyEl) simPenaltyDailyEl.textContent = `Rp${((parseInt(sim.dailyPenaltyAmount || 0, 10) || 0)).toLocaleString('id-ID')}`;
    if (simPenaltyCapEl) simPenaltyCapEl.textContent = `Rp${((parseInt(sim.penaltyCapAmount || 0, 10) || 0)).toLocaleString('id-ID')}`;
    if (simTotalDueEl) simTotalDueEl.textContent = `Rp${((parseInt(sim.totalBeforePenalty || 0, 10) || 0)).toLocaleString('id-ID')}`;
    updateOrderCTAState();
}

async function refreshPaylaterCheckoutState(force) {
    if (!isPaylaterSelected()) {
        paylaterCheckoutState = {
            loading: false,
            eligible: false,
            reason: 'not_checked',
            message: getPaylaterEligibilityMessage('not_checked'),
            account: null,
            summary: null,
            config: null,
            simulation: null
        };
        renderPaylaterCheckoutState();
        return paylaterCheckoutState;
    }

    const reqId = ++paylaterCheckoutRequestSeq;
    paylaterCheckoutState.loading = true;
    paylaterCheckoutState.message = getPaylaterEligibilityMessage('loading');
    paylaterCheckoutState.reason = 'loading';
    renderPaylaterCheckoutState();

    const phoneInput = document.getElementById('customer-phone');
    const checkoutPhone = normalizePhone(phoneInput ? phoneInput.value : '');
    const user = getStoredLoggedInUser();
    const userPhone = normalizePhone((user && (user.whatsapp || user.phone)) || '');
    const sessionQuery = getSessionQueryFromStoredUser();

    if (!sessionQuery) {
        paylaterCheckoutState = {
            loading: false,
            eligible: false,
            reason: 'login_required',
            message: getPaylaterEligibilityMessage('login_required'),
            account: null,
            summary: null,
            config: null,
            simulation: null
        };
        renderPaylaterCheckoutState();
        return paylaterCheckoutState;
    }
    if (!checkoutPhone || !userPhone || checkoutPhone !== userPhone) {
        paylaterCheckoutState = {
            loading: false,
            eligible: false,
            reason: 'phone_mismatch',
            message: getPaylaterEligibilityMessage('phone_mismatch'),
            account: null,
            summary: null,
            config: null,
            simulation: null
        };
        renderPaylaterCheckoutState();
        return paylaterCheckoutState;
    }

    try {
        const apiUrl = CONFIG.getMainApiUrl();
        const [summaryResp, cfg] = await Promise.all([
            fetch(`${apiUrl}?action=public_paylater_summary${sessionQuery}&_t=${Date.now()}`),
            fetchPublicPaylaterConfig()
        ]);

        let summaryPayload = null;
        if (summaryResp.ok) summaryPayload = await summaryResp.json();
        if (!summaryPayload || summaryPayload.success !== true) {
            const errCode = summaryPayload && (summaryPayload.error || summaryPayload.error_code);
            const reason = errCode === 'UNAUTHORIZED_SESSION' ? 'session_invalid' : 'fetch_failed';
            paylaterCheckoutState = {
                loading: false,
                eligible: false,
                reason: reason,
                message: getPaylaterEligibilityMessage(reason),
                account: null,
                summary: null,
                config: cfg,
                simulation: null
            };
            renderPaylaterCheckoutState();
            return paylaterCheckoutState;
        }

        const orderTotal = getCurrentOrderGrandTotal();
        const tenorSelect = document.getElementById('paylater-tenor');
        const tenorWeeks = tenorSelect ? (parseInt(tenorSelect.value || '1', 10) || 1) : 1;
        const logic = (typeof PaylaterLogic !== 'undefined') ? PaylaterLogic : null;
        const account = summaryPayload.account || {};
        const summary = summaryPayload.summary || {};
        const pilot = summaryPayload.pilot || {};
        const activeInvoicesCount = parseInt(summary.invoice_count_active || 0, 10) || 0;

        let eligibility = { eligible: false, reason: 'fetch_failed' };
        if (logic && typeof logic.evaluatePaylaterEligibility === 'function') {
            eligibility = logic.evaluatePaylaterEligibility({
                account: account,
                activeInvoicesCount: activeInvoicesCount,
                orderTotal: orderTotal
            }, cfg);
        }
        if (pilot && pilot.active === true && pilot.eligible === false) {
            eligibility = { eligible: false, reason: 'pilot_not_included' };
        }

        let simulation = null;
        if (logic && typeof logic.calculatePaylaterInvoice === 'function') {
            const invoiceSim = logic.calculatePaylaterInvoice(orderTotal, tenorWeeks, cfg);
            const principal = parseInt(invoiceSim.principal || 0, 10) || 0;
            const dailyPenaltyPercent = parseFloat(cfg.dailyPenaltyPercent || 0) || 0;
            const penaltyCapPercent = parseFloat(cfg.penaltyCapPercent || 0) || 0;
            simulation = {
                tenorWeeks: tenorWeeks,
                feePercent: parseFloat(invoiceSim.feePercent || 0) || 0,
                principal: principal,
                feeAmount: parseInt(invoiceSim.feeAmount || 0, 10) || 0,
                totalBeforePenalty: parseInt(invoiceSim.totalBeforePenalty || 0, 10) || 0,
                dailyPenaltyAmount: Math.max(0, Math.round((principal * dailyPenaltyPercent) / 100)),
                penaltyCapAmount: Math.max(0, Math.round((principal * penaltyCapPercent) / 100))
            };
        }

        if (reqId !== paylaterCheckoutRequestSeq && !force) {
            return paylaterCheckoutState;
        }

        paylaterCheckoutState = {
            loading: false,
            eligible: Boolean(eligibility.eligible),
            reason: eligibility.reason || (eligibility.eligible ? 'ok' : 'fetch_failed'),
            message: getPaylaterEligibilityMessage(eligibility.reason || (eligibility.eligible ? 'ok' : 'fetch_failed')),
            account: account,
            summary: summary,
            config: cfg,
            simulation: simulation
        };
        renderPaylaterCheckoutState();
        return paylaterCheckoutState;
    } catch (error) {
        console.error('Failed refresh PayLater checkout state:', error);
        paylaterCheckoutState = {
            loading: false,
            eligible: false,
            reason: 'fetch_failed',
            message: getPaylaterEligibilityMessage('fetch_failed'),
            account: null,
            summary: null,
            config: null,
            simulation: null
        };
        renderPaylaterCheckoutState();
        return paylaterCheckoutState;
    }
}

let paymentSummaryRefreshTimer = null;

function getPaymentSummaryMethodKey(paymentMethod) {
    const normalizedMethod = String(paymentMethod || '').trim().toLowerCase();
    if (normalizedMethod === 'qris') return 'qris';
    if (normalizedMethod === 'bayar gajian') return 'gajian';
    if (normalizedMethod === 'paylater') return 'paylater';
    if (normalizedMethod === 'cash / transfer' || normalizedMethod === 'tunai/cod') return 'cash';
    return 'default';
}

function animatePaymentSummary(paymentMethod) {
    const summaryCard = document.querySelector('#order-modal .payment-summary-card');
    if (!summaryCard) return;

    summaryCard.dataset.paymentMethod = getPaymentSummaryMethodKey(paymentMethod);

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return;
    }

    if (paymentSummaryRefreshTimer) {
        window.clearTimeout(paymentSummaryRefreshTimer);
    }

    summaryCard.classList.remove('is-summary-refresh');
    void summaryCard.offsetWidth;
    summaryCard.classList.add('is-summary-refresh');

    paymentSummaryRefreshTimer = window.setTimeout(() => {
        summaryCard.classList.remove('is-summary-refresh');
        paymentSummaryRefreshTimer = null;
    }, 340);
}

function renderPaymentSummary(snapshot, paymentMethod) {
    const qtyEl = document.getElementById('payment-summary-qty');
    const subtotalEl = document.getElementById('payment-summary-subtotal');
    const packagingEl = document.getElementById('payment-summary-packaging');
    const shippingEl = document.getElementById('payment-summary-shipping');
    const shippingNoteEl = document.getElementById('payment-summary-shipping-note');
    const pointsEl = document.getElementById('payment-summary-points');
    const totalEl = document.getElementById('payment-summary-total');

    if (!subtotalEl || !shippingEl || !totalEl) return;

    const totalQty = snapshot.totalQty !== undefined ? snapshot.totalQty : 0;
    const subtotal = snapshot.subtotal !== undefined ? snapshot.subtotal : 0;
    const shippingFee = snapshot.shippingFee !== undefined ? snapshot.shippingFee : 0;
    const totalPoints = snapshot.totalPoints !== undefined ? snapshot.totalPoints : 0;
    const total = subtotal + shippingFee;

    // Subtotal with qty
    if (qtyEl) qtyEl.textContent = `( ${totalQty} Produk )`;
    if (subtotalEl) subtotalEl.textContent = formatOrderCurrency(subtotal);

    // Biaya kemasan gratis (keputusan RIDO 15 Des 2026), tidak menambah
    // total. Ongkir tanpa nominal karangan: total perkiraan = subtotal.
    if (packagingEl) {
        packagingEl.textContent = 'Gratis';
        packagingEl.className = 'payment-summary-value text-sm font-bold text-gray-800';
    }
    if (shippingEl) {
        // Nilai singkat agar baris rapi; keterangan ongkir lengkap ada di
        // baris kecil lebar penuh di bawahnya (payment-summary-shipping-note).
        const isPickup = String(snapshot.shipMethod || '').trim() === 'Ambil Ditempat';
        shippingEl.textContent = isPickup ? 'Rp0 (ambil di toko)' : 'Dikonfirmasi toko';
        shippingEl.className = 'payment-summary-value text-sm font-bold text-gray-800';
        if (shippingNoteEl) {
            shippingNoteEl.textContent = isPickup
                ? `Ambil di toko: ${DEFAULT_PICKUP_ADDRESS}.`
                : 'Dihitung saat konfirmasi WhatsApp — gratis radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius ongkir menyesuaikan.';
        }
    }
    if (pointsEl) {
        pointsEl.textContent = `+${Math.floor(totalPoints)} Poin`;
        pointsEl.className = 'payment-summary-value text-sm font-bold text-amber-600';
    }
    if (totalEl) totalEl.textContent = formatOrderCurrency(total);

    animatePaymentSummary(paymentMethod);
}

function updateOrderTotal() {
    const payMethod = getSelectedPayMethodValue();
    const shipMethod = getSelectedShipMethodValue();
    const snapshot = getOrderSnapshot(payMethod, shipMethod);
    const subtotal = snapshot.subtotal;
    const shippingFee = snapshot.shippingFee;
    const total = snapshot.total;
    
    renderOrderSummary();

    const totalEl = document.getElementById('sticky-order-total');
    const summaryTotalEl = document.getElementById('order-summary-total');
    if (totalEl) {
        totalEl.innerText = formatOrderCurrency(total);
    }
    if (summaryTotalEl) {
        summaryTotalEl.innerText = formatOrderCurrency(total);
    }
    
    const subtotalEl = document.getElementById('order-subtotal');
    const shippingEl = document.getElementById('order-shipping');
    if (subtotalEl) subtotalEl.innerText = formatOrderCurrency(subtotal);
    if (shippingEl) shippingEl.innerText = formatShippingFeeText(shippingFee, shipMethod);

    // Render Ringkasan Pembayaran section
    renderPaymentSummary(snapshot, payMethod);

    updateOrderCTAState();
    if (isPaylaterSelected()) {
        refreshPaylaterCheckoutState();
    } else {
        renderPaylaterCheckoutState();
    }
}

function isOrderFormValid() {
    return getOrderFormValidationState().isValid;
}

function updateOrderCTAState(options) {
    const sendButton = document.getElementById('send-order-btn') || document.querySelector('[data-action="send-wa"]');
    const validationState = getOrderFormValidationState();
    const settings = (typeof options === 'boolean') ? { showInlineErrors: options } : { ...(options || {}) };
    const hasOrderableItems = getOrderItemsForPayMethod(getSelectedPayMethodValue()).length > 0;

    if (!Object.prototype.hasOwnProperty.call(settings, 'showInlineErrors') && !settings.forceShowAllErrors) {
        settings.showInlineErrors = Object.values(orderValidationTouched).some(Boolean);
    }

    applyOrderValidationState(validationState, settings);

    if (!sendButton) return validationState;

    // Tombol tidak di-disable hanya karena form belum valid: klik harus bisa
    // menampilkan pesan error dan memfokuskan field salah pertama. Disable
    // hanya saat pengiriman sedang berjalan (setOrderSubmitLoading).
    const isClosed = isStoreClosedNow();
    if (!sendButton.classList.contains('is-submitting')) {
        sendButton.disabled = false;
    }
    const ctaUnavailable = !validationState.isValid || !hasOrderableItems || isClosed;
    sendButton.setAttribute('aria-disabled', String(ctaUnavailable));
    sendButton.classList.toggle('is-unavailable', ctaUnavailable);
    return validationState;
}

function normalizePhone(phone) {
    if (!phone) return '';
    let p = phone.toString().replace(/[^0-9]/g, '');
    if (p.startsWith('62')) p = '0' + p.slice(2);
    else if (p.startsWith('8')) p = '0' + p;
    else if (!p.startsWith('0')) p = '0' + p;
    
    // Ensure it starts with 08 for mobile numbers
    if (p.startsWith('0') && !p.startsWith('08') && p.length > 1) {
        // Optional: handle other prefixes if needed
    }
    return p;
}

function generateOrderId() {
    const chars = '0123456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `ORD-${result}`;
}

/**
 * Log order to GAS via FormData to avoid CORS preflight
 * Ensures required fields are present before sending
 * @param {object} order - Order data to log
 * @returns {Promise<object>} Response from GAS
 */
async function logOrderToGAS(order) {
    const normalizedOrderId = String(order.order_id || order.id || '').trim() || generateOrderId();
    const normalizedId = String(order.id || '').trim() || normalizedOrderId;
    const nowIso = new Date().toISOString();
    const phone = normalizePhone(order.phone || '');
    const paymentMethod = String(order.payment_method || '').trim().toLowerCase();

    // Keep orders payload aligned with sheet columns while preserving paylater metadata.
    const orderData = {
        id: normalizedId,
        order_id: normalizedOrderId,
        pelanggan: order.pelanggan || '',
        phone: phone,
        produk: order.produk || '',
        qty: order.qty || 0,
        total: order.total || 0,
        poin: order.poin || 0,
        status: order.status || 'Pending',
        point_processed: order.point_processed || 'No',
        tanggal: order.tanggal || new Date().toLocaleString('id-ID'),
        payment_method: paymentMethod || 'cash',
        profit_net: order.profit_net !== undefined ? order.profit_net : '',
        credit_limit_processed: order.credit_limit_processed || 'No',
        created_at: order.created_at || nowIso,
        updated_at: order.updated_at || nowIso,
        paylater_tenor_weeks: order.paylater_tenor_weeks !== undefined ? order.paylater_tenor_weeks : '',
        paylater_fee_percent: order.paylater_fee_percent !== undefined ? order.paylater_fee_percent : '',
        paylater_fee_amount: order.paylater_fee_amount !== undefined ? order.paylater_fee_amount : '',
        paylater_total_due: order.paylater_total_due !== undefined ? order.paylater_total_due : ''
    };
    
    console.log('📝 Logging order to GAS:', orderData);
    
    try {
        const result = await GASActions.create('orders', orderData);
        console.log('✅ Order logged successfully:', result);
        return result;
    } catch (error) {
        console.error('❌ Error logging order to GAS:', error);
        throw error;
    }
}

function resolveOrderLoggingErrorMessage(error) {
    const raw = String((error && error.message) || error || '').trim();
    if (raw.indexOf('INVALID_SIGNATURE') !== -1 || raw.indexOf('SIGNATURE_EXPIRED') !== -1) {
        return 'Pesanan ditolak oleh konfigurasi keamanan server (HMAC). Hubungi admin untuk menonaktifkan public_create_require_hmac atau aktifkan signer backend.';
    }
    if (raw.indexOf('HMAC_NOT_CONFIGURED') !== -1) {
        return 'Konfigurasi keamanan HMAC di server belum lengkap. Hubungi admin.';
    }
    return 'Gagal menyimpan pesanan. Silakan coba lagi atau hubungi admin.';
}

async function sendToWA(skipDeliveryAddressConfirmation = false) {
    const sendButton = getOrderSubmitButton();
    
    // Check if button is already disabled (prevent double submission)
    if (sendButton && sendButton.disabled) {
        return;
    }
    
    if (isStoreClosedNow()) {
        showStoreClosedNotice(false);
        updateOrderCTAState();
        return;
    }

    orderValidationTouched = {
        name: true,
        phone: true,
        address: true,
        payment: true
    };

    if (Array.isArray(allProducts) && allProducts.length > 0) {
        syncCartWithStockLimits();
        updateCartUI();
        updateOrderTotal();
    }

    if (cart.length === 0 || getOrderItemsForPayMethod(getSelectedPayMethodValue()).length === 0) {
        showToast('Keranjang kosong atau produk sedang tidak tersedia untuk dipesan.');
        closeOrderModal();
        return;
    }

    let validationState = updateOrderCTAState({ forceShowAllErrors: true });
    if (!validationState.isValid) {
        focusOrderField(validationState.firstInvalidField);
        return;
    }

    const name = document.getElementById('customer-name').value.trim();
    const phone = normalizePhone(document.getElementById('customer-phone').value);
    const payMethod = getSelectedPayMethodValue();
    const shipMethod = getSelectedShipMethodValue();
    const addressValue = (document.getElementById('customer-address')?.value || '').trim();
    const deliveryAddress = shipMethod === 'Antar Kerumah'
        ? { label: 'Alamat pengiriman', recipient: name, detail: addressValue, note: '' }
        : null;

    // Pesanan HANYA dibuat pada klik ini. Tab WhatsApp dibuka kosong lebih
    // dulu (dalam gestur klik agar tidak diblokir popup), lalu diarahkan ke
    // wa.me hanya setelah pesanan berhasil tercatat. Bila gagal, tab ditutup,
    // keranjang utuh, dan pelanggan bisa mencoba lagi.
    const waWindow = window.open('', '_blank');

    setOrderSubmitLoading(true);

    const paymentMeta = getPaymentMethodMeta(payMethod);
    const shipMeta = getShippingMethodMeta(shipMethod);
    const isPaylater = payMethod === 'PayLater';
    const snapshot = getOrderSnapshot(payMethod, shipMethod);
    const subtotal = snapshot.subtotal;
    const shippingFee = snapshot.shippingFee;
    const total = snapshot.total;
    const totalQty = snapshot.totalQty;
    const shippingFeeText = formatShippingFeeText(shippingFee, shipMethod);
    let itemsText = '';
    let itemsForSheet = '';
    let receiptItems = [];
    
    snapshot.items.forEach((entry, idx) => {
        const item = entry.item;
        
        const variationText = item.selectedVariation ? ` (${item.selectedVariation.nama})` : '';
        const grosirText = entry.isGrosir ? ` (Harga Grosir: ${formatOrderCurrency(entry.effectivePrice)}/unit)` : '';
        itemsText += `${idx + 1}. ${item.nama}${variationText} x${item.qty}${grosirText} = ${formatOrderCurrency(entry.itemTotal)}\n`;
        itemsForSheet += `${item.nama}${variationText} (x${item.qty}) | `;
        receiptItems.push({
            name: item.nama || '',
            variation: item.selectedVariation ? item.selectedVariation.nama : '',
            qty: item.qty || 0,
            unitPrice: entry.effectivePrice,
            total: entry.itemTotal,
            isGrosir: entry.isGrosir
        });
    });

    let paylaterDetailText = '';
    let paylaterOrderMeta = {};
    let paylaterState = null;
    if (isPaylater) {
        paylaterState = await refreshPaylaterCheckoutState(true);
        validationState = updateOrderCTAState({ forceShowAllErrors: true });
        if (!validationState.isValid || !paylaterState || !paylaterState.simulation) {
            focusOrderField(validationState.firstInvalidField || 'payment');
            if (waWindow && !waWindow.closed) waWindow.close();
            setOrderSubmitLoading(false);
            updateOrderCTAState();
            return;
        }
        paylaterOrderMeta = {
            paylater_tenor_weeks: paylaterState.simulation.tenorWeeks,
            paylater_fee_percent: paylaterState.simulation.feePercent,
            paylater_fee_amount: paylaterState.simulation.feeAmount,
            paylater_total_due: paylaterState.simulation.totalBeforePenalty,
            payment_method: 'paylater'
        };
        paylaterDetailText =
            `*PayLater Simulasi:*\n` +
            `- Pokok: ${formatOrderCurrency(paylaterState.simulation.principal || 0)}\n` +
            `- Tenor: ${Number(paylaterState.simulation.tenorWeeks || 1)} minggu\n` +
            `- Biaya Layanan (${Number(paylaterState.simulation.feePercent || 0)}%): ${formatOrderCurrency(paylaterState.simulation.feeAmount || 0)}\n` +
            `- Total Jatuh Tempo: ${formatOrderCurrency(paylaterState.simulation.totalBeforePenalty || 0)}\n\n`;
    }
    
    // Calculate reward points (1 point per 10,000 IDR)
    const rewardConfig = CONFIG.getRewardConfig();
    const pointValue = rewardConfig.pointValue || 10000;
    const pointsEarned = Math.floor(total / pointValue);
    const orderDateText = new Date().toLocaleString('id-ID');
    
    const orderId = generateOrderId();

    const receiptData = {
        storeName: getReceiptStoreName(),
        storeUrl: 'https://paketsembako.com',
        orderId: orderId,
        dateText: orderDateText,
        customerName: name,
        customerPhone: normalizePhone(phone),
        paymentMethod: paymentMeta.label,
        status: isPaylater ? 'Pending PayLater' : 'Menunggu Konfirmasi WhatsApp',
        shippingMethod: shipMeta.label,
        items: receiptItems,
        subtotal: subtotal,
        shippingFee: shippingFee,
        total: total,
        pointsEarned: pointsEarned,
        paylaterSimulation: paylaterState && paylaterState.simulation ? paylaterState.simulation : null
    };

    const message = `*PESANAN BARU - GOSEMBAKO*\n\n` +
        `*Order ID: ${orderId}*\n` +
        `*Data Pelanggan:*\n` +
        `Nama: ${name}\n` +
        `WhatsApp: ${phone}\n\n` +
        `*Detail Pesanan:*\n${itemsText}\n` +
        `*Metode Pembayaran:* ${paymentMeta.label}\n` +
        `*Metode Pengiriman:* ${shipMeta.label}\n` +
        `${deliveryAddress && deliveryAddress.detail ? `*Alamat Pengiriman:* ${deliveryAddress.label}, ${deliveryAddress.recipient}\n${deliveryAddress.detail}${deliveryAddress.note ? `\nCatatan: ${deliveryAddress.note}` : ''}\n` : ''}\n` +
        `*Subtotal:* ${formatOrderCurrency(subtotal)}\n` +
        `*Ongkir:* ${shippingFeeText}\n` +
        `*TOTAL PERKIRAAN (BUKAN TAGIHAN FINAL): ${formatOrderCurrency(total)}*\n` +
        `Catatan: ongkir dikonfirmasi toko via WhatsApp (gratis radius 500 meter Kota Serang, min. belanja Rp50.000; di luar radius menyesuaikan). Jangan membayar sebelum toko mengonfirmasi total final.\n` +
        `${paylaterDetailText}` +
        `*Estimasi Poin:* +${pointsEarned} Poin\n\n` +
        `Mohon segera diproses ya, terima kasih!`;
        
    const waUrl = `https://wa.me/628993370200?text=${encodeURIComponent(message)}`;
    
    // Log order to spreadsheet before opening WhatsApp
    // Mapping to spreadsheet columns: id, order_id, pelanggan, produk, qty, total, status, tanggal, phone, poin, point_processed
    const orderData = {
        id: orderId,
        order_id: orderId,
        pelanggan: name,
        produk: itemsForSheet.slice(0, -3), // Remove trailing ' | '
        qty: totalQty,
        total: total,
        status: isPaylater ? 'Pending PayLater' : 'Menunggu Konfirmasi WhatsApp',
        tanggal: orderDateText,
        phone: normalizePhone(phone),
        poin: pointsEarned,
        point_processed: 'No',
        payment_method: paymentMeta.sheetCode,
        ...paylaterOrderMeta
    };

    // Log order to GAS using FormData (no CORS preflight)
    try {
        await logOrderToGAS(orderData);
        console.log('✅ Order logged to spreadsheet successfully');

        if (waWindow && !waWindow.closed) {
            waWindow.location.href = waUrl;
        }

        // Keranjang dikosongkan hanya setelah pesanan tercatat.
        cart = [];
        saveCart();
        updateCartUI();
        closeOrderModal();

        // Modal sukses menjadi cadangan bila tab WhatsApp terblokir.
        showSuccessNotification(orderId, waUrl, receiptData);

    } catch (err) {
        console.error('❌ Error logging order:', err);
        if (waWindow && !waWindow.closed) waWindow.close();
        showToast(`${resolveOrderLoggingErrorMessage(err)} Pesanan belum dibuat dan keranjang Anda tetap utuh; silakan coba lagi.`);
    } finally {
        window.setTimeout(() => {
            setOrderSubmitLoading(false);
            updateOrderCTAState();
        }, 350);
    }
}

function handleLogoClick() {
    // Hidden admin access: click logo 5 times
    let clicks = parseInt(sessionStorage.getItem('logo_clicks') || 0) + 1;
    sessionStorage.setItem('logo_clicks', clicks);
    if (clicks >= 5) {
        sessionStorage.setItem('logo_clicks', 0);
        window.location.href = 'admin/login.html';
    }
    setTimeout(() => sessionStorage.setItem('logo_clicks', 0), 3000);
}

// ============ REWARD MODAL FUNCTIONS ============

/**
 * Hide global reward loader (for index.html modal)
 */
function hideGlobalRewardLoader() {
    const loadingEl = document.getElementById('reward-items-loading');
    const legacyLoadingEl = document.getElementById('rewards-loading');
    
    if (loadingEl) loadingEl.classList.add('hidden');
    if (legacyLoadingEl) legacyLoadingEl.classList.add('hidden');
}

async function fetchTukarPoin() {
    const rewardList = document.getElementById('reward-items-list');
    if (!rewardList) return;

    try {
        // Use ApiService with caching (3 minutes)
        const rewards = await ApiService.get('?sheet=tukar_poin', {
            cacheDuration: 3 * 60 * 1000 // 3 minutes cache
        });
        renderRewardItems(rewards);
    } catch (error) {
        console.error('Error fetching reward items:', error);
        rewardList.innerHTML = `
            <div class="text-center py-6 bg-red-50 rounded-2xl border-2 border-dashed border-red-200">
                <p class="text-xs text-red-600 font-semibold">Gagal memuat hadiah. Silakan coba lagi nanti.</p>
            </div>
        `;
    } finally {
        // Always hide loaders in finally block
        hideGlobalRewardLoader();
    }
}

function renderRewardItems(rewards) {
    const rewardList = document.getElementById('reward-items-list');
    if (!rewardList) return;

    if (!rewards || rewards.length === 0) {
        rewardList.innerHTML = `
            <div class="text-center py-10 bg-gradient-to-br from-gray-50 to-gray-100 rounded-2xl border-2 border-dashed border-gray-300">
                <p class="text-sm text-gray-600 font-semibold">Belum ada hadiah yang tersedia.</p>
            </div>
        `;
        return;
    }

    rewardList.innerHTML = rewards.map(r => {
        const id = r.id || '';
        const nama = r.nama || r.judul || 'Hadiah';
        const poin = r.poin || 0;
        const gambar = r.gambar || 'https://via.placeholder.com/100?text=Reward';
        const safeImage = sanitizeUrl(gambar, 'https://via.placeholder.com/100?text=Reward');
        const deskripsi = r.deskripsi || '';

        const safeNama = escapeHtml(nama);
        const safeDesc = escapeHtml(deskripsi);
        return `
            <div class="bg-white p-4 rounded-2xl border-2 border-gray-100 hover:border-green-500 transition-all group shadow-sm">
                <div class="flex gap-4">
                    <div class="w-20 h-20 bg-gray-100 rounded-xl overflow-hidden flex-shrink-0">
                        <img src="${safeImage}" alt="${safeNama}" class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" data-fallback-src="https://via.placeholder.com/100?text=Reward">
                    </div>
                    <div class="flex-1 min-w-0">
                        <h5 class="font-bold text-gray-800 truncate">${safeNama}</h5>
                        <p class="text-[10px] text-gray-500 line-clamp-2 mb-2">${safeDesc}</p>
                        <div class="flex items-center justify-between">
                            <div class="bg-amber-100 text-amber-700 px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1">
                                <svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"></path></svg>
                                ${poin} Poin
                            </div>
                            <button type="button" data-action="show-confirm-tukar" data-reward-id="${escapeHtml(id)}" class="bg-green-600 hover:bg-green-700 text-white text-[10px] font-bold px-3 py-1.5 rounded-lg transition active:scale-95">
                                Tukar
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function openRewardModal() {
    const modal = document.getElementById('reward-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');
        fetchTukarPoin();
    }
}

function closeRewardModal() {
    const modal = document.getElementById('reward-modal');
    if (modal) {
        modal.classList.add('hidden');
        document.body.classList.remove('modal-active');
    }
}

function normalizeApiRows(data) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    if (Array.isArray(data.result)) return data.result;
    if (Array.isArray(data.rows)) return data.rows;
    if (Array.isArray(data.data)) return data.data;
    if (Array.isArray(data.items)) return data.items;
    return [];
}

/**
 * Check user points from SheetDB
 * Fetches points data based on phone number
 */
function checkUserPoints(triggerEvent) {
    const phoneInput = document.getElementById('reward-phone');
    const phone = phoneInput ? phoneInput.value.trim() : '';
    
    const storedUser = (typeof getStoredLoggedInUser === 'function') ? getStoredLoggedInUser() : null;
    const sessionQuery = (typeof getSessionQueryFromStoredUser === 'function') ? getSessionQueryFromStoredUser() : '';
    const storedPhone = storedUser ? normalizePhone(storedUser.phone || storedUser.whatsapp || '') : '';
    const normalizedPhone = normalizePhone(phone || storedPhone);
    
    if (!normalizedPhone) {
        alert('Mohon masukkan nomor WhatsApp.');
        return;
    }

    // Show loading state
    const checkBtn = (triggerEvent && triggerEvent.currentTarget) || document.querySelector('[data-action="check-points"]');
    const originalText = checkBtn ? checkBtn.innerText : 'Cek Poin';
    if (checkBtn && checkBtn.tagName === 'BUTTON') {
        checkBtn.innerText = 'Mencari...';
        checkBtn.disabled = true;
    }

    // Use ApiService with no caching (always fresh data)
    const clientId = getOrCreatePublicClientId();
    const url = sessionQuery
        ? `?action=public_user_points${sessionQuery}&_t=${Date.now()}`
        : `?action=public_points_check&phone=${encodeURIComponent(normalizedPhone)}${clientId ? `&client_id=${encodeURIComponent(clientId)}` : ''}&_t=${Date.now()}`;

    ApiService.get(url, { cache: false })
        .then(payload => {
            if (!payload || payload.success !== true) {
                const message = String((payload && (payload.message || payload.error)) || 'Gagal mengecek poin.');
                throw new Error(message);
            }

            const display = document.getElementById('points-display');
            const value = document.querySelector('#points-display h4');
            if (!display || !value) return;

            // Fix: Handle comma as decimal separator from spreadsheet
            const rawPoints = String(payload.points || 0).replace(',', '.');
            const pts = parseFloat(rawPoints) || 0;
            value.innerHTML = `${escapeHtml(pts.toFixed(1))} <span class="text-sm font-bold">Poin</span>`;

            // Prefer stored phone from session to avoid mismatch
            const resolvedPhone = storedPhone || normalizedPhone;
            sessionStorage.setItem('user_points', pts);
            sessionStorage.setItem('reward_phone', resolvedPhone);
            sessionStorage.setItem('reward_customer_name', (storedUser && (storedUser.nama || storedUser.pelanggan)) || resolvedPhone);
            if (phoneInput && resolvedPhone) phoneInput.value = resolvedPhone;

            showToast(pts > 0 ? `Saldo poin Anda: ${pts.toFixed(1)} poin.` : 'Poin Anda saat ini 0.0.');
            display.classList.remove('hidden');
        })
        .catch(error => {
            console.error('Error checking points:', error);
            const msg = String((error && error.message) || '').trim();
            const msgLower = msg.toLowerCase();
            if (msgLower.includes('unauthorized_session') || msgLower.includes('session login') || msgLower.includes('session')) {
                alert('Session login tidak valid. Silakan login ulang lewat menu Akun.');
                return;
            }
            if (msg) {
                alert(msg);
                return;
            }
            alert('Gagal mengecek poin. Silakan coba lagi.');
        })
        .finally(() => {
            if (checkBtn && checkBtn.tagName === 'BUTTON') {
                checkBtn.innerText = originalText;
                checkBtn.disabled = false;
            }
        });
}

/**
 * Claim reward
 */
function ensureLoggedInForRewardExchange() {
    const sessionQuery = (typeof getSessionQueryFromStoredUser === 'function') ? getSessionQueryFromStoredUser() : '';
    if (sessionQuery) return true;
    showToast('Tukar poin harus login dulu. Mengarahkan ke halaman Akun...');
    setTimeout(() => {
        window.location.href = '/akun.html';
    }, 1200);
    return false;
}

async function claimReward(rewardId) {
    if (!ensureLoggedInForRewardExchange()) return;
    const phone = sessionStorage.getItem('reward_phone');
    
    if (!phone) {
        alert('Mohon cek poin Anda terlebih dahulu.');
        return;
    }

    try {
        // 1. Get reward details for confirmation UI
        const rewardData = await ApiService.get(`?sheet=tukar_poin&action=search&id=${rewardId}`, {
            cache: false // Don't cache search results
        });
        
        if (!rewardData || rewardData.length === 0) {
            alert('Data hadiah tidak ditemukan.');
            return;
        }

        const reward = rewardData[0];
        const requiredPoints = parseFloat(reward.poin) || 0;
        const rewardName = reward.nama || reward.judul || 'Hadiah';
        const userPoints = parseFloat(sessionStorage.getItem('user_points')) || 0;

        // 2. Confirm redemption and ask for name
        const message = `Tukar ${requiredPoints} poin Anda dengan "${rewardName}"?\nSaldo poin saat ini: ${userPoints.toFixed(1)}`;
        if (!confirm(message)) return;

        // Ask for customer name
        let customerName = prompt("Silakan masukkan nama Anda untuk klaim ini:", sessionStorage.getItem('reward_customer_name') || "");
        if (customerName === null) return; // User cancelled
        customerName = customerName.trim() || "Pelanggan";

        // Show loading state
        showToast('Sedang memproses penukaran...');
        
        // 3. Atomic claim on server side
        const requestId = `RW-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        const claimResult = await GASActions.post({
            action: 'claim_reward',
            sheet: 'tukar_poin',
            data: {
                reward_id: rewardId,
                phone: phone,
                customer_name: customerName,
                request_id: requestId
            }
        });

        const claimId = claimResult.claim_id || ('CLM-' + Date.now().toString().slice(-6));
        const pointsUsed = parseFloat(claimResult.points_used || requiredPoints) || 0;
        const newPoints = parseFloat(claimResult.balance_after);
        const finalPoints = Number.isNaN(newPoints) ? Math.max(0, userPoints - pointsUsed) : newPoints;

        // 4. Update local state and UI
        sessionStorage.setItem('user_points', finalPoints);
        const pointsDisplay = document.querySelector('#points-display h4');
        if (pointsDisplay) {
            pointsDisplay.innerHTML = `${escapeHtml(finalPoints.toFixed(1))} <span class="text-sm font-bold">Poin</span>`;
        }

        // 5. Send to WhatsApp for notification
        const waMessage = `*KLAIM REWARD POIN BERHASIL*\n\nID Klaim: ${claimId}\nPelanggan: ${customerName}\nNomor WhatsApp: ${phone}\nReward: ${rewardName}\nPoin Ditukar: ${pointsUsed}\nSisa Poin: ${finalPoints.toFixed(1)}\n\nMohon segera diproses. Terima kasih!`;
        const waUrl = `https://wa.me/628993370200?text=${encodeURIComponent(waMessage)}`;
        
        showToast('Penukaran poin berhasil!');
        
        // Small delay before opening WhatsApp
        setTimeout(() => {
            const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');
            if (popup) popup.opener = null;
        }, 1500);

    } catch (error) {
        console.error('Error in claimReward:', error);
        const msg = buildClaimRewardErrorMessage(error);
        alert(msg);
    }
}

/**
 * ==========================================
 * MODAL KONFIRMASI TUKAR POIN
 * ==========================================
 */

/**
 * Variabel global untuk menyimpan data reward sementara
 */
let pendingRewardData = {
    id: null,
    nama: null,
    poin: null,
    gambar: null,
    deskripsi: null
};

/**
 * Tampilkan modal konfirmasi penukaran poin
 * @param {string} rewardId - ID reward dari database
 */
async function showConfirmTukarModal(rewardId) {
    if (!ensureLoggedInForRewardExchange()) return;
    const userPoints = parseFloat(sessionStorage.getItem('user_points')) || 0;
    
    if (!sessionStorage.getItem('reward_phone')) {
        showToast('Mohon cek poin Anda terlebih dahulu.');
        return;
    }

    try {
        // Fetch reward details
        const rewardData = await ApiService.get(`?sheet=tukar_poin&action=search&id=${rewardId}`, {
            cache: false
        });
        
        if (!rewardData || rewardData.length === 0) {
            showToast('Data hadiah tidak ditemukan.');
            return;
        }

        const reward = rewardData[0];
        const requiredPoints = parseFloat(reward.poin) || 0;
        const rewardName = reward.nama || reward.judul || 'Hadiah';

        // Validasi poin cukup
        if (userPoints < requiredPoints) {
            showToast(`Poin Anda tidak cukup. Dibutuhkan ${requiredPoints} poin, saldo Anda ${userPoints.toFixed(1)} poin.`);
            return;
        }

        // Simpan data reward ke variabel global
        pendingRewardData = {
            id: rewardId,
            nama: rewardName,
            poin: requiredPoints,
            gambar: reward.gambar || '',
            deskripsi: reward.deskripsi || ''
        };

        // Update modal dengan data
        document.getElementById('confirm-reward-name').textContent = rewardName;
        document.getElementById('confirm-reward-points').textContent = requiredPoints;
        document.getElementById('confirm-remaining-points').textContent = (userPoints - requiredPoints).toFixed(1);

        // Tampilkan modal
        const modal = document.getElementById('confirm-tukar-modal');
        modal.classList.remove('hidden');
        document.body.classList.add('modal-active');

    } catch (error) {
        console.error('Error showing confirm modal:', error);
        showToast('Terjadi kesalahan saat memproses permintaan Anda.');
    }
}

/**
 * Tutup modal konfirmasi
 */
function cancelTukarModal() {
    const modal = document.getElementById('confirm-tukar-modal');
    modal.classList.add('hidden');
    document.body.classList.remove('modal-active');
    pendingRewardData = { id: null, nama: null, poin: null, gambar: null, deskripsi: null };
}

/**
 * Lanjutkan ke modal input nama
 */
function proceedToNameInput() {
    // Tutup modal konfirmasi
    document.getElementById('confirm-tukar-modal').classList.add('hidden');
    
    // Buka modal input nama
    const nameModal = document.getElementById('name-input-modal');
    nameModal.classList.remove('hidden');
    
    // Focus ke input field
    setTimeout(() => {
        document.getElementById('claim-name-input').focus();
    }, 100);
}

/**
 * Kembali ke modal konfirmasi
 */
function backToConfirmModal() {
    document.getElementById('name-input-modal').classList.add('hidden');
    document.getElementById('confirm-tukar-modal').classList.remove('hidden');
    document.getElementById('claim-name-input').value = '';
}

/**
 * Submit nama dan lanjutkan proses klaim
 */
async function submitNameAndClaim() {
    const customerName = document.getElementById('claim-name-input').value.trim();
    
    if (!customerName) {
        showToast('Mohon masukkan nama Anda terlebih dahulu.');
        return;
    }

    if (customerName.length < 3) {
        showToast('Nama harus minimal 3 karakter.');
        return;
    }

    // Tutup modal
    document.getElementById('name-input-modal').classList.add('hidden');
    document.body.classList.remove('modal-active');

    // Proses klaim dengan data yang sudah dikumpulkan
    await processClaimReward(pendingRewardData.id, customerName);
}

/**
 * Proses klaim reward (logika utama)
 * @param {string} rewardId - ID reward
 * @param {string} customerName - Nama pelanggan
 */
async function processClaimReward(rewardId, customerName) {
    if (!ensureLoggedInForRewardExchange()) return;
    const phone = sessionStorage.getItem('reward_phone');
    if (!phone) {
        showToast('Mohon cek poin Anda terlebih dahulu.');
        return;
    }
    
    try {
        // 1. Get reward details
        const rewardData = await ApiService.get(`?sheet=tukar_poin&action=search&id=${rewardId}`, {
            cache: false
        });
        
        if (!rewardData || rewardData.length === 0) {
            showToast('Data hadiah tidak ditemukan.');
            return;
        }

        const reward = rewardData[0];
        const requiredPoints = parseFloat(reward.poin) || 0;
        const rewardName = reward.nama || reward.judul || 'Hadiah';
        const userPoints = parseFloat(sessionStorage.getItem('user_points')) || 0;

        // Show loading state
        showToast('Sedang memproses penukaran...');

        // 2. Atomic claim on server side
        const requestId = `RW-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        const claimResult = await GASActions.post({
            action: 'claim_reward',
            sheet: 'tukar_poin',
            data: {
                reward_id: rewardId,
                phone: phone,
                customer_name: customerName,
                request_id: requestId
            }
        });

        const claimId = claimResult.claim_id || ('CLM-' + Date.now().toString().slice(-6));
        const pointsUsed = parseFloat(claimResult.points_used || requiredPoints) || 0;
        const newPoints = parseFloat(claimResult.balance_after);
        const finalPoints = Number.isNaN(newPoints) ? Math.max(0, userPoints - pointsUsed) : newPoints;

        // 3. Update local state and UI
        sessionStorage.setItem('user_points', finalPoints);
        const pointsDisplay = document.querySelector('#points-display h4');
        if (pointsDisplay) {
            pointsDisplay.innerHTML = `${escapeHtml(finalPoints.toFixed(1))} <span class="text-sm font-bold">Poin</span>`;
        }

        // 4. Prepare WhatsApp message
        const waMessage = `*KLAIM REWARD POIN BERHASIL*\n\nID Klaim: ${claimId}\nPelanggan: ${customerName}\nNomor WhatsApp: ${phone}\nReward: ${rewardName}\nPoin Ditukar: ${pointsUsed}\nSisa Poin: ${finalPoints.toFixed(1)}\n\nMohon segera diproses. Terima kasih!`;
        const waUrl = `https://wa.me/628993370200?text=${encodeURIComponent(waMessage)}`;
        
        // Store WhatsApp URL for later use
        window.claimWhatsAppUrl = waUrl;
        
        // Clear pending data
        pendingRewardData = { id: null, nama: null, poin: null, gambar: null, deskripsi: null };
        
        // Close all modals
        document.getElementById('name-input-modal').classList.add('hidden');
        document.getElementById('confirm-tukar-modal').classList.add('hidden');
        
        // Show success modal after a small delay to ensure other modals are closed
        setTimeout(() => {
            showClaimSuccessModal(claimId);
        }, 300);

    } catch (error) {
        console.error('Error processing claim:', error);
        showToast(buildClaimRewardErrorMessage(error));
    }
}

function buildClaimRewardErrorMessage(error) {
    const raw = String((error && error.message) || error || '');
    const normalized = raw.toLowerCase();
    if (normalized.includes('reward_stock_empty')) return 'Stok reward sedang habis.';
    if (normalized.includes('reward_daily_quota_reached')) return 'Quota harian reward sudah habis.';
    if (normalized.includes('points_insufficient')) return 'Poin Anda tidak cukup untuk reward ini.';
    if (normalized.includes('user_not_found')) return 'Data poin pengguna tidak ditemukan.';
    if (normalized.includes('rate_limited')) return 'Terlalu banyak percobaan klaim, coba lagi sebentar.';
    return 'Gagal memproses penukaran. Silakan coba lagi.';
}

function showQRISModal() {
    const modal = document.getElementById('qris-modal');
    if (modal) {
        modal.classList.remove('hidden');
    }
}

function closeQRISModal() {
    const modal = document.getElementById('qris-modal');
    if (modal) {
        modal.classList.add('hidden');
    }
}

// ============ DEEP LINK HANDLER ============
/**
 * Handles deep linking to a product modal via URL hash.
 * e.g., #produk-paket-hemat
 */
async function handleDeepLink() {
    console.log('[DeepLink] Checking for hash:', window.location.hash);
    
    // Wait for products to be loaded if not yet
    if (allProducts.length === 0) {
        console.log('[DeepLink] Products not loaded yet, waiting...');
        // Wait a bit and try again
        setTimeout(handleDeepLink, 500);
        return;
    }

    if (window.location.hash) {
        const hash = window.location.hash.substring(1); // Remove # symbol
        console.log('[DeepLink] Hash found:', hash);

        if (hash.startsWith('produk-')) {
            const productSlug = hash.substring(7); // Remove "produk-" prefix
            console.log('[DeepLink] Looking for product with slug:', productSlug);

            const product = findProductBySlug(productSlug);

            if (product) {
                console.log('[DeepLink] Product found:', product.nama);
                // Give a small delay to ensure UI is ready
                setTimeout(() => {
                    showDetail(product);
                }, 500); // 500ms delay
            } else {
                console.warn('[DeepLink] Product with slug not found:', productSlug);
            }
        }
    }
}

// Handle hash change after page load (when user clicks banner while already on page)
window.addEventListener('hashchange', handleDeepLink, false);

// Add deep link handler to existing DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
    // Wait a bit for products to load first
    setTimeout(handleDeepLink, 1000);
});


/**
 * Show claim success modal with claim ID
 * @param {string} claimId - The claim ID to display
 */
function showClaimSuccessModal(claimId) {
    const modal = document.getElementById('claim-success-modal');
    const claimIdElement = document.getElementById('claim-success-id');

    if (!modal || !claimIdElement) {
        console.error('Claim success modal elements not found.');
        showToast('Klaim berhasil diproses. ID: ' + claimId);
        return;
    }

    claimIdElement.textContent = claimId;
    modal.classList.remove('hidden');
    document.body.classList.add('modal-active');
}

/**
 * Close claim success modal
 */
function closeClaimSuccessModal() {
    const modal = document.getElementById('claim-success-modal');
    if (modal) {
        modal.classList.add('hidden');
    }
    document.body.classList.remove('modal-active');
}

/**
 * Open WhatsApp with claim message
 */
function openClaimWhatsApp() {
    if (window.claimWhatsAppUrl) {
        const popup = window.open(window.claimWhatsAppUrl, '_blank', 'noopener,noreferrer');
        if (popup) popup.opener = null;
        // Close modal after opening WhatsApp
        setTimeout(() => {
            closeClaimSuccessModal();
        }, 500);
    } else {
        showToast('Link WhatsApp klaim belum tersedia.');
    }
}

/**
 * Update payment method info text dynamically with smooth animations
 * @param {string} method - Payment method: 'tunai', 'qris', 'gajian', or 'paylater'
 */
function updatePaymentMethodInfo(method) {
    const infoContainer = document.getElementById('payment-method-info');
    const infoText = document.getElementById('payment-method-info-text');
    const qrisDisplay = document.getElementById('qris-display');
    
    if (!infoContainer || !infoText) return;
    
    // Payment method information mapping
    const paymentInfo = {
        'qris': 'Setelah memilih QRIS, scan kode di bawah lalu lanjutkan kirim pesanan untuk konfirmasi pembayaran.',
        'paylater': 'Setelah memilih PayLater, kami cek kelayakan akun dan tampilkan simulasi tagihannya di bawah.'
    };
    
    // Hide all first with fade out animation
    if (!infoContainer.classList.contains('hidden')) {
        infoContainer.classList.add('opacity-0', 'scale-95');
    }
    if (qrisDisplay && !qrisDisplay.classList.contains('hidden')) {
        qrisDisplay.classList.add('opacity-0', 'scale-95');
    }
    
    // Wait for fade out, then update content
    setTimeout(() => {
        // Update text and show info container
        if (paymentInfo[method]) {
            infoText.textContent = paymentInfo[method];
            infoContainer.classList.remove('hidden');
            
            // Trigger reflow for animation
            void infoContainer.offsetWidth;
            
            // Fade in with animation
            setTimeout(() => {
                infoContainer.classList.remove('opacity-0', 'scale-95');
                infoContainer.classList.add('opacity-100', 'scale-100');
            }, 10);
        } else {
            infoContainer.classList.add('hidden');
        }
        
        // Show QRIS display only for QRIS method
        if (qrisDisplay) {
            if (method === 'qris') {
                qrisDisplay.classList.remove('hidden');
                
                // Trigger reflow for animation
                void qrisDisplay.offsetWidth;
                
                // Fade in with animation
                setTimeout(() => {
                    qrisDisplay.classList.remove('opacity-0', 'scale-95');
                    qrisDisplay.classList.add('opacity-100', 'scale-100');
                }, 10);
            } else {
                qrisDisplay.classList.add('hidden');
            }
        }

        if (method === 'paylater') {
            refreshPaylaterCheckoutState();
        } else {
            renderPaylaterCheckoutState();
        }
    }, 150); // Half of transition duration
}


// Sidebar kategori lama dihapus (Batch 3): duplikat chip filter +
// bottom sheet Kategori di mobile + menu kategori header di desktop.

/**
 * Sync mobile cart count with header cart count
 */
function updateMobileCartCount() {
    const mobileCartCount = document.getElementById('mobile-cart-count');
    const headerCartCount = document.getElementById('cart-count');
    
    if (mobileCartCount && headerCartCount) {
        const count = cart.length;
        
        if (count > 0) {
            mobileCartCount.textContent = count;
            mobileCartCount.classList.remove('hidden');
        } else {
            mobileCartCount.classList.add('hidden');
        }
    }
}

// Hook into existing updateCartUI to sync mobile count
const originalUpdateCartUI = updateCartUI;
updateCartUI = function() {
    if (typeof originalUpdateCartUI === 'function') {
        originalUpdateCartUI();
    }
    updateMobileCartCount();
};

// Initialize mobile cart count on page load
document.addEventListener('DOMContentLoaded', function() {
    updateMobileCartCount();
});

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
