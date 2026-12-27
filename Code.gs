/**
 * Maya's Secret Cloud Backend v7.0
 * Replace the contents of the existing Apps Script Code.gs with this file.
 * Then create a new deployment version of the existing Web App deployment.
 */

const MAYA_DB_NAME = 'Maya Secret Business Database';
const MAYA_VERSION = '7.4.0-secure';
const MAYA_ADMIN_SESSION_MS = 60 * 60 * 1000;
const MAYA_CACHE_SECONDS = 60;
const MAYA_HUNT_CODES = ['GLOW10', 'SECRET15', 'SPA20', 'MAYAVIP25'];
const MAYA_HUNT_CAMPAIGN = 'december-2026';
const MAYA_HUNT_END = Date.parse('2027-01-01T00:00:00+01:00');
const MAYA_HUNT_RESERVATION_MS = 24 * 60 * 60 * 1000;
const MAYA_BACKUP_FOLDER = 'Maya Secret Backups';
const COLLECTIONS = ['Products', 'Orders', 'Bookings', 'Customers', 'Logs'];

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'huntStaff') return huntStaffPage_();
  return routeRequest_((e && e.parameter) || {}, 'GET');
}

function doPost(e) {
  let payload = {};
  try {
    const contents = e && e.postData && e.postData.contents;
    if (!contents) throw new Error('Request body is empty.');
    payload = JSON.parse(contents);
  } catch (error) {
    return json_({ success: false, error: 'Invalid JSON payload.', details: error.message });
  }
  return routeRequest_(payload, 'POST');
}

function routeRequest_(request, method) {
  const requestId = uniqueId_('REQ');
  const startedAt = Date.now();
  try {
    request = request && typeof request === 'object' ? request : {};
    const action = String(request.action || 'health').trim();
    const access = authorizeMayaAction_(request, method);
    console.log(JSON.stringify({ level: 'INFO', event: 'request.start', requestId: requestId, action: action }));
    switch (action) {
      case 'health': return json_({ success: true, status: 'ok', version: MAYA_VERSION, adminAuth: 'signed-session-v1', timestamp: isoNow_() });
      case 'version': return json_({ success: true, version: MAYA_VERSION });
      case 'adminLogin': return json_(adminLogin_(request));
      case 'getProducts': return json_({ success: true, products: access.admin ? getAll_('Products') : publicProducts_(getAll_('Products')) });
      case 'saveProduct': return saveProductResponse_(request.product || {});
      case 'deleteProduct': return deleteRecordResponse_('Products', request.productId || request.id || (request.product && (request.product.id || request.product.productId)), 'product');
      case 'getOrders': return json_({ success: true, orders: getAll_('Orders') });
      case 'saveOrder': return saveOrder_(request.order);
      case 'updateOrder': return updateRecordResponse_('Orders', request.order, 'order');
      case 'getBookings': return json_({ success: true, bookings: getAll_('Bookings') });
      case 'saveBooking': return saveBooking_(request.booking);
      case 'updateBooking': return updateRecordResponse_('Bookings', request.booking, 'booking');
      case 'getCustomers': return json_({ success: true, customers: getAll_('Customers') });
      case 'saveCustomer': return saveCustomer_(request.customer);
      case 'getSettings': return json_({ success: true, settings: access.admin ? getSettings_() : publicSettings_(getSettings_()) });
      case 'saveSettings': return saveSettings_(request.settings);
      case 'getDashboard': return json_(dashboard_());
      case 'getReports': return json_(reports_(request.filters || {}));
      case 'getLogs': return json_({ success: true, logs: getAll_('Logs') });
      case 'createBackup': return json_({ success: true, backup: createBackup_() });
      default: return json_({ success: false, error: 'Unknown action: ' + action });
    }
  } catch (error) {
    console.error(JSON.stringify({
      level: 'ERROR', event: 'request.failed', requestId: requestId,
      durationMs: Date.now() - startedAt,
      error: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : ''
    }));
    return json_({ success: false, requestId: requestId, code: error && error.code || '', error: error && error.message ? error.message : String(error) });
  }
}


