const { test } = require("node:test");
const assert = require("node:assert");
const Payme = require("../lib/payme.js");

const NOW = new Date(2026, 11, 4, 14, 30);
const KEY = "live_" + "a".repeat(43);
const TEST_KEY = "test_" + "b".repeat(43);
const STORE = "8a788781-c124-4a6e-9c58-fad1a0074f8c";

function eur(amount) {
  return { amount: amount, currency: "EUR" };
}

function bucket(day, amount, extra) {
  return Object.assign(
    {
      state: "settled",
      currency: "EUR",
      originalAmount: eur(amount),
      count: 1,
      bucketDate: day + "T00:00:00.000Z",
    },
    extra,
  );
}

function payment(uuid, amount, extra) {
  return Object.assign(
    {
      uuid: uuid,
      originalAmount: eur(amount),
      state: "captured",
      paymentMethod: "visa",
      storeName: "Cafe De Hoek",
      paymentAt: "2026-12-04T13:22:09.000Z",
      createdAt: "2026-12-04T13:22:10.000Z",
    },
    extra,
  );
}

const UUID_A = "3f1c2a9e-5b7d-4c1e-9a62-8d4e7b0f1a23";
const UUID_B = "53a11cf0-6e1e-490f-b51d-c0cbc69dc439";
const UUID_C = "df5b189e-ac2d-46f5-969d-d9cf33f8056a";

test("cleanKey keeps well-formed keys and rejects the rest", () => {
  assert.strictEqual(Payme.cleanKey("  " + KEY + "\n"), KEY);
  assert.strictEqual(Payme.cleanKey(""), "");
  assert.strictEqual(Payme.cleanKey(null), "");
  assert.strictEqual(Payme.cleanKey("short"), "");
  assert.strictEqual(Payme.cleanKey("live_abc def ghi jkl mno"), "");
  assert.strictEqual(Payme.cleanKey("live_$(rm -rf ~)aaaaaaaaaaaa"), "");
});

test("the key prefix picks the platform", () => {
  assert.strictEqual(Payme.apiBase(TEST_KEY), "https://api.paymepos.dev");
  assert.strictEqual(Payme.apiBase(KEY), "https://api.paymepos.com");
  assert.strictEqual(
    Payme.dashboardUrl(TEST_KEY),
    "https://dashboard.paymepos.dev",
  );
  assert.strictEqual(Payme.dashboardUrl(KEY), "https://dashboard.paymepos.com");
});

test("curlArgs pins HTTPS, the platform origin and the size cap, and never follows redirects", () => {
  const args = Payme.curlArgs(KEY, "/finance/v1/client/payments?limit=10");
  assert.strictEqual(args[0], "curl");
  assert.strictEqual(args[1], "--disable");
  assert.ok(!args.includes("--location") && !args.includes("-L"));
  const option = (name) => args[args.indexOf(name) + 1];
  assert.strictEqual(option("--proto"), "=https");
  assert.strictEqual(option("--max-redirs"), "0");
  assert.strictEqual(option("--max-filesize"), String(Payme.MAX_INPUT));
  assert.strictEqual(option("--config"), "-");
  assert.strictEqual(
    option("--url"),
    "https://api.paymepos.com/finance/v1/client/payments?limit=10",
  );
  assert.strictEqual(
    Payme.curlArgs(TEST_KEY, "//evil.example/x").at(-1),
    "https://api.paymepos.dev/evil.example/x",
  );
  assert.ok(!args.join(" ").includes(KEY));
});

test("curlConfig carries the key for stdin and refuses a malformed one", () => {
  assert.strictEqual(
    Payme.curlConfig(KEY),
    'header = "Authorization: Bearer ' + KEY + '"\n',
  );
  assert.strictEqual(Payme.curlConfig('live_aaaaaaaaaaaaaaaa"\nurl = "x'), "");
  assert.strictEqual(Payme.curlConfig(""), "");
});

