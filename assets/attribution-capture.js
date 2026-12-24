(function () {
  'use strict';

  // oppref = מזהה הקליק של ChatGPT Ads (נוסף 17.12.2026). נשמר לסשן בלבד, כמו שאר מזהי הקליק.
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
    var forms = document.querySelectorAll('form[data-lp-form], form[data-attr-capture]');
    Array.prototype.forEach.call(forms, function (form) {
      Object.keys(data).forEach(function (key) {
        setField(form, key, data[key]);
      });
    });
  }

  /* ---- דיווח המרה ל-OpenAI מהשרת (Conversions API) ----
     למה: הפיקסל של OpenAI נטען רק אחרי אישור עוגיות, כך שפנייה ממי שלא לחץ על הבאנר לא נספרת.
     מה נשלח: מזהה הקליק של ChatGPT (oppref), מזהה האירוע, שם האירוע, העמוד, הזמן וסוג הדפדפן.
     לא נשלחים שם, טלפון, מייל או תוכן הפנייה.
     מתי: רק אחרי שליחת טופס מוצלחת, רק כשיש oppref (הגיע ממודעה ב-ChatGPT), ולעולם לא אחרי "דחייה".
     השרת (Google Apps Script) מחזיק את המפתח ומעביר ל-OpenAI. ריק = כבוי. */
  var SERVER_EVENTS_URL = 'https://script.google.com/macros/s/AKfycbwLk_5INE2YaxW0Fh5wxFwKA_EvmxZ3v14nCVv22GQSvC11ZA35wGRmBbXfeBn7ovqTPA/exec';
  window.telemServerConversion = function (eventId, eventName) {
    if (!SERVER_EVENTS_URL || !eventId) return;
    var consent = null;
    try { consent = localStorage.getItem('cookieConsent'); } catch (e) {}
    if (consent === 'declined') return;
    var a = load();
    var qs = params();
    var oppref = a.oppref || (qs && qs.get('oppref')) || '';
    if (!oppref) return;
    var body = JSON.stringify({
      event_id: eventId,
      event: eventName === 'lead' ? 'lead' : 'lead_created',
      timestamp_ms: Date.now(),
      source_url: window.location.origin + window.location.pathname,
      oppref: oppref,
      user_agent: navigator.userAgent || ''
    });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(SERVER_EVENTS_URL, new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try { fetch(SERVER_EVENTS_URL, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: body }); } catch (e) {}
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
