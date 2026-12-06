// Pure helpers for the PayMe bar widget: no Qt, no I/O, so Node tests can load the same file.

var MAX_INPUT = 524288;
var REQUEST_SECONDS = 10;
var CURL_FILE_TOO_LARGE = 63;
var STATUS_PATTERN = /^[1-5]\d\d$/;
var MAX_ROWS = 200;
var MAX_SEEN = 100;
var RECENT_LIMIT = 10;
var MONTH_DAYS = 30;
var WEEK_DAYS = 7;
var KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
var UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var DAY_PATTERN = /^\d{4}-\d{2}-\d{2}/;
var CURRENCY_PATTERN = /^[A-Z]{3}$/;
var NEW_PAYMENT_STATES = ["authorised", "captured", "settled"];
var UNCOUNTED_STATES = ["failed", "cancelled"];
var FUNDING_SOURCES = ["credit", "debit", "prepaid", "charge"];
var FLAGGED_STATES = [
  "refunded",
  "partiallyRefunded",
  "chargeback",
  "failed",
  "cancelled",
];
var SYMBOLS = {
  EUR: "€",
  USD: "$",
  GBP: "£",
  CHF: "CHF ",
  DKK: "kr ",
  SEK: "kr ",
  NOK: "kr ",
};
var METHODS = {
  visa: "Visa",
  mc: "Mastercard",
  maestro: "Maestro",
  amex: "Amex",
  vpay: "V Pay",
  ideal: "iDEAL",
  bcmc: "Bancontact",
  applepay: "Apple Pay",
  googlepay: "Google Pay",
  klarna: "Klarna",
  paypal: "PayPal",
  girocard: "Girocard",
  cup: "UnionPay",
  jcb: "JCB",
  diners: "Diners",
  discover: "Discover",
  cash: "Cash",
};

/**
 * Trim a key read from the keyring and reject anything that cannot be an API key.
 * @param {*} raw
 * @returns {string} the key, or "" when it is missing or malformed
 */
function cleanKey(raw) {
  var key = String(raw === undefined || raw === null ? "" : raw).trim();
  return KEY_PATTERN.test(key) ? key : "";
}

/**
 * @param {string} key
 * @returns {boolean} true for a test-platform key
 */
function isTestKey(key) {
  return String(key || "").indexOf("test_") === 0;
}

/**
 * @param {string} key
 * @returns {string} API origin for the key's platform
 */
function apiBase(key) {
  return isTestKey(key)
    ? "https://api.paymepos.dev"
    : "https://api.paymepos.com";
}

/**
 * curl command for one GET: no curlrc, HTTPS only, no redirects, body capped at MAX_INPUT.
 * @param {string} key decides the platform; the key itself goes in curlConfig
 * @param {string} path path and query, starting with "/"
 * @returns {Array<string>} argv
 */
function curlArgs(key, path) {
  return [
    "curl",
    "--disable",
    "--silent",
    "--config",
    "-",
    "--proto",
    "=https",
    "--max-redirs",
    "0",
    "--max-filesize",
    String(MAX_INPUT),
    "--max-time",
    String(REQUEST_SECONDS),
    "--header",
    "Accept: application/json",
    "--write-out",
    "\\n%{http_code}",
    "--url",
    apiBase(key) + "/" + String(path || "").replace(/^\/+/, ""),
  ];
}

/**
 * curl config for stdin, so the key never shows up in a process list.
 * @param {string} key
 * @returns {string} the Authorization header line, or "" for a malformed key
 */
function curlConfig(key) {
  var clean = cleanKey(key);
  return clean === "" ? "" : 'header = "Authorization: Bearer ' + clean + '"\n';
}

/**
 * Split curl's output into HTTP status and body.
 * @param {number} exitCode
 * @param {string} output body, then a newline and the status code
 * @returns {{status: number, text: string}} status -1 for a refused or garbled response, 0 when none arrived
 */
function curlResult(exitCode, output) {
  if (exitCode === CURL_FILE_TOO_LARGE) {
    return { status: -1, text: "" };
  }
  if (exitCode !== 0) {
    return { status: 0, text: "" };
  }
  var out = String(output || "");
  var cut = out.lastIndexOf("\n");
  var code = cut < 0 ? "" : out.slice(cut + 1);
  if (!STATUS_PATTERN.test(code)) {
    return { status: -1, text: "" };
  }
  var status = Number(code);
  return { status: status, text: status === 200 ? out.slice(0, cut) : "" };
}

/**
 * @param {string} key
 * @returns {string} dashboard origin for the key's platform
 */
function dashboardUrl(key) {
  return isTestKey(key)
    ? "https://dashboard.paymepos.dev"
    : "https://dashboard.paymepos.com";
}