test("curlResult splits the status from the body", () => {
  assert.deepStrictEqual(Payme.curlResult(0, '{"data":[]}\n200'), {
    status: 200,
    text: '{"data":[]}',
  });
  assert.deepStrictEqual(Payme.curlResult(0, "line\nline\n200"), {
    status: 200,
    text: "line\nline",
  });
  assert.deepStrictEqual(Payme.curlResult(0, "moved\n302"), {
    status: 302,
    text: "",
  });
  assert.deepStrictEqual(Payme.curlResult(0, "{}\n401"), {
    status: 401,
    text: "",
  });
  assert.deepStrictEqual(Payme.curlResult(63, "partial"), {
    status: -1,
    text: "",
  });
  assert.deepStrictEqual(Payme.curlResult(28, ""), { status: 0, text: "" });
  assert.deepStrictEqual(Payme.curlResult(0, "no status"), {
    status: -1,
    text: "",
  });
  assert.deepStrictEqual(Payme.curlResult(0, "\n000"), {
    status: -1,
    text: "",
  });
});

test("cleanStoreUuid accepts only a UUID", () => {
  assert.strictEqual(
    Payme.cleanStoreUuid(" " + STORE.toUpperCase() + " "),
    STORE,
  );
  assert.strictEqual(Payme.cleanStoreUuid("store&limit=100"), "");
  assert.strictEqual(Payme.cleanStoreUuid(undefined), "");
});

test("isoDay and addDays use the local calendar", () => {
  assert.strictEqual(Payme.isoDay(NOW), "2026-12-04");
  assert.strictEqual(Payme.isoDay(Payme.addDays(NOW, -29)), "2026-11-05");
  assert.strictEqual(
    Payme.isoDay(Payme.addDays(new Date(2026, 2, 1), -1)),
    "2026-02-28",
  );
});

test("aggregatesPath asks for 30 day buckets, with an optional store", () => {
  const path = Payme.aggregatesPath("pending", NOW, "");
  assert.strictEqual(
    path,
    "/finance/v1/client/paymentAggregates/pending?filter%5BbucketDate%5D=between%2C2026-11-05T00%3A00%3A00Z%2C2026-12-04T23%3A59%3A59Z&granularity=day",
  );
  assert.ok(
    Payme.aggregatesPath("closed", NOW, STORE).endsWith(
      "&filter%5BstoreUuid%5D=" + STORE,
    ),
  );
  assert.ok(!Payme.aggregatesPath("closed", NOW, "nope").includes("storeUuid"));
});

test("paymentsPath asks for the newest ten", () => {
  assert.strictEqual(
    Payme.paymentsPath(""),
    "/finance/v1/client/payments?limit=10&sort=-createdAt",
  );
  assert.ok(
    Payme.paymentsPath(STORE).includes("filter%5BstoreUuid%5D=" + STORE),
  );
});

test("parseRecords reads both envelopes and refuses junk", () => {
  assert.deepStrictEqual(
    Payme.parseRecords(JSON.stringify({ data: [1, 2], meta: {} })),
    [1, 2],
  );
  assert.deepStrictEqual(
    Payme.parseRecords(
      JSON.stringify({ success: true, data: { records: [3] } }),
    ),
    [3],
  );
  assert.strictEqual(Payme.parseRecords("not json"), null);
  assert.strictEqual(
    Payme.parseRecords(JSON.stringify({ data: { id: 1 } })),
    null,
  );
  assert.strictEqual(Payme.parseRecords(""), null);
  assert.strictEqual(Payme.parseRecords(" ".repeat(Payme.MAX_INPUT + 1)), null);
  assert.strictEqual(
    Payme.parseRecords(JSON.stringify({ data: new Array(500).fill(0) })).length,
    200,
  );
});

test("money converts minor units and scales", () => {
  assert.deepStrictEqual(Payme.money(eur(1250)), {
    amount: 1250,
    currency: "EUR",
  });
  assert.deepStrictEqual(
    Payme.money({ amount: 2500, currency: "EUR", scale: 4 }),
    { amount: 25, currency: "EUR" },
  );
  assert.strictEqual(Payme.money({ amount: "x", currency: "EUR" }), null);
  assert.strictEqual(Payme.money({ amount: 1, currency: "<b>" }), null);
  assert.strictEqual(Payme.money("12.50"), null);
});

