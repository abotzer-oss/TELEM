/* ==========================================================================
   תלם — דפי נחיתה ממומנים · לוגיקה משותפת
   - לכידת UTM → שדות נסתרים
   - שליחת טופס ל-Web3Forms + redirect ל-../toda/
   - מדידה: generate_lead / lead_created (OpenAI Ads) / click_whatsapp / click_call
   ========================================================================== */
(function () {
  'use strict';

  // gtag fallback so מדידה לא שוברת אם GTM לא נטען
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function () { window.dataLayer.push(arguments); };
  }
  function track(name, params) {
    try { window.gtag('event', name, params || {}); } catch (e) {}
  }

  /* ---------- UTM capture ---------- */
  /* attribution-capture.js רץ לפנינו וממלא מ-sessionStorage (ייחוס מגע ראשון).
     לכן ממלאים כאן רק שדות שנשארו ריקים — אחרת נדרוס ייחוס שנקלט בדף קודם בסשן. */
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  function fillIfEmpty(name, val) {
    if (!val) return;
    document.querySelectorAll('input[name="' + name + '"]').forEach(function (input) {
      if (!input.value) input.value = val;
    });
  }
  function captureUtm() {
    var qs = new URLSearchParams(window.location.search);
    UTM_KEYS.forEach(function (k) {
      fillIfEmpty(k, qs.get(k) || '');
    });
    // referrer + landing url לעזרה במעקב
    fillIfEmpty('referrer', document.referrer || '');
    fillIfEmpty('landing_url', window.location.href);
  }

  /* ---------- מזהי קליק של גוגל → דף התודה ---------- */
  /* מעבירים gclid / gbraid / wbraid בכתובת של דף התודה, כדי שתג ההמרה של Google Ads שם
     ישייך את הליד גם כשהגולש לא אישר עוגיות. נלקח מ-attribution-capture.js (סשן) או מהכתובת. */
  function clickIdQuery() {
    try { if (localStorage.getItem('cookieConsent') === 'declined') return ''; } catch (e) {}
    var a = {};
    try { a = JSON.parse(sessionStorage.getItem('telem_attr')) || {}; } catch (e) {}
    var qs = new URLSearchParams(window.location.search);
    var parts = [];
    ['gclid', 'gbraid', 'wbraid'].forEach(function (k) {
      var v = a[k] || qs.get(k);
      if (v) parts.push(k + '=' + encodeURIComponent(v));
    });
    return parts.length ? '&' + parts.join('&') : '';
  }

  function newEventId() {
    try { if (window.crypto && crypto.randomUUID) return 'lead_' + crypto.randomUUID(); } catch (e) {}
    return 'lead_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- click tracking (whatsapp / call) ---------- */
  function bindClickTracking() {
    document.querySelectorAll('[data-track="whatsapp"]').forEach(function (el) {
      el.addEventListener('click', function () { track('click_whatsapp', { page_id: pageId() }); });
    });
    document.querySelectorAll('[data-track="call"]').forEach(function (el) {
      el.addEventListener('click', function () { track('click_call', { page_id: pageId() }); oaiqContact(); });
    });
  }
  // OpenAI Ads — רק חיוג נספר כהמרה (contact_click). לחיצה על וואטסאפ נמדדת ב-GA4 בלבד:
  // היא הביאה בעיקר שאלות חינם, ולא רוצים שהקמפיין ילמד לחפש את הקהל הזה (2026-11-10).
  // contact_click אינו אירוע סטנדרטי — חייב לעבור כ-"custom" בדיוק לפי הקוד ב-Ads Manager,
  // אחרת הפיקסל דוחה אותו ("Unsupported event name"). הערוץ נמדד ב-GA4 (click_whatsapp / click_call).
  function oaiqContact() {
    try {
      if (window.oaiq) {
        oaiq("measure", "custom", { type: "custom" }, { custom_event_name: "contact_click" });
      }
    } catch (e) {}
  }
  function pageId() {
    var f = document.querySelector('input[name="page_id"]');
    return f ? f.value : '';
  }

  /* ---------- form submit ---------- */
  /* כל הוולידציה ב-/assets/lead-guard.js — שכבה משותפת לכל טופס באתר.
     אם הקובץ לא נטען, לא נשלח כלום (fail-closed): עדיף ליד חסר מליד ריק. */
  function bindForms() {
    document.querySelectorAll('form[data-lp-form]').forEach(function (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();

        var guard = window.TelemLeadGuard;
        if (!guard) { return; }              // fail-closed
        if (!guard.allowSubmit(form)) { return; }

        var btn = form.querySelector('[type="submit"]');
        guard.lock(form, btn);

        // מזהה ייחודי לליד: נכנס למייל של Web3Forms ולאירוע של OpenAI, כדי שאפשר יהיה להתאים
        // ביניהם, ושדיווח נוסף על אותו ליד (אם יתווסף) יאוחד ולא ייספר פעמיים.
        var eventId = newEventId();
        var idField = form.querySelector('input[name="event_id"]');
        if (!idField) { idField = document.createElement('input'); idField.type = 'hidden'; idField.name = 'event_id'; form.appendChild(idField); }
        idField.value = eventId;

        // הנתונים נבנים מהטופס שנשלח בלבד, ברגע השליחה.
        var data = new FormData(form);

        fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: { 'Accept': 'application/json' },
          body: data
        })
          .then(function (r) { return r.json(); })
          .then(function (json) {
            if (json && json.success) {
              track('generate_lead', { page_id: pageId(), currency: 'ILS' });
              // OpenAI Ads — ההמרה מדווחת כאן בלבד: אחרי success, פעם אחת לכל שליחה.
              if (window.oaiq) {
                oaiq("measure", "lead_created", { type: "customer_action" }, { event_id: eventId });
              }
              // דיווח ל-OpenAI מהשרת: רק למי שלא דחה עוגיות ורק כשהגיע ממודעה ב-ChatGPT
              try { if (window.telemServerConversion) window.telemServerConversion(eventId, 'lead_created'); } catch (e) {}
              // השהיה קצרה כדי שהפיקסלים יספיקו לשלוח את ההמרה לפני המעבר לדף התודה
              setTimeout(function () {
                window.location.href = '../toda/?from=' + encodeURIComponent(pageId()) + clickIdQuery();
              }, 600);
            } else {
              throw new Error((json && json.message) || 'submit failed');
            }
          })
          .catch(function () {
            guard.unlock(form, btn);
            guard.formMessage(form, 'אירעה תקלה בשליחה. אפשר לפנות אלינו ישירות בוואטסאפ או בטלפון.');
          });
      });
    });
  }

  /* ---------- video facade → iframe ---------- */
  function bindVideoFacade() {
    var buttons = document.querySelectorAll('.video-play');
    if (!buttons.length) { return; }           // no-op שקט בדפים בלי סרטון
    buttons.forEach(function (btn) {
      var fired = false;
      btn.addEventListener('click', function () {
        if (fired) { return; }                 // guard: פעם אחת בלבד
        var id = btn.getAttribute('data-video-id');
        var frame = btn.parentNode;
        if (!id || !frame) { return; }
        fired = true;

        var iframe = document.createElement('iframe');
        iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) +
                     '?autoplay=1&rel=0&playsinline=1';
        iframe.title = btn.getAttribute('data-video-title') ||
                       btn.getAttribute('aria-label') || 'סרטון';
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
        iframe.setAttribute('allowfullscreen', '');
        iframe.setAttribute('loading', 'lazy');
        iframe.setAttribute('width', '100%');
        iframe.setAttribute('height', '100%');
        iframe.style.border = '0';

        frame.replaceChild(iframe, btn);
        track('video_play', { page_id: pageId(), video_id: id });
      });
    });
  }

  function init() {
    captureUtm();
    bindClickTracking();
    bindForms();
    bindVideoFacade();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/* ---- הודעת עוגיות (כמו בשאר האתר): GA4 ו-OpenAI נמדדים רק אחרי אישור ---- */
(function () {
  var v = null;
  try { v = localStorage.getItem('cookieConsent'); } catch (e) {}
  if (v === 'true' || v === 'declined') return;
  function build() {
    var st = document.createElement('style');
    st.textContent = '.lp-cookie{position:fixed;inset-inline:12px;bottom:12px;z-index:9999;max-width:640px;margin-inline:auto;background:#243e38;color:#fff;border-radius:14px;padding:14px 16px;display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;box-shadow:0 8px 28px rgba(0,0,0,.25);font-size:15px;line-height:1.5}' +
      '.lp-cookie p{margin:0;flex:1 1 260px}.lp-cookie a{color:#fff;text-decoration:underline}.lp-cookie .b{display:flex;gap:8px}' +
      '.lp-cookie button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:8px 16px;cursor:pointer}' +
      '.lp-cookie .y{background:#fff;color:#243e38}.lp-cookie .n{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)}';
    document.head.appendChild(st);
    var bar = document.createElement('div');
    bar.className = 'lp-cookie';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'הודעת עוגיות');
    bar.innerHTML = '<p>האתר משתמש בעוגיות מדידה כדי להבין איך משתמשים בו. אפשר לאשר או לדחות. <a href="/privacy/">מדיניות פרטיות ועוגיות</a></p>' +
      '<div class="b"><button type="button" class="y">אישור</button><button type="button" class="n">דחייה</button></div>';
    document.body.appendChild(bar);
    function done(ok) {
      try { localStorage.setItem('cookieConsent', ok ? 'true' : 'declined'); } catch (e) {}
      if (ok) {
        if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
        if (window.__telemLoadOaiq) window.__telemLoadOaiq();
      } else if (window.gtag) {
        window.gtag('set', 'ads_data_redaction', true);
      }
      bar.parentNode.removeChild(bar);
    }
    bar.querySelector('.y').addEventListener('click', function () { done(true); });
    bar.querySelector('.n').addEventListener('click', function () { done(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
