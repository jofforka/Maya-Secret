const CART_KEY = 'mayaCart';
const cloneBundledProducts = () => (Array.isArray(window.MAYA_DEFAULT_PRODUCTS) ? window.MAYA_DEFAULT_PRODUCTS : []).map(p => ({...p, gallery:[...(p.gallery||[])], benefits:[...(p.benefits||[])]}));
let products = cloneBundledProducts();
let cart = [];
try {
  const savedCart = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
  if (Array.isArray(savedCart)) {
    cart = savedCart.filter(item => item && typeof item.id === 'string' && Number.isSafeInteger(item.qty) && item.qty > 0);
  }
} catch (_) {}
let activeProduct = null;
let modalQty = 1;
let lastCheckoutWhatsAppUrl = '';
const money = n => '₦' + Number(n || 0).toLocaleString('en-NG');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function productVisual(p, extraClass = '') {
  if (p.image) {
    return `<div class="product-art product-photo ${extraClass}"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"></div>`;
  }
  return `<div class="product-art tone-${esc(p.tone || 'cream')} ${extraClass}"><div class="product-pack" aria-label="Product image unavailable"></div></div>`;
}

function card(p) {
  return `<article class="product-card" data-product-card="${esc(p.id)}">
    <button class="product-open" data-view="${esc(p.id)}" type="button" aria-label="View ${esc(p.name)} details">
      ${productVisual(p)}
      <span class="product-badge">${esc(p.badge || p.category)}</span>
      <span class="product-view-label">View product</span>
    </button>
    <div class="product-info">
      <p>${esc(p.category)}</p>
      <h3><button class="product-title-button" data-view="${esc(p.id)}" type="button">${esc(p.name)}</button></h3>
      <small>${esc(p.size || '')}</small>
      <strong>${money(p.price)}</strong>
    </div>
    <button class="add-btn" data-add="${esc(p.id)}" type="button" ${p.status==='soldout'?'disabled':''}>${p.status==='soldout'?'Sold out':'Add to bag'}</button>
  </article>`;
}

function renderFeatured() {
  document.querySelectorAll('[data-products="featured"]').forEach(el => {
    const featured = products.filter(p => p.featured && p.status !== 'soldout');
    el.innerHTML = (featured.length ? featured : products.filter(p => p.status !== 'soldout')).slice(0, 4).map(card).join('');
  });
}
function renderShop(list = products) {
  const grid = document.querySelector('#shopGrid');
  if (!grid) return;
  grid.innerHTML = list.map(card).join('');
  const noResults = document.querySelector('.no-results');
  if (noResults) noResults.hidden = !!list.length;
}

