/**
 * FitalMx Tokenization Funnel — App Logic (IIFE)
 * tokeniza.fital.xyz
 *
 * Reads config from window.FUNNEL_CONFIG (set by copy.js).
 * All analytics events include funnel_id for pipeline attribution.
 */
(function() {
  'use strict';

  /* ===================================================================
     GCLID Capture
     =================================================================== */
  // UTM + GCLID capture
  var _utmParams = {};
  (function() {
    var sp = new URLSearchParams(window.location.search);
    var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
    for (var i = 0; i < keys.length; i++) {
      var v = sp.get(keys[i]);
      if (v) _utmParams[keys[i]] = v;
    }
    var gclid = sp.get('gclid');
    if (gclid) {
      localStorage.setItem('fital_gclid', gclid);
      localStorage.setItem('fital_gclid_ts', Date.now().toString());
      if (!_utmParams.utm_source) _utmParams.utm_source = 'google';
      if (!_utmParams.utm_medium) _utmParams.utm_medium = 'cpc';
    }
    if (Object.keys(_utmParams).length > 0) {
      sessionStorage.setItem('tk_utm', JSON.stringify(_utmParams));
    } else {
      var saved = sessionStorage.getItem('tk_utm');
      if (saved) { try { _utmParams = JSON.parse(saved); } catch(e) {} }
    }
  })();
  function _getUtm() { return _utmParams; }
  function _getGclid() {
    var g = localStorage.getItem('fital_gclid');
    var ts = parseInt(localStorage.getItem('fital_gclid_ts') || '0', 10);
    if (g && ts && (Date.now() - ts) > 90 * 86400000) { localStorage.removeItem('fital_gclid'); return ''; }
    return g || '';
  }

  /* ===================================================================
     Configuration
     =================================================================== */
  var _cfg = window.FUNNEL_CONFIG || {};
  var WA_NUMBER = _cfg.waNumber || '15557908850';
  var API_BASE = _cfg.apiBase || '';
  var FUNNEL_ID = _cfg.funnelId || 'SEG-T-001';

  var _devMode = (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  var _pageLoadTime = Date.now();
  var _calcEngaged = false;
  var _formStarted = false;

  /* ===================================================================
     i18n Engine — default ES
     =================================================================== */
  var i18n = {
    current: 'es',

    init: function() {
      var urlLang = new URLSearchParams(location.search).get('lang');
      var stored = localStorage.getItem('ft_lang');
      var browser = (navigator.language || '').slice(0, 2);
      this.current = urlLang || stored || (browser === 'en' ? 'en' : 'es');
      this.apply();
    },

    apply: function() {
      localStorage.setItem('ft_lang', this.current);
      document.documentElement.lang = this.current;

      var elements = document.querySelectorAll('[data-i18n]');
      for (var i = 0; i < elements.length; i++) {
        var el = elements[i];
        var key = el.getAttribute('data-i18n');
        var text = this.t(key);
        if (text) {
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            el.placeholder = text;
          } else if (el.tagName === 'OPTION' && el.value) {
            el.textContent = text;
          } else {
            el.textContent = text;
          }
        }
      }
    },

    t: function(key) {
      var dict = window.TRANSLATIONS && window.TRANSLATIONS[this.current];
      return (dict && dict[key]) || '';
    },

    toggle: function() {
      this.current = this.current === 'es' ? 'en' : 'es';
      this.apply();
      trackEvent('LanguageSwitch', { language: this.current });
    }
  };

  /* ===================================================================
     Tracking — Meta CAPI + dataLayer
     =================================================================== */
  function trackEvent(name, data) {
    var payload = Object.assign({ funnel_id: FUNNEL_ID, timestamp: Date.now() }, data || {});
    if (_devMode) console.log('[track]', name, payload);

    // Meta Pixel — standard events for campaign optimization
    if (window.fbq) {
      if (name === 'Lead') window.fbq('track', 'Lead', payload);
      else if (name === 'CalculatorEngaged') window.fbq('track', 'ViewContent', payload);
      else if (name === 'WhatsAppClick') window.fbq('track', 'Contact', payload);
      else if (name === 'FormStart') window.fbq('track', 'InitiateCheckout', payload);
      else window.fbq('trackCustom', name, payload);
    }

    // TikTok Pixel
    if (window.ttq) {
      if (name === 'Lead') window.ttq.track('SubmitForm', payload);
      else if (name === 'PageView') window.ttq.track('ViewContent', payload);
      else if (name === 'WhatsAppClick') window.ttq.track('Contact', payload);
      else if (name === 'CalculatorEngaged') window.ttq.track('ClickButton', payload);
      else if (name === 'FormStart') window.ttq.track('InitiateCheckout', payload);
    }

    // Google Ads Conversions (with specific conversion labels)
    if (name === 'Lead') {
      window.dataLayer.push({ event: 'ads_conversion_lead', conversionValue: 100, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/Q-DMCNyowY8cEI6hvpU_', value: 100, currency: 'MXN' });
    } else if (name === 'WhatsAppClick') {
      window.dataLayer.push({ event: 'ads_conversion_whatsapp', conversionValue: 50, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/FVmVCPWmwY8cEI6hvpU_', value: 50, currency: 'MXN' });
    } else if (name === 'CalculatorEngaged') {
      window.dataLayer.push({ event: 'ads_conversion_calculator', conversionValue: 25, conversionCurrency: 'MXN' });
      if (typeof gtag === 'function') gtag('event', 'conversion', { send_to: 'AW-16956493966/aEA0CPimwY8cEI6hvpU_', value: 25, currency: 'MXN' });
    }

    // dataLayer (GTM/GA4)
    if (window.dataLayer) {
      window.dataLayer.push({ event: name, eventData: payload });
    }

    // Server-side
    if (name === 'Lead' || name === 'CalculatorResult') {
      fetch((API_BASE || '') + '/api/' + (name === 'Lead' ? 'leads' : 'calculator-event'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(function() {});
    }
  }

  /* ===================================================================
     WhatsApp URL Builder
     =================================================================== */
  function buildWhatsAppURL(placement, extraData) {
    var greeting = i18n.t('wa.greeting');
    if (extraData && extraData.tipo) {
      var tmpl = i18n.t('wa.with_data');
      greeting = tmpl
        .replace('${tipo}', extraData.tipo || '')
        .replace('${loc}', extraData.loc || '')
        .replace('${valor}', extraData.valor || '');
    }
    var url = 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(greeting);
    trackEvent('WhatsAppClick', { placement: placement, funnel_id: FUNNEL_ID });
    return url;
  }

  /* ===================================================================
     Calculator Engine
     =================================================================== */
  function initCalculator() {
    var slMonto = document.getElementById('sl-monto');
    var slPlazo = document.getElementById('sl-plazo');
    var slTasa = document.getElementById('sl-tasa');
    if (!slMonto || !slPlazo || !slTasa) return;

    var calc = _cfg.calc || {};
    var vcg = _cfg.vcg || [];

    // Set slider ranges
    slMonto.min = calc.montoMin || 3;
    slMonto.max = calc.montoMax || 100;
    slMonto.value = calc.montoDef || 15;
    slPlazo.min = calc.plazoMin || 6;
    slPlazo.max = calc.plazoMax || 36;
    slPlazo.value = calc.plazoDef || 18;
    slTasa.min = (calc.bankRateMin || 0.14) * 100;
    slTasa.max = (calc.bankRateMax || 0.28) * 100;
    slTasa.value = (calc.bankRateDef || 0.22) * 100;

    // VCG project pills
    var vcgContainer = document.getElementById('vcg-pills');
    if (vcgContainer && vcg.length) {
      vcg.forEach(function(proj) {
        var pill = document.createElement('button');
        pill.className = 'vcg-pill';
        pill.setAttribute('data-vcg-id', proj.id);
        pill.textContent = proj.name;
        pill.addEventListener('click', function() { loadVCG(proj); });
        vcgContainer.appendChild(pill);
      });
    }

    // Clear VCG
    var clearBtn = document.getElementById('vcg-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', clearVCGSelection);
    }

    function updateCalc() {
      var monto = parseFloat(slMonto.value) * 1000000; // Convert M to actual
      var plazo = parseInt(slPlazo.value, 10);
      var tasa = parseFloat(slTasa.value) / 100;

      // Update display values
      var montoDisp = document.getElementById('val-monto');
      var plazoDisp = document.getElementById('val-plazo');
      var tasaDisp = document.getElementById('val-tasa');
      if (montoDisp) montoDisp.textContent = '$' + slMonto.value + 'M';
      if (plazoDisp) plazoDisp.textContent = slPlazo.value + ' ' + i18n.t('calc.plazo_unit');
      if (tasaDisp) tasaDisp.textContent = slTasa.value + '%';

      // Bank: compound interest
      var monthlyRate = tasa / 12;
      var bankTotal = monto * Math.pow(1 + monthlyRate, plazo);
      var bankInterest = bankTotal - monto;
      var bankMonthly = bankTotal / plazo;

      // FitalMx: minting fee + annual management
      var mintingFee = monto * (calc.mintingFee || 0.02);
      var annualFee = monto * (calc.gestionFee || 0.005) * (plazo / 12);
      var fitalTotal = mintingFee + annualFee;

      // Savings
      var saving = bankInterest - fitalTotal;
      var savingPct = bankInterest > 0 ? ((saving / bankInterest) * 100).toFixed(0) : 0;

      // Update DOM
      setText('res-bank-interest', formatUSD(bankInterest));
      setText('res-bank-monthly', formatUSD(bankMonthly));
      setText('res-bank-total', formatUSD(bankTotal));
      setText('res-fital-minting', formatUSD(mintingFee));
      setText('res-fital-annual', formatUSD(annualFee));
      setText('res-fital-total', formatUSD(fitalTotal));
      setText('res-saving', formatUSD(saving));
      setText('res-saving-pct', savingPct + '% ' + i18n.t('calc.result_saving_pct'));

      // Bar chart widths
      var barBank = document.getElementById('bar-bank');
      var barFital = document.getElementById('bar-fital');
      if (barBank && barFital) {
        barBank.style.width = '100%';
        var fitalPct = bankInterest > 0 ? Math.max(2, (fitalTotal / bankInterest) * 100) : 2;
        barFital.style.width = fitalPct + '%';
      }

      // Track
      if (!_calcEngaged) {
        _calcEngaged = true;
        trackEvent('CalculatorEngaged', { funnel_id: FUNNEL_ID });
      }

      // SessionStorage
      try {
        sessionStorage.setItem('ft_calc', JSON.stringify({
          monto: slMonto.value, plazo: plazo, tasa: slTasa.value,
          bankInterest: bankInterest, fitalTotal: fitalTotal, saving: saving
        }));
      } catch(e) {}
    }

    slMonto.addEventListener('input', updateCalc);
    slPlazo.addEventListener('input', updateCalc);
    slTasa.addEventListener('input', updateCalc);

    // --- Mobile numeric input sync ---
    var numMonto = document.getElementById('sl-monto-num');
    var numPlazo = document.getElementById('sl-plazo-num');
    var numTasa = document.getElementById('sl-tasa-num');

    function syncNumFromSliders() {
      if (numMonto) numMonto.value = slMonto.value;
      if (numPlazo) numPlazo.value = slPlazo.value;
      if (numTasa) numTasa.value = slTasa.value;
    }

    function bindNumInput(numEl, sliderEl) {
      if (!numEl) return;
      // Sync num→slider min/max from config
      numEl.min = sliderEl.min;
      numEl.max = sliderEl.max;
      numEl.step = sliderEl.step;
      numEl.value = sliderEl.value;
      // Slider → num (already synced via syncNumFromSliders in updateCalc)
      sliderEl.addEventListener('input', function() { numEl.value = this.value; });
      // Num → slider + recalc
      numEl.addEventListener('input', function() {
        var v = Math.max(+this.min, Math.min(+this.max, +this.value));
        if (this.value !== '' && !isNaN(v)) {
          sliderEl.value = v;
          updateCalc();
        }
      });
      numEl.addEventListener('change', function() {
        var v = Math.max(+this.min, Math.min(+this.max, +this.value));
        this.value = v;
        sliderEl.value = v;
        updateCalc();
      });
    }

    bindNumInput(numMonto, slMonto);
    bindNumInput(numPlazo, slPlazo);
    bindNumInput(numTasa, slTasa);

    updateCalc();
    syncNumFromSliders();

    function loadVCG(proj) {
      // Highlight pill
      var pills = document.querySelectorAll('.vcg-pill');
      pills.forEach(function(p) { p.classList.remove('active'); });
      var active = document.querySelector('[data-vcg-id="' + proj.id + '"]');
      if (active) active.classList.add('active');

      // Set slider values
      slMonto.value = proj.monto;
      slTasa.value = proj.apy * 100 / 14.5 * 22; // approximate bank rate
      updateCalc();
      syncNumFromSliders();

      // Show clear button
      if (clearBtn) clearBtn.style.display = 'inline-flex';

      trackEvent('VCGProjectLoaded', { project: proj.name, funnel_id: FUNNEL_ID });
    }

    function clearVCGSelection() {
      var pills = document.querySelectorAll('.vcg-pill');
      pills.forEach(function(p) { p.classList.remove('active'); });
      slMonto.value = calc.montoDef || 15;
      slTasa.value = (calc.bankRateDef || 0.22) * 100;
      updateCalc();
      syncNumFromSliders();
      if (clearBtn) clearBtn.style.display = 'none';
    }
  }

  /* ===================================================================
     Lead Magnet Forms
     =================================================================== */
  function initLeadMagnetForms() {
    // No-op: magnets section replaced by wizard
  }

  /* ===================================================================
     Book Wizard — Accordion + Form Handler
     =================================================================== */
  function initWizardAccordion() {
    var items = document.querySelectorAll('.wz-item');
    if (!items.length) return;

    // Helper: update aria-expanded on all accordion summaries
    function updateAriaExpanded() {
      items.forEach(function(it) {
        var summary = it.querySelector('summary');
        if (summary) summary.setAttribute('aria-expanded', it.open ? 'true' : 'false');
      });
    }

    // Single-open behavior: when one <details> opens, close the others
    items.forEach(function(item) {
      item.addEventListener('toggle', function() {
        if (this.open) {
          items.forEach(function(other) {
            if (other !== item && other.open) other.open = false;
          });
          // Track which module was viewed
          var idx = Array.from(items).indexOf(item);
          trackEvent('WizardModuleView', { module: idx + 1, funnel_id: FUNNEL_ID });
        }
        updateAriaExpanded();
      });
    });

    // Set initial aria-expanded state
    updateAriaExpanded();

    // Form handler (inside last accordion or standalone)
    initWizardForm();

    // Udemy notification form handler
    initUdemyForm();
  }

  function initUdemyForm() {
    var form = document.getElementById('udemy-form');
    if (!form) return;

    var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var msgEl = document.getElementById('udemy-form-msg');
      if (btn.disabled) return;

      var emailInput = form.querySelector('[name="udemy_email"]');
      var emailVal = emailInput ? emailInput.value.trim() : '';

      if (!emailVal || !emailRegex.test(emailVal)) {
        if (msgEl) {
          msgEl.textContent = i18n.t('wizard.form_error_email');
          msgEl.style.display = 'block';
          msgEl.style.background = 'rgba(239,68,68,0.15)';
          msgEl.style.color = '#fca5a5';
          msgEl.setAttribute('role', 'alert');
        }
        return;
      }

      btn.disabled = true;
      btn.textContent = i18n.t('wizard.form_sending') || 'Enviando...';
      btn.style.opacity = '0.7';
      form.setAttribute('aria-busy', 'true');
      if (msgEl) { msgEl.style.display = 'none'; msgEl.removeAttribute('role'); }

      var data = {
        email: emailVal,
        type: 'udemy_notify',
        lang: i18n.current,
        funnel_id: FUNNEL_ID
      };

      fetch((API_BASE || '') + '/api/book-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function(r) {
        if (!r.ok) return r.json().then(function(j) { throw new Error(j.error || 'HTTP ' + r.status); });
        return r.json();
      }).then(function() {
        form.setAttribute('aria-busy', 'false');
        btn.style.opacity = '';
        if (msgEl) {
          msgEl.textContent = i18n.t('wizard.udemy_success');
          msgEl.style.display = 'block';
          msgEl.style.background = 'rgba(34,197,94,0.15)';
          msgEl.style.color = '#86efac';
          msgEl.setAttribute('role', 'alert');
        }
        btn.textContent = '✓';
        trackEvent('UdemyNotifyLead', { email: emailVal, funnel_id: FUNNEL_ID });
      }).catch(function() {
        form.setAttribute('aria-busy', 'false');
        btn.style.opacity = '';
        if (msgEl) {
          msgEl.textContent = i18n.t('wizard.form_error');
          msgEl.style.display = 'block';
          msgEl.style.background = 'rgba(239,68,68,0.15)';
          msgEl.style.color = '#fca5a5';
          msgEl.setAttribute('role', 'alert');
        }
        btn.disabled = false;
        btn.textContent = i18n.t('wizard.udemy_cta');
      });
    });
  }

  function initWizardForm() {
    var form = document.getElementById('book-form');
    if (!form) return;

    var phoneRegex = /^\+?[1-9]\d{6,14}$/;
    var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('.wizard-form-submit') || form.querySelector('button[type="submit"]');
      var msgEl = document.getElementById('wizard-form-msg');
      if (btn.disabled) return;

      var nameVal = form.querySelector('[name="book_name"]').value.trim();
      var emailVal = form.querySelector('[name="book_email"]').value.trim();
      var phoneVal = form.querySelector('[name="book_phone"]').value.trim().replace(/[\s\-()]/g, '');

      if (!nameVal || nameVal.length < 2) {
        showWizardMsg(msgEl, i18n.t('wizard.form_error_name'), true);
        return;
      }
      if (!emailVal || !emailRegex.test(emailVal)) {
        showWizardMsg(msgEl, i18n.t('wizard.form_error_email'), true);
        return;
      }
      if (!phoneVal || !phoneRegex.test(phoneVal)) {
        showWizardMsg(msgEl, i18n.t('wizard.form_error_phone'), true);
        return;
      }

      btn.disabled = true;
      btn.textContent = i18n.t('wizard.form_sending') || 'Enviando...';
      btn.style.opacity = '0.7';
      form.setAttribute('aria-busy', 'true');
      if (msgEl) { msgEl.style.display = 'none'; msgEl.removeAttribute('role'); }

      var data = {
        name: nameVal,
        email: emailVal,
        phone: phoneVal,
        lang: i18n.current,
        honeypot: form.querySelector('[name="honeypot"]') ? form.querySelector('[name="honeypot"]').value : ''
      };

      fetch((API_BASE || '') + '/api/book-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function(r) {
        if (!r.ok) return r.json().then(function(j) { throw new Error(j.error || 'HTTP ' + r.status); });
        return r.json();
      }).then(function(res) {
        form.setAttribute('aria-busy', 'false');
        btn.style.opacity = '';
        showWizardMsg(msgEl, res.message || i18n.t('wizard.form_success'), false);
        btn.textContent = '✓ ' + i18n.t('wizard.form_success');
        trackEvent('BookDownloadLead', { email: emailVal, funnel_id: FUNNEL_ID });
      }).catch(function() {
        form.setAttribute('aria-busy', 'false');
        btn.style.opacity = '';
        showWizardMsg(msgEl, i18n.t('wizard.form_error'), true);
        btn.disabled = false;
        btn.textContent = i18n.t('wizard.form_submit');
      });
    });

    function showWizardMsg(el, text, isError) {
      if (!el) return;
      el.textContent = text;
      el.style.display = 'block';
      el.style.background = isError ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)';
      el.style.color = isError ? '#fca5a5' : '#86efac';
      el.setAttribute('role', 'alert');
    }
  }

  /* ===================================================================
     Urgency Slots
     =================================================================== */
  function initUrgencySlots() {
    var urg = _cfg.urgency || {};
    var slotEl = document.getElementById('urgency-slots');
    if (slotEl && urg.slotsActual) {
      slotEl.textContent = urg.slotsActual;
    }
    var mesEl = document.getElementById('urgency-mes');
    if (mesEl && urg.mesActual) {
      mesEl.textContent = urg.mesActual;
    }
  }

  /* ===================================================================
     Form Handler — 10 fields
     =================================================================== */
  function initForm() {
    var form = document.getElementById('lead-form');
    if (!form) return;

    // Track form start
    form.addEventListener('focusin', function() {
      if (!_formStarted) {
        _formStarted = true;
        trackEvent('FormStart', { funnel_id: FUNNEL_ID });
      }
    }, { once: true });

    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var msgEl = document.getElementById('form-msg');
      var originalBtnText = btn.textContent;
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = i18n.t('form.sending') || 'Enviando...';
      btn.style.opacity = '0.7';
      form.setAttribute('aria-busy', 'true');
      if (msgEl) { msgEl.style.display = 'none'; msgEl.removeAttribute('role'); }

      var data = {
        funnel_id: FUNNEL_ID,
        name: form.querySelector('[name="name"]').value.trim(),
        email: form.querySelector('[name="email"]').value.trim(),
        phone: form.querySelector('[name="phone"]').value.trim(),
        company: form.querySelector('[name="company"]').value.trim(),
        asset_type: form.querySelector('[name="asset_type"]').value,
        asset_value: form.querySelector('[name="asset_value"]').value,
        status: form.querySelector('[name="status"]').value,
        location: form.querySelector('[name="location"]').value.trim(),
        financing: form.querySelector('[name="financing"]').value,
        timeline: form.querySelector('[name="timeline"]').value,
        pipeline: 'Tokenization Inquiry',
        source: location.href,
        lang: i18n.current
      };

      // Try calc data from sessionStorage
      try {
        var calcData = JSON.parse(sessionStorage.getItem('ft_calc'));
        if (calcData) data.calculator = calcData;
      } catch(ex) {}

      data.gclid = _getGclid();
      var _u = _getUtm();
      data.utm_source = _u.utm_source || null;
      data.utm_medium = _u.utm_medium || null;
      data.utm_campaign = _u.utm_campaign || null;

      fetch((API_BASE || '') + '/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        }).then(function(r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        }).then(function() {
          form.setAttribute('aria-busy', 'false');
          btn.style.opacity = '';
          if (msgEl) {
            msgEl.textContent = i18n.t('form.success') || 'Enviado correctamente';
            msgEl.style.display = 'block';
            msgEl.style.background = 'rgba(34,197,94,0.15)';
            msgEl.style.color = '#86efac';
            msgEl.setAttribute('role', 'alert');
          }
          trackEvent('Lead', data);
          window.location.href = '/thanks.html?' + new URLSearchParams({
            name: data.name, email: data.email, type: data.asset_type, lang: localStorage.getItem('ft_lang') || 'es'
          }).toString();
        }).catch(function() {
          form.setAttribute('aria-busy', 'false');
          btn.style.opacity = '';
          if (msgEl) {
            msgEl.textContent = i18n.t('form.error') || 'Error al enviar. Redirigiendo...';
            msgEl.style.display = 'block';
            msgEl.style.background = 'rgba(239,68,68,0.15)';
            msgEl.style.color = '#fca5a5';
            msgEl.setAttribute('role', 'alert');
          }
          // Offline — redirect anyway
          window.location.href = '/thanks.html?name=' + encodeURIComponent(data.name || '') + '&type=' + encodeURIComponent(data.asset_type || '') + '&lang=' + (localStorage.getItem('ft_lang') || 'es') + '&offline=1';
        });
    });
  }

  /* ===================================================================
     Quick Lead Form (above fold for paid traffic)
     =================================================================== */
  function initQuickLeadForm() {
    var form = document.getElementById('quick-lead-form');
    if (!form) return;

    form.addEventListener('focusin', function() {
      if (!_formStarted) {
        _formStarted = true;
        trackEvent('FormStart', { funnel_id: FUNNEL_ID });
      }
    }, { once: true });

    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var msgEl = document.getElementById('quick-form-msg');
      if (btn.disabled) return;
      btn.disabled = true;
      var origText = btn.textContent;
      btn.textContent = i18n.t('form.sending') || 'Enviando...';
      btn.style.opacity = '0.7';

      var data = {
        funnel_id: FUNNEL_ID,
        name: form.querySelector('[name="name"]').value.trim(),
        email: form.querySelector('[name="email"]').value.trim(),
        phone: form.querySelector('[name="phone"]').value.trim(),
        pipeline: 'Tokenization Inquiry',
        source: location.href,
        lang: i18n.current
      };

      if (!data.name || !data.email || !data.phone) {
        btn.disabled = false;
        btn.textContent = origText;
        btn.style.opacity = '';
        return;
      }

      data.gclid = _getGclid();
      var _u = _getUtm();
      data.utm_source = _u.utm_source || null;
      data.utm_medium = _u.utm_medium || null;
      data.utm_campaign = _u.utm_campaign || null;

      fetch((API_BASE || '') + '/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function(r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function() {
        trackEvent('Lead', data);
        // Google Ads conversion
        if (typeof gtag === 'function') {
          gtag('event', 'conversion', { send_to: 'AW-16956493966/K1iaCOmqx5EcEI6hvpU_', value: 1, currency: 'MXN' });
        }
        if (msgEl) {
          msgEl.textContent = i18n.t('quick.success') || 'Solicitud recibida.';
          msgEl.style.display = 'block';
          msgEl.style.background = 'rgba(34,197,94,0.15)';
          msgEl.style.color = '#86efac';
        }
        btn.textContent = '✓';
        btn.style.opacity = '';
        window.location.href = '/thanks.html?' + new URLSearchParams({
          name: data.name, email: data.email, lang: localStorage.getItem('ft_lang') || 'es'
        }).toString();
      }).catch(function() {
        btn.disabled = false;
        btn.textContent = origText;
        btn.style.opacity = '';
        if (msgEl) {
          msgEl.textContent = i18n.t('quick.error') || 'Error al enviar.';
          msgEl.style.display = 'block';
          msgEl.style.background = 'rgba(239,68,68,0.15)';
          msgEl.style.color = '#fca5a5';
        }
      });
    });
  }

  /* ===================================================================
     Navigation
     =================================================================== */
  function initNav() {
    var nav = document.getElementById('main-nav');
    var toggle = document.getElementById('nav-toggle');
    var menu = document.getElementById('nav-menu');
    var bar = document.getElementById('announcement');

    // Position nav below announcement banner
    function updateNavTop() {
      if (nav) {
        if (bar && bar.style.display !== 'none') {
          nav.style.top = bar.offsetHeight + 'px';
        } else {
          nav.style.top = '0';
        }
      }
    }
    updateNavTop();
    if (bar) {
      new MutationObserver(updateNavTop).observe(bar, { attributes: true, attributeFilter: ['style'] });
    }
    window.addEventListener('resize', updateNavTop, { passive: true });

    // Scroll shrink
    window.addEventListener('scroll', function() {
      var st = window.scrollY;
      if (nav) {
        nav.classList.toggle('nav-scrolled', st > 60);
      }
    }, { passive: true });

    // Mobile toggle
    if (toggle && menu) {
      toggle.addEventListener('click', function() {
        var open = menu.classList.toggle('open');
        toggle.setAttribute('aria-expanded', open);
        toggle.innerHTML = open ? '&#10005;' : '&#9776;';
      });
      menu.querySelectorAll('a').forEach(function(a) {
        a.addEventListener('click', function() {
          menu.classList.remove('open');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.innerHTML = '&#9776;';
        });
      });
    }

    // Lang toggle
    document.querySelectorAll('.lang-toggle').forEach(function(btn) {
      btn.addEventListener('click', function() { i18n.toggle(); });
    });
  }

  /* ===================================================================
     FAQ Accordion
     =================================================================== */
  function initFAQ() {
    document.querySelectorAll('.faq-question').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var item = btn.closest('.faq-item');
        var answer = item.querySelector('.faq-answer');
        var isOpen = item.classList.contains('open');

        // Close all
        document.querySelectorAll('.faq-item.open').forEach(function(fi) {
          fi.classList.remove('open');
          fi.querySelector('.faq-answer').style.maxHeight = '0';
        });

        // Toggle current
        if (!isOpen) {
          item.classList.add('open');
          answer.style.maxHeight = answer.scrollHeight + 'px';
        }
      });
    });
  }

  /* ===================================================================
     Scroll Progress
     =================================================================== */
  function initScrollProgress() {
    var bar = document.getElementById('scroll-progress');
    if (!bar) return;
    window.addEventListener('scroll', function() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var pct = h > 0 ? window.scrollY / h : 0;
      bar.style.transform = 'scaleX(' + pct + ')';
    }, { passive: true });
  }

  /* ===================================================================
     Cursor Glow — orange
     =================================================================== */
  function initCursorGlow() {
    var glow = document.getElementById('cursor-glow');
    if (!glow || !matchMedia('(hover: hover) and (min-width: 1024px)').matches) return;
    document.addEventListener('mousemove', function(e) {
      glow.style.left = e.clientX + 'px';
      glow.style.top = e.clientY + 'px';
    }, { passive: true });
  }

  /* ===================================================================
     Animate on Scroll (IntersectionObserver)
     =================================================================== */
  function initAnimations() {
    if (typeof IntersectionObserver === 'undefined') return;

    // animate-in
    var animObs = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          animObs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });

    document.querySelectorAll('.animate-in').forEach(function(el) {
      animObs.observe(el);
    });

    // stagger children
    var staggerObs = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          var children = entry.target.children;
          for (var i = 0; i < children.length; i++) {
            (function(child, idx) {
              setTimeout(function() { child.classList.add('visible'); }, idx * 80);
            })(children[i], i);
          }
          staggerObs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });

    document.querySelectorAll('.stagger').forEach(function(el) {
      staggerObs.observe(el);
    });

    // Section tracking
    var sectionObs = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          trackEvent('SectionView', { section: entry.target.dataset.trackSection, funnel_id: FUNNEL_ID });
          sectionObs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.25 });

    document.querySelectorAll('[data-track-section]').forEach(function(el) {
      sectionObs.observe(el);
    });
  }

  /* ===================================================================
     Scroll Depth
     =================================================================== */
  function initScrollDepth() {
    var thresholds = [25, 50, 75, 100];
    var reached = {};
    window.addEventListener('scroll', function() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var pct = h > 0 ? Math.round((window.scrollY / h) * 100) : 0;
      thresholds.forEach(function(t) {
        if (pct >= t && !reached[t]) {
          reached[t] = true;
          trackEvent('ScrollDepth', { depth: t, funnel_id: FUNNEL_ID });
        }
      });
    }, { passive: true });
  }

  /* ===================================================================
     Magnetic Buttons
     =================================================================== */
  function initMagneticButtons() {
    if (!matchMedia('(hover: hover) and (min-width: 1024px)').matches) return;
    document.querySelectorAll('.btn-magnetic').forEach(function(btn) {
      btn.addEventListener('mousemove', function(e) {
        var rect = btn.getBoundingClientRect();
        var x = e.clientX - rect.left - rect.width / 2;
        var y = e.clientY - rect.top - rect.height / 2;
        btn.style.transform = 'translate(' + (x * 0.15) + 'px, ' + (y * 0.15) + 'px)';
      });
      btn.addEventListener('mouseleave', function() {
        btn.style.transform = '';
      });
    });
  }

  /* ===================================================================
     WhatsApp Click Handlers
     =================================================================== */
  function initWhatsAppClicks() {
    document.querySelectorAll('[data-wa-click]').forEach(function(el) {
      el.addEventListener('click', function(e) {
        e.preventDefault();
        var placement = el.dataset.waClick;
        var url = buildWhatsAppURL(placement);
        window.location.href = url;
      });
    });
  }

  /* ===================================================================
     Friction Ticker
     =================================================================== */
  function initFrictionTicker() {
    var ticker = document.querySelector('.friction-track');
    if (!ticker) return;
    // Duplicate content for infinite scroll
    var clone = ticker.innerHTML;
    ticker.innerHTML = clone + clone;
  }

  /* ===================================================================
     Footer Year
     =================================================================== */
  function initFooterYear() {
    var el = document.getElementById('footer-year');
    if (el) el.textContent = new Date().getFullYear();
  }

  /* ===================================================================
     Helpers
     =================================================================== */
  function formatUSD(n) {
    if (n >= 1000000) return '$' + (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return '$' + (n / 1000).toFixed(0) + 'K';
    return '$' + n.toFixed(0);
  }

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ===================================================================
     Announcement Dismiss
     =================================================================== */
  function initAnnouncement() {
    var dismiss = document.getElementById('dismiss-announcement');
    var bar = document.getElementById('announcement');
    if (dismiss && bar) {
      if (sessionStorage.getItem('ft_announce_dismissed')) {
        bar.style.display = 'none';
      }
      dismiss.addEventListener('click', function() {
        bar.style.display = 'none';
        sessionStorage.setItem('ft_announce_dismissed', '1');
      });
    }
  }

  /* ===================================================================
     PageView Track
     =================================================================== */
  function trackPageView() {
    trackEvent('PageView', {
      page: location.pathname,
      referrer: document.referrer,
      funnel_id: FUNNEL_ID
    });
  }

  /* ===================================================================
     INIT — DOMContentLoaded
     =================================================================== */
  document.addEventListener('DOMContentLoaded', function() {
    // First visit: scroll to top. Return visits: browser restores position.
    if (!sessionStorage.getItem('ft_visited')) {
      window.scrollTo(0, 0);
      sessionStorage.setItem('ft_visited', '1');
    }
    i18n.init();
    initNav();
    initScrollProgress();
    initCursorGlow();
    initAnimations();
    initScrollDepth();
    initMagneticButtons();
    initWhatsAppClicks();
    initCalculator();
    initFAQ();
    initForm();
    initQuickLeadForm();
    initLeadMagnetForms();
    initWizardAccordion();
    initUrgencySlots();
    initFrictionTicker();
    initFooterYear();
    initAnnouncement();
    trackPageView();
  });

})();
