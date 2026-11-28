/**
 * Promotional Banner Carousel
 * Menampilkan banner promosi dari sheet "banners" di SheetDB
 * Mendukung manajemen konten terpusat dengan status dan tanggal
 */

var escapeHtml = (window.FrontendSanitize && window.FrontendSanitize.escapeHtml) || ((value) => String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[character])));
var sanitizeUrl = (window.FrontendSanitize && window.FrontendSanitize.sanitizeUrl) || ((url, fallback = '') => {
    const value = String(url || '').trim();
    return /^(https?:\/\/|\/(?!\/)|\.\/|\.\.\/|#)/i.test(value) ? value : fallback;
});
var ensureImageFallbackHandler = (window.FrontendSanitize && window.FrontendSanitize.ensureImageFallbackHandler) || (() => {});
const CRITICAL_PROMO_SOURCE_TOKEN = '89e4f2107469771.5fa81a797ee6a';
const CRITICAL_PROMO_LOCAL_ASSET = 'assets/img/promo-critical.webp';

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
        if (this.banners.length > 0) {
            ensureImageFallbackHandler();
            this.render();
            this.setupEventListeners();
        } else if (!this.fetchFailed) {
            this.hideContainer();
        }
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
                <button type="button" class="promo-carousel-nav promo-carousel-prev" id="promo-carousel-prev" aria-label="Banner sebelumnya" aria-controls="promo-carousel-track">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
                    </svg>
                </button>
                ` : ''}
                
                <div class="promo-carousel-track-container">
                    <div class="promo-carousel-track" id="promo-carousel-track" aria-live="off">
                        ${this.banners.map((banner, index) => this.renderBannerSlide(banner, index)).join('')}
                    </div>
                </div>
                
                ${showNavigation ? `
                <button type="button" class="promo-carousel-nav promo-carousel-next" id="promo-carousel-next" aria-label="Banner berikutnya" aria-controls="promo-carousel-track">
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                    </svg>
                </button>
                ` : ''}
            </div>
            


            ${showNavigation ? `
            <div class="promo-carousel-dots" id="promo-carousel-dots" role="group" aria-label="Pilih banner promosi">
                ${this.banners.map((_, index) => `
                    <button type="button" class="promo-carousel-dot ${index === 0 ? 'active' : ''}" data-index="${index}" aria-controls="promo-carousel-track" aria-current="${index === 0 ? 'true' : 'false'}" aria-label="Tampilkan banner ${index + 1}"></button>
                `).join('')}
            </div>
            ` : ''}
        `;

        this.updateCarousel();
    }

    renderBannerSlide(banner, index) {
        const hasLink = banner.cta_url && banner.cta_url.trim() !== '';
        const hasCaption = (banner.title && banner.title.trim() !== '') || 
                          (banner.subtitle && banner.subtitle.trim() !== '') || 
                          (banner.cta_text && banner.cta_text.trim() !== '');
        const safeTitle = escapeHtml(banner.title || '');
        const safeSubtitle = escapeHtml(banner.subtitle || '');
        const safeCtaText = escapeHtml(banner.cta_text || '');
        const safeLink = sanitizeUrl(banner.cta_url, '#');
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
            <div class="promo-carousel-slide" data-index="${index}" role="group" aria-roledescription="slide" aria-label="Slide ${index + 1} dari ${this.banners.length}: ${safeTitle || 'Banner promosi'}" aria-hidden="${index !== 0}" ${index !== 0 ? 'inert' : ''}>
                <div class="promo-banner-card">
                    ${hasLink ? `<a href="${safeLink}" class="promo-banner-link">` : ''}
                        <div class="promo-banner-image-container lazy-image-wrapper">
                            <div class="skeleton skeleton-banner"></div>
                            <img src="${optimizedImage}" alt="${safeTitle || 'Banner Promosi'}" class="promo-banner-image" loading="${imageLoading}" fetchpriority="${fetchPriority}" decoding="async" width="${imageWidth}" height="400" data-fallback-src="https://placehold.co/1200x400?text=Banner+Promosi" onload="this.classList.add('loaded'); this.previousElementSibling.style.display='none';">
                        </div>
                        ${hasCaption ? `
                        <div class="promo-banner-caption">
                            <span class="promo-banner-eyebrow">PROMO PILIHAN</span>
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
                const index = Number.parseInt(e.currentTarget.dataset.index, 10);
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
                currentX = startX;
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

            track.addEventListener('touchcancel', () => {
                isDragging = false;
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
        const slides = track ? track.querySelectorAll('.promo-carousel-slide') : [];
        const prevBtn = document.getElementById('promo-carousel-prev');
        const nextBtn = document.getElementById('promo-carousel-next');

        if (!track) return;

        // Calculate offset (100% per slide for full-width banners)
        const offset = -(this.currentIndex * 100);
        track.style.transform = `translateX(${offset}%)`;

        // Update dots
        dots.forEach((dot, index) => {
            const isActive = index === this.currentIndex;
            dot.classList.toggle('active', isActive);
            dot.setAttribute('aria-current', String(isActive));
        });

        slides.forEach((slide, index) => {
            const isActive = index === this.currentIndex;
            slide.setAttribute('aria-hidden', String(!isActive));
            slide.inert = !isActive;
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
        if (!Number.isInteger(index) || index < 0 || index >= this.banners.length || this.isTransitioning || index === this.currentIndex) return;
        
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
        
        if (this.banners.length > 0) {
            this.render();
            this.setupEventListeners();
            if (this.autoRotateEnabled) {
                this.startAutoRotate();
            }
        } else {
            this.hideContainer();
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