function saveCart() {
  try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (_) {}
  drawCart();
  renderCheckout();
}
function add(id, qty = 1) {
  const item = cart.find(x => x.id === id);
  item ? item.qty += qty : cart.push({ id, qty });
  saveCart();
  const product = products.find(x => x.id === id);
  toast(`${product?.name || 'Product'} added to your bag`);
}
function change(id, delta) {
  const item = cart.find(x => x.id === id);
  if (!item) return;
  item.qty += delta;
  if (item.qty < 1) cart = cart.filter(x => x.id !== id);
  saveCart();
}
function drawCart() {
  document.querySelectorAll('.bag-count').forEach(x => x.textContent = cart.reduce((s, i) => s + i.qty, 0));
  const lines = document.querySelector('.cart-lines');
  const empty = document.querySelector('.cart-empty');
  const foot = document.querySelector('.cart-foot');
  if (!lines) return;
  if (!cart.length) {
    lines.innerHTML = '';
    empty.style.display = 'block';
    foot.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  foot.style.display = 'block';
  lines.innerHTML = cart.map(i => {
    const p = products.find(x => x.id === i.id);
    if (!p) return '';
    return `<div class="cart-line">${productVisual(p, 'cart-thumb')}<div><p>${esc(p.category)}</p><h3>${esc(p.name)}</h3><strong>${money(p.price * i.qty)}</strong><div class="qty"><button data-minus="${esc(p.id)}" type="button" aria-label="Decrease quantity of ${esc(p.name)}">−</button><span>${i.qty}</span><button data-plus="${esc(p.id)}" type="button" aria-label="Increase quantity of ${esc(p.name)}">+</button></div></div><button class="remove" data-remove="${esc(p.id)}" type="button" aria-label="Remove ${esc(p.name)}">×</button></div>`;
  }).join('');
  document.querySelector('.cart-total').textContent = money(cart.reduce((s, i) => {
    const p = products.find(x => x.id === i.id);
    return s + (p ? p.price * i.qty : 0);
  }, 0));
}
let cartTrigger;
const openCart = trigger => {
  const cartDrawer = document.querySelector('[data-cart], .cart');
  const overlay = document.querySelector('[data-overlay], .overlay');
  if (!cartDrawer) return;
  cartTrigger = trigger;
  cartDrawer.removeAttribute('inert');
  cartDrawer.setAttribute('aria-hidden', 'false');
  cartDrawer.classList.add('open');
  if (overlay) {
    overlay.hidden = false;
    overlay.classList.add('open');
  }
  document.querySelectorAll('[data-cart-toggle], .bag-toggle, .floating-bag').forEach(button => button.setAttribute('aria-expanded', 'true'));
  document.body.classList.add('no-scroll');
  cartDrawer.querySelector('[data-cart-close], .cart-close')?.focus({preventScroll:true});
};
const closeCart = () => {
  const cartDrawer = document.querySelector('[data-cart], .cart');
  const overlay = document.querySelector('[data-overlay], .overlay');
  if (!cartDrawer?.classList.contains('open')) return;
  cartDrawer.classList.remove('open');
  cartDrawer?.setAttribute('aria-hidden', 'true');
  cartDrawer?.setAttribute('inert', '');
  document.querySelectorAll('[data-cart-toggle], .bag-toggle, .floating-bag').forEach(button => button.setAttribute('aria-expanded', 'false'));
  if (!document.querySelector('.product-modal.open') && overlay) {
    overlay.classList.remove('open');
    window.setTimeout(() => { if (!overlay.classList.contains('open')) overlay.hidden = true; }, 320);
  }
  if (!document.querySelector('.product-modal.open')) document.body.classList.remove('no-scroll');
  cartTrigger?.focus({ preventScroll: true });
};
function toast(text) {
  const node = document.querySelector('.toast');
  if (!node) return;
  node.textContent = text;
  node.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('show'), 1900);
}

function modalBenefits(p) {
  const byCategory = {
    'Face Care': ['Supports a simple daily skincare routine', 'Designed for a polished, comfortable finish', 'Easy to pair with complementary face-care products'],
    'Body Care': ['Helps maintain softer, smoother-looking skin', 'Turns everyday body care into a richer ritual', 'Suitable for regular use as directed'],
    'Gift Sets': ['A coordinated routine in one set', 'Ideal for gifting or beginning a new ritual', 'Better value than purchasing each item separately']
  };
  return byCategory[p.category] || ['Thoughtfully selected by Maya’s Secret', 'Simple to include in your beauty routine', 'Personal guidance available on WhatsApp'];
}

