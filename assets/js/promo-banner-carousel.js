/**
 * Promotional Banner Carousel
 * Menampilkan banner promosi dari sheet "banners" di SheetDB
 * Mendukung manajemen konten terpusat dengan status dan tanggal
 */

var escapeHtml = (window.FrontendSanitize && window.FrontendSanitize.escapeHtml) || ((value) => String(value || ''));
var sanitizeUrl = (window.FrontendSanitize && window.FrontendSanitize.sanitizeUrl) || ((url) => String(url || ''));
var ensureImageFallbackHandler = (window.FrontendSanitize && window.FrontendSanitize.ensureImageFallbackHandler) || (() => {});
const CRITICAL_PROMO_SOURCE_TOKEN = '89e4f2107469771.5fa81a797ee6a';
const CRITICAL_PROMO_LOCAL_ASSET = 'assets/img/promo-critical.webp';
// Slide bawaan P1 (keputusan final RIDO) bila banner admin kosong/gagal dimuat.
const DEFAULT_P1_SLIDES = [
    { title: 'Gratis Ongkir Radius 500 Meter', subtitle: 'Min. belanja Rp50.000 · Kota Serang. Di luar radius ongkir menyesuaikan.', cta_text: 'Belanja Sekarang', cta_url: '#katalog-produk', image_url: '', ornament: '🛒' },
    { title: 'Paket Sembako [CONTOH]', subtitle: 'Isi dan harga paket masih contoh — belum final, belum dijual.', cta_text: 'Lihat Paket', cta_url: '#paket-contoh', image_url: '', ornament: '📦' },
    { title: 'Pembayaran Mudah', subtitle: 'COD, transfer, QRIS, e-wallet. Bayar Gajian syarat belum final [CONTOH].', cta_text: 'Lihat Cara Belanja', cta_url: 'cara-belanja.html', image_url: '', ornament: '💳' }
];

function optimizePromoImageUrl(url, width, height) {
    const safeUrl = sanitizeUrl(url, 'https://placehold.co/1200x400?text=Banner+Promosi');
    if (!safeUrl || typeof safeUrl !== 'string') return safeUrl;

    if (safeUrl.includes('ik.imagekit.io')) {
        const transform = `tr=w-${width},h-${height},c-at_max,q-70,f-webp`;
        return safeUrl.includes('?')
            ? `${safeUrl}&${transform}`
            : `${safeUrl}?${transform}`;
    }

    return safeUrl;
}

class PromotionalBannerCarousel {
    constructor() {
        this.banners = [];
        this.currentIndex = 0;
        this.autoRotateInterval = null;
        this.autoRotateEnabled = false;
        this.isTransitioning = false;
        this.fetchFailed = false;
        this.autoRotateDelay = 5000; // 5 detik per slide
        this.init();
    }

    async init() {
        await this.fetchBanners();
        if (this.banners.length === 0) {
            this.banners = DEFAULT_P1_SLIDES.slice();
        }
        ensureImageFallbackHandler();
        this.render();
        this.setupEventListeners();
        this.enableAutoRotate();
    }