test("sumTotals splits today, 7 days and 30 days", () => {
  const rows = [
    bucket("2026-12-04", 1000),
    bucket("2026-12-04", 500, { state: "authorised" }),
    bucket("2026-11-28", 2000),
    bucket("2026-11-27", 4000),
    bucket("2026-11-05", 8000),
    bucket("2026-11-04", 16000),
    bucket("2026-12-05", 32000),
    bucket("2026-12-01", 0, { state: "failed", count: 3 }),
  ];
  assert.deepStrictEqual(Payme.sumTotals(rows, NOW), {
    currency: "EUR",
    today: 1500,
    week: 3500,
    month: 15500,
    count: 5,
    otherCurrencies: 0,
  });
});

test("sumTotals reads bucketDate nested under untrusted", () => {
  const row = {
    originalAmount: eur(700),
    count: 1,
    untrusted: { bucketDate: "2026-12-04T00:00:00.000Z" },
  };
  assert.strictEqual(Payme.sumTotals([row], NOW).today, 700);
});

test("sumTotals picks the currency with the most revenue", () => {
  const rows = [
    bucket("2026-12-04", 1000),
    {
      originalAmount: { amount: 90000, currency: "GBP" },
      count: 1,
      bucketDate: "2026-12-03",
    },
  ];
  const totals = Payme.sumTotals(rows, NOW);
  assert.strictEqual(totals.currency, "GBP");
  assert.strictEqual(totals.today, 0);
  assert.strictEqual(totals.otherCurrencies, 1);
});

test("sumTotals on nothing is zero euro", () => {
  assert.deepStrictEqual(Payme.sumTotals(null, NOW), {
    currency: "EUR",
    today: 0,
    week: 0,
    month: 0,
    count: 0,
    otherCurrencies: 0,
  });
});

test("plainText neutralises markup, controls and length", () => {
  assert.strictEqual(
    Payme.plainText('<img src="https://example.invalid/tracker">', 64),
    '‹img src="https://example.invalid/tracker"›',
  );
  assert.strictEqual(
    Payme.plainText("Fish &amp; Chips", 64),
    "Fish ＆amp; Chips",
  );
  assert.strictEqual(Payme.plainText("a\u0000b\nc‮d", 64), "a b c d");
  assert.strictEqual(Payme.plainText("x".repeat(80), 10), "xxxxxxxxx…");
  assert.strictEqual(Payme.plainText(undefined, 10), "");
});

test("parsePayments keeps valid rows with card and funding source", () => {
  const rows = [
    payment(UUID_A, 1250, { fundingSource: "DEBIT" }),
    payment("not-a-uuid", 100),
    payment(UUID_B, 500, { originalAmount: { amount: "x", currency: "EUR" } }),
    payment(UUID_C, 900, {
      untrusted: { fundingSource: "credit" },
      paymentMethod: "mc",
      paymentAt: null,
    }),
  ];
  const parsed = Payme.parsePayments(rows);
  assert.strictEqual(parsed.length, 2);
  assert.deepStrictEqual(parsed[0], {
    uuid: UUID_A,
    at: "2026-12-04T13:22:09.000Z",
    amount: 1250,
    currency: "EUR",
    state: "captured",
    method: "Visa",
    funding: "debit",
  });
  assert.strictEqual(parsed[1].funding, "credit");
  assert.ok(!("store" in parsed[0]));
  assert.strictEqual(parsed[1].method, "Mastercard");
  assert.strictEqual(parsed[1].at, "2026-12-04T13:22:10.000Z");
});

test("parsePayments stops at ten rows", () => {
  const rows = [];
  for (let i = 0; i < 15; i++) {
    rows.push(
      payment(
        "00000000-0000-4000-8000-0000000000" + String(i).padStart(2, "0"),
        100,
      ),
    );
  }
  assert.strictEqual(Payme.parsePayments(rows).length, 10);
});

test("fundingSource keeps known card types only", () => {
  assert.strictEqual(Payme.fundingSource("Prepaid"), "prepaid");
  assert.strictEqual(Payme.fundingSource("charge"), "charge");
  assert.strictEqual(Payme.fundingSource("unknown"), "");
  assert.strictEqual(Payme.fundingSource("<b>debit</b>"), "");
  assert.strictEqual(Payme.fundingSource(null), "");
});