function openProductPhoto() {
  const source = document.getElementById('modalMainImage');
  if (!source) return;

  const viewer = document.createElement('dialog');
  viewer.className = 'product-photo-viewer';
  viewer.setAttribute('aria-label', source.alt + ' photo');
  viewer.innerHTML = `
    <header><button type="button" data-photo-zoom aria-pressed="false">Zoom in</button>
      <button type="button" data-photo-close autofocus>Close photo</button></header>
    <div class="product-photo-stage" tabindex="0" aria-label="Product photo. When zoomed, drag or use arrow keys to pan.">
      <img alt="" draggable="false">
    </div>`;
  const stage = viewer.querySelector('.product-photo-stage');
  const image = stage.querySelector('img');
  const zoomButton = viewer.querySelector('[data-photo-zoom]');
  image.src = source.currentSrc || source.src;
  image.alt = source.alt;
  let zoomed = false;
  let offsetX = 0;
  let offsetY = 0;
  let drag = null;

  function move(x, y) {
    const limitX = stage.clientWidth / 2;
    const limitY = stage.clientHeight / 2;
    offsetX = Math.max(-limitX, Math.min(limitX, x));
    offsetY = Math.max(-limitY, Math.min(limitY, y));
    image.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${zoomed ? 2 : 1})`;
  }

  zoomButton.addEventListener('click', () => {
    zoomed = !zoomed;
    stage.classList.toggle('is-zoomed', zoomed);
    zoomButton.setAttribute('aria-pressed', String(zoomed));
    zoomButton.textContent = zoomed ? 'Zoom out' : 'Zoom in';
    move(0, 0);
  });
  stage.addEventListener('pointerdown', event => {
    if (!zoomed || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX - offsetX, y: event.clientY - offsetY };
    stage.setPointerCapture(drag.id);
  });
  stage.addEventListener('pointermove', event => {
    if (drag && event.pointerId === drag.id) move(event.clientX - drag.x, event.clientY - drag.y);
  });
  stage.addEventListener('lostpointercapture', () => { drag = null; });
  stage.addEventListener('keydown', event => {
    const steps = { ArrowLeft: [-32, 0], ArrowRight: [32, 0], ArrowUp: [0, -32], ArrowDown: [0, 32] };
    const step = steps[event.key];
    if (!zoomed || !step) return;
    event.preventDefault();
    move(offsetX + step[0], offsetY + step[1]);
  });
  viewer.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  viewer.querySelector('[data-photo-close]').addEventListener('click', () => viewer.close());
  viewer.addEventListener('close', () => viewer.remove(), { once: true });
  document.body.append(viewer);
  viewer.showModal();
}

function ensureProductModal() {
  if (document.getElementById('productModal')) return;
  document.body.insertAdjacentHTML('beforeend', `<section class="product-modal" id="productModal" role="dialog" aria-modal="true" aria-labelledby="modalProductName" aria-hidden="true">
    <button class="modal-close" id="modalClose" type="button" aria-label="Close product details">×</button>
    <div class="modal-product-media"><div class="modal-product-visual" id="modalVisual"></div><div class="modal-thumbs" id="modalThumbs" aria-label="Additional product images"></div></div>
    <div class="modal-product-copy">
      <p class="eyebrow" id="modalCategory"></p>
      <h2 id="modalProductName"></h2>
      <div class="modal-meta"><strong id="modalPrice"></strong><span id="modalSize"></span></div>
      <p class="modal-description" id="modalDescription"></p>
      <div class="modal-benefits" id="modalBenefits"></div><div class="modal-use" id="modalUseWrap"><strong>How to use</strong><p id="modalUse"></p></div>
      <div class="modal-purchase">
        <div class="modal-qty" aria-label="Quantity selector"><button id="modalMinus" type="button" aria-label="Decrease quantity">−</button><span id="modalQty">1</span><button id="modalPlus" type="button" aria-label="Increase quantity">+</button></div>
        <button class="btn primary" id="modalAdd" type="button">Add to bag</button>
      </div>
      <a class="modal-help" id="modalHelp" target="_blank" rel="noopener">Ask about this product on WhatsApp →</a>
    </div>
  </section>`);
  document.getElementById('modalClose').addEventListener('click', closeProductModal);
  document.getElementById('modalMinus').addEventListener('click', () => { modalQty = Math.max(1, modalQty - 1); document.getElementById('modalQty').textContent = modalQty; });
  document.getElementById('modalPlus').addEventListener('click', () => { modalQty += 1; document.getElementById('modalQty').textContent = modalQty; });
  document.getElementById('modalAdd').addEventListener('click', () => { if (activeProduct) { add(activeProduct.id, modalQty); closeProductModal(); } });
}
let productTrigger;
function openProductModal(id, trigger) {
  activeProduct = products.find(p => p.id === id);
  if (!activeProduct) return;
  productTrigger = trigger;
  ensureProductModal();
  modalQty = 1;
  document.getElementById('modalQty').textContent = '1';
  const images = [...new Set([activeProduct.image, ...(activeProduct.gallery || [])].filter(Boolean))];
  document.getElementById('modalVisual').innerHTML = images.length ? `<button type="button" class="product-art product-photo modal-art modal-photo-button" data-open-product-photo aria-label="Enlarge ${esc(activeProduct.name)} photo"><img id="modalMainImage" src="${esc(images[0])}" alt="${esc(activeProduct.name)}"><span>Enlarge photo</span></button>` : productVisual(activeProduct, 'modal-art');
  const thumbs = document.getElementById('modalThumbs');
  if (thumbs) thumbs.innerHTML = images.length > 1 ? images.map((src,i)=>`<button type="button" class="modal-thumb ${i===0?'active':''}" data-modal-image="${esc(src)}"><img src="${esc(src)}" alt="${esc(activeProduct.name)} view ${i+1}"></button>`).join('') : '';
  document.getElementById('modalCategory').textContent = activeProduct.category;
  document.getElementById('modalProductName').textContent = activeProduct.name;
  document.getElementById('modalPrice').textContent = money(activeProduct.price);
  document.getElementById('modalSize').textContent = activeProduct.size || '';
  document.getElementById('modalDescription').textContent = activeProduct.desc || 'A thoughtfully selected Maya’s Secret beauty essential created to elevate your everyday routine.';
  const benefits = Array.isArray(activeProduct.benefits) && activeProduct.benefits.length ? activeProduct.benefits : modalBenefits(activeProduct);
  document.getElementById('modalBenefits').innerHTML = benefits.map(item => `<div><span>✓</span><p>${esc(item)}</p></div>`).join('');
  document.getElementById('modalUse').textContent = activeProduct.use || 'Use as directed. Contact Maya’s Secret for personalised product guidance.';
  document.getElementById('modalUseWrap').hidden = false;
  const addButton=document.getElementById('modalAdd'); addButton.disabled=activeProduct.status==='soldout'; addButton.textContent=activeProduct.status==='soldout'?'Sold out':'Add to bag';
  document.getElementById('modalHelp').href = `https://wa.me/2348109044321?text=${encodeURIComponent(`Hello Maya's Secret, I would like more information about ${activeProduct.name}.`)}`;
  const modal = document.getElementById('productModal');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  const overlay = document.querySelector('[data-overlay], .overlay'); if (overlay) { overlay.hidden = false; overlay.classList.add('open'); }
  document.body.classList.add('no-scroll');
  document.getElementById('modalClose').focus();
}
function closeProductModal() {
  const modal = document.getElementById('productModal');
  if (!modal?.classList.contains('open')) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.cart.open')) {
    const overlay = document.querySelector('[data-overlay], .overlay');
    overlay?.classList.remove('open');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('no-scroll');
  }
  productTrigger?.focus({ preventScroll: true });
}

