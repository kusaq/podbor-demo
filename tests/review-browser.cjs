const fs=require('fs'),path=require('path'),http=require('http'),os=require('os'),assert=require('assert'),{randomUUID}=require('crypto'),{chromium}=require('playwright');
const root=process.env.PODBOR_SOURCE||path.resolve(__dirname,'..'),output=fs.mkdtempSync(path.join(os.tmpdir(),'podbor-crm-'));
const users=new Map([
 ['100000001',{tg_id:100000001,name:'Администратор',role:'admin',active:true,company_id:'a',created_at:new Date().toISOString()}],
 ['100000002',{tg_id:100000002,name:'Первый менеджер',role:'manager',active:true,company_id:'a'}],
 ['100000003',{tg_id:100000003,name:'Второй менеджер',role:'manager',active:true,company_id:'a'}]
]);const sessions=new Map([['a'.repeat(64),'100000001'],['b'.repeat(64),'100000002'],['c'.repeat(64),'100000003']]);
const options=new Map(),offers=new Map();let settings={revision:1,dealer:{name:'',inn:'',phone:'',address:''},pricing:{median_enabled:true,median_pct:5,margin_enabled:true,margin_pct:3},exchange:{mode:'percent',percent:2,add:0,fixed:1},valid_days:7,letterhead_id:null};
const rows=new Map(),activity=new Map(),errors=[];let server,browser;
const me=id=>users.get(String(id));
async function setup(page,mode){
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 if(mode==='mobile')await page.addInitScript(()=>{window.Telegram={WebApp:{initData:'fake:100000001',initDataUnsafe:{user:{id:100000001}},ready(){},expand(){}}}});
 if(mode==='manager')await page.addInitScript(()=>sessionStorage.setItem('podbor-desktop-session',JSON.stringify({token:'b'.repeat(64)})));
 await page.route('https://telegram.org/**',r=>r.fulfill({status:200,body:''}));await page.route('https://fonts.googleapis.com/**',r=>r.abort());
 await page.route('**/functions/v1/api',async route=>{const b=route.request().postDataJSON();const p=b.payload||{};let id=sessions.get(b.desktopSession)||String(b.initData||'').split(':')[1],u=me(id),out={},status=200;
 if(b.action==='desktop.exchange'){if(p.code==='2345-6789-ABCD')out={sessionToken:'a'.repeat(64),expiresAt:new Date(Date.now()+3600000).toISOString()};else{status=401;out={error:'desktop_bad_code'}}}
 else if(!u||!u.active){status=403;out={error:'no_access'}}
 else if(b.action==='me')out={me:u,mocks:[]};
 else if(b.action==='desktop.logout'){sessions.delete(b.desktopSession);out={ok:true}}
 else if(b.action==='desktop.code')out={code:'2345-6789-ABCD',expiresAt:new Date(Date.now()+300000).toISOString()};
 else if(b.action==='users.list')out={users:[...users.values()].filter(x=>x.company_id===u.company_id)};
 else if(b.action==='users.save'){const value={...me(p.orig),tg_id:Number(p.tg_id),name:p.name,role:p.role,active:p.active,company_id:u.company_id,created_at:new Date().toISOString()};users.set(String(value.tg_id),value);out={user:value}}
 else if(b.action==='users.delete'){users.delete(String(p.tg_id));rows.forEach(r=>{if(String(r.assigned_to)===String(p.tg_id))r.assigned_to=null});out={ok:true}}
 else if(b.action.startsWith('backend.')){
  const action=b.action.slice(8),record=rows.get(p.request_id);
  const evalOption=o=>{const margin=(o.client_price-o.total_cost)/o.purchase_rub*100;const need=settings.pricing.median_enabled&&(!o.market_median||o.client_price<o.market_median*(1-settings.pricing.median_pct/100))||settings.pricing.margin_enabled&&margin<settings.pricing.margin_pct;return {margin_pct:margin,reasons:need?['Требуется проверка цены']:[],needs_approval:need,can_send:!o.archived&&(!need||o.approval==='approved')}};
  if(action==='settings.get')out={settings};
  else if(action==='settings.save'){settings={...p,revision:settings.revision+1};out={settings};}
  else if(action==='request.get')out={options:[...options.values()].filter(o=>o.request_id===p.request_id).map(o=>({...o,evaluation:evalOption(o)})),offers:[...offers.values()].filter(o=>o.request_id===p.request_id),offer_count:offers.size,settings};
  else if(action==='option.save'){const cost=Number(p.input.purchase)+Number(p.input.logistics)+Number(p.input.commission);if(p.client_price<cost){status=400;out={error:'backend_price_below_cost'}}else{const old=options.get(p.id),o={...p,id:p.id||randomUUID(),version:(old?.version||0)+1,approval:'none',archived:false,total_cost:cost,purchase_rub:p.input.purchase,calculation:{effective_rate:1},evaluation:{}};options.set(o.id,o);out={option:o,evaluation:evalOption(o)}}}
  else if(action==='option.review'){const o=options.get(p.id);o.approval=p.decision==='requested'?'pending':p.decision;o.version++;out={option:o,evaluation:evalOption(o)}}
  else if(action==='option.archive'){const o=options.get(p.id);o.archived=p.archived;o.version++;out={option:o};}
  else if(action==='offer.create'){const selected=p.option_ids.map(id=>options.get(id));if(selected.some(o=>!evalOption(o).can_send)){status=400;out={error:'backend_approval_required'}}else{const o={id:randomUUID(),request_id:p.request_id,number:offers.size+1,created_at:new Date().toISOString(),model:{createdAt:new Date().toISOString(),validUntil:new Date(Date.now()+604800000).toISOString(),client:record.client_name,manager:u.name,dealer:settings.dealer,cars:selected.map(o=>({title:o.title,description:o.description,price:o.client_price,term:o.term}))},letterhead_id:null};offers.set(o.id,o);out={offer:o}}}
  else if(action==='offer.get')out={offer:offers.get(p.id)};
  else if(action==='offer.sent'){const f=offers.get(p.id);f.sent_at=new Date().toISOString();const r=rows.get(f.request_id);r.status='think';r.version++;out={offer:f};}
 }
 else if(b.action==='workflow.incoming'){
  const items=[...options.values()].map(o=>({...o,kind:'price',stage:o.approval==='pending'?'pending':'review',source:o.source_name,
   client_name:rows.get(o.request_id).client_name,model:rows.get(o.request_id).model,amount:o.client_price,currency:'RUB'}));
  out={items,total:items.length};
 }
 else if(b.action==='workflow.inbox')out={manager_flow:true,threads:[],listings:[]};
 else if(b.action==='workspace.get')out={state:null,revision:0};
 else if(b.action==='workspace.save')out={revision:Number(p.revision)+1};
 else if(b.action==='crm.import')out={imported:0};
 else if(b.action==='crm.list'){
  let base=[...rows.values()].filter(r=>r.company_id===u.company_id&&(u.role!=='manager'||String(r.assigned_to)===String(u.tg_id))&&(p.archived?!!r.archived_at:!r.archived_at));const summary={total:base.length,search:base.filter(r=>r.status==='search').length,think:base.filter(r=>r.status==='think').length,lost:base.filter(r=>r.status==='lost').length,won:base.filter(r=>r.status==='won').length,unassigned:base.filter(r=>!r.assigned_to).length,overdue:base.filter(r=>r.next_contact_at&&new Date(r.next_contact_at)<new Date()&&['search','think'].includes(r.status)).length};
  const workload=[...new Set(base.map(r=>String(r.assigned_to)))].map(k=>({assigned_to:k==='null'?null:Number(k),assigned_name:me(k)?.name,assigned_active:me(k)?.active,total:base.filter(r=>String(r.assigned_to)===k).length,active_count:base.filter(r=>String(r.assigned_to)===k&&['search','think'].includes(r.status)).length}));
  let result=base.filter(r=>(!p.query||(r.client_name+' '+r.phone+' '+r.model).toLowerCase().includes(p.query.toLowerCase()))&&(!p.status||r.status===p.status||p.status==='overdue'&&r.next_contact_at&&new Date(r.next_contact_at)<new Date()&&['search','think'].includes(r.status))&&(!p.assignee||String(r.assigned_to)===String(p.assignee)||p.assignee==='unassigned'&&!r.assigned_to));
  out={requests:result.slice((p.page||0)*100,(p.page||0)*100+100).map(r=>({...r,assigned_name:me(r.assigned_to)?.name,assigned_active:me(r.assigned_to)?.active})),total:result.length,summary,workload};
 }
 else if(b.action==='crm.save'){
  const old=p.id?rows.get(p.id):null,d=p.data;
  if(old&&Number(p.version)!==old.version){status=409;out={error:'crm_conflict'}}
  else if(!old&&[...rows.values()].some(r=>r.phone===d.phone&&['search','think'].includes(r.status)&&!r.archived_at)){status=409;out={error:'crm_duplicate'}}
  else{const record={id:p.id||randomUUID(),version:(old?.version||0)+1,company_id:u.company_id,status:'search',reasons:[],note:'',main_reason:'',...old,...d,phone:String(d.phone||old?.phone).replace(/\D/g,''),created_at:old?.created_at||new Date().toISOString(),updated_at:new Date().toISOString()};if(!('assigned_to' in d)&&!old)record.assigned_to=u.tg_id;if('archived'in d)record.archived_at=d.archived?new Date().toISOString():null;rows.set(record.id,record);out={request:record};const list=activity.get(record.id)||[];list.unshift({kind:old?'updated':'created',actor_name:u.name,created_at:new Date().toISOString(),data:{status:record.status,from_status:old?.status,assigned_to:record.assigned_to,from_assigned_to:old?.assigned_to}});activity.set(record.id,list)}
 }
 else if(b.action==='crm.detail')out={request:rows.get(p.id),activity:activity.get(p.id)||[]};
 else if(b.action==='crm.comment'){const item={kind:'comment',data:{text:p.text},actor_name:u.name,created_at:new Date().toISOString()};activity.get(p.id).unshift(item);out={activity:item}}
 return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(out)});
 });
}
(async()=>{
 server=http.createServer((req,res)=>{let file=path.join(root,decodeURIComponent(req.url.split('?')[0]));if(req.url.split('?')[0]==='/')file=path.join(root,'index.html');if(!file.startsWith(root+'/')){res.writeHead(403).end();return}try{const bytes=fs.readFileSync(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');res.end(bytes)}catch{res.writeHead(404).end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;

 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:390,height:844}});await setup(page,'mobile');
 const request1=randomUUID(),request2=randomUUID();
 for(const [id,model,assigned] of [[request1,'Toyota проверка','100000002'],[request2,'Kia проверка','100000003']]){rows.set(id,{id,company_id:'a',client_name:'Клиент '+model,phone:'79991234567',model,budget:4500000,status:'search',reasons:[],version:1,assigned_to:assigned,created_at:new Date().toISOString(),updated_at:new Date().toISOString()});activity.set(id,[]);for(let i=0;i<4;i++){const optionId=randomUUID();options.set(optionId,{id:optionId,request_id:id,title:model+' вариант '+i,description:'Описание автомобиля для проверки',source_name:'Поставщик +7 999 123-45-67',total_cost:1000000,client_price:1200000,purchase_rub:1000000,calculation:{effective_rate:1},approval:'none',archived:false});}}
 await page.goto(url+'/');await page.locator('[data-a="viewCabinet"][data-v="owner"]').click();await page.getByText('Toyota проверка',{exact:true}).waitFor();await page.locator('[data-a="tab"][data-v="feedback"]').click();await page.screenshot({path:path.join(output,process.env.BASELINE?'before-clients.png':'after-clients.png'),fullPage:true});
 if(process.env.BASELINE){console.log('BEFORE',output);return;}
 assert.equal(await page.locator('.client-call').count(),2);assert.equal(await page.locator('.client-call').first().getAttribute('href'),'tel:+79991234567');assert(await page.locator('.client-row').first().innerText().then(x=>x.includes('Менеджер')));
 await page.locator('[data-a="cabinets"]').first().click();await page.locator('[data-a="viewCabinet"][data-v="manager"]').click();assert.deepEqual(await page.locator('.tabs .tab').evaluateAll(a=>a.map(x=>x.getAttribute('aria-label'))),['Запросы','Клиенты','Входящие','Профиль']);
 await page.getByRole('button',{name:'Входящие',exact:true}).click();
 const offer=page.locator('.incoming-card').filter({hasText:'Toyota проверка вариант 2'});
 await offer.waitFor();assert.equal(await page.locator('.incoming-card').count(),8);
 await page.screenshot({path:path.join(output,'after-incoming.png'),fullPage:true});
 await offer.click();const priceCard=page.locator('article.domain-box');
 await priceCard.getByText('Toyota проверка вариант 2',{exact:true}).waitFor();
 assert.equal(await priceCard.count(),1);
 await priceCard.getByRole('button',{name:'Запросить подтверждение'}).click();
 await priceCard.getByText('Ждёт решения').waitFor();
 await page.locator('[data-a="back"]').click();await offer.getByText('Цена на согласовании').waitFor();
 await page.locator('[data-a="tab"][data-v="list"]').click();await page.locator('[data-a="goLead"]').click();assert.equal(await page.locator('#fp').inputValue(),'+7');assert.equal(await page.locator('[aria-required="true"]').count(),4);await page.locator('#fp').fill('89991234567');assert.equal(await page.locator('#fp').inputValue(),'+7 999 123 45 67');await page.locator('#fp').fill('9991234567');assert.equal(await page.locator('#fp').inputValue(),'+7 999 123 45 67');await page.locator('#fp').fill('+7 (999) 123-45-67');assert.equal(await page.locator('#fp').inputValue(),'+7 999 123 45 67');await page.screenshot({path:path.join(output,'after-lead.png'),fullPage:true});
 await page.locator('[data-a="back"]').click();await page.setViewportSize({width:390,height:600});assert.equal(await page.locator('[data-a="examples"]').count(),0);await page.locator('[data-a="cabinets"]').first().click();await page.locator('[data-a="viewCabinet"][data-v="owner"]').click();await page.locator('[data-a="examples"][data-v="demo"]').click();await page.locator('[data-a="openCard"]').click();await page.locator('[data-a="pick"][data-v="s1"]').click();await page.locator('[data-a="toClient"]').click();await page.locator('[data-a="sendMode"][data-v="kp"]').click();await page.locator('.scroll').evaluate(el=>el.scrollTop=el.scrollHeight);const before=await page.locator('.scroll').evaluate(el=>el.scrollTop);assert(before>0);await page.locator('[data-a="saveOfferVersion"]').click();assert(await page.locator('.scroll').evaluate(el=>el.scrollTop)>before-100);await page.locator('[data-a="markSent"]').click();await page.locator('[data-a="goLead"]').waitFor();assert.equal(await page.locator('[data-a="markSent"]').count(),0);assert.deepEqual(errors,[]);console.log('PASS feedback: owner managers, client dial links, incoming offers with persistent price review, required fields, RU phone normalization, scroll and post-send home');console.log('AFTER',output);
})().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(server)server.close()});
