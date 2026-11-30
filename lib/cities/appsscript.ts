// The Google Apps Script that runs inside John's Gmail (script.google.com, owned by tjcapitalre@gmail.com).
// Every 15 minutes it sends recent mail to the Data Manager, which keeps only mail tied to a city office,
// and it sends follow-ups that were approved in the dashboard. It never sends anything that was not approved there.
export const APPS_SCRIPT = `// TJ Capital · Data Manager city mail sync
// Runs as tjcapitalre@gmail.com. Sends recent mail to the Data Manager (only city-office mail is kept there)
// and sends follow-ups that were approved in the Data Manager. Nothing is sent without that approval.
var API = 'https://datasift-dashboard.vercel.app';

function sync() { run_('newer_than:2d -category:promotions -category:social', 150); }
function backfill() { run_('newer_than:30d -category:promotions -category:social', 500); }

function run_(query, maxThreads) {
  var threads = GmailApp.search(query, 0, maxThreads), batch = [];
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      batch.push({
        id: m.getId(), threadId: t.getId(), date: m.getDate().toISOString(),
        from: m.getFrom(), to: m.getTo(), cc: m.getCc(), subject: m.getSubject(),
        body: (m.getPlainBody() || '').slice(0, 15000),
        attachments: m.getAttachments({ includeInlineImages: false }).map(function (a) {
          return { name: a.getName(), size: a.getSize(), type: a.getContentType() };
        })
      });
      if (batch.length >= 60) { post_('/api/cities/inbox', { messages: batch }); batch = []; }
    });
  });
  if (batch.length) post_('/api/cities/inbox', { messages: batch });
  sendApproved_();
}

function sendApproved_() {
  var r = call_('get', '/api/cities/outbox');
  (r.items || []).forEach(function (it) {
    try {
      var sent = null, me = Session.getActiveUser().getEmail().replace(/\./g, '').toLowerCase();
      var t = it.thread_id ? GmailApp.getThreadById(it.thread_id) : null;
      var last = t ? t.getMessages().pop() : null;
      var lastFrom = last ? (last.getFrom().match(/[^<\s]+@[^>\s]+/) || [''])[0].replace(/\./g, '').toLowerCase() : '';
      if (last && lastFrom && lastFrom.indexOf(me.split('@')[0]) < 0) {
        sent = last.createDraftReply(it.body).send().getId();          // the office wrote last: reply in the thread
      } else {
        GmailApp.sendEmail(it.to_addrs, it.subject, it.body);           // we wrote last: write to the office again (same subject)
      }
      post_('/api/cities/outbox', { id: it.id, gmail_id: sent });
    } catch (e) { post_('/api/cities/outbox', { id: it.id, error: String(e) }); }
  });
}

function post_(path, body) { return call_('post', path, body); }
function call_(method, path, body) {
  var o = { method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (body) o.payload = JSON.stringify(body);
  var res = UrlFetchApp.fetch(API + path, o);
  if (res.getResponseCode() >= 300) throw new Error(path + ' ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText() || '{}');
}

// Run once: creates the 15-minute timer.
function install() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(15).create();
}
`;

export const APPS_SCRIPT_MANIFEST = `{
  "timeZone": "America/Chicago",
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp",
    "https://www.googleapis.com/auth/userinfo.email"
  ]
}`;