document.addEventListener('click', e => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const cartToggle = target.closest('[data-cart-toggle], .bag-toggle, .floating-bag');
  if (cartToggle) { e.preventDefault(); e.stopPropagation(); openCart(cartToggle); return; }

  const cartClose = target.closest('[data-cart-close], .cart-close');
  if (cartClose) { e.preventDefault(); e.stopPropagation(); closeCart(); return; }

  const checkoutButton = target.closest('[data-checkout], .checkout');
  if (checkoutButton) {
    e.preventDefault(); e.stopPropagation();
    if (!cart.length) { toast('Your bag is empty'); return; }
    window.location.assign('checkout.html');
    return;
  }

  const view = target.closest('[data-view]');
  if (view) { e.preventDefault(); openProductModal(view.dataset.view, view); return; }
  if (target.closest('[data-open-product-photo]')) { openProductPhoto(); return; }
  const thumb = target.closest('[data-modal-image]');
  if (thumb) { e.preventDefault(); const img=document.getElementById('modalMainImage'); if(img) img.src=thumb.dataset.modalImage; document.querySelectorAll('.modal-thumb').forEach(x=>x.classList.remove('active')); thumb.classList.add('active'); return; }
  const addButton = target.closest('[data-add]');
  if (addButton) { e.preventDefault(); const p=products.find(x=>x.id===addButton.dataset.add); if(p?.status==='soldout'){ toast('This product is currently sold out'); return; } add(addButton.dataset.add); return; }
  const plus = target.closest('[data-plus]');
  if (plus) { e.preventDefault(); e.stopPropagation(); change(plus.dataset.plus, 1); return; }
  const minus = target.closest('[data-minus]');
  if (minus) { e.preventDefault(); e.stopPropagation(); change(minus.dataset.minus, -1); return; }
  const remove = target.closest('[data-remove]');
  if (remove) { e.preventDefault(); e.stopPropagation(); cart = cart.filter(x => x.id !== remove.dataset.remove); saveCart(); toast('Product removed from your bag'); return; }
});
document.querySelector('[data-overlay], .overlay')?.addEventListener('click', () => { closeCart(); closeProductModal(); });
const menuToggle = document.querySelector('[data-menu-toggle]');
const navigation = document.querySelector('[data-navigation]');
function setNavigationOpen(open) {
  navigation?.classList.toggle('open', open);
  menuToggle?.setAttribute('aria-expanded', String(open));
  menuToggle?.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
menuToggle?.addEventListener('click', () => setNavigationOpen(menuToggle.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', event => {
  if (menuToggle?.getAttribute('aria-expanded') === 'true' && !event.target.closest('[data-site-header]')) {
    setNavigationOpen(false);
  }
});

function renderCheckout() {
  const list = document.querySelector('#checkoutItems');
  if (!list) return;
  const empty = document.querySelector('#checkoutEmpty');
  const content = document.querySelector('#checkoutContent');
  content?.setAttribute('aria-busy', 'false');
  const validItems = cart.map(i => ({...i, product: products.find(p => p.id === i.id)})).filter(i => i.product);
  if (!validItems.length) {
    if (empty) empty.hidden = false;
    if (content) content.hidden = true;
    return;
  }
  if (empty) empty.hidden = true;
  if (content) content.hidden = false;
  list.innerHTML = validItems.map(i => `<article class="checkout-item">${productVisual(i.product, 'checkout-thumb')}<div><p>${esc(i.product.category)}</p><h3>${esc(i.product.name)}</h3><span>${esc(i.product.size || '')}</span><div class="qty"><button data-minus="${esc(i.product.id)}" type="button" aria-label="Decrease quantity of ${esc(i.product.name)}">−</button><span>${i.qty}</span><button data-plus="${esc(i.product.id)}" type="button" aria-label="Increase quantity of ${esc(i.product.name)}">+</button></div></div><strong>${money(i.product.price * i.qty)}</strong><button class="remove" data-remove="${esc(i.product.id)}" type="button" aria-label="Remove ${esc(i.product.name)}">×</button></article>`).join('');
  const subtotal = validItems.reduce((sum, i) => sum + i.product.price * i.qty, 0);
  refreshCheckoutReward(subtotal);
}

let activeLaunchCoupon = null;
let pendingHuntOrder = null;
const huntCodes = new Set(['GLOW10', 'SECRET15', 'SPA20', 'MAYAVIP25']);
const checkoutForm = document.querySelector('#checkoutForm');
const couponInput = document.querySelector('#launchCoupon');
const couponStatus = document.querySelector('[data-coupon-status]');
function calculateLaunchDiscount(total) {
  return activeLaunchCoupon ? Math.round(total * activeLaunchCoupon.percent) / 100 : 0;
}
function refreshCheckoutReward(subtotal = cart.reduce((sum, item) => {
  const product = products.find(product => product.id === item.id);
  return sum + (product ? product.price * item.qty : 0);
}, 0)) {
  const discount = calculateLaunchDiscount(subtotal);
  document.querySelectorAll('[data-checkout-subtotal]').forEach(el => el.textContent = money(subtotal));
  document.querySelectorAll('[data-checkout-total]').forEach(el => el.textContent = money(subtotal - discount));
  const row = document.querySelector('[data-launch-discount-row]');
  if (row) {
    row.hidden = !discount;
    row.querySelector('[data-launch-discount]').textContent = '− ' + money(discount);
  }
}
function applyCheckoutCoupon() {
  const code = window.MayaLaunch?.clean(couponInput?.value);
  const reward = window.MayaLaunch?.find(code);
  activeLaunchCoupon = reward ? { ...reward, code } : null;
  if (couponStatus) {
    couponStatus.classList.toggle('success', Boolean(reward));
    couponStatus.textContent = reward ? `${reward.label} applied.` : window.MayaLaunch?.isExpired(code) ? 'The December Hunt has ended. Clear the code to continue without a discount.' : 'Enter a valid promo code.';
  }
  refreshCheckoutReward();
  return Boolean(reward);
}
document.querySelector('[data-apply-coupon]')?.addEventListener('click', applyCheckoutCoupon);
function clearCheckoutCoupon() {
  activeLaunchCoupon = null;
  couponStatus?.classList.remove('success');
  if (couponStatus) couponStatus.textContent = 'One promo code per order. Delivery is excluded. December Hunt offers are limited to one confirmed redemption per WhatsApp number.';
  refreshCheckoutReward();
}
couponInput?.addEventListener('input', clearCheckoutCoupon);
couponInput?.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  applyCheckoutCoupon();
});
checkoutForm?.addEventListener('submit', async e => {
  e.preventDefault();
  if (!cart.length) { toast('Your bag is empty'); return; }
  if (!checkoutForm.reportValidity()) return;
  if(activeLaunchCoupon && window.MayaLaunch?.isExpired(activeLaunchCoupon.code)){applyCheckoutCoupon();couponInput.focus();return;}
  if (couponInput?.value.trim() && !activeLaunchCoupon && !applyCheckoutCoupon()) {
    couponInput.focus();
    return;
  }

  const checkoutAlert = checkoutForm.querySelector('[data-checkout-alert]');
  if (checkoutAlert) checkoutAlert.hidden = true;
  const submitButton = checkoutForm.querySelector('[data-checkout-submit]');
  const originalLabel = submitButton?.textContent;
  if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Preparing order…'; }

  const whatsappWindow = window.open('', '_blank');
  const form = new FormData(checkoutForm);
  const validItems = cart.map(i => ({...i, product: products.find(x => x.id === i.id)})).filter(i => i.product);
  if (!validItems.length) {
    whatsappWindow?.close();
    toast('The products in your bag are no longer available. Please add them again.');
    if (submitButton) { submitButton.disabled = false; submitButton.textContent = originalLabel; }
    return;
  }

  const subtotal = validItems.reduce((sum, i) => sum + i.product.price * i.qty, 0);
  const discount = calculateLaunchDiscount(subtotal);
  const total = Math.max(0, subtotal - discount);
  const fulfilment = form.get('fulfilment');
  const orderReference = 'MS-' + Date.now().toString(36).toUpperCase();
  const order = {
    reference: orderReference,
    customerName: String(form.get('name') || '').trim(),
    customerPhone: String(form.get('phone') || '').trim(),
    customer: { name: String(form.get('name') || '').trim(), phone: String(form.get('phone') || '').trim() },
    fulfilment,
    address: fulfilment === 'Delivery' ? String(form.get('address') || '').trim() : '',
    notes: String(form.get('notes') || '').trim(),
    items: validItems.map(i => ({ id:i.product.id, name:i.product.name, price:Number(i.product.price), qty:i.qty, quantity:i.qty, subtotal:Number(i.product.price)*i.qty })),
    subtotal,
    discount,
    couponCode: activeLaunchCoupon?.code || '',
    couponPercent: activeLaunchCoupon?.percent || 0,
    total,
    grandTotal: total,
    status: 'Pending',
    paymentStatus: 'Unpaid',
    source: 'Website checkout',
    createdAt: new Date().toISOString()
  };

  const isHuntOrder = huntCodes.has(order.couponCode);
  if (isHuntOrder) {
    const key = JSON.stringify([order.couponCode, order.customer, order.items, order.fulfilment, order.address, order.notes]);
    if (pendingHuntOrder?.key !== key) {
      pendingHuntOrder = { key, reference: 'MS-' + crypto.randomUUID() };
    }
    order.reference = pendingHuntOrder.reference;
  }

  let savedToCloud = false;
  try {
    const cloud = window.BusinessCloud || window.MayaCloud;
    if (cloud?.saveOrder) {
      if (typeof cloud.init === 'function') await cloud.init();
      const response = await cloud.saveOrder(order);
      if (response?.success === false) {
        const error = new Error(response.error || response.message || 'Order was rejected by the cloud service');
        error.code = response.code;
        throw error;
      }
      if (isHuntOrder && response?.order?.huntRedemption?.state !== 'reserved') {
        throw new Error('The Hunt reservation could not be verified.');
      }
      savedToCloud = true;
    } else {
      throw new Error('Cloud order service unavailable');
    }
  } catch (error) {
    if (isHuntOrder || error.code === 'ORDER_PRICING_INVALID') {
      if (error.code === 'ORDER_PRICING_INVALID') pendingHuntOrder = null;
      whatsappWindow?.close();
      if (submitButton) { submitButton.disabled = false; submitButton.textContent = originalLabel; }
      if (checkoutAlert) {
        checkoutAlert.textContent = error.code === 'ORDER_PRICING_INVALID'
          ? error.message
          : 'We could not reserve your Hunt discount. Please retry, or remove the code to order without it.';
        checkoutAlert.hidden = false;
      }
      return;
    }
    console.warn('Order could not be saved to cloud; preserving a local recovery copy.', error);
    try {
      const pending = JSON.parse(localStorage.getItem('mayaPendingOrders') || '[]');
      pending.push(order);
      localStorage.setItem('mayaPendingOrders', JSON.stringify(pending.slice(-50)));
    } catch (_) {}
  }

  const lines = validItems.map(i => `• ${i.product.name} × ${i.qty} — ${money(i.product.price * i.qty)}`).join('\n');
  const address = fulfilment === 'Delivery' ? `\nDelivery address: ${order.address || 'Not supplied'}` : '';
  const message = `Hello Maya's Secret, I would like to place this order:

Order reference: ${order.reference}

${lines}

Subtotal: ${money(subtotal)}
Launch reward: ${discount ? '− ' + money(discount) + ' (' + order.couponCode + ')' : 'None'}
Estimated total: ${money(total)}

Customer: ${order.customerName}
Phone: ${order.customerPhone}
Order method: ${fulfilment}${address}
Notes: ${order.notes || 'None'}

Please confirm availability, final delivery fee and payment details.`;
  const whatsappUrl = `https://wa.me/2348109044321?text=${encodeURIComponent(message)}`;
  lastCheckoutWhatsAppUrl = whatsappUrl;

  if (whatsappWindow) {
    whatsappWindow.opener = null;
    whatsappWindow.location.href = whatsappUrl;
  } else {
    window.location.href = whatsappUrl;
  }

  pendingHuntOrder = null;
  cart = [];
  saveCart();
  checkoutForm.reset();
  clearCheckoutCoupon();
  const success = document.querySelector('[data-checkout-success]');
  const content = document.querySelector('[data-checkout-content]');
  const emptyState = document.querySelector('[data-checkout-empty]');
  const reference = document.querySelector('[data-order-reference]');
  if (content) content.hidden = true;
  if (emptyState) emptyState.hidden = true;
  if (reference) reference.textContent = order.reference;
  if (success) success.hidden = false;
  toast(savedToCloud ? 'Order recorded and opened in WhatsApp' : 'Order opened in WhatsApp and saved on this device');
  if (submitButton) { submitButton.disabled = false; submitButton.textContent = originalLabel; }
});

