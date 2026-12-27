const assert=require('node:assert/strict'),{test}=require('node:test'),{readFileSync}=require('node:fs'),{runInNewContext}=require('node:vm'), crypto=require('node:crypto'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=p=>readFileSync(path.join(root,p),'utf8'),backend=read('Code.gs');
const SECRET='a'.repeat(64),UUID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
function fixture(){
 let now=Date.parse('2026-12-27T10:00:00Z'),secret=SECRET,reads=[],writes=[];
 class Clock extends Date{static now(){return now;}}
 const orders=[{id:'o',status:'Pending',paymentStatus:'Unpaid',total:10000}],bookings=[{id:'b',status:'Confirmed',paymentStatus:'Unpaid',total:20000}];
 const ctx={Date:Clock,PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='MAYA_ADMIN_SECRET'?secret:''})},Utilities:{getUuid:()=>UUID,computeHmacSha256Signature:(v,k)=>crypto.createHmac('sha256',k).update(v).digest(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url')},console:{log(){},error(){}},stubReads:c=>{reads.push(c);return c==='Orders'?orders:c==='Bookings'?bookings:c==='Products'?[{id:'p',name:'Test',price:5000,status:'available',wholesaleCost:1000},{id:'draft',name:'Hidden',status:'draft'}]:[]},stubSettings:()=>({commissionRate:15,businessName:'Maya',currency:'NGN',privateKey:'not-public'}),save:(c,r)=>{writes.push(c);return r;}};
 const api=runInNewContext(backend+`
 getAll_=stubReads;getSettings_=stubSettings;json_=x=>x;uniqueId_=p=>p+'-'+Math.random();withOrderLock_=f=>f();upsertLocked_=upsert_=save;upsertCustomerFromRecord_=log_=()=>{};
 ({route:routeRequest_,report:reports_,dashboard:dashboard_,approve:isApprovedOrder_,bookingPaid:isApprovedBooking_,pending:isPendingActive_,guard:guardPaymentTransition_,bookingInput:publicBookingInput_,orderInput:publicOrderInput_,service:MAYA_SPA_SERVICES})
 `,ctx);
 return {...api,orders,bookings,reads,writes,advance:ms=>now+=ms,rotate:v=>secret=v};
}
test('private reads/writes and public GET mutations fail before reading private records',()=>{
 const f=fixture();for(const action of ['getOrders','getBookings','getCustomers','getDashboard','getReports','getLogs','createBackup','saveSettings','saveProduct','deleteProduct','updateBooking','updateOrder','saveCustomer'])for(const method of ['GET','POST'])assert.equal(f.route({action},method).code,'ADMIN_AUTH_REQUIRED',action);
 for(const action of ['saveOrder','saveBooking','adminLogin'])assert.equal(f.route({action},'GET').code,'ADMIN_AUTH_REQUIRED');
 assert.deepEqual(f.reads,[]);assert.deepEqual(f.writes,[]);
});
test('public catalogue and settings expose only allowlisted customer information',()=>{
 const f=fixture(),p=f.route({action:'getProducts'},'GET').products,s=f.route({action:'getSettings'},'GET').settings;
 assert.equal(p.length,1);assert.equal(p[0].id,'p');assert.equal(p[0].wholesaleCost,undefined);assert.equal(s.businessName,'Maya');assert.equal(s.privateKey,undefined);assert.equal(s.commissionRate,undefined);
});
test('server sessions require configured high entropy secret, signed token, POST and expiry',()=>{
 const f=fixture();assert.equal(f.route({action:'adminLogin',passcode:'wrong'},'POST').code,'ADMIN_AUTH_REQUIRED');
 const login=f.route({action:'adminLogin',passcode:SECRET},'POST');assert.equal(login.version,'7.4.0-secure');assert.ok(login.token);assert.notEqual(login.token,SECRET);
 assert.equal(f.route({action:'getOrders',adminToken:login.token},'GET').code,'ADMIN_AUTH_REQUIRED');
 assert.equal(f.route({action:'getOrders',adminToken:login.token+'x'},'POST').code,'ADMIN_AUTH_REQUIRED');
 assert.equal(f.route({action:'getOrders',adminToken:login.token},'POST').orders.length,1);
 f.advance(3600001);assert.equal(f.route({action:'getOrders',adminToken:login.token},'POST').code,'ADMIN_AUTH_REQUIRED');
 f.rotate('');assert.equal(f.route({action:'adminLogin',passcode:SECRET},'POST').code,'ADMIN_AUTH_REQUIRED');
});
test('unpaid and unconfirmed records are not paid; revenue and commission align for both views',()=>{
 const f=fixture();assert.equal(f.dashboard().metrics.paidRevenue,0);assert.equal(f.dashboard().metrics.pendingRevenue,30000);assert.equal(f.report({}).metrics.commissionDue,0);
 f.orders[0].paymentStatus='Paid';
 assert.equal(f.dashboard().metrics.paidRevenue,10000);assert.equal(f.dashboard().metrics.commission,1500);assert.equal(f.dashboard().metrics.pendingRevenue,20000);assert.equal(f.report({}).metrics.commissionDue,1500);
 for(const record of [{status:'Confirmed'},{status:'Completed',paymentStatus:'Unpaid'},{status:'Confirmed',paymentStatus:'Partially Paid'},{status:'Cancelled',paymentStatus:'Paid'},{status:'Refunded',paymentStatus:'Paid'},{status:'Failed',paymentStatus:'Paid'}]){assert.equal(f.approve(record),false);assert.equal(f.bookingPaid(record),false);}
});
test('paid transitions require explicit verified receipt; status updates cannot silently erase paid states',()=>{
 const f=fixture(),prior={status:'Confirmed',paymentStatus:'Unpaid'};
 assert.doesNotThrow(()=>f.guard(prior,{status:'Completed'}));
 assert.throws(()=>f.guard(prior,{paymentStatus:'Paid'}),/actual payment receipt/);
 const change={paymentStatus:'Paid',paymentVerified:true};f.guard(prior,change);assert.ok(change.paidAt);
 assert.throws(()=>f.guard({status:'Confirmed',paymentStatus:'Paid'},{paymentStatus:'Unpaid'}),/reviewed refund/);
 assert.throws(()=>f.guard({status:'Cancelled',paymentStatus:'Unpaid'},{paymentStatus:'Paid',paymentVerified:true}),/active transaction/);
});
test('public order and booking inputs cannot set privileged state or retain supplied IDs',()=>{
 const f=fixture(),o=f.orderInput({id:'old',status:'Completed',paymentStatus:'Paid',paidAt:'fake',customerName:'Synthetic'});assert.notEqual(o.id,'old');assert.equal(o.paymentStatus,'Unpaid');assert.equal(o.status,'Pending');assert.equal(o.paidAt,undefined);
 const service=Object.values(f.service)[0];
 const b=f.bookingInput({id:'old',status:'Confirmed',paymentStatus:'Paid',services:[{id:service.id,price:1}],total:service.price});
 assert.notEqual(b.id,'old');assert.equal(b.status,'Pending');assert.equal(b.paymentStatus,'Unpaid');assert.equal(b.services[0].price,service.price);
 assert.throws(()=>f.bookingInput({services:[{id:service.id}],total:1}),/prices have changed/);
});
test('spa backend exact prices match all current storefront service controls',()=>{
 const f=fixture(),html=read('spa.html'),buttons=html.match(/<button\b[^>]*class="[^"]*spa-choice[^"]*"[^>]*>/g)||[];
 const seen=new Set();for(const b of buttons){const id=/data-id="([^"]+)"/.exec(b)?.[1];if(!id)continue;seen.add(id);const price=Number(/data-price="([^"]+)"/.exec(b)?.[1]);assert.equal(f.service[id].price,price);}
 assert.equal(seen.size,Object.keys(f.service).length);
});
test('browser reporting mirrors payment states and status actions do not auto-pay',()=>{
 const source=read('js/admin-transactions.js'),snippet=source.slice(source.indexOf('  function isPaidOrder'),source.indexOf('  function getOrderItemsText'));
 const ui=runInNewContext(snippet+'\n({paid:isPaidOrder,booking:isApprovedBooking})');
 for(const record of [{status:'Confirmed',paymentStatus:'Unpaid'},{status:'Cancelled',paymentStatus:'Paid'},{status:'Completed',paymentStatus:'Paid'},{status:'Confirmed'}])assert.equal(ui.paid(record),fixture().approve(record));
 const actions=runInNewContext(source.slice(source.indexOf('  const transactionActions ='),source.indexOf('\n  document.addEventListener(',source.indexOf('  const transactionActions =')))+'\ntransactionActions');
 for(const action of ['approve-order','pending-order','confirm-booking','complete-booking','pending-booking'])assert.equal(actions[action].patch().paymentStatus,undefined,action);
 for(const action of ['mark-order-paid','mark-booking-paid'])assert.equal(actions[action].patch().paymentVerified,true);
});
test('expired Hunt rewards not applied, independent MAYA20 remains available',()=>{
 const source=read('js/launch-v6.js'),prefix=source.slice(0,source.indexOf("document.addEventListener('click'"))+'})();';
 function at(time){const window={};class Clock extends Date{static now(){return Date.parse(time);}};runInNewContext(prefix,{window,Date:Clock});return window.MayaLaunch;}
 assert.equal(at('2026-12-31T22:59:59Z').find('GLOW10').percent,10);
 assert.equal(at('2026-12-31T23:00:00Z').find('GLOW10'),null);
 assert.equal(at('2026-12-31T23:00:00Z').find('MAYA20').percent,20);
});
