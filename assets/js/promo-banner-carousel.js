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
    }

    async fetchBanners() {
        this.fetchFailed = false;
        try {
            const apiUrl = CONFIG.getMainApiUrl();
            console.log('🔄 [PROMO-BANNER] Fetching banners from:', apiUrl);
            
            const response = await fetch(`${apiUrl}?sheet=banners`);
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const allBanners = await response.json();
            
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
                        ${this.banners.map((banner, index) => this.renderBannerSlide(banner, index)).join('')}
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

        this.updateCarousel();
    }

    renderBannerSlide(banner, index) {
        const hasLink = (banner.cta_url && banner.cta_url.trim() !== '') || /paket hemat ceria|paket super lengkap/i.test(banner.title || '');
        const hasCaption = (banner.title && banner.title.trim() !== '') || 
                          (banner.subtitle && banner.subtitle.trim() !== '') || 
                          (banner.cta_text && banner.cta_text.trim() !== '');
        const isLegacyPackage = /paket hemat ceria|paket super lengkap/i.test(banner.title || '');
        const safeTitle = escapeHtml((banner.title || '') + (isLegacyPackage ? ' [CONTOH]' : ''));
        const safeSubtitle = escapeHtml(isLegacyPackage
            ? 'Contoh paket — isi dan harga belum final, belum dijual. Lihat kartu paket contoh di atas.'
            : (banner.subtitle || ''));
        const safeCtaText = escapeHtml(isLegacyPackage ? 'Lihat Paket Contoh' : (banner.cta_text || ''));
        const safeLink = isLegacyPackage ? '#paket-contoh' : sanitizeUrl(banner.cta_url, '#');
        const safeImage = sanitizeUrl(banner.image_url, 'https://placehold.co/1200x400?text=Banner+Promosi');
        const usesCriticalLocalAsset = index === 0 && safeImage.includes(CRITICAL_PROMO_SOURCE_TOKEN);
        const optimizedImage = usesCriticalLocalAsset
            ? CRITICAL_PROMO_LOCAL_ASSET
            : optimizePromoImageUrl(safeImage, 1200, 400);
        const imageWidth = usesCriticalLocalAsset ? 711 : 1200;
        const imageLoading = index === 0 ? 'eager' : 'lazy';
        const fetchPriority = index === 0 ? 'high' : 'low';
        
        // Log deep link detection for debugging
        if (hasLink && typeof banner.cta_url === 'string' && banner.cta_url.startsWith('#produk-')) {
            console.log(`[Banner] Creating deep link for: ${banner.title || 'Untitled'} -> ${banner.cta_url}`);
        }
        
        return `
            <div class="promo-carousel-slide" data-index="${index}">
                <div class="promo-banner-card promo-banner-card--p1">
                    ${hasLink ? `<a href="${safeLink}" class="promo-banner-link">` : ''}
                        <span class="promo-banner-ornament" aria-hidden="true">${escapeHtml(banner.ornament || '🛒')}</span>
                        ${banner.image_url ? `<div class="promo-banner-image-container lazy-image-wrapper">` : '<div class="promo-banner-image-container promo-banner-image-container--empty" aria-hidden="true">'}
                            ${banner.image_url ? `<div class="skeleton skeleton-banner"></div><img src="${optimizedImage}" alt="${safeTitle || 'Kebutuhan harian keluarga — Paket Sembako'}" class="promo-banner-image" loading="${imageLoading}" fetchpriority="${fetchPriority}" decoding="async" width="${imageWidth}" height="400" data-fallback-src="https://placehold.co/1200x400?text=Banner+Promosi" onload="this.classList.add('loaded'); this.previousElementSibling.style.display='none';">` : ''}
                        </div>
                        ${hasCaption ? `
                        <div class="promo-banner-caption">
                            <span class="promo-banner-eyebrow">PAKET SEMBAKO</span>
                            ${banner.title ? `<h3 class="promo-banner-title">${safeTitle}</h3>` : ''}
                            ${banner.subtitle ? `<p class="promo-banner-subtitle">${safeSubtitle}</p>` : ''}
                            ${banner.cta_text && hasLink ? `<span class="promo-cta-button">${safeCtaText}</span>` : ''}
                        </div>
                        ` : ''}
                    ${hasLink ? `</a>` : ''}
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

        // Touch/swipe support
        const track = document.getElementById('promo-carousel-track');
        if (track) {
            let startX = 0;
            let currentX = 0;
            let isDragging = false;

            track.addEventListener('touchstart', (e) => {
                startX = e.touches[0].clientX;
                isDragging = true;
                this.stopAutoRotate();
            });

            track.addEventListener('touchmove', (e) => {
                if (!isDragging) return;
                currentX = e.touches[0].clientX;
            });

            track.addEventListener('touchend', () => {
                if (!isDragging) return;
                isDragging = false;
                
                const diff = startX - currentX;
                if (Math.abs(diff) > 50) {
                    if (diff > 0) {
                        this.next();
                    } else {
                        this.prev();
                    }
                }
                
                this.enableAutoRotate();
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

    updateCarousel() {
        const track = document.getElementById('promo-carousel-track');
        const dots = document.querySelectorAll('.promo-carousel-dot');
        const prevBtn = document.getElementById('promo-carousel-prev');
        const nextBtn = document.getElementById('promo-carousel-next');

        if (!track) return;

        // Calculate offset (100% per slide for full-width banners)
        const offset = -(this.currentIndex * 100);
        track.style.transform = `translateX(${offset}%)`;

        // Update dots
        dots.forEach((dot, index) => {
            dot.classList.toggle('active', index === this.currentIndex);
        });

        // Update navigation buttons state
        if (prevBtn && nextBtn) {
            prevBtn.style.opacity = this.currentIndex === 0 ? '0.5' : '1';
            nextBtn.style.opacity = this.currentIndex >= this.banners.length - 1 ? '0.5' : '1';
        }
    }

    next() {
        if (this.isTransitioning) return;
        
        if (this.currentIndex >= this.banners.length - 1) {
            this.currentIndex = 0;
        } else {
            this.currentIndex++;
        }

        this.isTransitioning = true;
        this.updateCarousel();
        setTimeout(() => {
            this.isTransitioning = false;
        }, 500);
    }

    prev() {
        if (this.isTransitioning) return;
        
        if (this.currentIndex <= 0) {
            this.currentIndex = this.banners.length - 1;
        } else {
            this.currentIndex--;
        }

        this.isTransitioning = true;
        this.updateCarousel();
        setTimeout(() => {
            this.isTransitioning = false;
        }, 500);
    }

    goToSlide(index) {
        if (this.isTransitioning || index === this.currentIndex) return;
        
        this.currentIndex = index;
        this.isTransitioning = true;
        this.updateCarousel();
        setTimeout(() => {
            this.isTransitioning = false;
        }, 500);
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
            promoBannerCarousel.updateCarousel();
        }
    }, 250);
});
