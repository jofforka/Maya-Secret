// Server-backed administration. No shared secret, session flag or token is stored in browser storage.
(function(window, document) {
  'use strict';
  let token = '', expiry = 0, initialized = false, timer;
  const $ = selector => document.querySelector(selector);
  const cloud = () => window.BusinessCloud || window.MayaCloud;
  const active = () => Boolean(token && Date.now() < expiry);
  function show() {
    const authorized = active();
    if ($('#adminLogin')) $('#adminLogin').hidden = authorized;
    if ($('#adminPanel')) $('#adminPanel').hidden = !authorized;
  }
  function event(name) {document.dispatchEvent(new CustomEvent(name));}
  function error(message) { if ($('#loginError')) $('#loginError').textContent = message || ''; }
  function clear() {
    token=''; expiry=0; window.clearTimeout(timer);
    for (const name of ['sessionStorage','localStorage']) {
      try { window[name].removeItem('mayaAdminSession'); } catch (_) {}
    }
    show();
  }
  const Auth = {
    version:'7.4.0',
    getToken(){return active()?token:'';},
    isAuthenticated(){return active();},
    getSession(){return active()?{authenticated:true,expiresAt:expiry}:null;},
    requireAuth(){return active();},
    refresh(){return active();},
    async login(passcode){
      if (!cloud()) return {ok:false,message:'Cloud service unavailable.'};
      try {
        await cloud().init();
        const health=await cloud().health();
        if(health.version!=='7.4.0-secure'||health.adminAuth!=='signed-session-v1')throw Error('The secure backend must be deployed before signing in.');
        const data=await cloud().authLogin(passcode);
        if (data.version!=='7.4.0-secure'||typeof data.token!=='string'||!(data.expiresAt>Date.now())) throw Error('Secure backend deployment is not available.');
        token=data.token; expiry=data.expiresAt;
        timer=window.setTimeout(()=>Auth.logout({reload:true}),Math.max(0,expiry-Date.now()));
        show();event('maya:auth:signed-in');
        return {ok:true};
      } catch (e) {clear();return {ok:false,message:e.code==='ADMIN_AUTH_REQUIRED'?'Invalid admin credentials.':e.message||'Unable to verify secure sign-in.'};}
    },
    logout({reload=true}={}) {clear();event('maya:auth:signed-out');if(reload)window.location.reload();},
    init(){
      if(initialized)return active();initialized=true;clear();
      const form=$('#loginForm'), field=$('#adminPassword'), submit=$('[data-login-submit]');
      form?.addEventListener('submit',async e=>{
        e.preventDefault();e.stopImmediatePropagation();
        if(!field?.value)return error('Enter your admin access key.');
        const key=field.value;field.value='';if(submit)submit.disabled=true;error('');
        try{const result=await Auth.login(key);if(!result.ok){error(result.message);field.focus();}}finally{if(submit)submit.disabled=false;}
      },true);
      $('#togglePassword')?.addEventListener('click',e=>{e.preventDefault();if(!field)return;field.type=field.type==='password'?'text':'password';e.currentTarget.textContent=field.type==='password'?'Show':'Hide';});
      document.addEventListener('click',e=>{if(e.target.closest('#adminLogout,[data-admin-logout],[data-logout],.admin-logout')){e.preventDefault();e.stopImmediatePropagation();Auth.logout({reload:true});}},true);
      return active();
    }
  };
  window.BusinessAuth=window.MayaAuth=Auth;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>Auth.init(),{once:true});else Auth.init();
})(window,document);