/**
 * @param {*} value
 * @returns {string} a store UUID, or "" when the setting holds anything else
 */
function cleanStoreUuid(value) {
  var uuid = String(value || "").trim();
  return UUID_PATTERN.test(uuid) ? uuid.toLowerCase() : "";
}

/**
 * Local calendar date, the same day key the dashboard sends.
 * @param {Date} date
 * @returns {string} YYYY-MM-DD
 */
function isoDay(date) {
  var month = String(date.getMonth() + 1);
  var day = String(date.getDate());
  return (
    date.getFullYear() +
    "-" +
    (month.length < 2 ? "0" : "") +
    month +
    "-" +
    (day.length < 2 ? "0" : "") +
    day
  );
}

/**
 * @param {Date} date
 * @param {number} days
 * @returns {Date} a new date shifted by whole calendar days
 */
function addDays(date, days) {
  var shifted = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  shifted.setDate(shifted.getDate() + days);
  return shifted;
}

/**
 * @param {Object} params query parameters
 * @returns {string} encoded query string
 */
function queryString(params) {
  var parts = [];
  var names = Object.keys(params);
  for (var i = 0; i < names.length; i++) {
    parts.push(
      encodeURIComponent(names[i]) + "=" + encodeURIComponent(params[names[i]]),
    );
  }
  return parts.join("&");
}

/**
 * Path and query for one aggregates call covering the last 30 days.
 * @param {string} kind "pending" or "closed"
 * @param {Date} now
 * @param {string} storeUuid
 * @returns {string}
 */
function aggregatesPath(kind, now, storeUuid) {
  var params = {
    "filter[bucketDate]":
      "between," +
      isoDay(addDays(now, 1 - MONTH_DAYS)) +
      "T00:00:00Z," +
      isoDay(now) +
      "T23:59:59Z",
    granularity: "day",
  };
  var store = cleanStoreUuid(storeUuid);
  if (store !== "") {
    params["filter[storeUuid]"] = store;
  }
  return (
    "/finance/v1/client/paymentAggregates/" + kind + "?" + queryString(params)
  );
}

/**
 * @param {string} storeUuid
 * @returns {string} path and query for the newest payments
 */
function paymentsPath(storeUuid) {
  var params = { limit: RECENT_LIMIT, sort: "-createdAt" };
  var store = cleanStoreUuid(storeUuid);
  if (store !== "") {
    params["filter[storeUuid]"] = store;
  }
  return "/finance/v1/client/payments?" + queryString(params);
}

/**
 * Parse a response body into its record array, whatever envelope it uses.
 * @param {string} text
 * @returns {Array|null} records, or null when the body is unusable
 */
function parseRecords(text) {
  var body = String(text || "");
  if (body.length === 0 || body.length > MAX_INPUT) {
    return null;
  }
  var parsed;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    return null;
  }
  var data = parsed && parsed.data;
  if (data && !Array.isArray(data) && Array.isArray(data.records)) {
    data = data.records;
  }
  return Array.isArray(data) ? data.slice(0, MAX_ROWS) : null;
}

/**
 * Read a field the API may nest under `untrusted`.
 * @param {Object} row
 * @param {string} name
 * @returns {*}
 */
function field(row, name) {
  if (!row || typeof row !== "object") {
    return undefined;
  }
  if (row[name] !== undefined && row[name] !== null) {
    return row[name];
  }
  return row.untrusted && typeof row.untrusted === "object"
    ? row.untrusted[name]
    : undefined;
}

/**
 * Convert a Money object to an integer amount in cents.
 * @param {*} money
 * @returns {{amount: number, currency: string}|null}
 */
function money(money) {
  if (!money || typeof money !== "object") {
    return null;
  }
  var amount = Number(money.amount);
  var currency = String(money.currency || "");
  if (!isFinite(amount) || !CURRENCY_PATTERN.test(currency)) {
    return null;
  }
  var scale =
    money.scale === undefined || money.scale === null ? 2 : Number(money.scale);
  if (!isFinite(scale) || scale < 0 || scale > 8) {
    return null;
  }
  return {
    amount: Math.round(amount * Math.pow(10, 2 - scale)),
    currency: currency,
  };
}

/**
 * Sum aggregate rows into today, last 7 days and last 30 days per currency.
 * @param {Array} rows pending and closed rows together
 * @param {Date} now
 * @returns {{currency: string, today: number, week: number, month: number, count: number, otherCurrencies: number}}
 */