// A public deployment must never trust a browser-local passcode or session flag.
// Secret configured by the owner in Apps Script Properties, never the source repository.
function adminSecret_() {
  const secret = PropertiesService.getScriptProperties().getProperty('MAYA_ADMIN_SECRET') || '';
  return /^[a-fA-F0-9]{64}$/.test(secret) ? secret : '';
}
function authError_() {
  const error = new Error('Administrator authentication required.');
  error.code = 'ADMIN_AUTH_REQUIRED';
  throw error;
}
function safeEqual_(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function adminSignature_(value, secret) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(value, secret)).replace(/=+$/, '');
}
function adminLogin_(request) {
  const secret = adminSecret_();
  if (!secret || typeof request.passcode !== 'string' || request.passcode.length !== 64 || !safeEqual_(request.passcode, secret)) authError_();
  const expiresAt = Date.now() + MAYA_ADMIN_SESSION_MS;
  const payload = expiresAt + '.' + Utilities.getUuid();
  return {success: true, token: payload + '.' + adminSignature_(payload, secret), expiresAt: expiresAt, version: MAYA_VERSION};
}
function validAdminToken_(token) {
  const secret = adminSecret_();
  if (!secret || typeof token !== 'string' || token.length > 160) return false;
  const match = /^(\d{13})\.([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const now = Date.now(), expiresAt = Number(match[1]);
  if (expiresAt <= now || expiresAt > now + MAYA_ADMIN_SESSION_MS) return false;
  return safeEqual_(match[3], adminSignature_(match[1] + '.' + match[2], secret));
}
function authorizeMayaAction_(request, method) {
  const action = String(request.action || 'health').trim();
  if (action === 'health' || action === 'version') return {admin: false};
  if (action === 'adminLogin') { if (method !== 'POST') authError_(); return {admin: false}; }
  if (action === 'getProducts' || action === 'getSettings') {
    if (method === 'POST' && request.adminToken) {
      if (!validAdminToken_(request.adminToken)) authError_();
      return {admin: true};
    }
    return {admin: false};
  }
  if (action === 'saveOrder' || action === 'saveBooking') {
    if (method !== 'POST') authError_();
    return {admin: false};
  }
  // Default deny, including every read of private records and all mutations.
  if (method !== 'POST' || !validAdminToken_(request.adminToken)) authError_();
  return {admin: true};
}
function publicProducts_(products) {
  const fields = ['id','productId','name','category','label','price','size','badge','description','desc','summary','use','howToUse','image','imageUrl','photo','gallery','benefits','tone','form','featured','status'];
  return products.filter(function(p) {
    return recordId_(p) && !/^(archived|inactive|draft|deleted|unavailable|hidden)$/.test(text_(p.status).toLowerCase());
  }).map(function(p) {
    const result = {};
    fields.forEach(function(k) { if (p[k] !== undefined) result[k] = p[k]; });
    return result;
  });
}
function publicSettings_(settings) {
  const result = {};
  ['announcement','businessName','phone','email','location','currency'].forEach(function(k) {
    if (settings[k] !== undefined) result[k] = settings[k];
  });
  return result;
}

function saveOrder_(raw) {
  raw = Object.assign({}, raw || {});
  delete raw.huntRedemption;
  delete raw.verifiedWhatsApp;
  const requestedId = recordId_(raw);
  raw = publicOrderInput_(raw);
  const order = normalizeOrder_(validateCheckoutPricing_(raw));
  const saved = withOrderLock_(function () {
    const orders = getAll_('Orders', true);
    const existing = requestedId && orders.find(function (record) { return recordId_(record) === requestedId; });
    if (existing) checkoutPricingError_(existing.huntRedemption ? 'This order already has a Hunt reservation.' : 'Existing orders cannot be overwritten through checkout.');
    if (MAYA_HUNT_CODES.indexOf(order.couponCode) === -1) return upsertLocked_('Orders', order);

    const now = Date.now();
    const phone = huntPhone_(order.customerPhone);
    if (!phone) checkoutPricingError_('Enter a valid WhatsApp mobile number for the Discount Hunt.');
    const retry = order.reference && orders.find(function (record) {
      const claim = record.huntRedemption;
      return record.reference === order.reference && claim && claim.campaign === MAYA_HUNT_CAMPAIGN &&
        claim.phone === phone && record.couponCode === order.couponCode &&
        JSON.stringify(record.items.map(huntLineKey_)) === JSON.stringify(order.items.map(huntLineKey_));
    });
    if (retry) {
      if (huntClaimActive_(retry.huntRedemption, now)) return retry;
      checkoutPricingError_('This checkout attempt has expired. Please try again.');
    }
    if (now >= MAYA_HUNT_END) checkoutPricingError_('The December Discount Hunt has ended.');
    const alreadyClaimed = orders.some(function (record) {
      const claim = record.huntRedemption;
      return claim && claim.campaign === MAYA_HUNT_CAMPAIGN && claim.phone === phone && huntClaimActive_(claim, now);
    });
    if (alreadyClaimed) checkoutPricingError_('This number already has a December Hunt discount reserved or redeemed.');
    // The order and its claim are stored as one row while the lock is held.
    order.id = uniqueId_('MS');
    order.orderId = order.id;
    order.status = 'Pending';
    order.paymentStatus = 'Unpaid';
    order.huntRedemption = {
      campaign: MAYA_HUNT_CAMPAIGN, phone: phone, state: 'reserved',
      expiresAt: new Date(Math.min(now + MAYA_HUNT_RESERVATION_MS, MAYA_HUNT_END)).toISOString()
    };
    return upsertLocked_('Orders', order);
  });
  upsertCustomerFromRecord_(saved, 'Product order');
  log_('Order saved', saved.id, saved.customerName || 'Guest', moneyText_(saved.total));
  return json_({ success: true, order: saved });
}

function publicOrderInput_(raw) {
  const clean = {};
  ['reference','customerName','customerPhone','customerEmail','customer','fulfilment','address','notes','items','subtotal','discount','couponCode','couponPercent','total','grandTotal','delivery'].forEach(function(k){if (raw[k] !== undefined) clean[k] = raw[k];});
  clean.id = uniqueId_('MS'); clean.orderId = clean.id;
  clean.status = 'Pending'; clean.paymentStatus = 'Unpaid'; clean.source = 'Website checkout';
  clean.createdAt = isoNow_();
  return clean;
}
function huntLineKey_(item) { return [item.id, item.qty, item.price]; }

function huntPhone_(input) {
  let phone = text_(input).replace(/[\s().-]/g, '');
  if (/^0[789]\d{9}$/.test(phone)) phone = '+234' + phone.slice(1);
  if (/^234[789]\d{9}$/.test(phone)) phone = '+' + phone;
  return /^\+234[789]\d{9}$/.test(phone) ? phone : '';
}

function huntClaimActive_(claim, now) {
  return claim.state === 'finalized' || (claim.state === 'reserved' && Date.parse(claim.expiresAt) > now);
}

function requireHuntStaff_() {
  const staff = Session.getActiveUser().getEmail().toLowerCase();
  const allowed = (PropertiesService.getScriptProperties().getProperty('MAYA_HUNT_STAFF_EMAILS') || '')
    .toLowerCase().split(',').map(function (email) { return email.trim(); }).filter(Boolean);
  if (!staff || allowed.indexOf(staff) === -1) checkoutPricingError_('A verified staff account is required for Hunt order changes.');
  return staff;
}

function huntStaffPage_() {
  requireHuntStaff_();
  return HtmlService.createHtmlOutput(`<!doctype html>
    <html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>December Hunt orders</title></head><body>
    <main><h1>December Hunt orders</h1>
    <p>To confirm a discount, use the sender’s number from the customer’s actual WhatsApp conversation.</p>
    <form id="huntForm">
      <p><label>Order reference <input name="reference" required maxlength="100"></label></p>
      <p><label>WhatsApp sender’s number <input name="phone" type="tel" maxlength="30"></label></p>
      <button type="submit" value="confirm">Confirm redemption</button>
      <button type="submit" value="cancel">Cancel order</button>
    </form><p id="result" role="status"></p></main>
    <script>
      const form = document.getElementById('huntForm');
      const result = document.getElementById('result');
      form.addEventListener('submit', event => {
        event.preventDefault();
        const action = event.submitter.value;
        if (action === 'cancel' && !confirm('Cancel this order?')) return;
        if (action === 'confirm' && !form.elements.phone.value.trim()) {
          result.textContent = 'Enter the sender’s WhatsApp number.';
          form.elements.phone.focus();
          return;
        }
        const buttons = [...form.querySelectorAll('button')];
        buttons.forEach(button => { button.disabled = true; });
        function finish(message) {
          result.textContent = message;
          buttons.forEach(button => { button.disabled = false; });
        }
        google.script.run
          .withSuccessHandler(finish)
          .withFailureHandler(error => finish(error.message || 'Update failed.'))
          .updateHuntOrderByReference(form.elements.reference.value, form.elements.phone.value, action);
      });
    </script></body></html>`).setTitle('December Hunt orders');
}

function updateHuntOrderByReference(reference, phone, action) {
  requireHuntStaff_();
  const ref = text_(reference);
  if (!ref || (action !== 'confirm' && action !== 'cancel')) checkoutPricingError_('Choose a valid order action.');
  withOrderLock_(function () {
    const existing = getAll_('Orders', true).find(function (record) {
      return record.reference === ref && record.huntRedemption;
    });
    if (!existing) checkoutPricingError_('No Hunt order matches this reference.');
    const patch = { verifiedWhatsApp: phone, status: action === 'confirm' ? 'Approved' : 'Cancelled' };
    const saved = applyHuntOrderUpdate_(existing, patch, Date.now(), requireHuntStaff_);
    upsertLocked_('Orders', saved);
  });
  return action === 'confirm' ? 'Redemption confirmed.' : 'Order cancelled.';
}

function applyHuntOrderUpdate_(existing, raw, now, verifyStaff) {
  const claim = existing.huntRedemption;
  const status = text_(raw.status || existing.status).toLowerCase();
  const paid = text_(raw.paymentStatus || existing.paymentStatus).toLowerCase() === 'paid';
  const confirm = paid || /^(approved|confirmed|completed)$/.test(status);
  const cancel = /^(cancelled|canceled)$/.test(status);
  verifyStaff();
  const updated = Object.assign({}, existing, {
    status: raw.status || existing.status,
    paymentStatus: raw.paymentStatus || existing.paymentStatus,
    paidAt: existing.paidAt || (raw.paidAt && text_(raw.paymentStatus).toLowerCase()==='paid' ? raw.paidAt : undefined)
  });
  if (cancel && claim.state === 'reserved') {
    updated.huntRedemption = Object.assign({}, claim, { state: 'released' });
  } else if (confirm && claim.state !== 'finalized') {
    if (!huntClaimActive_(claim, now)) checkoutPricingError_('The reservation expired or was released. Ask the customer to place a new order.');
    if (huntPhone_(raw.verifiedWhatsApp) !== claim.phone) {
      checkoutPricingError_('Enter the matching WhatsApp number from the customer’s actual conversation.');
    }
    updated.huntRedemption = Object.assign({}, claim, {
      state: 'finalized', confirmedAt: new Date(now).toISOString()
    });
  }
  return updated;
}

function withOrderLock_(operation) {
  ensureDailyBackup_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const result = operation();
    SpreadsheetApp.flush();
    return result;
  } finally { lock.releaseLock(); }
}

function checkoutPricingError_(message) {
  const error = new Error(message);
  error.code = 'ORDER_PRICING_INVALID';
  throw error;
}

function validateCheckoutPricing_(raw) {
  const code = text_(raw.couponCode).toUpperCase().replace(/\s+/g, '');
  const hasDiscount = Number(raw.discount || 0) !== 0 || Number(raw.couponPercent || 0) !== 0;

  const rates = { MAYA20: 20, GLOW10: 10, SECRET15: 15, SPA20: 20, MAYAVIP25: 25 };
  if ((code || hasDiscount) && !Object.prototype.hasOwnProperty.call(rates, code)) {
    checkoutPricingError_('Enter a valid promo code.');
  }
  if (!Array.isArray(raw.items) || !raw.items.length) {
    checkoutPricingError_('Your order does not contain any products.');
  }

  const products = new Map(getAll_('Products').map(function (product) {
    return [recordId_(product), product];
  }));
  let subtotalKobo = 0;
  const items = raw.items.map(function (item) {
    const product = products.get(text_(item && item.id));
    const qty = Number(item && (item.qty || item.quantity));
    const priceKobo = Math.round(Number(product && product.price) * 100);
    const status = text_(product && product.status).toLowerCase();
    if (!product || /^(deleted|inactive|hidden|draft|archived|sold[ -]?out|unavailable)$/.test(status) ||
        !Number.isSafeInteger(qty) || qty < 1 || !Number.isSafeInteger(priceKobo) || priceKobo <= 0) {
      checkoutPricingError_('A product is unavailable or has an invalid quantity. Review your bag and try again.');
    }
    const lineKobo = priceKobo * qty;
    subtotalKobo += lineKobo;
    return {id: recordId_(product), name: product.name, price: priceKobo / 100, qty: qty, quantity: qty, subtotal: lineKobo / 100};
  });
  if (!Number.isSafeInteger(subtotalKobo)) checkoutPricingError_('Review your product quantities and try again.');

  const percent = code ? rates[code] : 0;
  const discountKobo = Math.round(subtotalKobo * percent / 100);
  const totalKobo = subtotalKobo - discountKobo;
  const quotedAmounts = [raw.subtotal, raw.discount, raw.total].map(function (value) {
    return Math.round(Number(value) * 100);
  });
  if ((code && (quotedAmounts[0] !== subtotalKobo || quotedAmounts[1] !== discountKobo)) || quotedAmounts[2] !== totalKobo || (!code && hasDiscount)) {
    checkoutPricingError_('Your promo or product prices have changed. Refresh checkout and review your total.');
  }
  return Object.assign({}, raw, {
    items: items,
    subtotal: subtotalKobo / 100,
    couponCode: code,
    couponPercent: percent,
    discount: discountKobo / 100,
    total: totalKobo / 100,
    grandTotal: totalKobo / 100
  });
}

// Exact services and displayed prices; keep spa.html and this catalogue synchronized.
const MAYA_SPA_SERVICES = {"swedish-massage":{"id":"swedish-massage","name":"Swedish Massage","category":"Massage Therapy","price":20000,"duration":60},"aromatherapy-massage":{"id":"aromatherapy-massage","name":"Aromatherapy Massage","category":"Massage Therapy","price":20000,"duration":60},"cupping-massage":{"id":"cupping-massage","name":"Cupping Massage","category":"Massage Therapy","price":35000,"duration":75},"deep-tissue-massage":{"id":"deep-tissue-massage","name":"Deep Tissue Massage","category":"Massage Therapy","price":35000,"duration":90},"hot-stone-massage":{"id":"hot-stone-massage","name":"Hot Stone Massage","category":"Massage Therapy","price":35000,"duration":90},"bb-glow-facial":{"id":"bb-glow-facial","name":"BB Glow Facial","category":"Facial Treatments","price":35000,"duration":75},"dermaplaning-facial":{"id":"dermaplaning-facial","name":"Dermaplaning Facial","category":"Facial Treatments","price":15000,"duration":45},"ayurvedic-facial":{"id":"ayurvedic-facial","name":"Ayurvedic Facial","category":"Facial Treatments","price":30000,"duration":60},"hydra-facial":{"id":"hydra-facial","name":"Hydra Facial","category":"Facial Treatments","price":20000,"duration":60},"prp-facial":{"id":"prp-facial","name":"PRP Facial","category":"Facial Treatments","price":50000,"duration":90},"brazilian-wax":{"id":"brazilian-wax","name":"Brazilian Wax","category":"Waxing","price":20000,"duration":45},"bikini-wax":{"id":"bikini-wax","name":"Bikini Wax","category":"Waxing","price":15000,"duration":30},"underarm-wax":{"id":"underarm-wax","name":"Underarm Wax","category":"Waxing","price":10000,"duration":20},"leg-wax":{"id":"leg-wax","name":"Leg Wax","category":"Waxing","price":18000,"duration":45},"chin-wax":{"id":"chin-wax","name":"Chin Wax","category":"Waxing","price":10000,"duration":15},"full-body-wax":{"id":"full-body-wax","name":"Full Body Wax","category":"Waxing","price":50000,"duration":120},"glow-body-polish":{"id":"glow-body-polish","name":"Glow Body Polish","category":"Body Treatments","price":35000,"duration":75},"brightening-treatment":{"id":"brightening-treatment","name":"Brightening / Lightening Treatment","category":"Body Treatments","price":40000,"duration":90},"hammam-bath":{"id":"hammam-bath","name":"Hammam Bath","category":"Body Treatments","price":50000,"duration":90},"foot-detox":{"id":"foot-detox","name":"Foot Detox","category":"Wellness & Other","price":20000,"duration":45},"pedicure":{"id":"pedicure","name":"Pedicure","category":"Wellness & Other","price":10000,"duration":45},"tag-removal":{"id":"tag-removal","name":"Tag Removal","category":"Wellness & Other","price":10000,"duration":30},"stretch-marks-treatment":{"id":"stretch-marks-treatment","name":"Stretch Marks Treatment","category":"Wellness & Other","price":35000,"duration":75},"sauna-bath":{"id":"sauna-bath","name":"Sauna Bath","category":"Wellness & Other","price":15000,"duration":30},"o-shot":{"id":"o-shot","name":"O-Shot","category":"Wellness & Other","price":50000,"duration":60}};
function publicBookingInput_(raw) {
  raw = raw || {};
  const requested = raw.services;
  if (!Array.isArray(requested) || !requested.length || requested.length > Object.keys(MAYA_SPA_SERVICES).length) checkoutPricingError_('Choose a valid spa service.');
  const ids = requested.map(function(service){return text_(service && service.id);});
  if (new Set(ids).size !== ids.length || ids.some(function(id){return !Object.prototype.hasOwnProperty.call(MAYA_SPA_SERVICES,id);})) checkoutPricingError_('Review the selected spa services.');
  const services = ids.map(function(id){return MAYA_SPA_SERVICES[id];});
  const total = services.reduce(function(sum,x){return sum+x.price;},0);
  if (Number(raw.total) !== total) checkoutPricingError_('Spa prices have changed. Review the booking total.');
  const clean = {};
  ['reference','customerName','customerPhone','phone','customerEmail','customer','bookingDate','bookingTime','notes'].forEach(function(k){if(raw[k]!==undefined)clean[k]=raw[k];});
  clean.id=uniqueId_('SPA'); clean.bookingId=clean.id; clean.services=services; clean.total=total; clean.duration=services.reduce(function(sum,x){return sum+x.duration;},0);
  clean.status='Pending'; clean.paymentStatus='Unpaid'; clean.source='Website spa booking'; clean.createdAt=isoNow_();
  return clean;
}
function saveBooking_(raw) {
  const booking = normalizeBooking_(publicBookingInput_(raw));
  const saved = upsert_('Bookings', booking);
  upsertCustomerFromRecord_(saved, 'Spa booking');
  log_('Spa booking saved', saved.id, saved.customerName || 'Guest', moneyText_(saved.total));
  return json_({ success: true, booking: saved });
}

function saveCustomer_(raw) {
  const customer = normalizeCustomer_(raw || {});
  const saved = upsert_('Customers', customer);
  log_('Customer saved', saved.id, saved.name || 'Customer', saved.phone || saved.email || '');
  return json_({ success: true, customer: saved });
}

function saveProductResponse_(raw) {
  const incoming = validateProduct_(raw || {});
  const id = recordId_(incoming);
  let product;

  if (id) {
    const existing = findById_('Products', id);
    if (!existing) throw new Error('Product not found. ID=' + id);
    product = mergeDefined_(existing, incoming);
    product.id = id;
    product.productId = id;
    product.createdAt = existing.createdAt || product.createdAt;
  } else {
    product = incoming;
    product.id = uniqueId_('PRD');
    product.productId = product.id;
    product.createdAt = isoNow_();
  }

  product.updatedAt = isoNow_();
  const saved = upsert_('Products', product);
  log_(id ? 'Product updated' : 'Product created', saved.id, 'Admin', saved.name || '');
  return json_({ success: true, product: saved });
}

function validateProduct_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Product payload is required.');
  const product = Object.assign({}, raw);
  product.id = text_(raw.id || raw.productId);
  product.productId = product.id;
  product.name = text_(raw.name || raw.title);
  product.category = text_(raw.category) || 'Face Care';
  product.price = number_(raw.price);
  product.size = text_(raw.size);
  product.badge = text_(raw.badge);
  product.description = text_(raw.description || raw.desc || raw.shortDescription);
  product.use = text_(raw.use || raw.howToUse);
  product.image = text_(raw.image || raw.imageUrl);
  product.status = text_(raw.status) || 'Available';
  product.tone = text_(raw.tone) || 'plum';
  product.featured = raw.featured === true || raw.featured === 1 || /^(true|on|yes|1)$/i.test(text_(raw.featured));
  product.gallery = Array.isArray(raw.gallery) ? raw.gallery.map(text_).filter(Boolean).slice(0, 12) : [];
  product.benefits = Array.isArray(raw.benefits) ? raw.benefits.map(text_).filter(Boolean).slice(0, 30) : text_(raw.benefits).split(/\r?\n/).map(text_).filter(Boolean).slice(0, 30);
  if (!product.name) throw new Error('Product name is required.');
  if (!(product.price > 0)) throw new Error('Product price must be greater than zero.');
  return product;
}

