/**
 * Contact form endpoint for Google Apps Script Web App.
 *
 * Security-oriented implementation notes:
 * - This endpoint assumes the Web App URL is public and can be discovered.
 * - Therefore, it validates input strictly and applies basic anti-spam controls.
 * - Do not include secrets/tokens in this source.
 *
 * Future enhancement idea (not implemented in this version):
 * - Add CAPTCHA verification (e.g. Cloudflare Turnstile / reCAPTCHA) server-side.
 */

// Script properties are used so real values are not committed to public repository.
const SCRIPT_PROPERTIES = PropertiesService.getScriptProperties();

// ===== Configuration =====
const CONFIG = {
  // Optional: Spreadsheet settings.
  // If SPREADSHEET_ID is empty, saveToSpreadsheet_ is skipped safely.
  SPREADSHEET_ID: SCRIPT_PROPERTIES.getProperty('SPREADSHEET_ID') || '',
  SHEET_NAME: SCRIPT_PROPERTIES.getProperty('SHEET_NAME') || 'inquiries',

  // Optional: Notification destination.
  // If NOTIFY_TO is empty, sendNotification_ is skipped safely.
  NOTIFY_TO: SCRIPT_PROPERTIES.getProperty('NOTIFY_TO') || '',

  // Rate limit: same email can submit only once per 5 minutes.
  RATE_LIMIT_SECONDS: 60 * 5,

  // Maximum allowed URL count in body. (Reject when >= 3)
  MAX_URL_COUNT: 2,
};

/**
 * Receives POST (application/x-www-form-urlencoded) and returns JSON.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();

  try {
    // Prevent concurrent race conditions (e.g., rate limit cache/store operations).
    lock.waitLock(10 * 1000);

    // Basic request presence check.
    if (!e || !e.parameter) {
      return jsonError_('invalid request');
    }

    // 1) Read and normalize inputs.
    const rawName = toSafeString_(e.parameter.name);
    const rawEmail = toSafeString_(e.parameter.email);
    const rawKind = toSafeString_(e.parameter.kind);
    const rawBody = toSafeString_(e.parameter.body);

    // 2) Trim and normalize (kind default when unselected).
    const name = rawName.trim();
    const email = rawEmail.trim();
    const kind = rawKind.trim() || '（未選択）';
    const body = rawBody.trim();

    // 3) Validate required fields.
    if (!name || !email || !body) {
      return jsonError_('required fields are missing');
    }

    // 4-7) Validate lengths and email format.
    if (name.length > 100) {
      return jsonError_('name is too long');
    }

    if (email.length > 254 || !isValidEmail_(email)) {
      return jsonError_('email is invalid');
    }

    if (kind.length > 100) {
      return jsonError_('kind is too long');
    }

    if (body.length > 3000) {
      return jsonError_('body is too long');
    }

    // 8) URL count check in body: reject if http:// or https:// appears 3+ times.
    const urlCount = countUrls_(body);
    if (urlCount > CONFIG.MAX_URL_COUNT) {
      return jsonError_('detected as spam');
    }

    // 9) Basic spam keyword check.
    if (containsSpamKeyword_(body)) {
      return jsonError_('detected as spam');
    }

    // 10) Rate limit by email using CacheService.
    const cache = CacheService.getScriptCache();
    const rateKey = createRateKey_(email);
    const existing = cache.get(rateKey);
    if (existing) {
      return jsonError_('too many requests; please retry later');
    }

    // Mark rate limit immediately to reduce bursts.
    cache.put(rateKey, '1', CONFIG.RATE_LIMIT_SECONDS);

    // 15) Save only trimmed + validated values.
    saveToSpreadsheet_(name, email, kind, body);

    // 16) Notification subject/recipient are fixed config (not user input).
    sendNotification_(name, email, kind, body);

    // 12) Success response.
    return jsonSuccess_();
  } catch (err) {
    // 14) Do not expose internal details to clients.
    // Keep logs for operators only.
    console.error('doPost failed', err);
    return jsonError_('internal error');
  } finally {
    // Always release lock if held.
    try {
      lock.releaseLock();
    } catch (_ignore) {
      // no-op
    }
  }
}

/**
 * Writes a record to Spreadsheet when configured.
 */
function saveToSpreadsheet_(name, email, kind, body) {
  if (!CONFIG.SPREADSHEET_ID) return;

  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sheet = ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);

  sheet.appendRow([
    new Date(),
    name,
    email,
    kind,
    body,
  ]);
}

/**
 * Sends notification email when configured.
 * Subject and recipient are fixed constants to avoid header misuse.
 */
function sendNotification_(name, email, kind, body) {
  if (!CONFIG.NOTIFY_TO) return;

  const subject = '[Contact] New inquiry received';
  const message = [
    'A new inquiry has been received.',
    '',
    'name: ' + name,
    'email: ' + email,
    'kind: ' + kind,
    '',
    'body:',
    body,
  ].join('\n');

  MailApp.sendEmail({
    to: CONFIG.NOTIFY_TO,
    subject: subject,
    body: message,
  });
}

/**
 * 17) Common JSON response helpers.
 */
function jsonSuccess_() {
  return jsonResponse_({ result: 'success' });
}

function jsonError_(message) {
  return jsonResponse_({ result: 'error', message: message });
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

// ===== Validation / utility helpers =====

function toSafeString_(v) {
  return v == null ? '' : String(v);
}

function isValidEmail_(email) {
  // Simple but practical format check (not RFC-complete by design).
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email);
}

function countUrls_(text) {
  const matches = text.match(/https?:\/\//gi);
  return matches ? matches.length : 0;
}

function containsSpamKeyword_(text) {
  const lowered = text.toLowerCase();
  const keywords = [
    'casino',
    'crypto giveaway',
    'loan',
    'viagra',
  ];

  return keywords.some(function (kw) {
    return lowered.indexOf(kw) !== -1;
  });
}

/**
 * Creates a stable cache key from email without storing raw email in key.
 */
function createRateKey_(email) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    email.toLowerCase(),
    Utilities.Charset.UTF_8
  );

  const hex = digest.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');

  return 'rate:' + hex;
}
