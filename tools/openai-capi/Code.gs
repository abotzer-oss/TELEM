/**
 * תלם: שרת קטן לדיווח המרות ל-OpenAI Ads (Conversions API). Google Apps Script, Web App.
 *
 * זה הדיווח היחיד ל-OpenAI: הפיקסל הוסר מהאתר ב-28.12.2026. האתר שולח לכאן אירוע אחרי
 * שליחת טופס או לחיצה לחיוג, והשרת מעביר אותו ל-OpenAI עם המפתח.
 *
 * מה מתקבל ומועבר: מזהה הקליק של ChatGPT (oppref), מזהה האירוע, שם האירוע, העמוד, הזמן
 * וסוג הדפדפן. בלי שם, טלפון, מייל או תוכן הפנייה. שום דבר לא נשמר כאן.
 * האתר לא שולח לכאן בכלל אחרי "דחייה" בבאנר (ראו /assets/attribution-capture.js).
 *
 * הקמה (פעם אחת):
 *   1. script.google.com → פרויקט חדש → להדביק את הקובץ הזה.
 *   2. Project Settings → Script Properties → להוסיף OPENAI_CAPI_KEY = המפתח מ-ChatGPT Ads Manager
 *      (Conversions → ה-Pixel 48v8aBSZQ979GGDx243wsc → Conversions API key).
 *   3. להריץ testOpenAi() מהעורך, לאשר הרשאות, ולוודא בלוג תשובה 200 (validate_only, לא נספר).
 *   4. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 *   5. את כתובת ה-/exec להדביק ב-SERVER_EVENTS_URL ב-/assets/attribution-capture.js.
 */

var PIXEL_ID = '48v8aBSZQ979GGDx243wsc';
var OPENAI_ENDPOINT = 'https://bzr.openai.com/v1/events';
var MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000; // OpenAI מקבלת אירועים עד 7 ימים אחורה

function doPost(e) {
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var eventId = clean_(b.event_id, 120);
    if (!/^(lead|call)_[A-Za-z0-9_-]{8,}$/.test(eventId)) return out_('bad_event_id');
    var oppref = clean_(b.oppref, 1000);
    if (!oppref) return out_('no_oppref');
    var sourceUrl = clean_(b.source_url, 300);
    if (!/^https:\/\/(www\.)?telemenv\.co\.il\//.test(sourceUrl)) return out_('bad_source');

    // כפילות: אותו מזהה אירוע פעם אחת בלבד (6 שעות)
    var cache = CacheService.getScriptCache();
    if (cache.get(eventId)) return out_('duplicate');
    cache.put(eventId, '1', 21600);

    var now = Date.now();
    var ts = Number(b.timestamp_ms);
    if (!isFinite(ts) || ts > now + 10 * 60 * 1000 || ts < now - MAX_AGE_MS) ts = now;

    // שמות האירועים זהים לאלה שהקמפיינים מוגדרים לפיהם ב-Ads Manager
    var event = {
      id: eventId,
      timestamp_ms: ts,
      action_source: 'web',
      source_url: sourceUrl,
      oppref: oppref
    };
    if (b.event === 'lead') {
      event.type = 'custom';
      event.custom_event_name = 'lead';
      event.data = { type: 'custom' };
    } else if (b.event === 'contact_click') { // לחיצה לחיוג, מהאתר רק אחרי אישור עוגיות
      event.type = 'custom';
      event.custom_event_name = 'contact_click';
      event.data = { type: 'custom' };
    } else {
      event.type = 'lead_created';
      event.data = { type: 'customer_action' };
    }
    var ua = clean_(b.user_agent, 400);
    if (ua) event.user = { user_agent: ua };

    var r = send_(event, false);
    return out_(r.status);
  } catch (err) {
    console.error(err);
    return out_('error');
  }
}

function send_(event, validateOnly) {
  var key = PropertiesService.getScriptProperties().getProperty('OPENAI_CAPI_KEY');
  if (!key) return { status: 'no_key', body: '' };
  var res = UrlFetchApp.fetch(OPENAI_ENDPOINT + '?pid=' + encodeURIComponent(PIXEL_ID), {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify({ validate_only: !!validateOnly, events: [event] }),
    muteHttpExceptions: true
  });
  return { status: String(res.getResponseCode()), body: res.getContentText().slice(0, 500) };
}

/** בדיקה מהעורך: validate_only, לא נספר כהמרה. */
function testOpenAi() {
  var r = send_({
    id: 'lead_test_' + Date.now(),
    type: 'lead_created',
    timestamp_ms: Date.now(),
    action_source: 'web',
    source_url: 'https://telemenv.co.il/lp/yeutz-sviva/',
    oppref: 'test_oppref',
    data: { type: 'customer_action' },
    user: { user_agent: 'apps-script-test' }
  }, true);
  console.log(r.status + ' ' + r.body);
}

function clean_(v, max) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
}

function out_(status) {
  return ContentService.createTextOutput(JSON.stringify({ status: status }))
    .setMimeType(ContentService.MimeType.JSON);
}