function mergeDefined_(existing, incoming) {
  const result = Object.assign({}, existing);
  Object.keys(incoming || {}).forEach(function (key) {
    const value = incoming[key];
    if (value !== undefined && value !== null) {
      // Preserve an existing image when an edit form submits an empty image field.
      if (key === 'image' && value === '' && result.image) return;
      result[key] = value;
    }
  });
  return result;
}

function saveRecordResponse_(collection, raw, key) {
  const record = normalizeGeneric_(raw || {}, key.toUpperCase());
  const saved = upsert_(collection, record);
  log_(key + ' saved', saved.id, 'Admin', saved.name || '');
  const response = { success: true };
  response[key] = saved;
  return json_(response);
}

function updateRecordResponse_(collection, raw, key) {
  if (!raw || !recordId_(raw)) throw new Error('A valid ' + key + ' ID is required.');
  const saved = key === 'order' ? withOrderLock_(function () {
    const existing = getAll_('Orders', true).find(function (record) { return recordId_(record) === recordId_(raw); });
    if (!existing) throw new Error('Order not found.');
    guardPaymentTransition_(existing, raw);
    if (existing.huntRedemption) {
      return upsertLocked_('Orders', applyHuntOrderUpdate_(existing, raw, Date.now(), requireHuntStaff_));
    }
    const changes = transactionStatusChanges_(raw);
    if (MAYA_HUNT_CODES.indexOf(text_(changes.couponCode).toUpperCase().replace(/\s+/g, '')) !== -1 &&
        changes.couponCode !== existing.couponCode) {
      checkoutPricingError_('Hunt codes must be reserved through checkout.');
    }
    return upsertLocked_('Orders', normalizeOrder_(Object.assign({}, existing, changes, { id: existing.id })));
  }) : withOrderLock_(function () {
    const existing = getAll_(collection, true).find(function(record){return recordId_(record) === recordId_(raw);});
    if (!existing) throw new Error(capitalize_(key) + ' not found.');
    guardPaymentTransition_(existing, raw);
    const changes=transactionStatusChanges_(raw);
    return upsertLocked_(collection, normalizeBooking_(Object.assign({}, existing, changes, { id: recordId_(raw) })));
  });
  upsertCustomerFromRecord_(saved, key === 'order' ? 'Product order' : 'Spa booking');
  log_(capitalize_(key) + ' updated', saved.id, 'Admin', (saved.status || '') + ' / ' + (saved.paymentStatus || ''));
  const response = { success: true };
  response[key] = saved;
  return json_(response);
}

