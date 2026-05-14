/**
 * FitalPay Funnel — App Logic (IIFE)
 * pagos.fital.xyz
 *
 * Reads config from window.FUNNEL_CONFIG (set by copy.js).
 * All analytics events include funnel_id for pipeline attribution.
 */
(function() {
  'use strict';

  /* ===================================================================
     Configuration — read from FUNNEL_CONFIG with sensible fallbacks
     =================================================================== */
  var _cfg = window.FUNNEL_CONFIG || {};
  var WA_NUMBER = _cfg.waNumber || '15557908850';
  var API_BASE = _cfg.apiBase || '';
  var FUNNEL_ID = _cfg.funnelId || 'SEG-E-005';

  /* Dev mode — console logging for localhost */
  var _devMode = (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

  /* Page-load timestamp for time-based tracking */
  var _pageLoadTime = Date.now();

  /* One-shot tracking flags */
  var _calcEngaged = false;
  var _formStarted = false;

  /* ===================================================================
     i18n Engine
     =================================================================== */
  var i18n = {
    current: 'en',

    init: function() {
      var urlLang = new URLSearchParams(location.search).get('lang');
      var stored = localStorage.getItem('fp_lang');
      var browser = (navigator.language || '').slice(0, 2);
      this.current = urlLang || stored || (browser === 'es' ? 'es' : 'en');
      this.apply();
    },

    apply: function() {
      localStorage.setItem('fp_lang', this.current);
      document.documentElement.lang = this.current;

      var elements = document.querySelectorAll('[data-i18n]');
      for (var i = 0; i < elements.length; i++) {
        var el = elements[i];
        var key = el.getAttribute('data-i18n');
        var text = this.t(key);
        if (text && text !== key) {
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            el.placeholder = text;
          } else {
            el.textContent = text;
          }
        }
      }

      // Update lang toggle button text
      var toggles = document.querySelectorAll('.lang-toggle');
      for (var k = 0; k < toggles.length; k++) {
        toggles[k].innerHTML = this.current === 'en' ? '<span aria-hidden="true">\ud83c\uddea\ud83c\uddf8</span> ES' : '<span aria-hidden="true">\ud83c\uddfa\ud83c\uddf8</span> EN';
      }

      // Swap bilingual images
      var i18nImgs = document.querySelectorAll('.i18n-img');
      for (var m = 0; m < i18nImgs.length; m++) {
        var srcAttr = 'data-i18n-src-' + this.current;
        var newSrc = i18nImgs[m].getAttribute(srcAttr);
        if (newSrc && i18nImgs[m].src.indexOf(newSrc) === -1) {
          i18nImgs[m].src = newSrc;
        }
      }

      // Re-init rotator words if active
      if (_rotatorInterval) {
        clearInterval(_rotatorInterval);
        initRotator();
      }
    },

    toggle: function() {
      this.current = this.current === 'en' ? 'es' : 'en';
      this.apply();
      // Update URL without reload so lang persists on share / back-nav
      var url = new URL(location.href);
      url.searchParams.set('lang', this.current);
      history.replaceState(null, '', url.toString());
    // Visual confirmation animation
    var _toggles = document.querySelectorAll('.lang-toggle');
    for (var j = 0; j < _toggles.length; j++) {
      _toggles[j].classList.add('lang-toggled');
      (function(t) { setTimeout(function() { t.classList.remove('lang-toggled'); }, 350); })(_toggles[j]);
    }
    },

    t: function(key) {
      if (!window.TRANSLATIONS) return key;
      var lang = window.TRANSLATIONS[this.current];
      if (!lang) return key;
      return lang[key] || key;
    }
  };

  /* ===================================================================
     UTM Capture
     =================================================================== */
  var utm = {
    params: {},

    init: function() {
      var sp = new URLSearchParams(location.search);
      var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
      for (var i = 0; i < keys.length; i++) {
        var v = sp.get(keys[i]);
        if (v) this.params[keys[i]] = v;
      }
      // Capture TikTok click ID for attribution
      var ttclid = sp.get('ttclid');
      if (ttclid) this.params.ttclid = ttclid;
      // Capture Google Click ID and auto-set UTMs for Google Ads
      var gclid = sp.get('gclid');
      if (gclid) {
        localStorage.setItem('fital_gclid', gclid);
        localStorage.setItem('fital_gclid_ts', Date.now().toString());
        if (!this.params.utm_source) this.params.utm_source = 'google';
        if (!this.params.utm_medium) this.params.utm_medium = 'cpc';
      }
      // Capture Facebook Click ID for Meta CAPI deduplication
      var fbclid = sp.get('fbclid');
      if (fbclid) {
        localStorage.setItem('fital_fbclid', fbclid);
        localStorage.setItem('fital_fbclid_ts', Date.now().toString());
        if (!this.params.utm_source) this.params.utm_source = 'facebook';
        if (!this.params.utm_medium) this.params.utm_medium = 'cpc';
      }

      if (Object.keys(this.params).length > 0) {
        sessionStorage.setItem('fp_utm', JSON.stringify(this.params));
      } else {
        var saved = sessionStorage.getItem('fp_utm');
        if (saved) {
          try { this.params = JSON.parse(saved); } catch(e) { /* ignore */ }
        }
      }
    },

    get: function() {
      return this.params;
    },
    getGclid: function() {
      var g = localStorage.getItem('fital_gclid');
      var ts = parseInt(localStorage.getItem('fital_gclid_ts') || '0', 10);
      if (g && ts && (Date.now() - ts) > 90 * 86400000) { localStorage.removeItem('fital_gclid'); return ''; }
      return g || '';
    },
    getFbclid: function() {
      var f = localStorage.getItem('fital_fbclid');
      var ts = parseInt(localStorage.getItem('fital_fbclid_ts') || '0', 10);
      if (f && ts && (Date.now() - ts) > 90 * 86400000) { localStorage.removeItem('fital_fbclid'); return ''; }
      return f || '';
    },
    getFbc: function() {
      var fbclid = this.getFbclid();
      if (!fbclid) return '';
      var ts = localStorage.getItem('fital_fbclid_ts') || Date.now().toString();
      return 'fb.1.' + ts + '.' + fbclid;
    }
  };

  /* ===================================================================
     Analytics Event Helper
     =================================================================== */
  function analyticsEvent(name, params, eventId) {
    params = params || {};

    // Dev mode console logging
    if (_devMode) {
      console.info('[FunnelEvent]', name, params);
    }

    // Google Ads Conversions (with specific conversion labels)
    if (name === 'Lead') {
      window.dataLayer.push({ event: 'ads_conversion_lead', conversionValue: 100, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/sHByCISqxY8cEI6hvpU_', value: 100, currency: 'MXN' });
    } else if (name === 'Contact') {
      window.dataLayer.push({ event: 'ads_conversion_whatsapp', conversionValue: 50, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/6R7yCI2qxY8cEI6hvpU_', value: 50, currency: 'MXN' });
    } else if (name === 'CalculatorEngaged') {
      window.dataLayer.push({ event: 'ads_conversion_calculator', conversionValue: 25, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/_OyfCMme0I8cEI6hvpU_', value: 25, currency: 'MXN' });
    }
    // Google Tag Manager dataLayer (GA4 custom events)
    if (window.dataLayer) {
      var payload = { event: name };
      var pkeys = Object.keys(params);
      for (var i = 0; i < pkeys.length; i++) {
        payload[pkeys[i]] = params[pkeys[i]];
      }
      window.dataLayer.push(payload);
    }
    // Meta Pixel — standard events for campaign optimization
    // Pass eventID on Lead events for deduplication with server-side CAPI
    if (window.fbq) {
      if (name === 'Lead') window.fbq('track', 'Lead', params, eventId ? { eventID: eventId } : {});
      else if (name === 'CalculatorEngaged') window.fbq('track', 'ViewContent', params);
      else if (name === 'Contact') window.fbq('track', 'Contact', params);
      else if (name === 'FormStart') window.fbq('track', 'InitiateCheckout', params);
      else window.fbq('trackCustom', name, params);
    }
    // TikTok Pixel — standard events
    if (window.ttq) {
      if (name === 'Lead') window.ttq.track('SubmitForm', params);
      else if (name === 'Contact') window.ttq.track('Contact', params);
      else if (name === 'CalculatorEngaged') window.ttq.track('ClickButton', params);
      else if (name === 'FormStart') window.ttq.track('InitiateCheckout', params);
      else window.ttq.track(name, params);
    }
  }

  /* ===================================================================
     WhatsApp URL Builder
     =================================================================== */
  function buildWhatsAppURL(context) {
    context = context || {};
    var lang = i18n.current || 'es';
    var msg;

    if (context === 'quote' || (context && context.context === 'quote')) {
      msg = lang === 'es'
        ? 'Hola, quiero cotización de cumplimiento fiscal para mi empresa'
        : 'Hi, I\'d like a tax compliance quote for my company';
    } else if (context && context.savings) {
      msg = lang === 'es'
        ? 'Hola, acabo de calcular mi ahorro con FITAL ($' + context.savings.toLocaleString() + '/año). Quiero abrir mi cuenta.'
        : 'Hi, I just calculated my savings with FITAL ($' + context.savings.toLocaleString() + '/year). I want to open my account.';
    } else if (context && context.volume && context.method) {
      // Legacy format: try i18n first, fall back to generic
      var translated = i18n.t('wa.with_calc');
      if (translated && translated !== 'wa.with_calc') {
        msg = translated
          .replace('${volume}', formatCurrency(context.volume))
          .replace('${method}', context.method)
          .replace('${savings}', formatCurrency(context.savings || 0));
      } else {
        msg = lang === 'es'
          ? 'Hola, quiero abrir mi cuenta FITAL'
          : 'Hi, I want to open my FITAL account';
      }
    } else {
      msg = lang === 'es'
        ? 'Hola, quiero abrir mi cuenta FITAL'
        : 'Hi, I want to open my FITAL account';
    }

    var utmData = utm.get();
    var params = new URLSearchParams({ text: msg });
    if (utmData.utm_source) params.set('utm_source', utmData.utm_source);
    if (utmData.utm_medium) params.set('utm_medium', utmData.utm_medium);

    return 'https://wa.me/' + WA_NUMBER + '?' + params.toString();
  }

  /* ===================================================================
     Format Currency
     =================================================================== */
  function formatCurrency(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  /* ===================================================================
     Number Animation
     =================================================================== */
  function animateNumber(elementId, target) {
    var el = document.getElementById(elementId);
    if (!el) return;

    var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      el.textContent = formatCurrency(target);
      return;
    }

    var start = parseInt(el.dataset.current || '0', 10);
    if (isNaN(start)) start = 0;
    var duration = 600;
    var startTime = performance.now();
    el.dataset.current = String(Math.round(target));

    function tick(now) {
      var elapsed = now - startTime;
      var progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      var eased = 1 - Math.pow(1 - progress, 3);
      var current = Math.round(start + (target - start) * eased);
      el.textContent = formatCurrency(current);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ===================================================================
     Calculator
     =================================================================== */
  var calculator = {
    volumeSlider: null,
    methodSelect: null,
    retentionSlider: null,
    contadorInput: null,
    lastCalc: null,
    _trackTimeout: null,

    init: function() {
      this.volumeSlider = document.getElementById('calc-volume');
      this.methodSelect = document.getElementById('calc-method');
      this.retentionSlider = document.getElementById('calc-retention');
      this.contadorInput = document.getElementById('calc-contador');
      if (!this.volumeSlider) return;

      var self = this;

      // Helper: fire CalculatorEngaged once on any input interaction
      function engageCalc() {
        if (!_calcEngaged) {
          _calcEngaged = true;
          analyticsEvent('CalculatorEngaged', {
            funnel_id: FUNNEL_ID,
            language: i18n.current
          });
        }
        self.calculate();
      }

      this.volumeSlider.addEventListener('input', engageCalc);
      if (this.methodSelect) {
        this.methodSelect.addEventListener('change', engageCalc);
      }
      if (this.retentionSlider) {
        this.retentionSlider.addEventListener('input', engageCalc);
      }
      if (this.contadorInput) {
        this.contadorInput.addEventListener('input', engageCalc);
      }

      this.calculate();
    },

    calculate: function() {
      var volume = parseFloat(this.volumeSlider ? this.volumeSlider.value : '50000');
      if (isNaN(volume)) volume = 50000;
      var method = this.methodSelect ? this.methodSelect.value : 'wire';
      var retentionPct = parseFloat(this.retentionSlider ? this.retentionSlider.value : '60');
      if (isNaN(retentionPct)) retentionPct = 60;
      var contadorCost = parseFloat(this.contadorInput ? this.contadorInput.value : '15000');
      if (isNaN(contadorCost)) contadorCost = 15000;

      // Fee rates — read from FUNNEL_CONFIG with fallback defaults
      var configRates = (_cfg.rates) ? _cfg.rates : {};
      var rates = {
        wire:   configRates.wire   || 0.035,
        ach:    configRates.ach    || 0.02,
        paypal: configRates.paypal || 0.05,
        other:  configRates.other  || 0.03
      };
      var fitalRate = configRates.fital || 0.01;

      // Result 1: Fee savings (annual)
      var currentAnnualFees = volume * 12 * (rates[method] || 0.03);
      var fitalAnnualFees = volume * 12 * fitalRate;
      var feeSavings = Math.round(currentAnnualFees - fitalAnnualFees);

      // Result 2: USD in tax timing (the amount that stays in USD)
      var usdInTiming = Math.round(volume * (retentionPct / 100));

      // Result 3: Hours recovered (estimate: if you have an accountant, you save ~20 hrs/month)
      var hoursRecovered = contadorCost > 0 ? 20 : 5;

      // Animate the 3 result cards
      animateNumber('result-fees', feeSavings);
      animateNumber('result-control', usdInTiming);
      // Hours use a simpler display (not currency)
      var hoursEl = document.getElementById('result-time');
      if (hoursEl) hoursEl.textContent = hoursRecovered + ' ' + i18n.t('calc.result_time_suffix');

      // Also update legacy result elements if they exist (backward compat)
      animateNumber('calc-current', currentAnnualFees);
      animateNumber('calc-fital', fitalAnnualFees);
      animateNumber('calc-savings', feeSavings);
      animateNumber('calc-5year', feeSavings * 5);

      // Update volume display
      var volDisplay = document.getElementById('calc-volume-display');
      if (volDisplay) volDisplay.textContent = formatCurrency(volume);

      // Update retention display
      var retDisplay = document.getElementById('calc-retention-display');
      if (retDisplay) retDisplay.textContent = retentionPct + '%';

      // Store for WhatsApp message + form submission
      this.lastCalc = {
        volume: volume,
        method: method,
        retentionPct: retentionPct,
        contadorCost: contadorCost,
        feeSavings: feeSavings,
        usdInTiming: usdInTiming,
        hoursRecovered: hoursRecovered,
        savings: feeSavings // backward compat key
      };

      // Persist calculator data for demo form and thanks page
      sessionStorage.setItem('fp_savings', JSON.stringify({
        monthly_volume: volume,
        annual_savings: feeSavings,
        annual_cost_current: Math.round(currentAnnualFees),
        annual_cost_fital: Math.round(fitalAnnualFees),
        current_method: method,
        retention_pct: retentionPct,
        contador_cost: contadorCost,
        usd_in_timing: usdInTiming,
        hours_recovered: hoursRecovered,
        calculated_at: new Date().toISOString()
      }));

      // Track calculator interaction (debounced 2s)
      var self = this;
      clearTimeout(this._trackTimeout);
      this._trackTimeout = setTimeout(function() {
        analyticsEvent('CalculatorResult', {
          funnel_id: FUNNEL_ID,
          monthly_volume: volume,
          current_method: method,
          retention_pct: retentionPct,
          fee_savings: feeSavings,
          language: i18n.current
        });

        fetch(API_BASE + '/api/calculator-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            monthly_volume: volume,
            currency: 'USD',
            current_method: method,
            calculated_savings: feeSavings,
            retention_pct: retentionPct,
            language: i18n.current,
            funnel_id: FUNNEL_ID,
            utm_source: utm.get().utm_source || null,
            utm_medium: utm.get().utm_medium || null,
            utm_campaign: utm.get().utm_campaign || null
          })
        }).catch(function() { /* silent fail */ });
      }, 2000);
    }
  };

  /* ===================================================================
     Counter Animation (on scroll)
     =================================================================== */
  function animateCounter(el, target) {
    var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      el.textContent = target.toLocaleString('en-US');
      return;
    }
    var duration = 1500;
    var startTime = performance.now();

    function tick(now) {
      var progress = Math.min((now - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(target * eased).toLocaleString('en-US');
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function initCounters() {
    var counters = document.querySelectorAll('[data-count]');
    for (var i = 0; i < counters.length; i++) {
      (function(el) {
        var observer = new IntersectionObserver(function(entries) {
          if (entries[0].isIntersecting) {
            var target = parseInt(el.dataset.count, 10);
            if (!isNaN(target)) animateCounter(el, target);
            observer.unobserve(el);
          }
        }, { threshold: 0.5 });
        observer.observe(el);
      })(counters[i]);
    }
  }

  /* ===================================================================
     Form Handler
     =================================================================== */
  function initFormHandler() {
    var form = document.getElementById('lead-form') || document.getElementById('analysis-form-el');
    if (!form) return;

    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');

      // Basic validation
      var valid = true;
      var required = form.querySelectorAll('[required]');
      for (var i = 0; i < required.length; i++) {
        var field = required[i];
        var group = field.closest('.form-group');
        if (!field.value.trim()) {
          if (group) group.classList.add('has-error');
          valid = false;
        } else {
          if (group) group.classList.remove('has-error');
        }
      }

      // Email validation
      var emailField = form.querySelector('input[type="email"]');
      if (emailField && emailField.value) {
        var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(emailField.value)) {
          var emailGroup = emailField.closest('.form-group');
          if (emailGroup) emailGroup.classList.add('has-error');
          valid = false;
        }
      }

      // Check honeypot
      var hp = form.querySelector('.hp input');
      if (hp && hp.value) return; // bot detected, silently fail

      if (!valid) return;

      if (btn) {
        btn.disabled = true;
        btn.textContent = i18n.t('util.loading');
      }

      // Before building FormData, sync calculator values
      if (calculator.lastCalc) {
        var methodInput = document.getElementById('form-current-method');
        if (methodInput) methodInput.value = calculator.lastCalc.method || 'wire';
        var volumeInput = document.getElementById('form-monthly-volume');
        if (volumeInput) volumeInput.value = calculator.lastCalc.volume || 50000;
      }

      var fd = new FormData(form);
      var data = {};
      fd.forEach(function(value, key) {
        data[key] = value;
      });
      data.monthly_volume = parseFloat(data.monthly_volume) || 50000;
      data.current_method = data.current_method || (calculator.lastCalc && calculator.lastCalc.method) || 'wire';
      data.lang = i18n.current;
      data.page_url = location.origin + location.pathname;
      data.funnel_id = FUNNEL_ID;
      data.pipeline_stage = 'Demo Requested';
      data.calculator_savings = (function() {
        try {
          return JSON.parse(
            sessionStorage.getItem('fp_savings') || 'null'
          );
        } catch(e) { return null; }
      })();

      // Include new calculator fields if available
      if (calculator.lastCalc) {
        data.retention_pct = calculator.lastCalc.retentionPct || null;
        data.contador_cost = calculator.lastCalc.contadorCost || null;
        data.fee_savings = calculator.lastCalc.feeSavings || null;
      }

      // Merge UTM params (allowlist only)
      var utmParams = utm.get();
      var ALLOWED_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ttclid'];
      ALLOWED_UTM.forEach(function(k) {
        if (utmParams[k]) data[k] = utmParams[k];
      });
      data.gclid = utm.getGclid();
      data.fbclid = utm.getFbclid();
      data.fbc = utm.getFbc();

      fetch(API_BASE + '/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      .then(function(res) { return res.json().then(function(body) { return { ok: res.ok, body: body }; }); })
      .then(function(result) {
        if (result.ok && result.body.success) {
          // Lead event — pass event_id from CAPI for Meta deduplication
          analyticsEvent('Lead', {
            value: data.monthly_volume,
            currency: 'USD',
            content_name: 'demo_form',
            funnel_id: FUNNEL_ID
          }, result.body.event_id);

          // PipelineEntry composite event
          analyticsEvent('PipelineEntry', {
            funnel_id: FUNNEL_ID,
            pipeline_stage: 'Demo Requested',
            language: i18n.current,
            volume_range: data.monthly_volume,
            country: data.country || data.dest_country || null,
            lead_source: 'funnel_form',
            had_calculator_result: !!calculator.lastCalc,
            utm_source: utm.get().utm_source || null,
            utm_medium: utm.get().utm_medium || null,
            utm_campaign: utm.get().utm_campaign || null
          });

          var savingsAmt = 0;
          if (data.calculator_savings && data.calculator_savings.annual_savings) {
            savingsAmt = data.calculator_savings.annual_savings;
          } else if (calculator.lastCalc) {
            savingsAmt = calculator.lastCalc.savings || 0;
          }
          var firstName = encodeURIComponent(data.firstName || data.name || '');
          var currentLang = localStorage.getItem('fp_lang') || 'en';
          window.location.href = '/thanks.html?name=' + firstName + '&savings=' + Math.round(savingsAmt) + '&lang=' + currentLang;
        } else {
          showToast(result.body.error || i18n.t('util.error'), 'error');
          if (btn) {
            btn.disabled = false;
            btn.textContent = i18n.t('calc.form_submit');
          }
        }
      })
      .catch(function() {
        var firstName = encodeURIComponent(data.firstName || data.name || '');
        var currentLang = localStorage.getItem('fp_lang') || i18n.current || 'en';
        var savingsAmt = 0;
        if (calculator && calculator.lastCalc) {
          savingsAmt = calculator.lastCalc.savings || 0;
        }
        window.location.href = '/thanks.html?name=' + firstName + '&savings=' + Math.round(savingsAmt) + '&lang=' + currentLang + '&offline=1';
      });
    });

    // Clear error state on input
    var inputs = form.querySelectorAll('input, select, textarea');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener('input', function() {
        var group = this.closest('.form-group');
        if (group) group.classList.remove('has-error');
      });
    }
  }

  /* ===================================================================
     Inline Lead Forms — hero, pricing, final-cta all submit to /api/leads
     =================================================================== */
  function initInlineForms() {
    var inlineForms = document.querySelectorAll('.inline-lead-form');
    for (var f = 0; f < inlineForms.length; f++) {
      (function(form) {
        var placement = form.getAttribute('data-inline-form') || 'unknown';

        // Clear error on input
        var inputs = form.querySelectorAll('input, select, textarea');
        for (var k = 0; k < inputs.length; k++) {
          inputs[k].addEventListener('input', function() {
            var group = this.closest('.form-group');
            if (group) group.classList.remove('has-error');
          });
        }

        form.addEventListener('submit', function(e) {
          e.preventDefault();

          // Validate
          var valid = true;
          var required = form.querySelectorAll('[required]');
          for (var r = 0; r < required.length; r++) {
            var field = required[r];
            var group = field.closest('.form-group');
            if (!field.value.trim()) {
              if (group) group.classList.add('has-error');
              valid = false;
            } else {
              if (group) group.classList.remove('has-error');
            }
          }

          // Email check
          var emailField = form.querySelector('input[type="email"]');
          if (emailField && emailField.value) {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailField.value)) {
              var eg = emailField.closest('.form-group');
              if (eg) eg.classList.add('has-error');
              valid = false;
            }
          }

          // Honeypot
          var hp = form.querySelector('.hp input');
          if (hp && hp.value) return;

          if (!valid) {
            form.classList.add('form-shake');
            setTimeout(function() { form.classList.remove('form-shake'); }, 400);
            return;
          }

          var btn = form.querySelector('button[type="submit"]');
          if (btn) { btn.disabled = true; btn.textContent = i18n.t('util.loading'); }

          var fd = new FormData(form);
          var data = {};
          fd.forEach(function(value, key) { data[key] = value; });
          data.lang = i18n.current;
          data.page_url = location.origin + location.pathname;
          data.funnel_id = FUNNEL_ID;
          data.pipeline_stage = 'Demo Requested';
          data.lead_source = 'inline_form_' + placement;

          // Include calculator savings if available
          data.calculator_savings = (function() {
            try { return JSON.parse(sessionStorage.getItem('fp_savings') || 'null'); } catch(e) { return null; }
          })();
          if (calculator.lastCalc) {
            data.monthly_volume = calculator.lastCalc.volume || 50000;
            data.current_method = calculator.lastCalc.method || 'wire';
          }
          // Ensure required fields have defaults for backend validation
          data.country = data.country || 'MX';
          data.current_method = data.current_method || 'wire';
          data.monthly_volume = data.monthly_volume || 50000;

          // UTM
          var utmParams = utm.get();
          ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','ttclid'].forEach(function(k) {
            if (utmParams[k]) data[k] = utmParams[k];
          });
          data.gclid = utm.getGclid();
          data.fbclid = utm.getFbclid();
          data.fbc = utm.getFbc();

          fetch(API_BASE + '/api/leads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
          })
          .then(function(res) { return res.json().then(function(body) { return { ok: res.ok, body: body }; }); })
          .then(function(result) {
            if (result.ok && result.body.success) {
              analyticsEvent('Lead', { value: data.monthly_volume || 50000, currency: 'USD', content_name: 'inline_form_' + placement, funnel_id: FUNNEL_ID }, result.body.event_id);
              analyticsEvent('PipelineEntry', { funnel_id: FUNNEL_ID, pipeline_stage: 'Demo Requested', language: i18n.current, lead_source: 'inline_form_' + placement });

              var savingsAmt = 0;
              if (data.calculator_savings && data.calculator_savings.annual_savings) savingsAmt = data.calculator_savings.annual_savings;
              else if (calculator.lastCalc) savingsAmt = calculator.lastCalc.savings || 0;
              var firstName = encodeURIComponent(data.name || '');
              var currentLang = localStorage.getItem('fp_lang') || i18n.current || 'en';
              window.location.href = '/thanks.html?name=' + firstName + '&savings=' + Math.round(savingsAmt) + '&lang=' + currentLang;
            } else {
              showToast(result.body.error || i18n.t('util.error'), 'error');
              if (btn) { btn.disabled = false; btn.textContent = i18n.t('calc.form_submit'); }
            }
          })
          .catch(function() {
            var firstName = encodeURIComponent(data.name || '');
            var currentLang = localStorage.getItem('fp_lang') || i18n.current || 'en';
            window.location.href = '/thanks.html?name=' + firstName + '&savings=0&lang=' + currentLang + '&offline=1';
          });
        });
      })(inlineForms[f]);
    }
  }

  /* ===================================================================
     FormStart tracking — fires ONCE on first form field focus
     =================================================================== */
  function initFormStart() {
    var forms = document.querySelectorAll('form');
    for (var i = 0; i < forms.length; i++) {
      var inputs = forms[i].querySelectorAll('input, select, textarea');
      for (var j = 0; j < inputs.length; j++) {
        inputs[j].addEventListener('focus', function() {
          if (!_formStarted) {
            _formStarted = true;
            analyticsEvent('FormStart', {
              funnel_id: FUNNEL_ID,
              page: location.pathname,
              language: i18n.current
            });
          }
        }, { once: true });
      }
    }
  }

  /* ===================================================================
     Toast Notifications
     =================================================================== */
  function showToast(msg, type) {
    type = type || 'info';
    var toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    toast.textContent = msg;
    toast.setAttribute('role', 'alert');
    document.body.appendChild(toast);
    setTimeout(function() {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 5000);
  }

  /* ===================================================================
     WhatsApp Click Tracking
     =================================================================== */
  function initWhatsAppLinks() {
    var links = document.querySelectorAll('[data-wa-click]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function(e) {
        e.preventDefault();
        var section = this.getAttribute('data-wa-click') || 'unknown';
        var url = buildWhatsAppURL(calculator.lastCalc || {});

        // Track the click asynchronously
        fetch(API_BASE + '/api/whatsapp-click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            section: section,
            language: i18n.current,
            funnel_id: FUNNEL_ID,
            calculator_data: calculator.lastCalc ? JSON.stringify(calculator.lastCalc) : null,
            utm_source: utm.get().utm_source || null,
            utm_medium: utm.get().utm_medium || null,
            utm_campaign: utm.get().utm_campaign || null
          })
        }).catch(function() { /* silent fail */ });

        analyticsEvent('Contact', {
          content_name: 'whatsapp_click',
          content_category: section,
          funnel_id: FUNNEL_ID
        });

        window.open(url, '_blank', 'noopener,noreferrer');
      });
    }
  }

  /* ===================================================================
     Floating WhatsApp Button
     =================================================================== */
  function initFloatingWA() {
    var fab = document.getElementById('wa-float');
    if (!fab) return;
    fab.addEventListener('click', function(e) {
      e.preventDefault();
      var url = buildWhatsAppURL(calculator.lastCalc || {});
      analyticsEvent('Contact', {
        content_name: 'whatsapp_click',
        content_category: 'floating',
        funnel_id: FUNNEL_ID
      });
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  }

  /* ===================================================================
     Scroll Animations (IntersectionObserver)
     =================================================================== */
  function initScrollAnimations() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var all = document.querySelectorAll('.animate-in');
      for (var i = 0; i < all.length; i++) {
        all[i].classList.add('visible');
      }
      return;
    }

    var elements = document.querySelectorAll('.animate-in');

    // Immediately show elements already in viewport (above the fold)
    for (var k = 0; k < elements.length; k++) {
      var rect = elements[k].getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) {
        elements[k].classList.add('visible');
      }
    }

    var observer = new IntersectionObserver(function(entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          entries[i].target.classList.add('visible');
          observer.unobserve(entries[i].target);
        }
      }
    }, {
      threshold: 0.05,
      rootMargin: '50px 0px -20px 0px'
    });

    for (var j = 0; j < elements.length; j++) {
      if (!elements[j].classList.contains('visible')) {
        observer.observe(elements[j]);
      }
    }
  }

  /* ===================================================================
     Hero Word Rotator
     =================================================================== */
  var _rotatorInterval = null;

  function initRotator() {
    var el = document.getElementById('hero-rotator');
    if (!el) return;

    var words = [
      i18n.t('hero.rotator_1'),
      i18n.t('hero.rotator_2'),
      i18n.t('hero.rotator_3')
    ];
    var idx = 0;
    el.textContent = words[0];

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    _rotatorInterval = setInterval(function() {
      idx = (idx + 1) % words.length;
      el.style.opacity = '0';
      el.style.transform = 'translateY(10px)';
      setTimeout(function() {
        el.textContent = words[idx];
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      }, 300);
    }, 3000);
  }

  /* ===================================================================
     FAQ Accordion
     =================================================================== */
  function initFAQ() {
    // Support <details>/<summary> pattern (original)
    var summaries = document.querySelectorAll('.faq-item summary');
    for (var i = 0; i < summaries.length; i++) {
      summaries[i].addEventListener('click', function() {
        var parent = this.parentElement;
        var items = document.querySelectorAll('.faq-item[open]');
        for (var j = 0; j < items.length; j++) {
          if (items[j] !== parent) {
            items[j].removeAttribute('open');
          }
        }
      });
    }

    // Support .faq-item / .faq-question div-based accordion pattern
    var items = document.querySelectorAll('.faq-item');
    items.forEach(function(item) {
      var question = item.querySelector('.faq-question');
      if (!question) return;

      function toggle() {
        var wasOpen = item.classList.contains('open');
        // Close all
        items.forEach(function(i) {
          i.classList.remove('open');
          var q = i.querySelector('.faq-question');
          if (q) q.setAttribute('aria-expanded', 'false');
        });
        // Toggle clicked
        if (!wasOpen) {
          item.classList.add('open');
          question.setAttribute('aria-expanded', 'true');
        }
      }

      question.addEventListener('click', toggle);
      question.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32) {
          e.preventDefault();
          toggle();
        }
      });
    });
  }

  /* ===================================================================
     Nav Scroll Effect
     =================================================================== */
  function initNav() {
    var nav = document.getElementById('main-nav');
    if (!nav) return;
    var bar = document.getElementById('announcement');

    function updateNavTop() {
      if (bar && bar.style.display !== 'none') {
        nav.style.top = bar.offsetHeight + 'px';
      } else {
        nav.style.top = '0';
      }
    }
    updateNavTop();
    if (bar) {
      new MutationObserver(updateNavTop).observe(bar, { attributes: true, attributeFilter: ['style'] });
    }
    window.addEventListener('resize', updateNavTop, { passive: true });

    var ticking = false;
    window.addEventListener('scroll', function() {
      if (!ticking) {
        requestAnimationFrame(function() {
          if (window.scrollY > 50) {
            nav.classList.add('nav-scrolled');
          } else {
            nav.classList.remove('nav-scrolled');
          }
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  }

  /* ===================================================================
     Announcement Bar Dismiss — uses localStorage (persists across sessions)
     =================================================================== */
  function initAnnouncement() {
    var bar = document.getElementById('announcement');
    var btn = document.getElementById('dismiss-announcement');
    if (!bar || !btn) return;

    if (localStorage.getItem('fp_announce_dismissed')) {
      bar.style.display = 'none';
      return;
    }

    btn.addEventListener('click', function() {
      bar.style.display = 'none';
      localStorage.setItem('fp_announce_dismissed', '1');
    });
  }

  /* ===================================================================
     Smooth Scroll for Anchor Links
     =================================================================== */
  function initSmoothScroll() {
    var links = document.querySelectorAll('a[href^="#"]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function(e) {
        var href = this.getAttribute('href');
        if (!href || href === '#') return;
        var target = document.querySelector(href);
        if (target) {
          e.preventDefault();
          var navHeight = 80;
          var top = target.getBoundingClientRect().top + window.pageYOffset - navHeight;
          window.scrollTo({ top: top, behavior: 'smooth' });
        }
      });
    }
  }

  /* ===================================================================
     Mobile Nav Toggle
     =================================================================== */
  function initMobileNav() {
    var toggle = document.getElementById('nav-toggle');
    var menu = document.getElementById('nav-menu');
    if (!toggle || !menu) return;

    toggle.addEventListener('click', function() {
      var expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      menu.classList.toggle('nav-menu-open');

      // Close on link click
      var links = menu.querySelectorAll('a');
      for (var i = 0; i < links.length; i++) {
        links[i].addEventListener('click', function() {
          toggle.setAttribute('aria-expanded', 'false');
          menu.classList.remove('nav-menu-open');
        });
      }
    });
  }

  /* ===================================================================
     Page View Tracking — analytics event only, no dead API call
     =================================================================== */
  function trackPageView() {
    var utmParams = utm.get();

    analyticsEvent('PageView', {
      page_path: location.pathname,
      page_title: document.title,
      funnel_id: FUNNEL_ID,
      language: i18n.current,
      referrer: document.referrer || null,
      screen_width: window.innerWidth,
      screen_height: window.innerHeight,
      utm_source: utmParams.utm_source || null,
      utm_medium: utmParams.utm_medium || null,
      utm_campaign: utmParams.utm_campaign || null
    });
  }

  /* ===================================================================
     Thanks Page — conversion tracking event
     NOTE: URL param injection (name, savings) is handled by the
     sanitized inline script in thanks.html. This function only fires
     the ConversionComplete analytics event.
     =================================================================== */
  function initThanksPage() {
    if (location.pathname.indexOf('thanks') === -1) return;

    var params = new URLSearchParams(location.search);
    analyticsEvent('ConversionComplete', {
      funnel_id: FUNNEL_ID,
      language: i18n.current,
      savings_shown: params.get('savings') || '0',
      has_name: !!params.get('name')
    });
  }

  /* ===================================================================
     Section Visibility Tracking
     =================================================================== */
  function initSectionTracking() {
    var sections = document.querySelectorAll('[data-track-section]');
    if (!sections.length) return;

    var tracked = {};
    var observer = new IntersectionObserver(function(entries) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var sectionName = entry.target.getAttribute('data-track-section');
        if (entry.isIntersecting && !tracked[sectionName]) {
          tracked[sectionName] = true;
          analyticsEvent('SectionView', {
            section: sectionName,
            funnel_id: FUNNEL_ID,
            time_since_pageload_ms: Date.now() - _pageLoadTime
          });
        }
      }
    }, { threshold: 0.3 });

    for (var j = 0; j < sections.length; j++) {
      observer.observe(sections[j]);
    }
  }

  /* ===================================================================
     Scroll Depth Tracking (25 / 50 / 75 / 100 %)
     =================================================================== */
  function initScrollDepth() {
    var thresholds = [25, 50, 75, 100];
    var fired = {};

    window.addEventListener('scroll', function() {
      var docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) return; // page shorter than viewport
      var scrollPercent = Math.round((window.scrollY / docHeight) * 100);
      for (var i = 0; i < thresholds.length; i++) {
        var t = thresholds[i];
        if (scrollPercent >= t && !fired[t]) {
          fired[t] = true;
          analyticsEvent('ScrollDepth', {
            depth_percentage: t,
            time_to_reach_ms: Date.now() - _pageLoadTime,
            funnel_id: FUNNEL_ID
          });
        }
      }
    }, { passive: true });
  }

  /* ===================================================================
     SMIL Reduced Motion — remove SVG animations for a11y
     =================================================================== */
  function disableSMILIfNeeded() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var animates = document.querySelectorAll('animate, animateTransform, animateMotion');
      for (var i = 0; i < animates.length; i++) {
        animates[i].remove();
      }
    }
  }

  /* ===================================================================
     2026 UX Micro-Interactions
     =================================================================== */

  /* --- Scroll Progress Bar --- */
  function initScrollProgress() {
    var bar = document.getElementById('scroll-progress');
    if (!bar) return;
    var ticking = false;
    window.addEventListener('scroll', function() {
      if (!ticking) {
        requestAnimationFrame(function() {
          var docHeight = document.documentElement.scrollHeight - window.innerHeight;
          if (docHeight <= 0) return;
          var scrollPercent = window.scrollY / docHeight;
          bar.style.transform = 'scaleX(' + Math.min(scrollPercent, 1) + ')';
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  }

  /* --- Cursor Glow (desktop only) --- */
  function initCursorGlow() {
    if (window.innerWidth < 1024) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var glow = document.getElementById('cursor-glow');
    if (!glow) return;
    var mouseX = 0, mouseY = 0;
    var glowX = 0, glowY = 0;

    document.addEventListener('mousemove', function(e) {
      mouseX = e.clientX;
      mouseY = e.clientY;
    }, { passive: true });

    function animate() {
      glowX += (mouseX - glowX) * 0.08;
      glowY += (mouseY - glowY) * 0.08;
      glow.style.left = glowX + 'px';
      glow.style.top = glowY + 'px';
      requestAnimationFrame(animate);
    }
    glow.style.opacity = '1';
    animate();

    var sections = document.querySelectorAll('[data-section]');
    var sectionObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          var section = entry.target.getAttribute('data-section');
          var colors = {
            'hero': 'rgba(255,77,46,0.06)',
            'calculator': 'rgba(0,201,167,0.06)',
            'trust': 'rgba(0,180,232,0.06)',
            'pricing': 'rgba(255,77,46,0.06)',
            'testimonials': 'rgba(255,45,107,0.06)'
          };
          var color = colors[section] || 'rgba(255,77,46,0.06)';
          glow.style.background = 'radial-gradient(circle, ' + color + ' 0%, transparent 70%)';
        }
      });
    }, { threshold: 0.3 });
    sections.forEach(function(s) { sectionObserver.observe(s); });
  }

  /* --- Magnetic Buttons (desktop only) --- */
  function initMagneticButtons() {
    if (window.innerWidth < 1024) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var buttons = document.querySelectorAll('.btn-primary, .btn-whatsapp');
    buttons.forEach(function(btn) {
      btn.addEventListener('mousemove', function(e) {
        var rect = btn.getBoundingClientRect();
        var x = e.clientX - rect.left - rect.width / 2;
        var y = e.clientY - rect.top - rect.height / 2;
        btn.style.transform = 'translate(' + (x * 0.15) + 'px, ' + (y * 0.15) + 'px)';
      }, { passive: true });
      btn.addEventListener('mouseleave', function() {
        btn.style.transform = '';
      });
    });
  }

  /* --- 3D Card Tilt (desktop only) --- */
  function initCardTilt() {
    if (window.innerWidth < 1024) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var cards = document.querySelectorAll('.card, .card-dark, .card-glass, .testimonial-card, .notcrypto-card');
    cards.forEach(function(card) {
      card.addEventListener('mousemove', function(e) {
        var rect = card.getBoundingClientRect();
        var x = (e.clientX - rect.left) / rect.width;
        var y = (e.clientY - rect.top) / rect.height;
        var tiltX = (y - 0.5) * 8;
        var tiltY = (x - 0.5) * -8;
        card.style.transform = 'perspective(1000px) rotateX(' + tiltX + 'deg) rotateY(' + tiltY + 'deg) translateY(-4px)';
      }, { passive: true });
      card.addEventListener('mouseleave', function() {
        card.style.transform = '';
        card.style.transition = 'transform 0.5s cubic-bezier(0.16, 1, 0.3, 1)';
        setTimeout(function() { card.style.transition = ''; }, 500);
      });
    });
  }

  /* --- Stagger Animation Observer --- */
  function initStaggerAnimations() {
    var els = document.querySelectorAll('.stagger');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach(function(el) { el.classList.add('visible'); });
      return;
    }

    // Immediately show stagger groups already in viewport
    els.forEach(function(el) {
      var rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) {
        el.classList.add('visible');
      }
    });

    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '50px 0px -20px 0px' });
    els.forEach(function(el) {
      if (!el.classList.contains('visible')) observer.observe(el);
    });
  }

  /* --- Text Reveal Animation --- */
  function initTextReveal() {
    var els = document.querySelectorAll('.reveal-text, .reveal-line');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach(function(el) { el.classList.add('visible'); });
      return;
    }

    // Immediately reveal elements already in viewport
    els.forEach(function(el) {
      var rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) {
        el.classList.add('visible');
      }
    });

    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    els.forEach(function(el) {
      if (!el.classList.contains('visible')) observer.observe(el);
    });
  }

  /* --- Hero SVG Animation --- */
  function initHeroSVGAnimation() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var svg = document.querySelector('.svg-hero');
    if (!svg) return;
    svg.classList.add('animate-float');

    var dots = svg.querySelectorAll('circle[r="4"]');
    dots.forEach(function(dot, i) {
      dot.style.animation = 'pulse 2s ease-in-out ' + (i * 0.5) + 's infinite';
    });
  }

  /* --- Parallax Subtle (desktop only) --- */
  function initParallax() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.innerWidth < 1024) return;

    var parallaxElements = document.querySelectorAll('.svg-hero, .svg-map');
    window.addEventListener('scroll', function() {
      requestAnimationFrame(function() {
        parallaxElements.forEach(function(el) {
          var rect = el.getBoundingClientRect();
          var scrollPercent = (rect.top + rect.height / 2) / window.innerHeight;
          var offset = (scrollPercent - 0.5) * 30;
          el.style.transform = 'translateY(' + offset + 'px)';
        });
      });
    }, { passive: true });
  }

  /* ===================================================================
     Strategy Slider — "No es evasión. Es timing."
     Shows how converting USD to MXN affects tax obligations
     =================================================================== */
  function initStrategySlider() {
    var slider = document.getElementById('strategy-slider');
    var ivaEl = document.getElementById('strategy-iva');
    var isrEl = document.getElementById('strategy-isr');
    var remainsEl = document.getElementById('strategy-remains');

    if (!slider) return;

    var totalUSD = 125000; // Example: $125K USD monthly income

    function updateStrategy() {
      var convertAmount = parseInt(slider.value, 10);
      if (isNaN(convertAmount)) convertAmount = 0;
      var exchangeRate = 17.5; // Approximate USD/MXN
      var convertedMXN = convertAmount * exchangeRate;

      // IVA estimate: 16% of converted amount (~15% effective after acreditables)
      var ivaEstimate = Math.round(convertedMXN * 0.16 * 0.15);

      // ISR estimate: based on coeficiente de utilidad (~35%) at 30% tasa
      var isrEstimate = Math.round(convertedMXN * 0.35 * 0.30);

      var remainsUSD = totalUSD - convertAmount;

      // Update displayed values
      if (ivaEl) ivaEl.textContent = '$' + ivaEstimate.toLocaleString();
      if (isrEl) isrEl.textContent = '$' + isrEstimate.toLocaleString();
      if (remainsEl) remainsEl.textContent = '$' + remainsUSD.toLocaleString() + ' USD';

      // Update slider fill visual via CSS custom property
      var pct = (convertAmount / totalUSD) * 100;
      slider.style.setProperty('--fill', pct + '%');

      // Update convert amount display if it exists
      var convertDisplay = document.getElementById('strategy-convert-display');
      if (convertDisplay) convertDisplay.textContent = '$' + convertAmount.toLocaleString() + ' USD';
    }

    slider.addEventListener('input', updateStrategy);
    updateStrategy(); // Initial state
  }

  /* ===================================================================
     Use Case Tabs — Section 6 tab switching
     =================================================================== */
  function initCaseTabs() {
    var tabs = document.querySelectorAll('.case-tab');
    var contents = document.querySelectorAll('.case-content');

    if (!tabs.length) return;

    tabs.forEach(function(tab) {
      tab.addEventListener('click', function() {
        var target = tab.dataset.case;

        // Deactivate all
        tabs.forEach(function(t) { t.classList.remove('active'); });
        contents.forEach(function(c) { c.classList.remove('active'); });

        // Activate selected
        tab.classList.add('active');
        var content = document.getElementById('case-' + target);
        if (content) content.classList.add('active');

        // Track
        analyticsEvent('UseCaseViewed', {
          funnel_id: FUNNEL_ID,
          'case': target,
          language: i18n.current
        });
      });
    });
  }

  /* ===================================================================
     Pricing Counter — Animated countdown from 3.5% to 1%
     =================================================================== */
  function initPricingCounter() {
    var el = document.getElementById('pricing-counter');
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = '1%';
      return;
    }
    var observer = new IntersectionObserver(function(entries) {
      if (entries[0].isIntersecting) {
        observer.unobserve(el);
        var from = parseFloat(el.dataset.from);
        var to = parseFloat(el.dataset.to);
        var duration = 2000;
        var start = performance.now();
        function tick(now) {
          var progress = Math.min((now - start) / duration, 1);
          var eased = 1 - Math.pow(1 - progress, 4); // ease-out quart
          var current = from + (to - from) * eased;
          el.textContent = current.toFixed(1) + '%';
          if (progress < 1) {
            requestAnimationFrame(tick);
          } else {
            el.textContent = '1%';
          }
        }
        requestAnimationFrame(tick);
      }
    }, { threshold: 0.5 });
    observer.observe(el);
  }

  /* ===================================================================
     Count-Up Animation for Social Proof Stats
     =================================================================== */
  function animateCountUp(el) {
    var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    var text = el.textContent.trim();
    var match = text.match(/^([\$]?)([\d,.]+)([%+a-zA-Z]*)/);
    if (!match) return;
    var prefix = match[1];
    var suffix = match[3];
    var target = parseFloat(match[2].replace(/,/g, ''));
    if (isNaN(target)) return;
    var duration = 1500;
    var startTime = performance.now();
    var hasDecimal = match[2].includes('.');
    el.classList.add('counting');
    function update(now) {
      var elapsed = now - startTime;
      var progress = Math.min(elapsed / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      var current = target * eased;
      var display;
      if (hasDecimal) {
        display = current.toFixed(1);
      } else if (target >= 1000) {
        display = Math.round(current).toLocaleString('en-US');
      } else {
        display = Math.round(current).toString();
      }
      el.textContent = prefix + display + suffix;
      if (progress < 1) {
        requestAnimationFrame(update);
      } else {
        el.textContent = text;
        el.classList.remove('counting');
        el.classList.add('count-done');
      }
    }
    requestAnimationFrame(update);
  }

  /* ===================================================================
     Inline Form Validation (real-time feedback)
     =================================================================== */
  function initInlineValidation() {
    var leadForm = document.getElementById('lead-form');
    if (!leadForm) return;

    var inputs = leadForm.querySelectorAll('.form-input, .form-select');
    inputs.forEach(function(input) {
      // Add check icon SVG after each text input
      if (input.classList.contains('form-input') && !input.parentElement.querySelector('.form-check')) {
        var check = document.createElement('span');
        check.className = 'form-check';
        check.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="8" stroke="currentColor" stroke-width="1.5" fill="none"/><polyline points="5.5,9 8,11.5 12.5,6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        check.setAttribute('aria-hidden', 'true');
        input.parentElement.style.position = 'relative';
        input.parentElement.appendChild(check);
      }

      // Real-time validation on blur
      input.addEventListener('blur', function() {
        if (this.value.trim() && this.checkValidity()) {
          this.parentElement.classList.remove('has-error');
          this.parentElement.classList.add('has-valid');
        } else if (this.value.trim() && !this.checkValidity()) {
          this.parentElement.classList.add('has-error');
          this.parentElement.classList.remove('has-valid');
        }
      });

      // Clear error on input
      input.addEventListener('input', function() {
        if (this.checkValidity()) {
          this.parentElement.classList.remove('has-error');
        }
      });
    });

    // Form success state — show success element after submit
    leadForm.addEventListener('submit', function() {
      // Check if all required fields valid
      var invalidFields = leadForm.querySelectorAll(':invalid');
      if (invalidFields.length > 0) {
        leadForm.classList.add('form-shake');
        setTimeout(function() { leadForm.classList.remove('form-shake'); }, 400);
        return;
      }
      // Show success after short delay (let the actual submit handler run first)
      setTimeout(function() {
        var successEl = document.getElementById('form-success');
        if (successEl && leadForm) {
          leadForm.style.display = 'none';
          successEl.style.display = 'block';
        }
      }, 1500);
    });
  }

  /* ===================================================================
     Intersection Observer: pause hero animation off-viewport
     =================================================================== */
  function initHeroVisibilityPause() {
    if (!('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var heroSection = document.getElementById('hero');
    if (!heroSection) return;

    var heroObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        var img = heroSection.querySelector('.svg-hero');
        if (img) {
          img.style.animationPlayState = entry.isIntersecting ? 'running' : 'paused';
        }
      });
    }, { threshold: 0.1 });
    heroObserver.observe(heroSection);
  }

  /* ===================================================================
     Segment Personalization — URL-based hero override
     =================================================================== */
  function initSegment() {
    var params = new URLSearchParams(window.location.search);
    var seg = params.get('seg');
    if (!seg) return;

    var segments = {
      agencia: {
        title_1_es: 'Tu agencia cobra en dólares.',
        title_1_en: 'Your agency collects in dollars.',
        title_2_es: 'Tú decides cuándo pagar impuestos.',
        title_2_en: 'You decide when to pay taxes.',
        sub_es: '12 empleados, clientes en 3 países, nómina, freelancers, suscripciones — todo desde una cuenta en USD con visibilidad fiscal total.',
        sub_en: '12 employees, clients in 3 countries, payroll, freelancers, subscriptions — all from one USD account with total tax visibility.',
        tab: 'a',
        volume: 80000
      },
      ecommerce: {
        title_1_es: 'Vende en 3 países.',
        title_1_en: 'Sell in 3 countries.',
        title_2_es: 'Factura en 1. Sin Excel.',
        title_2_en: 'Invoice in 1. No Excel.',
        sub_es: '50 pedidos al día en México, USA y Europa. Cobros automáticos, facturación CFDI, envíos internacionales — todo desde una cuenta.',
        sub_en: '50 orders daily in Mexico, USA and Europe. Automatic collections, CFDI invoicing, international shipping — all from one account.',
        tab: 'b',
        volume: 30000
      },
      consultora: {
        title_1_es: 'Paga en 3 países.',
        title_1_en: 'Pay in 3 countries.',
        title_2_es: 'El 60% nunca toca pesos.',
        title_2_en: '60% never touches pesos.',
        sub_es: 'Equipo remoto en México, Colombia y Argentina. Nómina fiscal, contractors en USD, tarjetas por empleado — sin comisiones bancarias.',
        sub_en: 'Remote team in Mexico, Colombia and Argentina. Tax payroll, USD contractors, per-employee cards — no banking fees.',
        tab: 'c',
        volume: 200000
      }
    };

    var s = segments[seg];
    if (!s) return;

    // Override hero text
    var lang = i18n.current || 'es';
    var t1 = document.querySelector('[data-i18n="hero.title_1"]');
    var t2 = document.querySelector('[data-i18n="hero.title_2"]');
    var sub = document.querySelector('[data-i18n="hero.sub"]');

    if (t1) t1.textContent = s['title_1_' + lang];
    if (t2) t2.textContent = s['title_2_' + lang];
    if (sub) sub.textContent = s['sub_' + lang];

    // Pre-select the matching use case tab
    var tabs = document.querySelectorAll('.case-tab');
    var contents = document.querySelectorAll('.case-content');
    tabs.forEach(function(tab) { tab.classList.remove('active'); });
    contents.forEach(function(c) { c.classList.remove('active'); });
    var targetTab = document.querySelector('.case-tab[data-case="' + s.tab + '"]');
    var targetContent = document.getElementById('case-' + s.tab);
    if (targetTab) targetTab.classList.add('active');
    if (targetContent) targetContent.classList.add('active');

    // Pre-fill calculator volume
    var volumeSlider = document.getElementById('calc-volume');
    if (volumeSlider) {
      volumeSlider.value = s.volume;
      volumeSlider.dispatchEvent(new Event('input'));
    }

    // Track segment
    if (typeof analyticsEvent === 'function') {
      analyticsEvent('SegmentPersonalized', { segment: seg });
    }
  }

  /* ===================================================================
     Hero Demo Carousel — cycles through 4 product states
     =================================================================== */
  function initHeroDemo() {
    var states = document.querySelectorAll('.demo-state');
    var dots = document.querySelectorAll('.demo-dot');
    if (!states.length) return;
    var current = 1;
    var total = states.length;

    setInterval(function() {
      // Hide current
      states.forEach(function(s) { s.style.display = 'none'; s.classList.remove('active'); });
      dots.forEach(function(d) { d.style.background = 'rgba(255,255,255,0.2)'; });

      // Show next
      current = current >= total ? 1 : current + 1;
      var next = document.querySelector('.demo-state[data-state="' + current + '"]');
      var nextDot = document.querySelector('.demo-dot[data-dot="' + current + '"]');
      if (next) { next.style.display = 'block'; next.classList.add('active'); }
      if (nextDot) { nextDot.style.background = '#E91E63'; }
    }, 3000);
  }

  /* ===================================================================
     Dashboard Product Slideshow — 4 frames with crossfade
     =================================================================== */
  function initDemoSlideshow() {
    var slide = document.getElementById('demo-slide');
    var tabs = document.querySelectorAll('.dash-tab');
    if (!slide || !tabs.length) return;

    var frames = [
      'img/demo-frame-1.webp',
      'img/demo-frame-2.webp',
      'img/demo-frame-3.webp',
      'img/demo-frame-4.webp'
    ];
    var current = 0;
    var autoTimer;

    function goTo(idx) {
      current = idx;
      slide.style.opacity = '0';
      setTimeout(function() {
        slide.src = frames[current];
        slide.style.opacity = '1';
      }, 300);
      tabs.forEach(function(t, i) {
        t.classList.toggle('active', i === current);
      });
    }

    // Tab clicks
    tabs.forEach(function(tab, i) {
      tab.addEventListener('click', function() {
        goTo(i);
        clearInterval(autoTimer);
        autoTimer = setInterval(function() { goTo((current + 1) % frames.length); }, 4000);
      });
    });

    // Auto-rotate
    autoTimer = setInterval(function() {
      goTo((current + 1) % frames.length);
    }, 4000);
  }

  /* ===================================================================
     Exit-Intent Modal (post-calculator capture)
     Trigger: user engaged with calculator + shows intent to leave
     One-shot per session (sessionStorage)
     =================================================================== */
  function initExitIntent() {
    var modal = document.getElementById('exit-modal');
    if (!modal) return;
    var form = document.getElementById('exit-form');
    var subEl = document.getElementById('exit-modal-sub');
    var closeBtn = document.getElementById('exit-modal-close');
    var skipBtn = document.getElementById('exit-modal-skip');
    var shown = false;
    var SESSION_KEY = 'fp_exit_shown';
    var DISMISS_KEY = 'fp_exit_dismissed';

    function canShow() {
      if (shown) return false;
      if (sessionStorage.getItem(SESSION_KEY)) return false;
      // only if calculator was engaged (has lastCalc)
      if (!calculator.lastCalc) return false;
      // not if dismissed within last 24h
      var dismissedTs = parseInt(localStorage.getItem(DISMISS_KEY) || '0', 10);
      if (dismissedTs && (Date.now() - dismissedTs) < 86400000) return false;
      return true;
    }

    function show(trigger) {
      if (!canShow()) return;
      shown = true;
      sessionStorage.setItem(SESSION_KEY, '1');

      // Set dynamic subtitle with savings amount
      var savings = (calculator.lastCalc && calculator.lastCalc.feeSavings) ? calculator.lastCalc.feeSavings : 0;
      var subKey = savings > 0 ? 'exit.sub_with_savings' : 'exit.sub_plain';
      var subTxt = i18n.t(subKey).replace('{{savings}}', savings.toLocaleString('en-US'));
      if (subEl) subEl.innerHTML = subTxt;

      modal.hidden = false;
      requestAnimationFrame(function() {
        modal.style.opacity = '1';
        var card = modal.querySelector('.card-glass');
        if (card) card.style.transform = 'translateY(0)';
      });
      // Focus name field
      setTimeout(function() {
        var nameInput = document.getElementById('exit-name');
        if (nameInput) nameInput.focus();
      }, 300);

      analyticsEvent('ExitIntentShown', {
        funnel_id: FUNNEL_ID,
        trigger: trigger || 'unknown',
        savings: savings,
        language: i18n.current
      });
    }

    function hide(reason) {
      modal.style.opacity = '0';
      var card = modal.querySelector('.card-glass');
      if (card) card.style.transform = 'translateY(16px)';
      setTimeout(function() { modal.hidden = true; }, 250);
      if (reason === 'dismiss') {
        localStorage.setItem(DISMISS_KEY, Date.now().toString());
      }
    }

    // Close handlers
    if (closeBtn) closeBtn.addEventListener('click', function() { hide('dismiss'); });
    if (skipBtn) skipBtn.addEventListener('click', function() { hide('dismiss'); });
    modal.addEventListener('click', function(e) { if (e.target === modal) hide('dismiss'); });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !modal.hidden) hide('dismiss'); });

    // Desktop: mouseleave toward top
    document.addEventListener('mouseout', function(e) {
      if (!e.toElement && !e.relatedTarget && e.clientY < 20) show('mouseleave_top');
    });

    // Mobile: scroll up fast after engaging calculator
    var lastY = window.scrollY;
    var lastTs = Date.now();
    window.addEventListener('scroll', function() {
      var now = Date.now();
      var dy = window.scrollY - lastY;
      var dt = now - lastTs;
      // fast upward scroll (>500px in <400ms)
      if (dy < -500 && dt < 400 && window.scrollY < 200) show('scroll_up_fast');
      lastY = window.scrollY;
      lastTs = now;
    }, { passive: true });

    // Tab hidden (switching tabs / closing) — don't trigger, it's too late
    // but on return we can nudge if they haven't converted yet
    // (disabled for now — keep trigger set small to avoid annoyance)

    // Form submit
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');

      var nameVal = document.getElementById('exit-name').value.trim();
      var phoneVal = document.getElementById('exit-phone').value.trim();
      if (!nameVal || nameVal.length < 2) return;
      if (!phoneVal || phoneVal.length < 8) return;

      // Honeypot
      var hp = form.querySelector('.hp input');
      if (hp && hp.value) return;

      if (btn) { btn.disabled = true; btn.textContent = i18n.t('util.loading'); }

      var calc = calculator.lastCalc || {};
      var utmData = utm.get();
      var payload = {
        name: nameVal,
        phone: phoneVal,
        monthly_volume: calc.volume || 50000,
        current_method: calc.method || 'wire',
        fee_savings: calc.feeSavings || null,
        retention_pct: calc.retentionPct || null,
        contador_cost: calc.contadorCost || null,
        lang: i18n.current,
        page_url: location.origin + location.pathname,
        funnel_id: FUNNEL_ID,
        pipeline_stage: 'Exit Intent Capture',
        lead_source: 'exit_intent_modal',
        calculator_savings: (function(){ try { return JSON.parse(sessionStorage.getItem('fp_savings') || 'null'); } catch(e) { return null; } })(),
        utm_source: utmData.utm_source || null,
        utm_medium: utmData.utm_medium || null,
        utm_campaign: utmData.utm_campaign || null,
        gclid: utm.getGclid(),
        fbclid: utm.getFbclid(),
        fbc: utm.getFbc()
      };

      fetch(API_BASE + '/api/leads/partial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      .then(function(res) { return res.json().then(function(body) { return { ok: res.ok, body: body }; }); })
      .then(function(result) {
        if (result.ok && result.body.success) {
          analyticsEvent('Lead', {
            value: payload.monthly_volume,
            currency: 'USD',
            content_name: 'exit_intent_modal',
            funnel_id: FUNNEL_ID
          }, result.body.event_id);
          analyticsEvent('ExitIntentConverted', {
            funnel_id: FUNNEL_ID,
            savings: calc.feeSavings || 0
          });
          showToast(i18n.t('exit.success'), 'success');
          hide('converted');
        } else {
          showToast(result.body.error || i18n.t('util.error'), 'error');
          if (btn) { btn.disabled = false; btn.textContent = i18n.t('exit.submit'); }
        }
      })
      .catch(function() {
        showToast(i18n.t('util.error'), 'error');
        if (btn) { btn.disabled = false; btn.textContent = i18n.t('exit.submit'); }
      });
    });
  }

  /* ===================================================================
     Init — DOMContentLoaded
     =================================================================== */
  document.addEventListener('DOMContentLoaded', function() {
    // Core
    utm.init();
    i18n.init();

    // Segment personalization (must run after i18n.init)
    initSegment();

    // Accessibility
    disableSMILIfNeeded();

    // Components
    calculator.init();
    initStrategySlider();
    initCaseTabs();
    initFormHandler();
    initInlineForms();
    initFormStart();
    initWhatsAppLinks();
    initFloatingWA();
    initScrollAnimations();
    initRotator();
    initFAQ();
    initNav();
    initAnnouncement();
    initCounters();
    initPricingCounter();
    initSmoothScroll();
    initMobileNav();
    initThanksPage();
    initExitIntent();

    // Footer year
    var yearEl = document.getElementById('footer-year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    // Tracking
    trackPageView();
    initSectionTracking();
    initScrollDepth();

    // 2026 UX micro-interactions
    initScrollProgress();
    initCursorGlow();
    initMagneticButtons();
    initCardTilt();
    initStaggerAnimations();
    initTextReveal();
    initHeroSVGAnimation();
    initParallax();

    // Safety: force hero elements visible on desktop after 1.5s
    // (IntersectionObserver can miss above-the-fold elements on large viewports)
    if (window.innerWidth >= 768) {
      setTimeout(function() {
        document.querySelectorAll('.section-hero .reveal-text, .section-hero .animate-in').forEach(function(el) {
          el.classList.add('visible');
        });
        document.querySelectorAll('.section-hero .stagger').forEach(function(el) {
          el.classList.add('visible');
        });
        // Also force first 3 sections visible
        document.querySelectorAll('#hero .animate-in, #hero .reveal-text, #problem .animate-in, #problem .reveal-text, #solution .animate-in, #solution .reveal-text').forEach(function(el) {
          el.classList.add('visible');
        });
        document.querySelectorAll('#hero .stagger, #problem .stagger, #solution .stagger').forEach(function(el) {
          el.classList.add('visible');
        });
      }, 1500);
    }

    // Count-up animation for social proof stats
    var socialStats = document.querySelectorAll('.social-proof-stat-value');
    if (socialStats.length > 0) {
      var countObserver = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          if (entry.isIntersecting) {
            animateCountUp(entry.target);
            countObserver.unobserve(entry.target);
          }
        });
      }, { threshold: 0.5 });
      socialStats.forEach(function(el) { countObserver.observe(el); });
    }

    // Hero demo carousel
    initHeroDemo();
    initDemoSlideshow();

    // Inline form validation + success state
    initInlineValidation();

    // Pause hero animation when off-viewport
    initHeroVisibilityPause();

    // Hero "comes alive" on scroll-back
    var heroDash = document.getElementById('hero-dashboard');
    if (heroDash && 'IntersectionObserver' in window) {
      var hasLeft = false;
      var aliveObserver = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          if (!entry.isIntersecting) {
            hasLeft = true;
          } else if (hasLeft && entry.isIntersecting) {
            heroDash.classList.add('alive');
            setTimeout(function() { heroDash.classList.remove('alive'); }, 5000);
          }
        });
      }, { threshold: 0.3 });
      aliveObserver.observe(heroDash);
    }

    // ── Layer Additions: Analytics Events ────────────────────────────────
    // IdentifyCardEngaged — hover 1s on persona card
    var identifyCards = document.querySelectorAll('.identify-card');
    identifyCards.forEach(function(card, index) {
      var hoverTimer;
      card.addEventListener('mouseenter', function() {
        hoverTimer = setTimeout(function() {
          analyticsEvent('IdentifyCardEngaged', {
            funnel_id: FUNNEL_ID,
            card_index: index + 1,
            card_title: card.querySelector('h3') ? card.querySelector('h3').textContent : '',
            language: i18n.current
          });
        }, 1000);
      });
      card.addEventListener('mouseleave', function() {
        clearTimeout(hoverTimer);
      });
    });

    // FrictionStripViewed — viewport observer
    var frictionStrip = document.querySelector('.friction-strip');
    if (frictionStrip) {
      var frictionViewed = false;
      new IntersectionObserver(function(entries, obs) {
        if (entries[0].isIntersecting && !frictionViewed) {
          frictionViewed = true;
          analyticsEvent('FrictionStripViewed', {
            funnel_id: FUNNEL_ID,
            language: i18n.current
          });
          obs.disconnect();
        }
      }, { threshold: 0.5 }).observe(frictionStrip);
    }

    // UseCaseViewed — viewport observer per card
    var caseCards = document.querySelectorAll('.case-card');
    var caseObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          var tag = entry.target.querySelector('.case-tag');
          analyticsEvent('UseCaseViewed', {
            funnel_id: FUNNEL_ID,
            case_tag: tag ? tag.textContent.trim() : '',
            language: i18n.current
          });
          caseObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.6 });
    caseCards.forEach(function(c) { caseObserver.observe(c); });

    // HeroView — fires ONCE when hero reaches 50% viewport
    var _heroEl = document.getElementById('hero');
    if (_heroEl) {
      var _heroSeen = false;
      new IntersectionObserver(function(entries, obs) {
        if (entries[0].isIntersecting && !_heroSeen) {
          _heroSeen = true;
          analyticsEvent('HeroView', {
            funnel_id: FUNNEL_ID,
            language: i18n.current,
            time_since_load: Date.now() - _pageLoadTime
          });
          obs.disconnect();
        }
      }, { threshold: 0.5 }).observe(_heroEl);
    }

    // Language toggle with tracking
    var langToggles = document.querySelectorAll('.lang-toggle');
    for (var i = 0; i < langToggles.length; i++) {
      langToggles[i].addEventListener('click', function() {
        var fromLang = i18n.current;
        i18n.toggle();
        analyticsEvent('LanguageSwitch', {
          from_lang: fromLang,
          to_lang: i18n.current,
          funnel_id: FUNNEL_ID
        });
      });
    }
  });

})();
