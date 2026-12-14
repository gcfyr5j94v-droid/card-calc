// اختبار منطق الحساب: node tests/calc.test.js
// يقرأ الكود من site/index.html بين /*CALC-START*/ و /*CALC-END*/ — نفس الكود الذي يعمل في التطبيق.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const src = html.split('/*CALC-START*/')[1].split('/*CALC-END*/')[0];
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(src, ctx);
const C = ctx.Calc;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n      ' + e.message); }
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ≈${b} (±${tol}) got ${a}`);

console.log('\nالحسابات');
test('حالة التحقق: 63,000 ليرة → سعر البنك ≈1539 والربح ≈97$', () => {
  const r = C.calcPurchase({ price: 63000, currency: 'TRY', before: 2098086, after: 190912, tryRate: 50.85, market: 1670, cardRate: 1545 });
  assert.equal(r.deducted, 1907174);
  near(r.usd, 1238.94, 0.01, 'usd');
  near(r.bankRate, 1539.4, 0.1, 'bankRate');
  near(r.costUSD, 1142.02, 0.01, 'costUSD');
  near(r.costTRY, 58071.9, 0.5, 'costTRY');
  near(r.profitUSD, 96.92, 0.05, 'profit');
  near(Math.round(r.bankRate), 1539, 0, 'rounded bank rate');
  near(Math.round(r.profitUSD), 97, 0, 'rounded profit');
  assert.equal(r.feeAlert, false);
  assert.equal(r.valid, true);
});
test('شراء بالدولار مباشرة (منتج 262$)', () => {
  const r = C.calcPurchase({ price: 262, currency: 'USD', before: 520373, after: 116153, tryRate: 50.5, market: 1715, cardRate: 1545 });
  assert.equal(r.usd, 262);
  assert.equal(r.deducted, 404220);
  near(r.bankRate, 1542.82, 0.01);
  near(r.profitUSD, 262 - 404220 / 1715, 1e-9);
});
test('تنبيه الرسم الثابت عند تجاوز 5% (شغلة صغيرة 142 ليرة)', () => {
  const r = C.calcPurchase({ price: 142, currency: 'TRY', before: 116153, after: 111394, tryRate: 50.42, market: 1715, cardRate: 1545 });
  near(r.bankRate, 1689.8, 0.1);
  assert.ok(r.overPct > 5);
  assert.equal(r.feeAlert, true);
  near(r.impliedFee, 407.9, 0.5);
});
test('لا تنبيه عند +4.9%', () => {
  const r = C.calcPurchase({ price: 100, currency: 'USD', before: 162070, after: 0, tryRate: 50, market: 1700, cardRate: 1545 });
  near(r.overPct, 4.9, 0.01); assert.equal(r.feeAlert, false);
});
test('مدخلات ناقصة → غير صالح', () => {
  assert.equal(C.calcPurchase({ price: NaN, currency: 'TRY', before: 100, after: 50, tryRate: 50, market: 1700 }).valid, false);
  assert.equal(C.calcPurchase({ price: 10, currency: 'TRY', before: 100, after: 150, tryRate: 50, market: 1700 }).valid, false);
});
test('parseNum: فواصل وأرقام عربية', () => {
  assert.equal(C.parseNum('2,673,095'), 2673095);
  assert.equal(C.parseNum('٢٬٦٧٣٬٠٩٥'), 2673095);
  assert.equal(C.parseNum('٥٠٫٨٥'), 50.85);
  assert.equal(C.parseNum(' 50.20 '), 50.2);
  assert.ok(Number.isNaN(C.parseNum('abc')));
  assert.ok(Number.isNaN(C.parseNum('')));
});
test('تعبئة: الكلفة بالدولار', () => {
  near(C.calcTopup({ amount: 500000, rate: 1680 }).usd, 297.62, 0.01);
});

console.log('\nالبيانات الأولية');
const seed = C.seedRecords();
test('5 مشتريات، وكلها صالحة', () => {
  assert.equal(seed.length, 5);
  seed.forEach((r) => assert.ok(C.purchaseResult(r, 1545).valid, r.name));
});
test('ايفون: سعر البنك ≈1544 والربح ≈145$', () => {
  const r = C.purchaseResult(seed[0], 1545);
  near(r.bankRate, 1544.0, 0.1); near(r.profitUSD, 145.4, 0.1);
});
test('كشف الفروق: فرقان (تعبئتان غير مسجّلتين)', () => {
  const g = C.reconcile(seed);
  assert.equal(g.length, 2);
  assert.equal(g[0].diff, 520373 - 40374); assert.equal(g[0].kind, 'topup');
  assert.equal(g[1].diff, 451393 - 111394); assert.equal(g[1].kind, 'topup');
  near(g[0].diffUSD, 479999 / 1715, 1e-6);
});
test('كشف الفروق: تسجيل الفرق كتعبئة يزيله', () => {
  const g = C.reconcile(seed)[0];
  const recs = seed.concat([{ id: 'x', seq: g.seq - 1, type: 'topup', date: g.date, amount: g.diff, rate: g.market }]);
  assert.equal(C.reconcile(recs).length, 1);
});
test('كشف الفروق: صرف غير مسجّل (فرق سالب)', () => {
  const recs = [
    { id: 'a', seq: 1, type: 'purchase', date: '2026-12-01', name: 'a', price: 10, currency: 'USD', before: 100000, after: 84000, tryRate: 50, market: 1700 },
    { id: 'b', seq: 2, type: 'purchase', date: '2026-12-02', name: 'b', price: 10, currency: 'USD', before: 80000, after: 64000, tryRate: 50, market: 1700 }
  ];
  const g = C.reconcile(recs);
  assert.equal(g.length, 1); assert.equal(g[0].diff, -4000); assert.equal(g[0].kind, 'spend');
  assert.equal(C.balanceDiff(244663, 244663, 1700).kind, 'match');
});
test('كشف الرسوم: متوسط الرسم من الشراء الصغير ≈408 دينار', () => {
  const f = C.feeEstimate(seed, 1545);
  assert.equal(f.count, 1); near(f.avg, 407.9, 0.5);
});
test('ملخص شهري: تشرين الثاني وأسوأ شراء', () => {
  const m = C.monthly(seed, 1545);
  assert.equal(m.length, 1); assert.equal(m[0].month, '2026-11'); assert.equal(m[0].count, 5);
  assert.equal(m[0].spentIQD, 2598966 + 33755 + 404220 + 4759 + 206730);
  assert.equal(m[0].worst.name, 'شغلة صغيرة');
  const sum = seed.reduce((s, r) => s + C.purchaseResult(r, 1545).profitUSD, 0);
  near(m[0].profitUSD, sum, 1e-9);
});

console.log('\nسعر البطاقة التلقائي');
test('من البيانات الأولية: الوسيط ≈1545 (والمشتريات الصغيرة مستثناة)', () => {
  assert.equal(C.effectiveCardRate(seed, { cardAuto: true, cardRate: 1500 }), 1545);
});
test('يتبع قص البنك: يزيد أو ينقص مع آخر المشتريات', () => {
  const mk = (i, rate) => ({ id: 'n' + i, seq: 1000 + i, type: 'purchase', date: '2026-12-0' + i, name: 'n', price: 100, currency: 'USD', before: 1000000, after: 1000000 - 100 * rate, tryRate: 50, market: 1700 });
  const up = seed.concat([1, 2, 3, 4, 5].map((i) => mk(i, 1600)));
  assert.equal(C.effectiveCardRate(up, { cardAuto: true, cardRate: 1500 }), 1600);
  const down = seed.concat([1, 2, 3].map((i) => mk(i, 1530)));
  assert.equal(C.effectiveCardRate(down, { cardAuto: true, cardRate: 1500 }), 1530);
});
test('يدوي، أو ماكو مشتريات كبيرة: يرجع للرقم اليدوي', () => {
  assert.equal(C.effectiveCardRate(seed, { cardAuto: false, cardRate: 1500 }), 1500);
  assert.equal(C.effectiveCardRate([], { cardAuto: true, cardRate: 1500 }), 1500);
  assert.equal(C.effectiveCardRate([seed[3]], { cardAuto: true, cardRate: 1500 }), 1500);
});
test('إعدادات قديمة بدون cardAuto تعمل تلقائياً', () => {
  assert.equal(C.effectiveCardRate(seed, { cardRate: 1500 }), 1545);
});

console.log('\nتفاصيل التعبئة');
test('رصيد قبل وبعد التعبئة من تسلسل السجل', () => {
  const recs = [
    { id: 'p', seq: 1, type: 'purchase', date: '2026-12-01', after: 5000 },
    { id: 't1', seq: 2, type: 'topup', date: '2026-12-02', amount: 2000 },
    { id: 't2', seq: 3, type: 'topup', date: '2026-12-03', amount: 500 }
  ];
  const b = C.topupBalance(recs, 't2');
  assert.equal(b.before, 7000); assert.equal(b.after, 7500);
});
test('تعبئة بدون شراء سابق: الرصيد غير معروف', () => {
  assert.equal(C.topupBalance([{ id: 't', seq: 1, type: 'topup', date: '2026-12-01', amount: 2000 }], 't'), null);
});

console.log('\nالأدوات');
const S = { tryRate: 50.85, market: 1670, official: 1520, cardRate: 1545, balance: 100000 };
test('تنبيه التعبئة: أحسن/أسوأ من المعدل', () => {
  const recs = [{ type: 'topup', amount: 1000000, rate: 1700 }, { type: 'topup', amount: 1000000, rate: 1680 }];
  const a = C.topupAdvice(recs, 1670);
  near(a.avg, 2000000 / (1000000 / 1700 + 1000000 / 1680), 1e-9);
  assert.equal(a.better, true); near(a.diff, a.avg - 1670, 1e-9);
  assert.equal(C.topupAdvice(recs, 1720).worse, true);
  assert.equal(C.topupAdvice([], 1700), null);
});
test('تخطيط شراء: 63,000 ليرة بهامش 3%', () => {
  const p = C.planPurchase({ price: 63000, currency: 'TRY', tryRate: 50.85, cardRate: 1545, market: 1670, margin: 3, balance: 100000, feeEst: 400 });
  near(p.need, (63000 / 50.85) * 1545 * 1.03, 1e-6);
  near(p.toAdd, p.need - 100000, 1e-6); near(p.toAddUSD, p.toAdd / 1670, 1e-9);
  assert.equal(p.fee, 0); assert.equal(p.enough, false);
});
test('تخطيط شراء صغير يضيف الرسم المتوقع، ورصيد كافٍ', () => {
  const p = C.planPurchase({ price: 10, currency: 'USD', tryRate: 50, cardRate: 1545, market: 1700, margin: 0, balance: 100000, feeEst: 400 });
  assert.equal(p.fee, 400); assert.equal(p.need, 15850); assert.equal(p.toAdd, 0); assert.equal(p.enough, true);
  assert.equal(p.deduct, 15850); near(p.deductUSD, 15850 / 1700, 1e-9); near(p.deductTRY, (15850 / 1700) * 50, 1e-9);
});
test('محوّل: 100$ و 1,000,000 دينار', () => {
  const r = C.convert(100, 'USD', S);
  assert.deepEqual(Array.from(r, (x) => x.iqd), [167000, 154500, 152000]);
  near(r[0].try, 5085, 1e-9);
  const q = C.convert(1000000, 'IQD', S);
  near(q[0].usd, 598.80, 0.01); near(q[2].usd, 657.89, 0.01);
  near(C.convert(5085, 'TRY', S)[1].iqd, 154500, 1e-6);
});
test('الربح لـ 1000$: توفير 125,000 مقابل السوق، وزيادة 25,000 عن الرسمي', () => {
  const p = C.profitCompare(1000, S);
  assert.equal(p.vsMarket, 125000); near(p.vsMarketUSD, 74.85, 0.01);
  assert.equal(p.vsOfficial, -25000);
});
test('نص المشاركة', () => {
  const t = C.shareText(seed[0], C.purchaseResult(seed[0], 1545));
  assert.match(t, /ايفون/); assert.match(t, /2,598,966/); assert.match(t, /الربح: \$145\.4/);
});

console.log('\nمحلل رسائل البنك');
const SMS = [
  { name: 'عربي: مبلغ بالليرة والدينار ورصيد', text: 'تمت عملية شراء بمبلغ 1,098.00 TRY من TRENDYOL بقيمة 33,755 IQD. الرصيد المتاح: 40,374 IQD',
    want: { amount: 33755, balance: 40374, before: 74129, price: 1098, currency: 'TRY' } },
  { name: 'إنكليزي: charged IQD ... Available balance', text: 'Dear Customer, your card ****1234 was charged IQD 4,759.00 for TRY 142.00 at HEPSIBURADA on 17/11/2026 14:22. Available balance: IQD 111,394.00',
    want: { amount: 4759, balance: 111394, before: 116153, price: 142, currency: 'TRY' } },
  { name: 'أرقام عربية-هندية ود.ع', text: 'تم خصم ١٬٩٠٧٬١٧٤ د.ع من رصيد بطاقتك المنتهية بـ 5521 لعملية شراء. الرصيد المتبقي ١٩٠٬٩١٢ د.ع',
    want: { amount: 1907174, balance: 190912, before: 2098086 } },
  { name: 'Purchase USD + Avl Bal', text: 'Purchase: 262.00 USD AMAZON.COM.TR Amount: 404,220 IQD Avl Bal: 116,153 IQD 16-11-2026',
    want: { amount: 404220, balance: 116153, before: 520373, price: 262, currency: 'USD' } },
  { name: 'مبلغ بدون عملة بعد كلمة "مبلغ"', text: 'عزيزي الزبون تم سحب مبلغ 206730 من بطاقتك. رصيدك 244663',
    want: { amount: 206730, balance: 244663, before: 451393 } },
  { name: 'رصيد فقط', text: 'رصيدك الحالي هو 244,663 دينار',
    want: { balance: 244663, amount: NaN, before: NaN } },
  { name: 'نص بلا أرقام', text: 'مرحباً بك في خدمة الرسائل', want: { found: false } }
];
SMS.forEach((s) => test(s.name, () => {
  const r = C.parseSMS(s.text);
  for (const k of Object.keys(s.want)) {
    const w = s.want[k];
    if (typeof w === 'number' && Number.isNaN(w)) assert.ok(Number.isNaN(r[k]), `${k}: expected NaN got ${r[k]}`);
    else assert.equal(r[k], w, `${k}`);
  }
}));

console.log(`\n${pass} نجح، ${fail} فشل`);
process.exit(fail ? 1 : 0);