function transactionStatusChanges_(raw){
  const changes={};
  ['status','paymentStatus','approvedAt','confirmedAt','completedAt','cancelledAt','paidAt'].forEach(function(k){if(raw[k]!==undefined)changes[k]=raw[k];});
  return changes;
}
function guardPaymentTransition_(existing, changes) {
  if (changes.paymentStatus === undefined || text_(existing.paymentStatus).toLowerCase() === text_(changes.paymentStatus).toLowerCase()) return;
  const prior = text_(existing.paymentStatus).toLowerCase(), next = text_(changes.paymentStatus).toLowerCase();
  if (next === 'paid' && (changes.paymentVerified !== true || isCancelled_(Object.assign({},existing,changes)))) throw new Error('Confirm actual payment receipt separately for an active transaction.');
  if (prior === 'paid' && next !== 'paid') throw new Error('Paid records require a separate reviewed refund or adjustment process.');
  if (next === 'paid') {
    changes.paidAt = isoNow_();
    changes.paymentVerified = undefined;
  }
}
function deleteRecordResponse_(collection, id, key) {
  if (!id) throw new Error('A valid ' + key + ' ID is required.');
  const removed = removeById_(collection, id);
  if (!removed) throw new Error(capitalize_(key) + ' not found. ID=' + id);
  log_(capitalize_(key) + ' deleted', id, 'Admin', '');
  return json_({ success: true, deleted: removed });
}

