/**
 * Maestria en Tokenizacion — App Logic
 * tokeniza.fital.xyz
 */
(function() {
  'use strict';

  var _cfg = window.FUNNEL_CONFIG || {};
  var FUNNEL_ID = _cfg.funnelId || 'MAESTRIA-T-001';
  var _devMode = (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

  /* ===================================================================
     UTM + GCLID + FBCLID Capture
     =================================================================== */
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
    // Capture fbclid from URL and store with 90-day expiry
    var fbclid = sp.get('fbclid');
    if (fbclid) {
      localStorage.setItem('fital_fbclid', fbclid);
      localStorage.setItem('fital_fbclid_ts', Date.now().toString());
      if (!_utmParams.utm_source) _utmParams.utm_source = 'facebook';
      if (!_utmParams.utm_medium) _utmParams.utm_medium = 'paid';
      // Set _fbc cookie for Meta Pixel matching: fb.1.{timestamp}.{fbclid}
      var fbcValue = 'fb.1.' + Date.now() + '.' + fbclid;
      var expires = new Date(Date.now() + 90 * 24 * 3600 * 1000).toUTCString();
      document.cookie = '_fbc=' + fbcValue + ';expires=' + expires + ';path=/;SameSite=Lax';
    } else {
      // Check for stored fbclid (90-day window)
      var storedFbclid = localStorage.getItem('fital_fbclid');
      var storedFbclidTs = parseInt(localStorage.getItem('fital_fbclid_ts') || '0', 10);
      if (storedFbclid && (Date.now() - storedFbclidTs) < 90 * 24 * 3600 * 1000) {
        // fbclid still valid, ensure _fbc cookie exists
        if (document.cookie.indexOf('_fbc=') === -1) {
          var fbcRestore = 'fb.1.' + storedFbclidTs + '.' + storedFbclid;
          var expiresRestore = new Date(storedFbclidTs + 90 * 24 * 3600 * 1000).toUTCString();
          document.cookie = '_fbc=' + fbcRestore + ';expires=' + expiresRestore + ';path=/;SameSite=Lax';
        }
      } else if (storedFbclid) {
        // Expired, clean up
        localStorage.removeItem('fital_fbclid');
        localStorage.removeItem('fital_fbclid_ts');
      }
    }
    if (Object.keys(_utmParams).length > 0) {
      sessionStorage.setItem('tk_utm', JSON.stringify(_utmParams));
    } else {
      var saved = sessionStorage.getItem('tk_utm');
      if (saved) { try { _utmParams = JSON.parse(saved); } catch(e) {} }
    }
  })();

  /* ===================================================================
     Tracking
     =================================================================== */
  function trackEvent(name, data) {
    var payload = Object.assign({ funnel_id: FUNNEL_ID, timestamp: Date.now() }, data || {});
    if (_devMode) console.log('[track]', name, payload);

    if (window.fbq) {
      if (name === 'PageView') window.fbq('track', 'PageView', payload);
      else window.fbq('trackCustom', name, payload);
    }

    if (window.ttq) {
      if (name === 'PageView') window.ttq.track('Browse', payload);
    }

    if (window.dataLayer) {
      window.dataLayer.push({ event: name, eventData: payload });
    }
  }

  /* ===================================================================
     Nav: scroll behavior
     =================================================================== */
  var nav = document.getElementById('main-nav');
  var lastScrollY = 0;

  window.addEventListener('scroll', function() {
    var y = window.scrollY;
    if (nav) {
      if (y > 50) nav.classList.add('nav-scrolled');
      else nav.classList.remove('nav-scrolled');
    }
    lastScrollY = y;
  }, { passive: true });

  // Mobile nav toggle
  var navToggle = document.getElementById('nav-toggle');
  var navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', function() {
      var visible = navLinks.style.display === 'flex';
      navLinks.style.display = visible ? 'none' : 'flex';
      navLinks.style.position = visible ? '' : 'absolute';
      navLinks.style.top = visible ? '' : '100%';
      navLinks.style.left = visible ? '' : '0';
      navLinks.style.right = visible ? '' : '0';
      navLinks.style.background = visible ? '' : 'rgba(247,247,245,0.98)';
      navLinks.style.flexDirection = visible ? '' : 'column';
      navLinks.style.padding = visible ? '' : '16px 24px';
      navLinks.style.gap = visible ? '' : '12px';
      navLinks.style.borderBottom = visible ? '' : '1px solid #e5e5e5';
    });
  }

  // Smooth scroll for nav links
  document.querySelectorAll('a[href^="#"]').forEach(function(a) {
    a.addEventListener('click', function(e) {
      var target = document.querySelector(this.getAttribute('href'));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (navLinks) navLinks.style.display = '';
      }
    });
  });

  /* ===================================================================
     Modules accordion
     =================================================================== */
  document.querySelectorAll('.module-header').forEach(function(header) {
    header.addEventListener('click', function() {
      var item = this.closest('.module-item');
      var wasActive = item.classList.contains('active');
      // Close all
      document.querySelectorAll('.module-item').forEach(function(m) { m.classList.remove('active'); });
      // Toggle clicked
      if (!wasActive) item.classList.add('active');
    });
  });

  /* ===================================================================
     FAQ accordion
     =================================================================== */
  document.querySelectorAll('.faq-question').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var item = this.closest('.faq-item');
      var wasActive = item.classList.contains('active');
      document.querySelectorAll('.faq-item').forEach(function(f) { f.classList.remove('active'); });
      if (!wasActive) item.classList.add('active');
    });
  });

  /* ===================================================================
     CTA click tracking — fires InitiateCheckout on Meta Pixel
     =================================================================== */
  document.querySelectorAll('[id$="-cta-buy"]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      // Fire Meta Pixel InitiateCheckout directly (high-value event)
      if (window.fbq) {
        window.fbq('track', 'InitiateCheckout', {
          content_name: 'maestria_tokenizacion',
          value: 9888,
          currency: 'MXN',
          content_ids: ['MAESTRIA-T-001'],
          content_type: 'product'
        });
      }
      // Fire TikTok InitiateCheckout
      if (window.ttq) {
        window.ttq.track('InitiateCheckout', {
          content_name: 'maestria_tokenizacion',
          value: 9888,
          currency: 'MXN'
        });
      }
      // Server-side CAPI InitiateCheckout (real Purchase event fires from MP webhook)
      try {
        navigator.sendBeacon('/api/capi-event', new Blob([JSON.stringify({
          event: 'InitiateCheckout',
          placement: this.id,
          fbclid: localStorage.getItem('fital_fbclid') || '',
          fbc: (document.cookie.match(/(?:^|;\s*)_fbc=([^;]*)/) || [])[1] || '',
          fbp: (document.cookie.match(/(?:^|;\s*)_fbp=([^;]*)/) || [])[1] || ''
        })], { type: 'application/json' }));
      } catch(e) {}
    });
  });

  /* ===================================================================
     ViewContent — fires when user scrolls to pricing OR after 30s
     =================================================================== */
  var _viewContentFired = false;
  function fireViewContent() {
    if (_viewContentFired) return;
    _viewContentFired = true;
    if (window.fbq) {
      window.fbq('track', 'ViewContent', {
        content_name: 'maestria_tokenizacion',
        content_type: 'product',
        content_ids: ['MAESTRIA-T-001'],
        value: 9888,
        currency: 'MXN'
      });
    }
    if (window.ttq) {
      window.ttq.track('ViewContent', {
        content_name: 'maestria_tokenizacion',
        value: 9888,
        currency: 'MXN'
      });
    }
    // Fire server-side CAPI ViewContent
    try {
      navigator.sendBeacon('/api/capi-event', new Blob([JSON.stringify({
        event: 'ViewContent',
        fbclid: localStorage.getItem('fital_fbclid') || '',
        fbc: (document.cookie.match(/(?:^|;\s*)_fbc=([^;]*)/) || [])[1] || '',
        fbp: (document.cookie.match(/(?:^|;\s*)_fbp=([^;]*)/) || [])[1] || ''
      })], { type: 'application/json' }));
    } catch(e) {}
  }
  // Fire on scroll to pricing section
  var pricingSection = document.getElementById('precio');
  if (pricingSection && 'IntersectionObserver' in window) {
    var vcObserver = new IntersectionObserver(function(entries) {
      if (entries[0].isIntersecting) {
        fireViewContent();
        vcObserver.disconnect();
      }
    }, { threshold: 0.1 });
    vcObserver.observe(pricingSection);
  }
  // Fallback: fire after 30 seconds on page
  setTimeout(fireViewContent, 30000);

  /* ===================================================================
     Scroll progress bar
     =================================================================== */
  var progressBar = document.querySelector('.scroll-progress');
  if (!progressBar) {
    progressBar = document.createElement('div');
    progressBar.className = 'scroll-progress';
    document.body.appendChild(progressBar);
  }
  window.addEventListener('scroll', function() {
    var scrollTop = window.scrollY;
    var docHeight = document.documentElement.scrollHeight - window.innerHeight;
    var progress = docHeight > 0 ? scrollTop / docHeight : 0;
    progressBar.style.transform = 'scaleX(' + Math.min(progress, 1) + ')';
  }, { passive: true });

  /* ===================================================================
     Footer year
     =================================================================== */
  var yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ===================================================================
     Intersection observer — animate on scroll
     =================================================================== */
  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.style.opacity = '1';
          entry.target.style.transform = 'translateY(0)';
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

    document.querySelectorAll('.card, .card-dark, .include-card, .module-item, .faq-item, .instructor-layout, .cert-layout, .pricing-card').forEach(function(el) {
      el.style.opacity = '0';
      el.style.transform = 'translateY(20px)';
      el.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
      observer.observe(el);
    });
  }

  // Track page view
  trackEvent('PageView', { page: 'maestria-tokenizacion' });

  // Fire server-side CAPI PageView on load
  try {
    navigator.sendBeacon('/api/capi-event', new Blob([JSON.stringify({
      event: 'PageView',
      fbclid: localStorage.getItem('fital_fbclid') || '',
      fbc: (document.cookie.match(/(?:^|;\s*)_fbc=([^;]*)/) || [])[1] || '',
      fbp: (document.cookie.match(/(?:^|;\s*)_fbp=([^;]*)/) || [])[1] || ''
    })], { type: 'application/json' }));
  } catch(e) {}

  /* ===================================================================
     Exit-Intent Modal (lead capture before leaving)
     Trigger: user scrolled past 35% depth + shows intent to leave
     =================================================================== */
  (function initExitIntent() {
    var modal = document.getElementById('exit-modal');
    if (!modal) return;
    var form = document.getElementById('exit-form');
    var submitBtn = document.getElementById('exit-submit');
    var closeBtn = document.getElementById('exit-modal-close');
    var skipBtn = document.getElementById('exit-modal-skip');
    var shown = false;
    var engaged = false;
    var purchased = false;
    var SESSION_KEY = 'tk_exit_shown';
    var DISMISS_KEY = 'tk_exit_dismissed';

    // Track engagement: scroll past 35% = engaged
    window.addEventListener('scroll', function() {
      var docHeight = document.documentElement.scrollHeight - window.innerHeight;
      var progress = docHeight > 0 ? window.scrollY / docHeight : 0;
      if (progress > 0.35) engaged = true;
    }, { passive: true });

    // If user clicks purchase CTA, don't show exit modal anymore
    document.querySelectorAll('[id$="-cta-buy"]').forEach(function(btn) {
      btn.addEventListener('click', function() { purchased = true; });
    });

    function canShow() {
      if (shown || purchased) return false;
      if (!engaged) return false;
      if (sessionStorage.getItem(SESSION_KEY)) return false;
      var dismissedTs = parseInt(localStorage.getItem(DISMISS_KEY) || '0', 10);
      if (dismissedTs && (Date.now() - dismissedTs) < 86400000) return false;
      return true;
    }

    function show(trigger) {
      if (!canShow()) return;
      shown = true;
      sessionStorage.setItem(SESSION_KEY, '1');
      modal.hidden = false;
      requestAnimationFrame(function() {
        modal.style.opacity = '1';
        var card = modal.querySelector('div[style*="background:#121219"]');
        if (card) card.style.transform = 'translateY(0)';
      });
      setTimeout(function() {
        var nameInput = document.getElementById('exit-name');
        if (nameInput) nameInput.focus();
      }, 300);
      trackEvent('ExitIntentShown', { trigger: trigger || 'unknown' });
    }

    function hide(reason) {
      modal.style.opacity = '0';
      var card = modal.querySelector('div[style*="background:#121219"]');
      if (card) card.style.transform = 'translateY(16px)';
      setTimeout(function() { modal.hidden = true; }, 250);
      if (reason === 'dismiss') {
        localStorage.setItem(DISMISS_KEY, Date.now().toString());
      }
    }

    if (closeBtn) closeBtn.addEventListener('click', function() { hide('dismiss'); });
    if (skipBtn) skipBtn.addEventListener('click', function() { hide('dismiss'); });
    modal.addEventListener('click', function(e) { if (e.target === modal) hide('dismiss'); });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !modal.hidden) hide('dismiss'); });

    // Desktop: mouseleave toward top
    document.addEventListener('mouseout', function(e) {
      if (!e.toElement && !e.relatedTarget && e.clientY < 20) show('mouseleave_top');
    });

    // Mobile: fast scroll up near top
    var lastY = window.scrollY;
    var lastTs = Date.now();
    window.addEventListener('scroll', function() {
      var now = Date.now();
      var dy = window.scrollY - lastY;
      var dt = now - lastTs;
      if (dy < -500 && dt < 400 && window.scrollY < 200) show('scroll_up_fast');
      lastY = window.scrollY;
      lastTs = now;
    }, { passive: true });

    // Time-based fallback (90s engaged without interaction)
    setTimeout(function() { if (engaged && !shown && !purchased) show('time_90s'); }, 90000);

    // Form submit
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var nameVal = document.getElementById('exit-name').value.trim();
      var phoneVal = document.getElementById('exit-phone').value.trim();
      if (!nameVal || nameVal.length < 2) return;
      if (!phoneVal || phoneVal.length < 8) return;
      var hp = form.querySelector('input[name="website"]');
      if (hp && hp.value) return;

      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Enviando...'; }

      var payload = {
        name: nameVal,
        phone: phoneVal,
        lang: 'es',
        page_url: location.origin + location.pathname,
        funnel_id: FUNNEL_ID,
        pipeline_stage: 'Exit Intent Capture',
        lead_source: 'exit_intent_modal',
        profile: 'student',
        utm_source: _utmParams.utm_source || null,
        utm_medium: _utmParams.utm_medium || null,
        utm_campaign: _utmParams.utm_campaign || null,
        gclid: localStorage.getItem('fital_gclid') || '',
        fbclid: localStorage.getItem('fital_fbclid') || '',
        fbc: (document.cookie.match(/(?:^|;\s*)_fbc=([^;]*)/) || [])[1] || ''
      };

      fetch('/api/leads/partial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      .then(function(res) { return res.json().then(function(body) { return { ok: res.ok, body: body }; }); })
      .then(function(result) {
        if (result.ok && result.body.success) {
          trackEvent('ExitIntentConverted', { funnel_id: FUNNEL_ID });
          if (window.fbq) window.fbq('track', 'Lead', { content_name: 'exit_intent_capture' }, { eventID: result.body.event_id });
          // Success state
          form.innerHTML = '<div style="text-align:center;padding:20px 0;color:#fff;"><div style="font-size:48px;margin-bottom:12px;">✅</div><div style="font-size:1.1rem;font-weight:600;">¡Listo! Te escribimos por WhatsApp en breve.</div></div>';
          setTimeout(function() { hide('converted'); }, 2500);
        } else {
          alert((result.body && result.body.error) || 'Error al enviar. Intenta de nuevo.');
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Sí, mándenme el temario'; }
        }
      })
      .catch(function() {
        alert('Error de conexion. Intenta de nuevo.');
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Sí, mándenme el temario'; }
      });
    });
  })();

})();
