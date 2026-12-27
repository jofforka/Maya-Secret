const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{try{const pathname=decodeURI(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root+path.sep))throw Error('invalid path');const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)]||'application/octet-stream';res.setHeader('Content-Type',type);res.end(fs.readFileSync(file));}catch(e){res.statusCode=404;res.end('Not found')}});
const run=async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.on('console',msg=>{if(['warning','error'].includes(msg.type())&&!msg.text().includes('net::ERR'))console.log('browser:',msg.text().slice(0,250));});page.on('pageerror',e=>console.log('pageerror:',e.message));
 let order={id:'synthetic-order',customerName:'Synthetic buyer',status:'Pending',paymentStatus:'Unpaid',total:10000,items:[],createdAt:'2026-12-27T12:00:00Z'},booking={id:'synthetic-booking',customerName:'Synthetic spa guest',status:'Pending',paymentStatus:'Unpaid',total:20000,services:[],createdAt:'2026-12-27T12:00:00Z'};
 const secret='f'.repeat(64),token='synthetic-session-token',protectedCalls=[],updates=[];
 const product={id:'synthetic-lotion',name:'Synthetic Lotion',category:'Face Care',price:10000,status:'available'};
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin===base)return route.continue();
  if(url.hostname!=='script.google.com')return route.abort();
  const method=route.request().method(),data=method==='POST'?JSON.parse(route.request().postData()||'{}'):Object.fromEntries(url.searchParams),action=data.action;
  const respond=body=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
  if(action==='health'||action==='version') return respond({success:true,version:'7.4.0-secure',adminAuth:'signed-session-v1'});
  if(action==='adminLogin')return respond(data.passcode===secret?{success:true,version:'7.4.0-secure',expiresAt:Date.now()+3600000,token}:{success:false,code:'ADMIN_AUTH_REQUIRED'});
  if(action==='getProducts')return respond({success:true,products:[product]});
  if(action==='getSettings'&&!data.adminToken)return respond({success:true,settings:{businessName:'Maya'}});
  protectedCalls.push({action,method,hasToken:data.adminToken===token});
  if(method!=='POST'||data.adminToken!==token)return respond({success:false,code:'ADMIN_AUTH_REQUIRED',error:'Administrator authentication required.'});
  const paid=[order,booking].filter(r=>r.paymentStatus==='Paid'&&r.status!=='Cancelled').reduce((s,r)=>s+r.total,0);
  if(action==='getDashboard')return respond({success:true,metrics:{paidRevenue:paid,pendingRevenue:30000-paid,commission:paid*0.15,totalOrders:1,totalBookings:1,totalCustomers:0,totalProducts:1},recentOrders:[order],recentBookings:[booking]});
  if(action==='getOrders')return respond({success:true,orders:[order]});
  if(action==='getBookings')return respond({success:true,bookings:[booking]});
  if(action==='getCustomers')return respond({success:true,customers:[]});
  if(action==='getLogs')return respond({success:true,logs:[]});
  if(action==='getSettings')return respond({success:true,settings:{commissionRate:15,currency:'NGN'}});
  if(action==='updateBooking'||action==='updateOrder'){
    const patch=data.booking||data.order;updates.push({action,patch});
    if(action==='updateBooking'){booking={...booking,...patch};return respond({success:true,booking});}
    order={...order,...patch};return respond({success:true,order});
  }
  return respond({success:false,error:'Unexpected synthetic action'});
 });
 // A forged legacy localStorage flag is deliberately ignored.
 await page.addInitScript(()=>{localStorage.setItem('mayaAdminSession','yes');sessionStorage.setItem('mayaAdminSession','yes')});
 await page.goto(base+'/admin.html');await page.locator('#adminLogin').waitFor({state:'visible'});
 assert.equal(await page.locator('#adminPanel').isVisible(),false);assert.equal(protectedCalls.length,0);
 await page.locator('#adminPassword').fill(secret);await page.locator('[data-login-submit]').click();
 await page.locator('#adminPanel').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('[data-metric="pending-sales"]')?.textContent.includes('30,000'));
 assert.equal(await page.locator('[data-metric="paid-sales"]').innerText(),'₦0');
 assert.ok(protectedCalls.length&&protectedCalls.every(x=>x.method==='POST'&&x.hasToken));
 assert.equal(await page.evaluate(()=>[...Object.values(localStorage),...Object.values(sessionStorage)].some(v=>String(v).includes('synthetic-session-token'))),false);
 await page.locator('[data-admin-view="spa-bookings"]').click();await page.locator('[data-transaction-action="confirm-booking"]').waitFor({state:'visible'});
 page.on('dialog',d=>d.accept());
 await page.locator('[data-transaction-action="confirm-booking"]').click();try{await page.waitForFunction(()=>document.querySelector('[data-transaction-row="synthetic-booking"]')?.innerText.toLowerCase().includes('confirmed'),{},{timeout:10000});}catch(e){console.log('Synthetic booking confirmation diagnostics:',{updates,booking,protectedCalls,rows:await page.locator('[data-spa-booking-list]').innerText()});throw e;}
 assert.equal(booking.paymentStatus,'Unpaid');assert.equal(updates.find(x=>x.action==='updateBooking').patch.paymentStatus,undefined);
 await page.locator('[data-transaction-action="mark-booking-paid"]').click();await page.waitForFunction(()=>document.querySelector('[data-transaction-row="synthetic-booking"]')?.innerText.toLowerCase().includes('payment: paid'));
 assert.equal(booking.paymentStatus,'Paid');assert.equal(updates.at(-1).patch.paymentVerified,true);
 await page.locator('[data-admin-view="dashboard"]').click();await page.waitForFunction(()=>document.querySelector('[data-metric="paid-sales"]')?.textContent.includes('20,000'));assert.ok((await page.locator('[data-metric="commission"]').innerText()).includes('3,000'));
 // Smoke the public service routes at representative mobile and desktop sizes.
 for(const width of [390,1280]){
 await page.setViewportSize({width,height:844});
 for(const file of ['index.html','shop.html','spa.html','training.html','contact.html','checkout.html']){
 await page.goto(base+'/'+file);assert.equal(await page.locator('body').isVisible(),true);
 if(await page.locator('#mayaUnveilingDialog[open]').count())await page.getByRole('button',{name:'Close',exact:true}).click();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),file+' overflows '+width);
 }
 }
 console.log('Maya synthetic browser: secure login, no legacy flag or stored token, protected POST, unpaid confirmation, verified payment and commission, six public routes at mobile/desktop.');
 }finally{await browser.close();server.close();}
};
run().catch(e=>{console.error(e);server.close();process.exitCode=1;});