function normalizeOrder_(raw) {
  const customer = raw.customer && typeof raw.customer === 'object' ? raw.customer : {};
  const id = recordId_(raw) || uniqueId_('MS');
  const items = Array.isArray(raw.items) ? raw.items.map(function (item) {
    const qty = number_(item.qty || item.quantity || 1);
    const price = number_(item.price);
    return Object.assign({}, item, { qty: qty, quantity: qty, price: price, subtotal: number_(item.subtotal || price * qty) });
  }) : [];
  const total = number_(raw.total || raw.grandTotal || raw.amount || items.reduce(function (sum, item) { return sum + item.subtotal; }, 0));
  const createdAt = validDateText_(raw.createdAt || raw.timestamp || raw.date) || isoNow_();
  return Object.assign({}, raw, {
    id: id,
    orderId: id,
    customerName: text_(raw.customerName || raw.name || customer.name) || 'Guest',
    customerPhone: text_(raw.customerPhone || raw.phone || customer.phone),
    customerEmail: text_(raw.customerEmail || raw.email || customer.email).toLowerCase(),
    customer: {
      name: text_(raw.customerName || raw.name || customer.name) || 'Guest',
      phone: text_(raw.customerPhone || raw.phone || customer.phone),
      email: text_(raw.customerEmail || raw.email || customer.email).toLowerCase()
    },
    items: items,
    total: total,
    grandTotal: total,
    status: text_(raw.status) || 'Pending',
    paymentStatus: text_(raw.paymentStatus || raw.payment_status) || 'Unpaid',
    source: text_(raw.source) || 'Website checkout',
    createdAt: createdAt,
    updatedAt: isoNow_()
  });
}