document.querySelector('[data-open-whatsapp]')?.addEventListener('click', () => {
  if (lastCheckoutWhatsAppUrl) window.open(lastCheckoutWhatsAppUrl, '_blank', 'noopener');
});

document.querySelectorAll('input[name="fulfilment"]').forEach(input => input.addEventListener('change', () => {
  const wrap = document.querySelector('#addressWrap');
  const address = document.querySelector('#checkoutAddress');
  const delivery = input.checked && input.value === 'Delivery';
  if (wrap) wrap.hidden = !delivery;
  if (address) address.required = delivery;
}));
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (document.querySelector('.product-modal.open')) closeProductModal();
  else if (document.querySelector('.cart.open')) closeCart();
  else if (menuToggle?.getAttribute('aria-expanded') === 'true') {
    setNavigationOpen(false);
    menuToggle.focus();
  }
});

const categoryFilters = [...document.querySelectorAll('[data-filter]')];
const requestedCategory = new URLSearchParams(location.search).get('category');
let filter = categoryFilters.some(button => button.dataset.filter === requestedCategory) ? requestedCategory : 'All';
const apply = () => {
  let list = products.filter(p => filter === 'All' || p.category === filter);
  const q = document.querySelector('#shopSearch')?.value.toLowerCase().trim();
  if (q) list = list.filter(p => (`${p.name} ${p.category} ${p.desc || ''}`).toLowerCase().includes(q));
  const sort = document.querySelector('#shopSort')?.value;
  if (sort === 'low') list.sort((a, b) => a.price - b.price);
  if (sort === 'high') list.sort((a, b) => b.price - a.price);
  if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  renderShop(list);
};
function updateCategoryControls() {
  categoryFilters.forEach(button => {
    const selected = button.dataset.filter === filter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}
categoryFilters.forEach(button => button.addEventListener('click', () => {
  filter = button.dataset.filter;
  updateCategoryControls();
  apply();
}));
updateCategoryControls();

const marquee = document.querySelector('.category-marquee');
if (marquee) {
  const group = marquee.querySelector('.category-marquee__group');
  const duplicate = group.cloneNode(true);
  duplicate.setAttribute('aria-hidden', 'true');
  duplicate.querySelectorAll('a').forEach(link => link.tabIndex = -1);
  group.after(duplicate);
  const toggle = marquee.querySelector('[data-marquee-toggle]');
  toggle.hidden = false;
  marquee.classList.add('is-animated');

  toggle.addEventListener('click', () => {
    const paused = marquee.classList.toggle('is-paused');
    toggle.setAttribute('aria-label', paused ? 'Play category movement' : 'Pause category movement');
    toggle.querySelector('path').setAttribute('d', paused ? 'M9 5l11 7-11 7z' : 'M8 5v14m8-14v14');
  });
  marquee.addEventListener('click', event => {
    const link = event.target.closest('[data-marquee-category]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    filter = link.dataset.marqueeCategory;
    const search = document.querySelector('#shopSearch');
    if (search) search.value = '';
    updateCategoryControls();
    apply();
    history.replaceState(null, '', link.href);
    const heading = document.getElementById('catalogue-title');
    heading?.focus({ preventScroll: true });
    document.getElementById('catalogue')?.scrollIntoView({ block: 'start' });
  });
}

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const sections = document.querySelectorAll('main > .section, main > .split, main > .home-proof, main > .contact-cta');
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('section-entered');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.05 });
  sections.forEach(section => observer.observe(section));
}
document.querySelector('#shopSearch')?.addEventListener('input', apply);
document.querySelector('#shopSort')?.addEventListener('change', apply);
document.querySelector('#contactForm')?.addEventListener('submit', e => {
  e.preventDefault();
  const text = `Hello Maya's Secret,\n\nName: ${contactName.value}\nContact: ${contactReach.value}\nInterest: ${contactTopic.value}\nMessage: ${contactMessage.value}`;
  window.open(`https://wa.me/2348109044321?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
});

function renderAllProductViews(){
  renderFeatured();
  apply();
  drawCart();
  renderCheckout();
}
async function initialiseCloudCatalogue() {
  renderAllProductViews();

  if (!window.MayaCloud) {
    document.documentElement.dataset.catalogue = "offline";
    return;
  }

  try {
    if (typeof window.MayaCloud.init === "function") {
      await window.MayaCloud.init();
    }

    const response = await window.MayaCloud.getProducts();

    const cloudProducts = Array.isArray(response)
      ? response
      : Array.isArray(response?.products)
        ? response.products
        : Array.isArray(response?.data)
          ? response.data
          : [];

    if (cloudProducts.length) {
      products = cloudProducts
        .filter(product => {
          const status = String(product.status || "available").toLowerCase();

          return (
            status !== "deleted" &&
            status !== "inactive" &&
            status !== "hidden"
          );
        })
        .map(product => ({
          ...product,
          id: String(
            product.id ||
            product.productId ||
            product.name ||
            Date.now()
          ),
          name: String(product.name || "Unnamed Product"),
          category: String(product.category || "Beauty"),
          price: Number(product.price || 0),
          image: String(
            product.image ||
            product.imageUrl ||
            product.photo ||
            "assets/mayas-logo.webp"
          ),
          gallery: Array.isArray(product.gallery)
            ? product.gallery
            : [],
          benefits: Array.isArray(product.benefits)
            ? product.benefits
            : [],
          featured:
            product.featured === true ||
            String(product.featured).toLowerCase() === "true"
        }));

      renderAllProductViews();

      document.documentElement.dataset.catalogue = "cloud";

      console.log(
        `Loaded ${products.length} products from the admin cloud catalogue.`
      );
    } else {
      document.documentElement.dataset.catalogue = "empty";

      console.warn(
        "The cloud connection worked, but no products were returned."
      );
    }
  } catch (error) {
    console.warn(
      "Cloud catalogue unavailable; using bundled catalogue.",
      error
    );

    document.documentElement.dataset.catalogue = "offline";
  }
}
ensureProductModal();
drawCart();
initialiseCloudCatalogue();
