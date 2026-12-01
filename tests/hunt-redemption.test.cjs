const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const backend = readFileSync(path.join(__dirname, '../Code.gs'), 'utf8');

function harness() {
  let now = Date.parse('2026-12-12T10:00:00+01:00');
  let caller = '';
  let locked = false;
  let id = 0;
  const orders = new Map();
  const products = [{ id: 'lotion', name: 'Lotion', price: 1000, status: 'available' }];
  class Clock extends Date { static now() { return now; } }
  const stub = {
    Date: Clock,
    Session: { getActiveUser: () => ({ getEmail: () => caller }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'staff@example.com' }) },
    LockService: { getScriptLock: () => ({
      waitLock() { assert.equal(locked, false); locked = true; },
      releaseLock() { assert.equal(locked, true); locked = false; }
    }) },
    SpreadsheetApp: { flush() { assert.equal(locked, true); } },
    readRecords(collection, fresh) {
      if (collection === 'Products') return products;
      assert.equal(fresh, true);
      assert.equal(locked, true);
      return [...orders.values()];
    },
    storeOrder(collection, record) {
      assert.equal(collection, 'Orders');
      assert.equal(locked, true);
      orders.set(record.id, record);
      return record;
    },
    nextId: () => 'order-' + (++id)
  };
  const { create, update } = runInNewContext(backend + `
    getAll_ = readRecords;
    upsertLocked_ = storeOrder;
    uniqueId_ = nextId;
    json_ = value => value;
    ensureDailyBackup_ = upsertCustomerFromRecord_ = log_ = () => {};
    ({ create: saveOrder_, update: order => updateRecordResponse_('Orders', order, 'order') });
  `, stub);
  return { create, update, advance: hours => { now += hours * 3600000; }, staff: () => { caller = 'staff@example.com'; } };
}

function quote(reference, customerPhone = '08012345678', couponCode = 'GLOW10', discount = 100) {
  return { reference, customerPhone, couponCode, items: [{ id: 'lotion', qty: 1 }],
    subtotal: 1000, discount, total: 1000 - discount };
}

test('normalizes numbers, blocks a second code, and deduplicates retry', () => {
  const { create } = harness();
  const saved = create({ ...quote('first'), status: 'Completed', huntRedemption: { state: 'finalized' } }).order;
  assert.equal(saved.status, 'Pending');
  assert.equal(saved.huntRedemption.state, 'reserved');
  assert.equal(create(quote('first', '+2348012345678')).order.id, saved.id);
  assert.throws(() => create(quote('second', '2348012345678', 'SECRET15', 150)), /already has/);
  assert.throws(() => create({ ...quote('overwrite', '08022223333', 'MAYA20', 200), id: saved.id }), /already has/);
  assert.equal(create(quote('launch', '08012345678', 'MAYA20', 200)).order.huntRedemption, undefined);
});

test('requires authorized staff and the matching number before finalizing', () => {
  const { create, update, advance, staff } = harness();
  const { id } = create(quote('first')).order;
  const confirm = { id, status: 'Approved', verifiedWhatsApp: '08012345678' };
  assert.throws(() => update(confirm), /verified staff/);
  staff();
  assert.throws(() => update({ ...confirm, verifiedWhatsApp: '08022223333' }), /matching WhatsApp number/);
  assert.equal(update(confirm).order.huntRedemption.state, 'finalized');
  advance(25);
  assert.throws(() => create(quote('second')), /already has/);
});

test('cancellation and expiry free provisional reservations', () => {
  const { create, update, advance, staff } = harness();
  const first = create(quote('first')).order;
  staff();
  assert.equal(update({ id: first.id, status: 'Cancelled' }).order.huntRedemption.state, 'released');
  const second = create(quote('second')).order;
  advance(25);
  assert.throws(() => update({ id: second.id, status: 'Approved', verifiedWhatsApp: '08012345678' }), /expired/);
  assert.throws(() => create(quote('second')), /expired/);
  assert.equal(create(quote('third')).order.huntRedemption.state, 'reserved');
});