function normalizeBooking_(raw) {
  const customer = raw.customer && typeof raw.customer === 'object' ? raw.customer : {};
  const id = recordId_(raw) || uniqueId_('SPA');
  const createdAt = validDateText_(raw.createdAt || raw.timestamp || raw.date) || isoNow_();
  return Object.assign({}, raw, {
    id: id,
    bookingId: id,
    customerName: text_(raw.customerName || raw.name || raw.fullName || customer.name) || 'Guest',
    customerPhone: text_(raw.customerPhone || raw.phone || customer.phone),
    customerEmail: text_(raw.customerEmail || raw.email || customer.email).toLowerCase(),
    customer: {
      name: text_(raw.customerName || raw.name || raw.fullName || customer.name) || 'Guest',
      phone: text_(raw.customerPhone || raw.phone || customer.phone),
      email: text_(raw.customerEmail || raw.email || customer.email).toLowerCase()
    },
    total: number_(raw.total || raw.grandTotal || raw.amount),
    status: text_(raw.status) || 'Pending',
    paymentStatus: text_(raw.paymentStatus || raw.payment_status) || 'Unpaid',
    source: text_(raw.source) || 'Website spa booking',
    createdAt: createdAt,
    updatedAt: isoNow_()
  });
}

function normalizeCustomer_(raw) {
  const customer = raw.customer && typeof raw.customer === 'object' ? raw.customer : {};
  const name = text_(raw.name || raw.customerName || raw.fullName || customer.name) || 'Unnamed customer';
  const phone = text_(raw.phone || raw.customerPhone || customer.phone);
  const email = text_(raw.email || raw.customerEmail || customer.email).toLowerCase();
  const id = recordId_(raw) || customerId_(phone, email, name);
  return Object.assign({}, raw, {
    id: id,
    customerId: id,
    name: name,
    customerName: name,
    phone: phone,
    customerPhone: phone,
    email: email,
    customerEmail: email,
    createdAt: validDateText_(raw.createdAt || raw.timestamp || raw.date) || isoNow_(),
    updatedAt: isoNow_()
  });
}

function normalizeGeneric_(raw, prefix) {
  const id = recordId_(raw) || uniqueId_(prefix || 'REC');
  return Object.assign({}, raw, { id: id, createdAt: validDateText_(raw.createdAt) || isoNow_(), updatedAt: isoNow_() });
}

function upsertCustomerFromRecord_(record, source) {
  const customer = normalizeCustomer_({
    name: record.customerName || (record.customer && record.customer.name),
    phone: record.customerPhone || record.phone || (record.customer && record.customer.phone),
    email: record.customerEmail || record.email || (record.customer && record.customer.email),
    source: source,
    lastActivityAt: record.createdAt || isoNow_()
  });
  const existing = findCustomer_(customer.phone, customer.email, customer.name);
  const merged = Object.assign({}, existing || {}, customer, {
    id: existing ? existing.id : customer.id,
    createdAt: existing ? existing.createdAt : customer.createdAt,
    updatedAt: isoNow_(),
    lastActivityAt: record.createdAt || isoNow_(),
    interactions: number_((existing && existing.interactions) || 0) + 1
  });
  upsert_('Customers', merged);
}

