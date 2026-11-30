(function(){
'use strict';
const unveilingCode = 'MAYA20';
const rewards=Object.freeze({
  [unveilingCode]: {percent:20,label:'20% unveiling discount'},
  GLOW10:{percent:10,label:'10% launch reward',source:'Home'},
  SECRET15:{percent:15,label:'15% beauty reward',source:'Shop'},
  SPA20:{percent:20,label:'20% secret reward',source:'Spa'},
  MAYAVIP25:{percent:25,label:'25% VIP reward',source:'Contact'}
});
function clean(v){return String(v||'').trim().toUpperCase().replace(/\s+/g,'');}
window.MayaLaunch=Object.freeze({version:'7.1.0',rewards,find(code){const key=clean(code); return Object.hasOwn(rewards, key) ? rewards[key] : null;},clean});
document.addEventListener('click',function(e){
 const copy=e.target.closest('[data-copy-reward]'); if(!copy)return;
 const code=copy.getAttribute('data-copy-reward');
 navigator.clipboard?.writeText(code).then(()=>{copy.textContent='Code copied';setTimeout(()=>copy.textContent='Copy code',1800)}).catch(()=>{});
});
const page = document.body.dataset.page;
const sessionKey = 'mayaUnveilingSeen';
if (['home', 'shop', 'spa', 'training', 'contact', 'checkout'].includes(page)) {
  let seen = false;
  try { seen = sessionStorage.getItem(sessionKey) === '1'; } catch (_) {}
  if (!seen) {
    const popup = document.createElement('dialog');
    popup.className = 'unveiling-dialog';
    popup.setAttribute('aria-labelledby', 'unveilingTitle');
    popup.innerHTML = `
      <p class="eyebrow">Website unveiling</p>
      <h2 id="unveilingTitle">Enjoy 20% off skincare</h2>
      <p>Enter this promo code at checkout to take 20% off your product subtotal.</p>
      <p><code class="unveiling-code">${unveilingCode}</code></p>
      <p class="unveiling-terms">Terms and conditions apply. One code per order. Delivery is excluded.</p>
      <div class="unveiling-actions">
        <button type="button" class="btn ghost" data-unveiling-copy>Copy code</button>
        ${page === 'shop' || page === 'checkout' ? '' : '<a class="btn primary" href="shop.html">Shop skincare</a>'}
        <form method="dialog"><button class="btn ghost" autofocus>Close</button></form>
      </div>
      <small data-unveiling-status role="status"></small>`;
    popup.querySelector('[data-unveiling-copy]').addEventListener('click', async () => {
      const status = popup.querySelector('[data-unveiling-status]');
      try {
        await navigator.clipboard.writeText(unveilingCode);
        status.textContent = 'Code copied.';
      } catch (_) {
        status.textContent = `Enter ${unveilingCode} at checkout.`;
      }
    });
    popup.addEventListener('keydown', event => {
      if (event.key === 'Escape') event.stopPropagation();
    });
    document.body.append(popup);
    popup.showModal();
    try { sessionStorage.setItem(sessionKey, '1'); } catch (_) {}
  }
}
const badge=document.createElement('span');badge.className='launch-edition-badge';badge.textContent='v7.0 Stabilized';document.body.appendChild(badge);
})();