function sumTotals(rows, now) {
  var today = isoDay(now);
  var weekStart = isoDay(addDays(now, 1 - WEEK_DAYS));
  var monthStart = isoDay(addDays(now, 1 - MONTH_DAYS));
  var byCurrency = {};
  var list = Array.isArray(rows) ? rows : [];
  for (var i = 0; i < list.length; i++) {
    var bucket = String(field(list[i], "bucketDate") || "");
    var value = money(list[i] && list[i].originalAmount);
    if (!DAY_PATTERN.test(bucket) || value === null) {
      continue;
    }
    var day = bucket.slice(0, 10);
    if (day < monthStart || day > today) {
      continue;
    }
    var totals = byCurrency[value.currency] || {
      today: 0,
      week: 0,
      month: 0,
      count: 0,
    };
    var count = Number(list[i].count);
    totals.month += value.amount;
    var counted = UNCOUNTED_STATES.indexOf(String(list[i].state || "")) < 0;
    totals.count +=
      counted && isFinite(count) && count > 0 ? Math.floor(count) : 0;
    if (day >= weekStart) {
      totals.week += value.amount;
    }
    if (day === today) {
      totals.today += value.amount;
    }
    byCurrency[value.currency] = totals;
  }
  var currencies = Object.keys(byCurrency);
  var primary = currencies.length === 0 ? "EUR" : currencies[0];
  for (var c = 1; c < currencies.length; c++) {
    if (byCurrency[currencies[c]].month > byCurrency[primary].month) {
      primary = currencies[c];
    }
  }
  var picked = byCurrency[primary] || { today: 0, week: 0, month: 0, count: 0 };
  return {
    currency: primary,
    today: picked.today,
    week: picked.week,
    month: picked.month,
    count: picked.count,
    otherCurrencies: Math.max(0, currencies.length - 1),
  };
}

/**
 * Make API text safe for any sink, including ones that render markup.
 * @param {*} value
 * @param {number} maxLength
 * @returns {string}
 */
function plainText(value, maxLength) {
  var text = String(value === undefined || value === null ? "" : value)
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .replace(/&/g, "＆")
    .replace(/\s+/g, " ")
    .trim();
  var limit = maxLength > 0 ? maxLength : 64;
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
}

/**
 * @param {*} value
 * @returns {string} ISO timestamp, or "" when it does not parse
 */
function cleanTimestamp(value) {
  var text = String(value || "");
  if (text.length > 40) {
    return "";
  }
  var time = Date.parse(text);
  return isFinite(time) ? new Date(time).toISOString() : "";
}

/**
 * @param {string} method raw payment method
 * @returns {string} display name
 */
function methodLabel(method) {
  var key = String(method || "").toLowerCase();
  if (METHODS.hasOwnProperty(key)) {
    return METHODS[key];
  }
  return plainText(method, 20);
}

/**
 * @param {*} value raw funding source
 * @returns {string} credit, debit, prepaid, charge, or "" when unknown
 */
function fundingSource(value) {
  var key = String(value || "").toLowerCase();
  return FUNDING_SOURCES.indexOf(key) >= 0 ? key : "";
}

/**
 * @param {string} state
 * @returns {boolean} true when the row needs a state tag
 */
function isFlagged(state) {
  return FLAGGED_STATES.indexOf(String(state || "")) >= 0;
}

/**
 * Validate and trim payment rows for display.
 * @param {Array} rows
 * @returns {Array<{uuid: string, at: string, amount: number, currency: string, state: string, method: string, funding: string}>}
 */
function parsePayments(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var payments = [];
  for (var i = 0; i < list.length && payments.length < RECENT_LIMIT; i++) {
    var row = list[i];
    var uuid = String((row && row.uuid) || "");
    var value = money(row && row.originalAmount);
    var at = cleanTimestamp(row && (row.paymentAt || row.createdAt));
    if (!UUID_PATTERN.test(uuid) || value === null || at === "") {
      continue;
    }
    payments.push({
      uuid: uuid.toLowerCase(),
      at: at,
      amount: value.amount,
      currency: value.currency,
      state: plainText(row.state, 24),
      method: methodLabel(row.paymentMethod),
      funding: fundingSource(field(row, "fundingSource")),
    });
  }
  return payments;
}

/**
 * Find payments not seen before. The first poll only records what is there.
 * @param {Array<string>} seen uuids already known
 * @param {Array} payments parsed payments, newest first
 * @param {boolean} seeded false on the first poll
 * @returns {{fresh: Array, seen: Array<string>}}
 */
function diffPayments(seen, payments, seeded) {
  var known = Array.isArray(seen) ? seen.slice() : [];
  var fresh = [];
  for (var i = 0; i < payments.length; i++) {
    var payment = payments[i];
    if (known.indexOf(payment.uuid) >= 0) {
      continue;
    }
    known.unshift(payment.uuid);
    if (seeded && NEW_PAYMENT_STATES.indexOf(payment.state) >= 0) {
      fresh.push(payment);
    }
  }
  return { fresh: fresh, seen: known.slice(0, MAX_SEEN) };
}

