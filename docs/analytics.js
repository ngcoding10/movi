// Analytics (Google Analytics 4), error monitoring (Sentry) and Google AdSense (at the end). Paste the IDs here to switch them on;
// left empty, nothing is loaded. Both load only after the page has finished loading, so they never
// slow the first screen. Every page includes this file with <script src="analytics.js" defer>.
window.MOVI_ANALYTICS = {
  GA_ID: "",       // e.g. "G-XXXXXXXXXX"
  SENTRY_DSN: "",  // e.g. "https://abc123@o0.ingest.sentry.io/0"
};

(function () {
  var cfg = window.MOVI_ANALYTICS || {};

  // Google Consent Mode v2: ad and analytics cookies stay off in the EEA, the UK and Switzerland until
  // the visitor agrees (the AdSense consent message updates this). Set first, before any Google tag.
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  var CONSENT_REGIONS = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU", "MT", "NL", "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "GB", "CH"];
  gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", region: CONSENT_REGIONS, wait_for_update: 500 });
  gtag("consent", "default", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted" });

  if (!cfg.GA_ID && !cfg.SENTRY_DSN) return;

  function addScript(src, onload, cors) {
    var s = document.createElement("script");
    s.src = src; s.async = true;
    if (cors) s.crossOrigin = "anonymous";
    if (onload) s.onload = onload;
    document.head.appendChild(s);
  }
  function start() {
    if (cfg.GA_ID) {
      gtag("js", new Date());
      gtag("config", cfg.GA_ID);
      addScript("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(cfg.GA_ID));
    }
    if (cfg.SENTRY_DSN) {
      addScript("https://browser.sentry-cdn.com/8.42.0/bundle.min.js", function () {
        if (window.Sentry) window.Sentry.init({ dsn: cfg.SENTRY_DSN, sendDefaultPii: false });
      }, true);
    }
  }
  function later() { (window.requestIdleCallback || function (f) { setTimeout(f, 1); })(start, { timeout: 4000 }); }
  if (document.readyState === "complete") later(); else window.addEventListener("load", later);
})();

// Google AdSense. Empty ADSENSE_CLIENT = no ads and nothing loads. Set it (and AD_SLOTS) with
// `python3 tools/go_live.py --adsense ca-pub-... --slot NAME=ID` rather than by hand.
// AD_SLOTS maps each ad space on a page (its data-ad-slot or data-slot name, or 'default') to an ad unit ID.
// A space with no unit ID is removed; with no unit IDs at all, Auto ads (switched on in AdSense) place the ads.
// Consent: the Consent Mode defaults above apply, and AdSense's own consent message (Privacy & messaging) updates them.
(function () {
  var ADSENSE_CLIENT = '';
  var AD_SLOTS = {};
  if (!/^ca-pub-\d+$/.test(ADSENSE_CLIENT)) return;

  function start() {
    var s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADSENSE_CLIENT;
    document.head.appendChild(s);
    var boxes = document.querySelectorAll('.ad-slot');
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      var id = AD_SLOTS[box.getAttribute('data-ad-slot') || box.getAttribute('data-slot') || 'default'] || AD_SLOTS['default'];
      if (!id) { box.parentNode.removeChild(box); continue; }
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', ADSENSE_CLIENT);
      ins.setAttribute('data-ad-slot', id);
      ins.setAttribute('data-ad-format', 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      box.textContent = '';
      box.appendChild(ins);
      box.removeAttribute('aria-hidden');
      box.classList.add('ad-on');
      document.body.classList.add('ads');
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
