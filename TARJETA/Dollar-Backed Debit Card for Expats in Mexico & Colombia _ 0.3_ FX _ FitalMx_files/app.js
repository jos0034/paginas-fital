/**
 * FITAL Card Funnel — App Logic (IIFE)
 * tarjeta.fital.xyz
 *
 * Funnel 3: USDC debit card for American expats in Mexico & Colombia
 * CTA: "Get Your Card" / "Obtén Tu Tarjeta"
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
  var FUNNEL_ID = _cfg.funnelId || 'SEG-D-004';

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
    current: 'es',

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
    }
  };

  /* ===================================================================
     Analytics Event Helper
     =================================================================== */
  function analyticsEvent(name, params) {
    params = params || {};

    // Dev mode console logging
    if (_devMode) {
      console.info('[FunnelEvent]', name, params);
    }

    // Google Ads Conversions (via dataLayer → GTM tags)
    if (name === 'Lead') {
      window.dataLayer.push({ event: 'ads_conversion_lead', conversionValue: 100, conversionCurrency: 'MXN' });
    } else if (name === 'Contact') {
      window.dataLayer.push({ event: 'ads_conversion_whatsapp', conversionValue: 50, conversionCurrency: 'MXN' });
    } else if (name === 'CalculatorEngaged') {
      window.dataLayer.push({ event: 'ads_conversion_calculator', conversionValue: 25, conversionCurrency: 'MXN' });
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
    if (window.fbq) {
      if (name === 'Lead') window.fbq('track', 'Lead', params);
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
     WhatsApp URL Builder — supports project context
     =================================================================== */
  function buildWhatsAppURL(context) {
    context = context || {};
    var msg;
    if (context.savings && context.amount) {
      msg = i18n.t('wa.with_calc')
        .replace('${amount}', formatCurrency(context.amount))
        .replace('${loss}', formatCurrency(context.savings));
    } else {
      msg = i18n.t('wa.greeting');
    }
    var utmData = utm.get();
    if (utmData.utm_campaign) msg += '\n[src:' + utmData.utm_campaign + ']';
    msg += '\n[funnel:SEG-D-004]';
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(msg);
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
     Percentage Animation
     =================================================================== */
  function animatePercent(elementId, target) {
    var el = document.getElementById(elementId);
    if (!el) return;

    var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      el.textContent = target.toFixed(1) + '%';
      return;
    }

    var start = parseFloat(el.dataset.current || '0');
    if (isNaN(start)) start = 0;
    var duration = 600;
    var startTime = performance.now();
    el.dataset.current = String(target.toFixed(2));

    function tick(now) {
      var elapsed = now - startTime;
      var progress = Math.min(elapsed / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      var current = start + (target - start) * eased;
      el.textContent = current.toFixed(1) + '%';
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ===================================================================
     Calculator — FX Fee Savings (Card vs Current Method)
     =================================================================== */
  var calculator = {
    amountSlider: null,
    compareSelect: null,
    periodSelect: null,
    lastCalc: null,
    _trackTimeout: null,

    /* FX fee rates for comparison methods */
    _rates: {
      bank_debit: 0.03,    // US bank card 3% foreign txn fee
      wise: 0.006,         // Wise card 0.6%
      payoneer: 0.02,      // Payoneer 2%
      crypto_card: 0.01,   // Crypto card 1%
      atm: 0.035           // ATM cash 3.5%
    },

    /* FITAL Card FX rate */
    _fitalRate: 0.003,   // 0.3% FX

    init: function() {
      this.amountSlider = document.getElementById('calc-amount');
      this.compareSelect = document.getElementById('calc-compare');
      this.periodSelect = document.getElementById('calc-period');
      if (!this.amountSlider) return;

      // Read rates from config if provided
      var configRates = _cfg.rates || {};
      if (configRates.bank_debit !== undefined) this._rates.bank_debit = configRates.bank_debit;
      if (configRates.wise !== undefined) this._rates.wise = configRates.wise;
      if (configRates.payoneer !== undefined) this._rates.payoneer = configRates.payoneer;
      if (configRates.crypto_card !== undefined) this._rates.crypto_card = configRates.crypto_card;
      if (configRates.atm !== undefined) this._rates.atm = configRates.atm;
      if (configRates.fital_card !== undefined) this._fitalRate = configRates.fital_card;

      var self = this;

      // Slider input
      this.amountSlider.addEventListener('input', function() {
        if (!_calcEngaged) {
          _calcEngaged = true;
          analyticsEvent('CalculatorEngaged', {
            funnel_id: FUNNEL_ID,
            language: i18n.current
          });
        }
        self.calculate();
      });

      // Compare method select
      if (this.compareSelect) {
        this.compareSelect.addEventListener('change', function() {
          if (!_calcEngaged) {
            _calcEngaged = true;
            analyticsEvent('CalculatorEngaged', {
              funnel_id: FUNNEL_ID,
              language: i18n.current
            });
          }
          self.calculate();
        });
      }

      // Period select
      if (this.periodSelect) {
        this.periodSelect.addEventListener('change', function() {
          if (!_calcEngaged) {
            _calcEngaged = true;
            analyticsEvent('CalculatorEngaged', {
              funnel_id: FUNNEL_ID,
              language: i18n.current
            });
          }
          self.calculate();
        });
      }

      // Initial calculation
      this.calculate();
    },

    calculate: function() {
      var monthlySpend = parseInt(this.amountSlider ? this.amountSlider.value : '3000', 10);
      if (isNaN(monthlySpend)) monthlySpend = 3000;
      var compare = this.compareSelect ? this.compareSelect.value : 'bank_debit';
      var years = parseInt(this.periodSelect ? this.periodSelect.value : '1', 10);
      if (isNaN(years)) years = 1;

      // Update amount display
      var amountDisplay = document.getElementById('calc-amount-display');
      if (amountDisplay) amountDisplay.textContent = formatCurrency(monthlySpend);

      // FX fee calculation: monthly_spend * rate * 12 * years
      var compareRate = this._rates[compare] || this._rates.bank_debit;
      var fitalRate = this._fitalRate;
      var months = years * 12;

      var compareLoss = monthlySpend * compareRate * months;
      var fitalLoss = monthlySpend * fitalRate * months;
      var savings = compareLoss - fitalLoss;

      // Animate result numbers
      animateNumber('compare-result', compareLoss);
      animateNumber('fital-result', fitalLoss);
      animateNumber('gain-result', savings);

      // Update yield display if present (monthly savings)
      var yieldEl = document.getElementById('yield-result');
      if (yieldEl) {
        var monthlySavings = Math.round(savings / months);
        yieldEl.textContent = formatCurrency(monthlySavings) + (i18n.current === 'es' ? '/mes' : '/mo');
      }

      // Store for WhatsApp message and form
      this.lastCalc = {
        amount: monthlySpend,
        compare: compare,
        years: years,
        compareLoss: Math.round(compareLoss),
        fitalLoss: Math.round(fitalLoss),
        savings: Math.round(savings),
        monthlySavings: Math.round(savings / months)
      };

      // Persist calculator data for form and thanks page
      sessionStorage.setItem('fp_savings', JSON.stringify({
        monthly_volume: monthlySpend,
        annual_savings: Math.round(savings / years),
        total_gain: Math.round(savings),
        compare_method: compare,
        years: years,
        calculated_at: new Date().toISOString()
      }));

      // Track calculator interaction (debounced 2s)
      var self = this;
      clearTimeout(this._trackTimeout);
      this._trackTimeout = setTimeout(function() {
        analyticsEvent('CalculatorResult', {
          funnel_id: FUNNEL_ID,
          monthly_spend: monthlySpend,
          compare_method: compare,
          years: years,
          compare_loss: Math.round(compareLoss),
          fital_loss: Math.round(fitalLoss),
          savings: Math.round(savings),
          language: i18n.current
        });

        fetch(API_BASE + '/api/calculator-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            monthly_volume: monthlySpend,
            currency: 'USD',
            current_method: compare,
            calculated_savings: Math.round(savings),
            language: i18n.current,
            funnel_id: FUNNEL_ID,
            utm_source: utm.get().utm_source || null,
            utm_medium: utm.get().utm_medium || null,
            utm_campaign: utm.get().utm_campaign || null
          })
        }).catch(function(e) { console.warn('[FitalMx] endpoint failed:', e); });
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
     Form Handler — Investment Interest pipeline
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
        btn.textContent = i18n.t('common.loading');
      }

      var fd = new FormData(form);
      var data = {};
      fd.forEach(function(value, key) {
        data[key] = value;
      });
      data.monthly_volume = parseFloat(data.monthly_volume || data.monthly_spend) || 3000;
      data.lang = i18n.current;
      data.page_url = location.href;
      data.funnel_id = FUNNEL_ID;
      data.pipeline_stage = 'Card Application';
      data.calculator_savings = (function() {
        try {
          return JSON.parse(
            sessionStorage.getItem('fp_savings') || 'null'
          );
        } catch(e) { return null; }
      })();

      // Merge UTM params
      var utmParams = utm.get();
      var utmKeys = Object.keys(utmParams);
      for (var j = 0; j < utmKeys.length; j++) {
        data[utmKeys[j]] = utmParams[utmKeys[j]];
      }

      fetch(API_BASE + '/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      .then(function(res) { return res.json().then(function(body) { return { ok: res.ok, body: body }; }); })
      .then(function(result) {
        if (result.ok && result.body.success) {
          // Lead event
          analyticsEvent('Lead', {
            value: data.monthly_volume,
            currency: 'USD',
            content_name: 'card_application_form',
            funnel_id: FUNNEL_ID
          });

          // PipelineEntry composite event
          analyticsEvent('PipelineEntry', {
            funnel_id: FUNNEL_ID,
            pipeline_stage: 'Card Application',
            language: i18n.current,
            monthly_spend: data.monthly_volume,
            current_method: data.current_method || null,
            compare_method: (data.calculator_savings && data.calculator_savings.compare_method) || null,
            lead_source: 'funnel_form',
            had_calculator_result: !!calculator.lastCalc,
            utm_source: utm.get().utm_source || null,
            utm_medium: utm.get().utm_medium || null,
            utm_campaign: utm.get().utm_campaign || null
          });

          var totalGain = 0;
          if (data.calculator_savings && data.calculator_savings.total_gain) {
            totalGain = data.calculator_savings.total_gain;
          } else if (calculator.lastCalc) {
            totalGain = calculator.lastCalc.gain || 0;
          }
          var firstName = encodeURIComponent(data.firstName || data.name || '');
          var currentLang = localStorage.getItem('fp_lang') || 'es';
          window.location.href = '/thanks.html?name=' + firstName + '&savings=' + Math.round(totalGain) + '&lang=' + currentLang;
        } else {
          showToast(result.body.error || i18n.t('common.error'), 'error');
          if (btn) {
            btn.disabled = false;
            btn.textContent = i18n.t('form.submit');
          }
        }
      })
      .catch(function() {
        var firstName = encodeURIComponent(data.firstName || data.name || '');
        var currentLang = localStorage.getItem('fp_lang') || i18n.current || 'es';
        var totalGain = 0;
        if (calculator && calculator.lastCalc) {
          totalGain = calculator.lastCalc.gain || 0;
        }
        window.location.href = '/thanks.html?name=' + firstName + '&savings=' + Math.round(totalGain) + '&lang=' + currentLang + '&offline=1';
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
        var waContext = {};

        // Pass calculator context if available
        if (calculator.lastCalc) {
          waContext = {
            amount: calculator.lastCalc.amount,
            savings: calculator.lastCalc.savings
          };
        }

        var url = buildWhatsAppURL(waContext);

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
        }).catch(function(e) { console.warn('[FitalMx] endpoint failed:', e); });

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
      var waContext = {};
      if (calculator.lastCalc) {
        waContext = {
          amount: calculator.lastCalc.amount,
          savings: calculator.lastCalc.savings
        };
      }
      var url = buildWhatsAppURL(waContext);
      analyticsEvent('Contact', {
        content_name: 'whatsapp_click',
        content_category: 'floating',
        funnel_id: FUNNEL_ID
      });
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  }

  /* ===================================================================
     Project Cards — Real Estate Tokenization Projects
     =================================================================== */
  function initProjectCards() {
    var cards = document.querySelectorAll('.project-card');
    if (!cards.length) return;

    var viewedProjects = {};

    // IntersectionObserver for tracking card views
    var projectObserver = new IntersectionObserver(function(entries) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry.isIntersecting) continue;

        var card = entry.target;
        var projectName = card.getAttribute('data-project') || '';
        var projectApy = card.getAttribute('data-apy') || '';

        if (projectName && !viewedProjects[projectName]) {
          viewedProjects[projectName] = true;
          analyticsEvent('ProjectCardViewed', {
            funnel_id: FUNNEL_ID,
            project_name: projectName,
            project_apy: projectApy,
            language: i18n.current,
            time_since_pageload_ms: Date.now() - _pageLoadTime
          });
        }
      }
    }, { threshold: 0.5 });

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var projectName = card.getAttribute('data-project') || '';
      var projectApy = card.getAttribute('data-apy') || '';

      // Set up WhatsApp button with project context
      var waBtn = card.querySelector('.btn-project-wa');
      if (waBtn) {
        (function(btn, name, apy) {
          btn.href = buildWhatsAppURL({ project: name, apy: apy });
          btn.target = '_blank';
          btn.rel = 'noopener noreferrer';

          btn.addEventListener('click', function(e) {
            e.preventDefault();
            var url = buildWhatsAppURL({ project: name, apy: apy });

            analyticsEvent('Contact', {
              content_name: 'whatsapp_click',
              content_category: 'project_card',
              project_name: name,
              funnel_id: FUNNEL_ID
            });

            fetch(API_BASE + '/api/whatsapp-click', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                section: 'project_card_' + name,
                language: i18n.current,
                funnel_id: FUNNEL_ID,
                utm_source: utm.get().utm_source || null,
                utm_medium: utm.get().utm_medium || null,
                utm_campaign: utm.get().utm_campaign || null
              })
            }).catch(function(e) { console.warn('[FitalMx] endpoint failed:', e); });

            window.open(url, '_blank', 'noopener,noreferrer');
          });
        })(waBtn, projectName, projectApy);
      }

      // Set up marketplace info button
      var infoBtn = card.querySelector('.btn-project-info');
      if (infoBtn) {
        (function(btn, name) {
          var marketplaceUrl = btn.getAttribute('data-marketplace-url') || btn.href;
          if (marketplaceUrl && marketplaceUrl !== '#') {
            btn.target = '_blank';
            btn.rel = 'noopener noreferrer';
          }

          btn.addEventListener('click', function() {
            analyticsEvent('MarketplaceClick', {
              funnel_id: FUNNEL_ID,
              project_name: name,
              language: i18n.current
            });
          });
        })(infoBtn, projectName);
      }

      // Observe for viewport tracking
      projectObserver.observe(card);
    }
  }

  /* ===================================================================
     Scroll Animations (IntersectionObserver)
     =================================================================== */
  function initScrollAnimations() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Make everything visible immediately
      var all = document.querySelectorAll('.animate-in');
      for (var i = 0; i < all.length; i++) {
        all[i].classList.add('visible');
      }
      return;
    }

    var observer = new IntersectionObserver(function(entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          entries[i].target.classList.add('visible');
          observer.unobserve(entries[i].target);
        }
      }
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    });

    var elements = document.querySelectorAll('.animate-in');
    for (var j = 0; j < elements.length; j++) {
      observer.observe(elements[j]);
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
        var h = bar.offsetHeight;
        document.documentElement.style.setProperty('--announcement-height', h + 'px');
      } else {
        document.documentElement.style.setProperty('--announcement-height', '0px');
      }
    }
    updateNavTop();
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
      document.documentElement.style.setProperty('--announcement-height', '0px');
      return;
    }

    btn.addEventListener('click', function() {
      bar.style.display = 'none';
      document.documentElement.style.setProperty('--announcement-height', '0px');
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
          var scrollPercent = window.scrollY / (document.documentElement.scrollHeight - window.innerHeight);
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
            'hero': 'rgba(232,86,109,0.06)',
            'calculator': 'rgba(240,140,122,0.06)',
            'trust': 'rgba(232,74,154,0.06)',
            'pricing': 'rgba(245,160,98,0.06)',
            'testimonials': 'rgba(232,86,109,0.06)',
            'solution': 'rgba(240,140,122,0.06)',
            'how-it-works': 'rgba(232,74,154,0.06)'
          };
          var color = colors[section] || 'rgba(232,86,109,0.06)';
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

    var buttons = document.querySelectorAll('.btn-primary, .btn-whatsapp, .btn-magnetic');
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

    var cards = document.querySelectorAll('.card, .card-dark, .card-glass, .testimonial-card, .notcrypto-card, .feature-card, .pricing-card');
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelectorAll('.stagger').forEach(function(el) { el.classList.add('visible'); });
      return;
    }
    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    document.querySelectorAll('.stagger').forEach(function(el) { observer.observe(el); });
  }

  /* --- Text Reveal Animation --- */
  function initTextReveal() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelectorAll('.reveal-text, .reveal-line').forEach(function(el) { el.classList.add('visible'); });
      return;
    }
    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.2 });
    document.querySelectorAll('.reveal-text, .reveal-line').forEach(function(el) { observer.observe(el); });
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

    var parallaxElements = document.querySelectorAll('.svg-hero, .svg-map, .svg-projects');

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

    // Parallax for sections with bg layers — runs on ALL screen sizes
    var parallaxSections = [
      { section: document.getElementById('identify'), bg: null },
      { section: document.getElementById('features'), bg: null },
      { section: document.getElementById('cases'), bg: null }
    ];
    parallaxSections.forEach(function(item) {
      if (item.section) {
        item.bg = item.section.querySelector('.id-parallax-orbs') || item.section.querySelector('.feat-parallax-bg') || item.section.querySelector('.cases-parallax-bg');
      }
    });

    window.addEventListener('scroll', function() {
      requestAnimationFrame(function() {
        parallaxSections.forEach(function(item) {
          if (item.bg && item.section) {
            var rect = item.section.getBoundingClientRect();
            if (rect.top < window.innerHeight && rect.bottom > 0) {
              var scrolled = window.innerHeight - rect.top;
              var yOffset = scrolled * 0.4;
              item.bg.style.transform = 'translate3d(0,' + (-yOffset) + 'px,0)';
            }
          }
        });
      });
    }, { passive: true });
  }

  /* ===================================================================
     How It Works — Pin & Reveal on scroll
     =================================================================== */
  function initPinReveal() {
    if (window.innerWidth < 769) return;

    var sections = [
      { wrapper: document.querySelector('.how-pin-wrapper'), selector: '.how-pin-step' },
      { wrapper: document.querySelector('.trust-pin-wrapper'), selector: '.trust-pin-step' }
    ];

    sections.forEach(function(sec) {
      if (!sec.wrapper) return;
      var steps = sec.wrapper.querySelectorAll(sec.selector);
      var totalSteps = steps.length;

      window.addEventListener('scroll', function() {
        requestAnimationFrame(function() {
          var rect = sec.wrapper.getBoundingClientRect();
          var wrapperHeight = sec.wrapper.offsetHeight;
          var scrolled = -rect.top;
          var progress = Math.max(0, Math.min(1, scrolled / (wrapperHeight - window.innerHeight)));

          for (var i = 0; i < totalSteps; i++) {
            var threshold = (i + 0.5) / (totalSteps + 1);
            if (progress >= threshold) {
              steps[i].classList.add('is-visible');
            } else {
              steps[i].classList.remove('is-visible');
            }
          }
        });
      }, { passive: true });
    });
  }

  /* ===================================================================
     Pricing Counter — Animated countdown (e.g. APY reveal)
     =================================================================== */
  function initPricingCounter() {
    var el = document.getElementById('pricing-counter');
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var toVal = el.dataset.to || '14';
      el.textContent = toVal + '%';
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
            el.textContent = to + '%';
          }
        }
        requestAnimationFrame(tick);
      }
    }, { threshold: 0.5 });
    observer.observe(el);
  }

  /* ===================================================================
     Init — DOMContentLoaded
     =================================================================== */
  document.addEventListener('DOMContentLoaded', function() {
    // Core
    utm.init();
    i18n.init();

    // Accessibility
    disableSMILIfNeeded();

    // Components
    calculator.init();
    initFormHandler();
    initFormStart();
    initWhatsAppLinks();
    initProjectCards();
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
    initPinReveal();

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
