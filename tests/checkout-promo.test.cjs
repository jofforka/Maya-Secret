const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const backend = readFileSync(require('node:path').join(__dirname, '../Code.gs'), 'utf8');
const eligibleProduct = { id: 'lotion', name: 'Lotion', price: 8500.25, status: 'available' };
const quote = {
  items: [{ id: 'lotion', qty: 1, price: 1, subtotal: 1 }],
  subtotal: 8500.25,
  couponCode: ' maya20 ',
  couponPercent: 99,
  discount: 1700.05,
  total: 6800.20,
  grandTotal: 1,
  delivery: 1000
};

function pricingWith(products) {
  return runInNewContext(backend + '\ngetAll_ = readProducts; validateCheckoutPricing_', {
    readProducts: () => products
  });
}

test('MAYA20 uses catalogue prices, discounts to kobo precision, and excludes delivery', () => {
  const order = pricingWith([eligibleProduct])(quote);
  assert.equal(order.items[0].price, 8500.25);
  assert.equal(order.items[0].subtotal, 8500.25);
  assert.equal(order.couponCode, 'MAYA20');
  assert.equal(order.couponPercent, 20);
  assert.equal(order.discount, 1700.05);
  assert.equal(order.total, 6800.20);
  assert.equal(order.grandTotal, 6800.20);
  assert.equal(order.delivery, 1000);
});

test('rejects stacked codes, invalid codes, stale quotes, and ineligible lines', () => {
  const validate = pricingWith([eligibleProduct]);
  const badQuotes = [
    { ...quote, couponCode: 'MAYA20 SPA20' },
    { ...quote, couponCode: 'constructor' },
    { ...quote, couponCode: '' },
    { ...quote, discount: 5000, total: 3500.25 },
    { ...quote, subtotal: 9500.25, discount: 1900.05, total: 7600.20 },
    { ...quote, items: [{ id: 'missing', qty: 1 }] },
    { ...quote, items: [{ id: 'lotion', qty: 1.5 }] }
  ];
  for (const badQuote of badQuotes) {
    assert.throws(() => validate(badQuote), { code: 'ORDER_PRICING_INVALID' });
  }
  const soldOut = pricingWith([{ ...eligibleProduct, status: 'sold out' }]);
  assert.throws(() => soldOut(quote), { code: 'ORDER_PRICING_INVALID' });
});

test('accepts an existing reward and reprices ordinary orders from the catalogue', () => {
  const validate = pricingWith([eligibleProduct]);
  const secretQuote = { ...quote, couponCode: 'SECRET15', discount: 1275.04, total: 7225.21 };
  assert.equal(validate(secretQuote).couponPercent, 15);
  const regularOrder = { items: quote.items, total: 8500.25 };
  assert.equal(validate(regularOrder).total,8500.25);
  assert.equal(validate(regularOrder).items[0].price,8500.25);
  assert.throws(()=>validate({...regularOrder,total:1}),{code:"ORDER_PRICING_INVALID"});
});