function findCustomer_(phone, email, name) {
  const phoneKey = digits_(phone);
  const emailKey = text_(email).toLowerCase();
  const nameKey = text_(name).toLowerCase();
  return getAll_('Customers').find(function (c) {
    return (phoneKey && digits_(c.phone || c.customerPhone) === phoneKey) ||
      (emailKey && text_(c.email || c.customerEmail).toLowerCase() === emailKey) ||
      (!phoneKey && !emailKey && nameKey && text_(c.name || c.customerName).toLowerCase() === nameKey);
  }) || null;
}

function getSettings_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('maya:v7:Settings');
  if (cached) { try { return JSON.parse(cached); } catch (error) {} }
  const sheet = sheet_('Settings');
  const last = sheet.getLastRow();
  if (last < 2) return { commissionRate: 15, currency: 'NGN' };
  try {
    const settings = JSON.parse(String(sheet.getRange(2, 2).getValue() || '{}'));
    cache.put('maya:v7:Settings', JSON.stringify(settings), MAYA_CACHE_SECONDS);
    return settings;
  } catch (error) { return { commissionRate: 15, currency: 'NGN' }; }
}

function saveSettings_(settings) {
  ensureDailyBackup_();
  const value = Object.assign({ commissionRate: 15, currency: 'NGN' }, settings || {}, { updatedAt: isoNow_() });
  const sheet = sheet_('Settings');
  if (sheet.getLastRow() < 2) sheet.appendRow(['settings', JSON.stringify(value), isoNow_(), isoNow_()]);
  else sheet.getRange(2, 1, 1, 4).setValues([['settings', JSON.stringify(value), sheet.getRange(2, 3).getValue() || isoNow_(), isoNow_()]]);
  invalidateCache_('Settings');
  log_('Settings updated', 'settings', 'Admin', 'Commission: ' + number_(value.commissionRate || 15) + '%');
  return json_({ success: true, settings: value });
}

function dashboard_() {
  const orders = getAll_('Orders');
  const bookings = getAll_('Bookings');
  const customers = getAll_('Customers');
  const products = getAll_('Products');
  const settings = getSettings_();
  const rate = number_(settings.commissionRate == null ? 15 : settings.commissionRate);
  const paidOrders = orders.filter(isApprovedOrder_);
  const approvedBookings = bookings.filter(isApprovedBooking_);
  const paidRevenue = paidOrders.reduce(sumTotal_, 0) + approvedBookings.reduce(sumTotal_, 0);
  const pendingRevenue = orders.filter(isPendingActive_).reduce(sumTotal_, 0) + bookings.filter(isPendingActive_).reduce(sumTotal_, 0);
  return {
    success: true,
    metrics: {
      paidRevenue: paidRevenue,
      pendingRevenue: pendingRevenue,
      commission: paidRevenue * rate / 100,
      totalOrders: orders.length,
      paidOrders: paidOrders.length,
      totalBookings: bookings.length,
      totalCustomers: customers.length,
      totalProducts: products.length
    },
    recentOrders: orders.slice(0, 10),
    recentBookings: bookings.slice(0, 10)
  };
}

function reports_(filters) {
  const settings = getSettings_();
  const rate = number_(settings.commissionRate == null ? 15 : settings.commissionRate);
  const start = filters.startDate ? new Date(filters.startDate + 'T00:00:00') : null;
  const end = filters.endDate ? new Date(filters.endDate + 'T23:59:59') : null;
  const transactions = [];
  getAll_('Orders').forEach(function (o) { transactions.push(transaction_(o, 'Product order', isApprovedOrder_(o), rate)); });
  getAll_('Bookings').forEach(function (b) { transactions.push(transaction_(b, 'Spa booking', isApprovedBooking_(b), rate)); });
  const rows = transactions.filter(function (x) {
    if (isCancelled_(x)) return false;
    const d = new Date(x.createdAt);
    if (isNaN(d.getTime())) return !start && !end;
    return (!start || d >= start) && (!end || d <= end);
  }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  return {
    success: true,
    transactions: rows,
    metrics: {
      transactionValue: rows.reduce(sumTotal_, 0),
      approvedTransactions: rows.filter(function (x) { return x.approved; }).length,
      commissionRate: rate,
      commissionDue: rows.filter(function (x) { return x.approved; }).reduce(function (s, x) { return s + x.commission; }, 0),
      pendingCommission: rows.filter(function (x) { return !x.approved; }).reduce(function (s, x) { return s + x.commission; }, 0)
    }
  };
}

function transaction_(record, type, approved, rate) {
  const total = number_(record.total || record.grandTotal || record.amount);
  return {
    id: recordId_(record),
    reference: recordId_(record),
    type: type,
    customer: text_(record.customerName || record.name || (record.customer && record.customer.name)) || 'Guest',
    total: total,
    status: record.status || 'Pending',
    paymentStatus: record.paymentStatus || 'Unpaid',
    approved: approved,
    commission: total * rate / 100,
    createdAt: validDateText_(record.createdAt || record.timestamp || record.date || record.bookingDate) || ''
  };
}

function getAll_(collection, fresh) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'maya:v7:' + collection;
  const cached = fresh ? null : cache.get(cacheKey);
  if (cached) {
    try { return JSON.parse(cached); } catch (error) { cache.remove(cacheKey); }
  }

  const sheet = sheet_(collection);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const records = sheet.getRange(2, 1, last - 1, 4).getValues().map(function (row) {
    try {
      const value = JSON.parse(String(row[1] || '{}'));
      if (!value.id) value.id = String(row[0] || '');
      return value;
    } catch (error) {
      console.error('Invalid JSON row in ' + collection + ': ' + error.message);
      return null;
    }
  }).filter(Boolean).sort(function (a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); });
  try { cache.put(cacheKey, JSON.stringify(records), MAYA_CACHE_SECONDS); } catch (error) {}
  return records;
}

