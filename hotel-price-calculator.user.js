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
        totalPriceClassName: 'total-price-row',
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
            .total-price-row {
                display: block;
                font-size: 16px;
                font-weight: 800;
                color: #d4111e;
                margin-top: 2px;
            }
            .total-price-label {
                font-size: 12px;
                font-weight: 400;
                color: #595959;
                margin-left: 4px;
            }
        `,
        translateButtonSelector: 'button.de576f5064.bef8628e61.a9ee5f248d.e0d8514d4d'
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

    function parseCurrencyValue(text) {
        if (!text) return 0;
        // Remove commas and extract first number
        const cleaned = text.replace(/,/g, '').match(/\d+(\.\d+)?/);
        return cleaned ? parseFloat(cleaned[0]) : 0;
    }

    // ============================================================================
    // MOBILE PRICE LOGIC
    // ============================================================================
    async function fetchAndInjectMobilePrices() {
        if (!window.location.hostname.includes('booking.com')) return;
        // Only run on search results or property pages
        if (!location.href.includes('/hotel/') && !location.href.includes('searchresults')) return;
        
        try {
            // ... existing mobile price logic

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
    // TOTAL PRICE CALCULATION
    // ============================================================================
    function injectTotalPrices() {
        if (!window.location.hostname.includes('booking.com')) return;

        // Find all price containers that might have taxes and charges
        const containers = document.querySelectorAll('[data-testid="taxes-and-charges"]');
        
        containers.forEach(taxElem => {
            const taxText = taxElem.textContent.trim();
            // Only proceed if it contains "+" indicating addition
            if (!taxText.includes('+')) return;

            // Find the container that holds both price and taxes
            // On search results, they are usually in the same vertical flex container
            const parent = taxElem.closest('div').parentElement;
            if (!parent || parent.querySelector('.' + CONFIG.totalPriceClassName)) return;

            const priceElem = parent.querySelector('[data-testid="price-and-discounted-price"]');
            if (!priceElem) return;

            const basePriceText = priceElem.textContent;
            const basePrice = parseCurrencyValue(basePriceText);
            const taxes = parseCurrencyValue(taxText);
            
            if (basePrice > 0 && taxes > 0) {
                const total = basePrice + taxes;
                const currencyMatch = basePriceText.match(/[^\d,.]+/);
                const currency = currencyMatch ? currencyMatch[0] : '元';

                const totalDiv = document.createElement('div');
                totalDiv.className = CONFIG.totalPriceClassName;
                totalDiv.innerHTML = `总价: ${total.toLocaleString()}${currency} <span class="total-price-label">(含税费)</span>`;
                
                // Insert after the taxes element
                taxElem.insertAdjacentElement('afterend', totalDiv);
            }
        });
    }

    // ============================================================================
    // REVIEW TRANSLATION LOGIC
    // ============================================================================
    function autoTranslateReviews() {
        if (!location.href.includes('/hotel/')) return;

        // Check if reviews tab/section is present or if we are in the reviews view
        const reviewsSection = document.querySelector('#tab-reviews, [data-testid="property-reviews-tab-content"]');
        if (!reviewsSection && !location.hash.includes('tab-reviews')) return;

        const translateButtons = document.querySelectorAll(CONFIG.translateButtonSelector);
        
        for (const button of translateButtons) {
            // Only click if it's not already clicked/processed and contains "查看翻译"
            // We use a data attribute to prevent infinite clicking if the text doesn't change immediately
            if (!button.dataset.autoclicked && button.textContent.includes('查看翻译')) {
                button.dataset.autoclicked = 'true';
                button.click();
                console.log('[Booking Helper] Auto-clicked translation button');
            }
        }
    }

    // ============================================================================
    // MAIN CONTROL & OBSERVATION
    // ============================================================================
    const debouncedUpdate = debounce(() => {
        fetchAndInjectMobilePrices();
        injectTotalPrices();
        autoTranslateReviews();
    }, CONFIG.debounceDelay);

    const observer = new MutationObserver((mutations) => {
        let shouldUpdate = false;
        for (let m of mutations) {
            if (m.addedNodes.length > 0) {
                // Check if any added node is related to reviews or property cards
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
            injectTotalPrices();
            autoTranslateReviews();
        }
    }, 2000);

    setTimeout(() => {
        fetchAndInjectMobilePrices();
        injectTotalPrices();
        autoTranslateReviews();
    }, 2000);

})();