    async fetchBanners() {
        this.fetchFailed = false;
        try {
            const apiUrl = CONFIG.getMainApiUrl();
            console.log('🔄 [PROMO-BANNER] Fetching banners from:', apiUrl);
            
            const allBanners = await FirestoreCatalog.withFallback(
                () => FirestoreCatalog.fetchBanners(),
                async () => {
                    const response = await fetch(`${apiUrl}?sheet=banners`);
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                    }
                    return response.json();
                });
            
            // Filter banner yang aktif dan dalam rentang tanggal yang valid
            const now = new Date();
            this.banners = allBanners.filter(banner => {
                // Cek status
                const status = String(banner.status || '').trim().toLowerCase();
                const activeStatuses = {
                    active: true,
                    aktif: true,
                    true: true,
                    '1': true,
                    yes: true
                };
                if (status && !activeStatuses[status]) {
                    return false;
                }
                
                // Cek tanggal mulai (jika ada)
                if (banner.start_date) {
                    const startDate = new Date(banner.start_date);
                    if (now < startDate) {
                        return false;
                    }
                }
                
                // Cek tanggal akhir (jika ada)
                if (banner.end_date) {
                    const endDate = new Date(banner.end_date);
                    if (now > endDate) {
                        return false;
                    }
                }
                
                return true;
            });
            
            console.log(`✅ [PROMO-BANNER] Loaded ${this.banners.length} active banners`);
        } catch (error) {
            console.error('❌ [PROMO-BANNER] Error fetching banners:', error);
            this.banners = [];
            this.fetchFailed = true;
        }
    }

    hideContainer() {
        const container = document.getElementById('promo-banner-carousel-container');
        if (container) {
            container.style.display = 'none';
        }
    }

    render() {
        const container = document.getElementById('promo-banner-carousel-container');
        if (!container) {
            console.warn('⚠️ [PROMO-BANNER] Container not found');
            return;
        }

        container.style.display = 'block';
        
        // Jika hanya ada 1 banner, sembunyikan navigasi
        const showNavigation = this.banners.length > 1;
        
        container.innerHTML = `
            <div class="promo-banner-wrapper">
                ${showNavigation ? `
                <button class="promo-carousel-nav promo-carousel-prev" id="promo-carousel-prev" aria-label="Previous">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
                    </svg>
                </button>
                ` : ''}
                
                <div class="promo-carousel-track-container">
                    <div class="promo-carousel-track" id="promo-carousel-track">
                        ${showNavigation ? this.renderBannerSlide(this.banners[this.banners.length - 1], this.banners.length - 1, true) : ''}
                        ${this.banners.map((banner, index) => this.renderBannerSlide(banner, index)).join('')}
                        ${showNavigation ? this.renderBannerSlide(this.banners[0], 0, true) : ''}
                    </div>
                </div>
                
                ${showNavigation ? `
                <button class="promo-carousel-nav promo-carousel-next" id="promo-carousel-next" aria-label="Next">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                    </svg>
                </button>
                ` : ''}
            </div>
            


            ${showNavigation ? `
            <div class="promo-carousel-dots" id="promo-carousel-dots">
                ${this.banners.map((_, index) => `
                    <button class="promo-carousel-dot ${index === 0 ? 'active' : ''}" data-index="${index}" aria-label="Go to slide ${index + 1}"></button>
                `).join('')}
            </div>
            ` : ''}
        `;

        // Posisikan slide pertama di tengah rail tanpa animasi.
        requestAnimationFrame(() => this.updateCarousel('auto'));
    }

    renderBannerSlide(banner, index, isClone = false) {
        const hasLink = (banner.cta_url && banner.cta_url.trim() !== '') || /paket hemat ceria|paket super lengkap/i.test(banner.title || '');
        const isLegacyPackage = /paket hemat ceria|paket super lengkap/i.test(banner.title || '');
        const safeTitle = escapeHtml((banner.title || '') + (isLegacyPackage ? ' [CONTOH]' : ''));
        const safeLink = isLegacyPackage ? '#paket-contoh' : sanitizeUrl(banner.cta_url, '#');
        const safeImage = sanitizeUrl(banner.image_url, 'https://placehold.co/1200x400?text=Banner+Promosi');
        const usesCriticalLocalAsset = !isClone && index === 0 && safeImage.includes(CRITICAL_PROMO_SOURCE_TOKEN);
        const optimizedImage = usesCriticalLocalAsset
            ? CRITICAL_PROMO_LOCAL_ASSET
            : optimizePromoImageUrl(safeImage, 1200, 400);
        const imageWidth = usesCriticalLocalAsset ? 711 : 1200;
        const imageLoading = index === 0 && !isClone ? 'eager' : 'lazy';
        const fetchPriority = index === 0 && !isClone ? 'high' : 'low';
        const ariaLabel = safeTitle || 'Banner promosi Paket Sembako';

        // Gambar saja (keputusan RIDO 2026-12-16): tanpa label/judul/
        // keterangan/tombol overlay. Seluruh banner bisa diklik;
        // judul slide hanya jadi aria-label aksesibilitas.
        return `
            <div class="promo-carousel-slide" data-index="${index}"${isClone ? ' data-clone="true" aria-hidden="true"' : ''}>
                <div class="promo-banner-card promo-banner-card--p1">
                    ${hasLink ? `<a href="${safeLink}" class="promo-banner-link" aria-label="${ariaLabel}"${isClone ? ' tabindex="-1"' : ''}>` : `<div class="promo-banner-link" role="img" aria-label="${ariaLabel}">`}
                        ${banner.image_url ? `<div class="promo-banner-image-container lazy-image-wrapper">` : '<div class="promo-banner-image-container promo-banner-image-container--empty" aria-hidden="true">'}
                            ${banner.image_url ? `<div class="skeleton skeleton-banner"></div><img src="${optimizedImage}" alt="" class="promo-banner-image" loading="${imageLoading}" fetchpriority="${fetchPriority}" decoding="async" width="${imageWidth}" height="400" data-fallback-src="https://placehold.co/1200x400?text=Banner+Promosi" onload="this.classList.add('loaded'); this.previousElementSibling.style.display='none';">` : ''}
                        </div>
                    ${hasLink ? `</a>` : `</div>`}
                </div>
            </div>
        `;
    }

    setupEventListeners() {
        const prevBtn = document.getElementById('promo-carousel-prev');
        const nextBtn = document.getElementById('promo-carousel-next');
        const dots = document.querySelectorAll('.promo-carousel-dot');

        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                this.prev();
                this.stopAutoRotate();
                this.enableAutoRotate();
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                this.next();
                this.stopAutoRotate();
                this.enableAutoRotate();
            });
        }

        dots.forEach(dot => {
            dot.addEventListener('click', (e) => {
                const index = parseInt(e.target.dataset.index);
                this.goToSlide(index);
                this.stopAutoRotate();
                this.enableAutoRotate();
            });
        });

        // Rail scroll-snap native: geser mengikuti banner aktif tengah,
        // titik indikator mengikuti; clone ujung melompat ke slide asli.
        const track = document.getElementById('promo-carousel-track');
        if (track) {
            let scrollTimer = null;
            track.addEventListener('scroll', () => {
                const nearest = this.nearestSlideIndex(track);
                if (nearest !== null && nearest !== this.currentIndex) {
                    this.currentIndex = nearest;
                    this.updateDots();
                }
                clearTimeout(scrollTimer);
                scrollTimer = setTimeout(() => this.settleClone(track), 140);
            }, { passive: true });
            ['pointerdown', 'touchstart', 'wheel'].forEach((eventName) => {
                track.addEventListener(eventName, () => {
                    this.stopAutoRotate();
                    clearTimeout(this.resumeTimer);
                    this.resumeTimer = setTimeout(() => this.enableAutoRotate(), 4000);
                }, { passive: true });
            });
        }

        // Pause on hover (desktop only)
        const container = document.getElementById('promo-banner-carousel-container');
        if (container && window.innerWidth >= 768) {
            container.addEventListener('mouseenter', () => {
                this.stopAutoRotate();
            });

            container.addEventListener('mouseleave', () => {
                this.startAutoRotate();
            });
        }
    }

    slideChildren(track) {
        return Array.from(track.querySelectorAll('.promo-carousel-slide'));
    }

    // Indeks anak rail untuk slide asli (clone terakhir di awal bila >1).
    childIndexFor(index) {
        return this.banners.length > 1 ? index + 1 : index;
    }

    scrollToChild(track, childIndex, behavior = 'smooth') {
        const child = this.slideChildren(track)[childIndex];
        if (!child) return;
        const left = child.offsetLeft - (track.clientWidth - child.clientWidth) / 2;
        track.scrollTo({ left, behavior });
    }

    nearestChildIndex(track) {
        const children = this.slideChildren(track);
        if (!children.length) return null;
        const center = track.scrollLeft + track.clientWidth / 2;
        let best = 0;
        let bestDistance = Infinity;
        children.forEach((child, i) => {
            const distance = Math.abs(child.offsetLeft + child.clientWidth / 2 - center);
            if (distance < bestDistance) { bestDistance = distance; best = i; }
        });
        return best;
    }

    nearestSlideIndex(track) {
        const childIndex = this.nearestChildIndex(track);
        if (childIndex === null) return null;
        if (this.banners.length <= 1) return 0;
        if (childIndex === 0) return this.banners.length - 1;
        if (childIndex === this.banners.length + 1) return 0;
        return childIndex - 1;
    }

    // Setelah berhenti di clone ujung, lompat diam-diam ke slide asli.
    settleClone(track) {
        if (this.banners.length <= 1) return;
        const childIndex = this.nearestChildIndex(track);
        if (childIndex === 0) {
            this.currentIndex = this.banners.length - 1;
            this.scrollToChild(track, this.childIndexFor(this.currentIndex), 'auto');
            this.updateDots();
        } else if (childIndex === this.banners.length + 1) {
            this.currentIndex = 0;
            this.scrollToChild(track, this.childIndexFor(0), 'auto');
            this.updateDots();
        }
    }

    updateDots() {
        document.querySelectorAll('.promo-carousel-dot').forEach((dot, index) => {
            dot.classList.toggle('active', index === this.currentIndex);
        });
    }

    updateCarousel(behavior = 'smooth') {
        const track = document.getElementById('promo-carousel-track');
        if (!track) return;
        this.scrollToChild(track, this.childIndexFor(this.currentIndex), behavior);
        this.updateDots();
        const prevBtn = document.getElementById('promo-carousel-prev');
        const nextBtn = document.getElementById('promo-carousel-next');
        if (prevBtn && nextBtn) {
            prevBtn.style.opacity = '1';
            nextBtn.style.opacity = '1';
        }
    }

    next() {
        if (this.banners.length <= 1) return;
        const track = document.getElementById('promo-carousel-track');
        if (this.currentIndex >= this.banners.length - 1) {
            // Geser ke clone slide pertama, lalu settleClone melompat balik.
            this.currentIndex = 0;
            if (track) this.scrollToChild(track, this.banners.length + 1);
            this.updateDots();
        } else {
            this.currentIndex++;
            this.updateCarousel();
        }
    }

    prev() {
        if (this.banners.length <= 1) return;
        const track = document.getElementById('promo-carousel-track');
        if (this.currentIndex <= 0) {
            this.currentIndex = this.banners.length - 1;
            if (track) this.scrollToChild(track, 0);
            this.updateDots();
        } else {
            this.currentIndex--;
            this.updateCarousel();
        }
    }

    goToSlide(index) {
        if (index === this.currentIndex) return;
        this.currentIndex = index;
        this.updateCarousel();
    }

    startAutoRotate() {
        if (!this.autoRotateEnabled) return;
        if (this.banners.length <= 1) return; // Tidak perlu rotasi jika hanya 1 banner
        
        this.stopAutoRotate();
        this.autoRotateInterval = setInterval(() => {
            this.next();
        }, this.autoRotateDelay);
    }

    enableAutoRotate() {
        if (!this.autoRotateEnabled) {
            this.autoRotateEnabled = true;
        }
        this.startAutoRotate();
    }

    stopAutoRotate() {
        if (this.autoRotateInterval) {
            clearInterval(this.autoRotateInterval);
            this.autoRotateInterval = null;
        }
    }

    async refresh() {
        this.stopAutoRotate();
        await this.fetchBanners();
        this.currentIndex = 0;
        
        if (this.banners.length === 0) {
            this.banners = DEFAULT_P1_SLIDES.slice();
        }
        this.render();
        this.setupEventListeners();
        if (this.autoRotateEnabled) {
            this.startAutoRotate();
        }
    }
}

// The script is loaded at the end of index.html, so start immediately when
// the critical banner container already exists. This avoids waiting for the
// DOMContentLoaded event before opening the banners request.
let promoBannerCarousel;
const startPromoBannerCarousel = () => {
    promoBannerCarousel = new PromotionalBannerCarousel();
};
if (document.getElementById('promo-banner-carousel-container')) {
    startPromoBannerCarousel();
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        startPromoBannerCarousel();
    });
} else {
    startPromoBannerCarousel();
}

// Handle window resize
let promoResizeTimeout;
window.addEventListener('resize', () => {
    clearTimeout(promoResizeTimeout);
    promoResizeTimeout = setTimeout(() => {
        if (promoBannerCarousel) {
            promoBannerCarousel.updateCarousel('auto');
        }
    }, 250);
});