function findById_(collection, id) {
  const key = String(id || '');
  return getAll_(collection).find(function (record) { return String(recordId_(record)) === key; }) || null;
}

function upsert_(collection, record) {
  ensureDailyBackup_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const result = upsertLocked_(collection, record);
    SpreadsheetApp.flush();
    return result;
  } finally { lock.releaseLock(); }
}

function upsertLocked_(collection, record) {
  const sheet = sheet_(collection);
  const id = recordId_(record) || uniqueId_(collection.slice(0, 3).toUpperCase());
  record.id = id;
  const now = isoNow_();
  record.createdAt = validDateText_(record.createdAt) || now;
  record.updatedAt = now;
  const last = sheet.getLastRow();
  let rowIndex = -1;
  if (last >= 2) {
    const ids = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) { rowIndex = i + 2; break; }
  }
  const values = [id, JSON.stringify(record), record.createdAt, record.updatedAt];
  if (rowIndex > 0) sheet.getRange(rowIndex, 1, 1, 4).setValues([values]);
  else sheet.appendRow(values);
  invalidateCache_(collection);
  return record;
}

function removeById_(collection, id) {
  ensureDailyBackup_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = sheet_(collection);
    const last = sheet.getLastRow();
    if (last < 2) return false;
    const ids = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === String(id).trim()) {
        sheet.deleteRow(i + 2);
        invalidateCache_(collection);
        return true;
      }
    }
    return false;
  } finally { lock.releaseLock(); }
}

function sheet_(name) {
  const ss = database_();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.appendRow(['ID', 'JSON', 'Created At', 'Updated At']);
  return sheet;
}

function database_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('MAYA_DATABASE_ID');
  let ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (error) { ss = null; }
  }
  if (!ss) {
    const files = DriveApp.getFilesByName(MAYA_DB_NAME);
    while (files.hasNext()) {
      const file = files.next();
      if (file.getMimeType() === MimeType.GOOGLE_SHEETS) { ss = SpreadsheetApp.open(file); break; }
    }
  }
  if (!ss) ss = SpreadsheetApp.create(MAYA_DB_NAME);
  props.setProperty('MAYA_DATABASE_ID', ss.getId());
  COLLECTIONS.concat(['Settings']).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(['ID', 'JSON', 'Created At', 'Updated At']);
  });
  return ss;
}

function log_(action, record, user, details) {
  try {
    upsert_('Logs', {
      id: uniqueId_('LOG'), action: action, record: record || '—', recordId: record || '—',
      user: user || 'System', actor: user || 'System', details: details || '', createdAt: isoNow_()
    });
  } catch (error) { console.error('Log write failed', error); }
}

function invalidateCache_(collection) {
  CacheService.getScriptCache().remove('maya:v7:' + collection);
}

function ensureDailyBackup_() {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (props.getProperty('MAYA_LAST_AUTO_BACKUP') === today) return;
  try {
    createBackup_('auto');
    props.setProperty('MAYA_LAST_AUTO_BACKUP', today);
  } catch (error) {
    console.error('Automatic backup failed: ' + error.message);
  }
}

function backupFolder_() {
  const folders = DriveApp.getFoldersByName(MAYA_BACKUP_FOLDER);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(MAYA_BACKUP_FOLDER);
}

function createBackup_(reason) {
  const payload = { version: MAYA_VERSION, createdAt: isoNow_(), settings: getSettings_() };
  COLLECTIONS.forEach(function (name) { payload[name.toLowerCase()] = getAll_(name); });
  payload.reason = reason || 'manual';
  const file = backupFolder_().createFile('maya-secret-backup-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '.json', JSON.stringify(payload, null, 2), MimeType.PLAIN_TEXT);
  return { fileId: file.getId(), name: file.getName(), url: file.getUrl() };
}

function isApprovedOrder_(r) { return !isCancelled_(r) && text_(r.paymentStatus).toLowerCase() === 'paid'; }
function isApprovedBooking_(r) { return isApprovedOrder_(r); }
function isCancelled_(r) {
  const state = text_(r.status).toLowerCase(), payment = text_(r.paymentStatus).toLowerCase();
  return /^(cancelled|canceled|refunded|reversed|failed|voided)$/.test(state) || /^(cancelled|canceled|refunded|reversed|failed|voided)$/.test(payment);
}
function isPendingActive_(r) { return !isCancelled_(r) && !isApprovedOrder_(r) && !isApprovedBooking_(r); }
function sumTotal_(sum, r) { return sum + number_(r.total || r.grandTotal || r.amount); }
function recordId_(r) { return text_(r && (r.id || r.orderId || r.bookingId || r.customerId || r.productId)); }
function customerId_(phone, email, name) { return 'CUS-' + Utilities.base64EncodeWebSafe(digits_(phone) || text_(email).toLowerCase() || text_(name).toLowerCase()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 18); }
function uniqueId_(prefix) { return prefix + '-' + Utilities.formatDate(new Date(), 'GMT', 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 6).toUpperCase(); }
function validDateText_(v) { if (!v) return ''; const d = new Date(v); return isNaN(d.getTime()) ? '' : d.toISOString(); }
function isoNow_() { return new Date().toISOString(); }
function text_(v) { return String(v == null ? '' : v).trim(); }
function digits_(v) { return text_(v).replace(/\D/g, ''); }
function number_(v) { const n = Number(v); return isFinite(n) ? n : 0; }
function moneyText_(v) { return 'NGN ' + number_(v).toFixed(2); }
function capitalize_(v) { v = String(v || ''); return v.charAt(0).toUpperCase() + v.slice(1); }
function json_(data) { return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON); }
