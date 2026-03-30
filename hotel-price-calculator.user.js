// ==UserScript==
// @name         Booking.com Mobile Price Viewer
// @namespace    https://github.com/MichaelYochpaz/User-Scripts
// @version      3.1.0
// @description  Displays mobile-exclusive prices on the desktop version of Booking.com
// @author       Michael Yochpaz (Modified)
// @match        *://*.booking.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @connect      booking.com
// @noframes
// @run-at       document-idle
// @icon         https://cf.bstatic.com/static/img/favicon/40749a316c45e239a7149b6711ea4c48d10f8d89.ico
// ==/UserScript==

(function() {
    'use strict';

    // ============================================================================
    // CONFIGURATION & STYLES
    // ============================================================================
    const CONFIG = {
        mobileUserAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.123 Mobile Safari/537.36',
        debounceDelay: 750,
        badgeClassName: 'mobile-price-badge',
        style: `
            .mobile-price-badge {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 3px 10px;
                margin-top: 4px;
                background: #dcefdc;
                border: 1px solid #81c784;
                border-radius: 4px;
                font-size: 14px;
                font-weight: 700;
                color: #2e7d32;
                cursor: help;
                width: fit-content;
            }
            .mobile-price-badge-icon { margin-right: 4px; }
        `
    };

    GM_addStyle(CONFIG.style);

    // ============================================================================
    // UTILITIES
    // ============================================================================
    function debounce(func, delay) {
        let timeout;
        return (...args) => {
            clearTimeout(timeout);
            timeout = setTimeout(() => func(...args), delay);
        };
    }

    // ============================================================================
    // MOBILE PRICE LOGIC
    // ============================================================================
    async function fetchAndInjectMobilePrices() {
        if (!window.location.hostname.includes('booking.com')) return;
        
        try {
            GM_xmlhttpRequest({
                method: 'GET',
                url: window.location.href,
                headers: { 'User-Agent': CONFIG.mobileUserAgent },
                onload: (response) => {
                    const parser = new DOMParser();
                    const doc = parser.parseFromString(response.responseText, 'text/html');
                    const priceMap = new Map();

                    // Parse JSON for prices from mobile page
                    doc.querySelectorAll('script[type="application/json"]').forEach(s => {
                        if (s.textContent.includes('priceDisplayInfoIrene')) {
                            try {
                                const data = JSON.parse(s.textContent);
                                (function traverse(obj) {
                                    if (!obj || typeof obj !== 'object') return;
                                    if (obj.priceDisplayInfoIrene && obj.displayName?.text) {
                                        const info = obj.priceDisplayInfoIrene;
                                        const badges = info.badges || [];
                                        const discounts = info.discounts || [];
                                        
                                        // Check for Mobile Deal
                                        const isMobileDeal = badges.some(b => b.identifier === 'Mobile Rate') ||
                                                             discounts.some(d => d.productId === 'mobile-discount');
                                        
                                        if (isMobileDeal) {
                                            const name = obj.displayName.text.trim();
                                            const priceText = info.displayPrice?.amountPerStay?.amount;
                                            if (name && priceText) priceMap.set(name, priceText);
                                        }
                                    }
                                    for (let k in obj) traverse(obj[k]);
                                })(data);
                            } catch(e) {}
                        }
                    });

                    // Inject badges into desktop cards
                    document.querySelectorAll('[data-testid="property-card"]').forEach(card => {
                        const title = card.querySelector('[data-testid="title"]')?.textContent?.trim();
                        const mobilePrice = priceMap.get(title);
                        if (mobilePrice && !card.querySelector('.' + CONFIG.badgeClassName)) {
                            const badge = document.createElement('div');
                            badge.className = CONFIG.badgeClassName;
                            badge.title = '这房型在移动设备上更便宜，请通过手机预订以享受此价格。';
                            badge.innerHTML = `<span class="mobile-price-badge-icon">📱</span><span>移动端专享价: ${mobilePrice}</span>`;
                            
                            // Target the price display area
                            const target = card.querySelector('[data-testid="price-and-discounted-price"]') || 
                                           card.querySelector('[data-testid="availability-rate-information"]');
                            if (target) {
                                target.parentElement.appendChild(badge);
                            }
                        }
                    });
                }
            });
        } catch (e) {
            console.error("Mobile price fetching failed", e);
        }
    }

    // ============================================================================
    // MAIN CONTROL & OBSERVATION
    // ============================================================================
    const debouncedUpdate = debounce(fetchAndInjectMobilePrices, CONFIG.debounceDelay);
    const observer = new MutationObserver((mutations) => {
        let shouldUpdate = false;
        for (let m of mutations) {
            if (m.addedNodes.length > 0) {
                shouldUpdate = true;
                break;
            }
        }
        if (shouldUpdate) debouncedUpdate();
    });

    observer.observe(document.body, { childList: true, subtree: true });

    // SPA support / Initial run
    let currentUrl = location.href;
    setInterval(() => {
        if (location.href !== currentUrl) {
            currentUrl = location.href;
            fetchAndInjectMobilePrices();
        }
    }, 2000);

    setTimeout(fetchAndInjectMobilePrices, 2000);

})();