/**
 * Sum fresh payments in one currency.
 * @param {Array} fresh
 * @param {string} currency
 * @returns {number} cents
 */
function freshSum(fresh, currency) {
  var sum = 0;
  for (var i = 0; i < fresh.length; i++) {
    if (fresh[i].currency === currency) {
      sum += fresh[i].amount;
    }
  }
  return sum;
}

/**
 * @param {string} digits whole part without sign
 * @param {string} separator
 * @returns {string} digits with thousands separators
 */
function groupDigits(digits, separator) {
  var out = "";
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) {
      out += separator;
    }
    out += digits.charAt(i);
  }
  return out;
}

/**
 * Format cents as money with the locale's separators.
 * @param {number} cents
 * @param {string} currency
 * @param {{decimals: number, decimalPoint: string, groupSeparator: string, sign: boolean}} options
 * @returns {string}
 */
function formatMoney(cents, currency, options) {
  var opts = options || {};
  var decimals = opts.decimals === 0 ? 0 : 2;
  var decimalPoint = opts.decimalPoint || ".";
  var groupSeparator =
    opts.groupSeparator === undefined ? "," : opts.groupSeparator;
  var value = Number(cents) || 0;
  var negative = value < 0;
  var absolute = Math.abs(
    decimals === 0 ? Math.trunc(value / 100) * 100 : Math.round(value),
  );
  var whole = groupDigits(String(Math.floor(absolute / 100)), groupSeparator);
  var fraction = String(absolute % 100);
  var text =
    decimals === 0
      ? whole
      : whole + decimalPoint + (fraction.length < 2 ? "0" : "") + fraction;
  var symbol = SYMBOLS.hasOwnProperty(currency)
    ? SYMBOLS[currency]
    : String(currency || "") + " ";
  var sign = negative ? "-" : opts.sign && value > 0 ? "+" : "";
  return sign + symbol + text;
}

/**
 * @param {number} cents
 * @returns {number} 2 below €1,000 so small totals keep their cents, else 0
 */
function compactDecimals(cents) {
  return Math.abs(Number(cents) || 0) < 100000 ? 2 : 0;
}

/**
 * @param {number} status HTTP status, 0 when no response arrived
 * @returns {string} "auth", "forbidden", "rate", "offline", "server" or "error"
 */
function classifyStatus(status) {
  if (status === 401) {
    return "auth";
  }
  if (status === 403) {
    return "forbidden";
  }
  if (status === 429) {
    return "rate";
  }
  if (status === 0) {
    return "offline";
  }
  return status >= 500 ? "server" : "error";
}

/**
 * @param {number} failures consecutive failed polls
 * @param {number} baseSeconds normal poll interval
 * @returns {number} seconds until the next try, capped at 5 minutes
 */
function backoffSeconds(failures, baseSeconds) {
  var base = Math.max(15, Number(baseSeconds) || 30);
  return Math.min(300, base * Math.pow(2, Math.max(0, Math.min(failures, 5))));
}

/**
 * @param {*} value setting value
 * @returns {number} poll interval in seconds, 15 to 300
 */
function pollSeconds(value) {
  var seconds = Math.round(Number(value));
  if (!isFinite(seconds)) {
    return 30;
  }
  return Math.max(15, Math.min(300, seconds));
}

if (typeof module !== "undefined") {
  module.exports = {
    MAX_INPUT: MAX_INPUT,
    RECENT_LIMIT: RECENT_LIMIT,
    cleanKey: cleanKey,
    isTestKey: isTestKey,
    apiBase: apiBase,
    curlArgs: curlArgs,
    curlConfig: curlConfig,
    curlResult: curlResult,
    dashboardUrl: dashboardUrl,
    cleanStoreUuid: cleanStoreUuid,
    isoDay: isoDay,
    addDays: addDays,
    aggregatesPath: aggregatesPath,
    paymentsPath: paymentsPath,
    parseRecords: parseRecords,
    field: field,
    money: money,
    sumTotals: sumTotals,
    plainText: plainText,
    cleanTimestamp: cleanTimestamp,
    methodLabel: methodLabel,
    fundingSource: fundingSource,
    isFlagged: isFlagged,
    parsePayments: parsePayments,
    diffPayments: diffPayments,
    freshSum: freshSum,
    formatMoney: formatMoney,
    compactDecimals: compactDecimals,
    classifyStatus: classifyStatus,
    backoffSeconds: backoffSeconds,
    pollSeconds: pollSeconds,
  };
}