test("methodLabel names known methods and cleans unknown ones", () => {
  assert.strictEqual(Payme.methodLabel("IDEAL"), "iDEAL");
  assert.strictEqual(Payme.methodLabel("<script>"), "‹script›");
  assert.strictEqual(Payme.methodLabel(null), "");
});

test("diffPayments stays quiet on the first poll", () => {
  const payments = Payme.parsePayments([
    payment(UUID_A, 1250),
    payment(UUID_B, 500),
  ]);
  const first = Payme.diffPayments([], payments, false);
  assert.deepStrictEqual(first.fresh, []);
  assert.deepStrictEqual(first.seen, [UUID_B, UUID_A]);
});

test("diffPayments reports new successful payments only", () => {
  const seen = [UUID_A];
  const payments = Payme.parsePayments([
    payment(UUID_C, 900),
    payment(UUID_B, 500, { state: "failed" }),
    payment(UUID_A, 1250),
  ]);
  const result = Payme.diffPayments(seen, payments, true);
  assert.deepStrictEqual(
    result.fresh.map((p) => p.uuid),
    [UUID_C],
  );
  assert.ok(result.seen.includes(UUID_B));
  assert.strictEqual(Payme.freshSum(result.fresh, "EUR"), 900);
  assert.strictEqual(Payme.freshSum(result.fresh, "GBP"), 0);
});

test("diffPayments keeps at most 100 uuids", () => {
  const seen = new Array(100).fill(UUID_A);
  const result = Payme.diffPayments(
    seen,
    Payme.parsePayments([payment(UUID_B, 1)]),
    true,
  );
  assert.strictEqual(result.seen.length, 100);
  assert.strictEqual(result.seen[0], UUID_B);
});

test("formatMoney follows the locale separators", () => {
  const nl = { decimalPoint: ",", groupSeparator: "." };
  assert.strictEqual(Payme.formatMoney(123450, "EUR", nl), "€1.234,50");
  assert.strictEqual(
    Payme.formatMoney(123450, "EUR", {
      decimals: 0,
      decimalPoint: ",",
      groupSeparator: ".",
    }),
    "€1.234",
  );
  assert.strictEqual(Payme.formatMoney(5, "EUR", {}), "€0.05");
  assert.strictEqual(Payme.formatMoney(1250, "EUR", { sign: true }), "+€12.50");
  assert.strictEqual(Payme.formatMoney(-1250, "USD", {}), "-$12.50");
  assert.strictEqual(
    Payme.formatMoney(100000000, "PLN", { decimals: 0 }),
    "PLN 1,000,000",
  );
  assert.strictEqual(Payme.formatMoney(0, "EUR", { decimals: 0 }), "€0");
});

test("compactDecimals keeps cents below a thousand", () => {
  assert.strictEqual(Payme.compactDecimals(75), 2);
  assert.strictEqual(Payme.compactDecimals(99999), 2);
  assert.strictEqual(Payme.compactDecimals(100000), 0);
  assert.strictEqual(Payme.compactDecimals(-250000), 0);
  assert.strictEqual(Payme.compactDecimals(undefined), 2);
});

test("classifyStatus maps HTTP outcomes", () => {
  assert.strictEqual(Payme.classifyStatus(401), "auth");
  assert.strictEqual(Payme.classifyStatus(403), "forbidden");
  assert.strictEqual(Payme.classifyStatus(429), "rate");
  assert.strictEqual(Payme.classifyStatus(0), "offline");
  assert.strictEqual(Payme.classifyStatus(503), "server");
  assert.strictEqual(Payme.classifyStatus(404), "error");
});

test("backoff doubles and caps at five minutes", () => {
  assert.strictEqual(Payme.backoffSeconds(0, 30), 30);
  assert.strictEqual(Payme.backoffSeconds(1, 30), 60);
  assert.strictEqual(Payme.backoffSeconds(3, 30), 240);
  assert.strictEqual(Payme.backoffSeconds(9, 30), 300);
});

test("pollSeconds clamps the setting", () => {
  assert.strictEqual(Payme.pollSeconds(5), 15);
  assert.strictEqual(Payme.pollSeconds(45), 45);
  assert.strictEqual(Payme.pollSeconds(9999), 300);
  assert.strictEqual(Payme.pollSeconds("abc"), 30);
});
