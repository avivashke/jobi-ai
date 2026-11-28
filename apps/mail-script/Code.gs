/**
 * Jobi AI mail bridge — sends queued auth emails through the owner's Gmail account.
 *
 * The API writes every verification / password-reset / magic-link message to its D1
 * `email_outbox`. This script claims a batch over an authenticated endpoint, sends each
 * message with GmailApp, then reports the result back so the outbox is accurate.
 *
 * Setup: see README.md. Store the bridge key in Script Properties, never in this file.
 */

var BATCH_ENDPOINT = '/api/mail/outbox';
var ACK_ENDPOINT = '/api/mail/outbox/ack';
var CLIENT_NAME = 'apps-script';

function scriptProp_(name) {
  var value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value) {
    throw new Error('Missing Script Property: ' + name);
  }
  return value;
}

function apiBase_() {
  return scriptProp_('JOBI_API_BASE').replace(/\/+$/, '');
}

function bridgeHeaders_() {
  return {
    'x-jobi-mail-key': scriptProp_('JOBI_MAIL_BRIDGE_KEY'),
    'x-jobi-mail-client': CLIENT_NAME,
    'Content-Type': 'application/json',
  };
}

/** Pulls up to 10 pending messages and marks them as claimed. */
function pullBatch_() {
  var response = UrlFetchApp.fetch(apiBase_() + BATCH_ENDPOINT, {
    method: 'post',
    headers: bridgeHeaders_(),
    payload: '{}',
    muteHttpExceptions: true,
  });

  var code = response.getResponseCode();
  if (code !== 200) {
    throw new Error('Outbox pull failed (' + code + '): ' + response.getContentText().slice(0, 300));
  }
  return JSON.parse(response.getContentText());
}

/** Reports delivery results so the API can mark each row sent or retryable. */
function acknowledge_(results) {
  if (!results.length) return;
  var response = UrlFetchApp.fetch(apiBase_() + ACK_ENDPOINT, {
    method: 'post',
    headers: bridgeHeaders_(),
    payload: JSON.stringify({ results: results }),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('Outbox ack failed: ' + response.getContentText().slice(0, 300));
  }
}

/** Time-driven entry point: run every 5 minutes. */
function sendPendingJobiEmails() {
  var batch = pullBatch_();
  var messages = batch.messages || [];
  if (!messages.length) return;

  var fromName = PropertiesService.getScriptProperties().getProperty('JOBI_FROM_NAME') || 'Jobi AI';
  var fromAlias = PropertiesService.getScriptProperties().getProperty('JOBI_GMAIL_ALIAS');
  var results = [];

  for (var i = 0; i < messages.length; i += 1) {
    var message = messages[i];
    try {
      var options = { name: fromName, htmlBody: message.html };
      if (fromAlias) options.from = fromAlias;
      GmailApp.sendEmail(message.toEmail, message.subject, message.text, options);
      results.push({ id: message.id, ok: true });
    } catch (error) {
      results.push({
        id: message.id,
        ok: false,
        error: String(error && error.message ? error.message : error).slice(0, 400),
      });
    }
    // Stay well inside the Gmail per-minute send limits.
    Utilities.sleep(200);
  }

  acknowledge_(results);
}

/** One-time helper: creates the 5-minute trigger (safe to run more than once). */
function installTrigger() {
  var existing = ScriptApp.getProjectTriggers().filter(function (trigger) {
    return trigger.getHandlerFunction() === 'sendPendingJobiEmails';
  });
  if (existing.length) return;
  ScriptApp.newTrigger('sendPendingJobiEmails').timeBased().everyMinutes(5).create();
}

/** Dry run: sends one test message to the account owner, without touching the outbox. */
function sendTestEmail() {
  var to = Session.getActiveUser().getEmail();
  GmailApp.sendEmail(to, 'Jobi AI mail bridge test', 'If you can read this, the bridge can send mail.', {
    name: PropertiesService.getScriptProperties().getProperty('JOBI_FROM_NAME') || 'Jobi AI',
  });
}
