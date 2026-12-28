(function () {
  'use strict';

  // oppref = מזהה הקליק של ChatGPT Ads (נוסף 17.12.2026). נשמר לסשן, ואחרי אישור עוגיות גם ל-30 יום (ראו למטה).
  var CLICK_IDS = ['gclid', 'msclkid', 'wbraid', 'gbraid', 'fbclid', 'oppref'];
  var UTMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  var STORE_KEY = 'telem_attr';

  function params() {
    try { return new URLSearchParams(window.location.search); }
    catch (e) { return null; }
  }

  function load() {
    try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || {}; }
    catch (e) { return {}; }
  }

  function save(data) {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(data)); }
    catch (e) { /* private mode */ }
  }

  function collect() {
    var stored = load();
    var qs = params();
    if (qs) {
      CLICK_IDS.concat(UTMS).forEach(function (key) {
        var value = qs.get(key);
        if (value && !stored[key]) stored[key] = value;
      });
    }
    if (!stored.landing_url) stored.landing_url = window.location.href;
    if (!stored.referrer) stored.referrer = document.referrer || 'direct';
    if (!stored.first_seen) stored.first_seen = new Date().toISOString();
    save(stored);
    return stored;
  }

  function setField(form, name, value) {
    if (!value) return;
    var field = form.querySelector('input[name="' + name + '"]');
    if (!field) {
      field = document.createElement('input');
      field.type = 'hidden';
      field.name = name;
      form.appendChild(field);
    }
    field.value = value;
  }

  function fill() {
    var data = collect();
    syncOppref();
    var forms = document.querySelectorAll('form[data-lp-form], form[data-attr-capture]');
    Array.prototype.forEach.call(forms, function (form) {
      Object.keys(data).forEach(function (key) {
        setField(form, key, data[key]);
      });
    });
  }

  /* ---- מזהה הקליק של ChatGPT ל-30 יום (28.12.2026) ----
     למה: מי שלחץ על מודעה, סגר, וחזר אחרי כמה ימים להשאיר פרטים, צריך להיספר למודעה.
     עד עכשיו הפיקסל של OpenAI שמר את זה בעוגייה. עכשיו אנחנו שומרים, ורק אחרי "אישור".
     בלי אישור: לסשן בלבד. אחרי "דחייה": נמחק. חזרה לאתר לא מאריכה את התקופה. */
  var OPPREF_KEY = 'telem_oppref';
  var OPPREF_MS = 30 * 24 * 60 * 60 * 1000;

  function consent() {
    try { return localStorage.getItem('cookieConsent'); } catch (e) { return null; }
  }

  function syncOppref() {
    try {
      var c = consent();
      if (c !== 'true') {
        if (c === 'declined') localStorage.removeItem(OPPREF_KEY);
        return;
      }
      var s = load();
      var old = JSON.parse(localStorage.getItem(OPPREF_KEY) || 'null');
      if (s.oppref && (!old || old.v !== s.oppref)) {
        localStorage.setItem(OPPREF_KEY, JSON.stringify({ v: s.oppref, t: Date.parse(s.first_seen) || Date.now() }));
      } else if (old && !(Date.now() - old.t < OPPREF_MS)) {
        localStorage.removeItem(OPPREF_KEY);
      }
    } catch (e) {}
  }

  function currentOppref() {
    syncOppref();
    var qs = params();
    var v = load().oppref || (qs && qs.get('oppref')) || '';
    if (v || consent() !== 'true') return v;
    try { return (JSON.parse(localStorage.getItem(OPPREF_KEY) || 'null') || {}).v || ''; }
    catch (e) { return ''; }
  }

  // האישור יכול להינתן אחרי הטעינה, לכן מסנכרנים גם ביציאה מהעמוד
  window.addEventListener('pagehide', syncOppref);

  /* ---- דיווח המרה ל-OpenAI מהשרת (Conversions API) ----
     זה הדיווח היחיד ל-OpenAI. הפיקסל הוסר ב-28.12.2026: הוא אסף טלפונים מהטפסים (Automatic
     advanced matching), ואי אפשר לכבות את זה בחשבון ישראלי.
     מה נשלח: מזהה הקליק של ChatGPT (oppref), מזהה האירוע, שם האירוע, העמוד, הזמן וסוג הדפדפן.
     לא נשלחים שם, טלפון, מייל או תוכן הפנייה.
     מתי: טופס שנשלח בהצלחה, רק כשיש oppref, ולעולם לא אחרי "דחייה". לחיצה לחיוג: רק אחרי "אישור".
     השרת (Google Apps Script) מחזיק את המפתח ומעביר ל-OpenAI. ריק = כבוי. */
  var SERVER_EVENTS_URL = 'https://script.google.com/macros/s/AKfycbwLk_5INE2YaxW0Fh5wxFwKA_EvmxZ3v14nCVv22GQSvC11ZA35wGRmBbXfeBn7ovqTPA/exec';

  function sendServer(eventId, name) {
    if (!SERVER_EVENTS_URL || !eventId || consent() === 'declined') return;
    var oppref = currentOppref();
    if (!oppref) return;
    var body = JSON.stringify({
      event_id: eventId,
      event: name,
      timestamp_ms: Date.now(),
      source_url: window.location.origin + window.location.pathname,
      oppref: oppref,
      user_agent: navigator.userAgent || ''
    });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(SERVER_EVENTS_URL, new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try { fetch(SERVER_EVENTS_URL, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: body }); } catch (e) {}
  }

  window.telemServerConversion = function (eventId, eventName) {
    sendServer(eventId, eventName === 'lead' ? 'lead' : 'lead_created');
  };

  // לחיצה לחיוג: פעם אחת לביקור. המזהה מתחיל ב-call_, ושרת שעוד לא עודכן דוחה אותו
  // (bad_event_id) ולא סופר אותו בטעות כליד.
  window.telemServerCall = function () {
    if (consent() !== 'true') return;
    if (!currentOppref()) return;
    try {
      if (sessionStorage.getItem('telem_call') === '1') return;
      sessionStorage.setItem('telem_call', '1');
    } catch (e) { return; }
    sendServer('call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10), 'contact_click');
  };

  /* ---- פנייה מוצלחת בטופס שאינו דף נחיתה (נוסף 24.12.2026) ----
     דף הבית, איכות אוויר, מתקני פסולת והרצאות. אחרי שליחה מוצלחת עוברים ל-/lp/toda/,
     ושם נמצאים תג ההמרה של Google Ads ו-lead_thankyou של GA4. כך כל פנייה נספרת באותו מקום.
     טופס הביטול (/cancel/) לא קורא לפונקציה הזו, כי ביטול אינו ליד. */
  window.telemNewEventId = function (form) {
    var id;
    try { id = 'lead_' + crypto.randomUUID(); }
    catch (e) { id = 'lead_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10); }
    if (form) setField(form, 'event_id', id);
    return id;
  };

  window.telemClickIds = function () {
    try { if (localStorage.getItem('cookieConsent') === 'declined') return ''; } catch (e) {}
    var a = load();
    return ['gclid', 'gbraid', 'wbraid'].filter(function (k) { return a[k]; })
      .map(function (k) { return '&' + k + '=' + encodeURIComponent(a[k]); }).join('');
  };

  window.telemLeadDone = function (pageId, eventId) {
    try { if (window.gtag) window.gtag('event', 'generate_lead', { page_id: pageId, currency: 'ILS' }); } catch (e) {}
    try { window.telemServerConversion(eventId, 'lead_created'); } catch (e) {}
    setTimeout(function () {
      window.location.href = '/lp/toda/?from=' + encodeURIComponent(pageId) + window.telemClickIds();
    }, 600);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fill);
  } else {
    fill();
  }
})();
