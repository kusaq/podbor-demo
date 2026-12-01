const fs=require('fs'),vm=require('vm'),assert=require('assert'),{webcrypto,randomUUID}=require('crypto'),{stripTypeScriptTypes}=require('node:module');
(async()=>{
 const {BotEngine,privateUpdate,cleanContact,supplierTemplate,boundedBytes,validateIntent,structuredReply}=await import('../supabase/functions/telegram-bot/core.mjs');
 const rows={app_companies:[{id:'company',operations:{supplier_instruction:'Укажите отдельно цену доставки.',loss_reasons:['Другое'],muted_events:[]}}],app_users:[{tg_id:100,name:'Manager',role:'manager',active:true,company_id:'company'},{tg_id:200,name:'Supplier',role:'supplier',active:true,company_id:'other'}],bot_supplier_profiles:[{user_id:200,active:true,brands:['toyota']}],bot_context:[],bot_jobs:[],bot_proposals:[],bot_outbox:[],bot_messages:[]};const messages=[],background=[],receipts=[];let serve;
 function from(table){let filters=[],op='read',values,one=false;const q={select(){return q},eq(k,v){filters.push(r=>String(r[k])===String(v));return q},contains(k,v){filters.push(r=>v.every(x=>r[k].includes(x)));return q},order(){return q},limit(){return q},insert(v){op='insert';values=v;return q},upsert(v){op='upsert';values=v;return q},update(v){op='update';values=v;return q},single(){one=true;return run()},maybeSingle(){one=true;return run()},then(a,b){return run().then(a,b)}};
 async function run(){const list=rows[table]||=[];let found=list.filter(r=>filters.every(f=>f(r)));if(op==='insert'){if(table==='bot_jobs'&&list.some(r=>r.id===values.id))return {error:{code:'23505'}};if(table==='bot_outbox'&&values.dedupe_key&&list.some(r=>r.dedupe_key===values.dedupe_key))return {error:{code:'23505'}};const value={id:values.id||randomUUID(),state:'pending',attempts:0,...values};list.push(value);found=[value];}if(op==='upsert'){let old=list.find(r=>r.user_id===values.user_id);if(old)Object.assign(old,values);else{old={...values};list.push(old)}found=[old]}if(op==='update')found.forEach(r=>Object.assign(r,values));return {data:one?(found[0]||null):found.map(r=>({...r})),error:null}}return q}
 const audioLease=randomUUID(),queued=[],reviews=[],started=[];
 const db={from,rpc:async(name,args)=>{if(name==='bot_read_audio_ref')return {data:null};
 if(name==='bot_read_start'){
  if(!args.p_new&&!args.p_thread)return {data:{handled:false}};
  started.push(args);if(!args.p_inline){queued.push(args);return {data:{handled:true}}}
  return {data:{handled:true,lease:randomUUID(),source:rows.bot_jobs.find(j=>j.id===args.p_job).transcript||rows.bot_jobs.find(j=>j.id===args.p_job).payload.message.text||'',previous:{},additions:''}};
 }
 if(name==='bot_read_fields')return {data:args.f};
 if(name==='bot_read_finish'){reviews.push(args);return {data:randomUUID()}}
 if(name==='bot_session_audio_ref')return {data:args.p_lease===audioLease&&String(args.p_job)==='3'?'test-ogg':null};if(name==='bot_session_enqueue'){queued.push(args);return {data:true}}if(name==='workflow_bot_model_routes')return {data:rows.bot_supplier_profiles.filter(s=>s.active&&s.brands.includes(args.p_brand))};if(name==='bot_claim_job'){const j=rows.bot_jobs.find(r=>r.state==='pending');if(j){j.state='running';j.attempts++;}return {data:j?{...j}:null,error:null}}if(name==='bot_thread_access')return {data:{thread:{id:args.p_thread,company_id:'company',request_id:'fixture-request',supplier_id:200},manager:100,model:'Toyota Camry'}};if(name==='workflow_receive'){receipts.push(args);return {data:{id:'fixture-message'}};}throw Error('Unexpected RPC '+name)}};
 const config={SUPABASE_URL:'https://unit.invalid',SUPABASE_SERVICE_ROLE_KEY:'not-real',BOT_TOKEN:'123:fake',OPENAI_API_KEY:'not-real',TELEGRAM_WEBHOOK_SECRET:'s'.repeat(40),BOT_WORKER_SECRET:'w'.repeat(40)};
 let webhookUrl='',menu={type:'default'};const registrations=[];
 async function fetchFake(url,options={}){if(url.endsWith('/getChatMenuButton'))return Response.json({ok:true,result:menu});
  if(url.endsWith('/setChatMenuButton')){menu=JSON.parse(options.body).menu_button;return Response.json({ok:true,result:true});}
  if(url.endsWith('/getMe'))return Response.json({ok:true,result:{id:123,username:'sample_bot'}});
  if(url.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:webhookUrl,pending_update_count:2}});
  if(url.endsWith('/setWebhook')){const params=JSON.parse(options.body);registrations.push(params);webhookUrl=params.url;return Response.json({ok:true,result:true});}
  if(url.endsWith('/getFile')&&JSON.parse(options.body).file_id==='test-ogg')return Response.json({ok:true,result:{file_path:'voice/file_1.oga'}});if(url.endsWith('/voice/file_1.oga'))return new Response(new TextEncoder().encode('OggSfixture'));if(url.endsWith('/getFile'))return Response.json({ok:true,result:{file_path:'photos/file_1.jpg'}});if(url.includes('/file/bot'))return new Response(new Uint8Array([255,216,255,1,2]));if(url.endsWith('/audio/transcriptions')){assert(options.body instanceof FormData);return Response.json({text:'Создай заявку Toyota Camry'})}if(url.endsWith('/chat/completions')){const b=JSON.parse(options.body);const content=b.messages[0].content.startsWith('Найди')?{spans:[]}:{action:'create_request',fields:{client_name:'Private client',phone:'89991234567',model:'Camry',brand:'toyota',budget:3500000,generation:'XV70',years:'2021-2023',color:'Белый',trim:'Любая'},text:''};return Response.json({choices:[{message:{content:JSON.stringify(content)}}]})}if(url.endsWith('/sendMessage')){const b=JSON.parse(options.body);messages.push(b);return Response.json({ok:true,result:{message_id:messages.length}})}throw Error('Unexpected network '+url)}
 const {checkSupplierQuote}=await import('../supabase/functions/telegram-bot/supplier-quote.mjs');
 const {readingInstructions}=await import('../supabase/functions/telegram-bot/reading.mjs');
 const {messageTarget}=await import("../supabase/functions/telegram-bot/routing.mjs");
 const globals={messageTarget,readingInstructions,checkSupplierQuote,createClient:()=>db,BotEngine,privateUpdate,cleanContact,supplierTemplate,boundedBytes,validateIntent,structuredReply,btoa,createOffer:()=>{throw Error('PDF not expected')},Deno:{env:{get:k=>config[k]},serve:f=>serve=f},EdgeRuntime:{waitUntil:p=>background.push(p)},crypto:webcrypto,fetch:fetchFake,URL,Request,Response,Blob,FormData,AbortSignal,TextEncoder,TextDecoder,Uint8Array,console};
 let source=fs.readFileSync('supabase/functions/telegram-bot/index.ts','utf8').replace(/^import .*;\n/gm,'');source=stripTypeScriptTypes(source,{mode:'transform'});vm.runInNewContext(source,globals);
 const request=(body,secret='s'.repeat(40))=>new Request('https://unit.invalid/telegram-bot',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify(body)});
 const update={update_id:1,message:{chat:{id:100,type:'private'},from:{id:100},text:'Создай заявку Toyota Camry'}};assert.equal((await serve(request(update,'bad'))).status,403);assert.equal(rows.bot_jobs.length,0);assert.equal((await serve(request(update))).status,200);await Promise.all(background);assert.equal(rows.bot_jobs[0].state,'done');assert.equal(reviews.length,1);assert.equal(reviews[0].p_fields.budget,3500000);assert.equal(messages.length,0);assert.equal(rows.bot_proposals.length,0);
 await serve(request(update));await Promise.all(background);assert.equal(reviews.length,1);
 console.log('PASS manager free text goes to private review once before any dispatch');
 rows.bot_outbox.push({id:randomUUID(),chat_id:200,thread_id:'fixture-thread',dedupe_key:'dispatch:fixture-thread',telegram_message_id:475,state:'sent'});
 const photo={update_id:2,message:{message_id:500,chat:{id:200,type:'private'},from:{id:200},reply_to_message:{message_id:475},photo:[{width:300,height:180,file_size:5,file_id:'photo'}],media_group_id:'album',caption:'Год: 2022\nЦена: 1000000 JPY'}};
 await serve(request(photo));await Promise.all(background);assert.equal(receipts.length,0);assert.equal(reviews.at(-1).p_fields.purchase,1000000);assert.equal(started.at(-1).p_thread,'fixture-thread');assert.equal(started.at(-1).p_jpeg,'/9j/AQI=');
 await serve(request(photo));await Promise.all(background);assert.equal(reviews.length,2);
 console.log('PASS caption and photo stay private until supplier confirms');
 const audioRequest=(job_id,lease)=>new Request('https://unit.invalid/telegram-bot/session-voice',{method:'POST',body:JSON.stringify({job_id,lease})});
 assert.equal((await serve(audioRequest(3,'broken'))).status,400);
 assert.equal((await serve(audioRequest(3,randomUUID()))).status,403);
 assert.equal((await serve(audioRequest(4,audioLease))).status,403);
 const audioResponse=await serve(audioRequest(3,audioLease));
 assert.equal(audioResponse.headers.get('cache-control'),'no-store');assert.equal(await audioResponse.text(),'OggSfixture');
 await serve(request({update_id:3,message:{chat:{id:200,type:'private'},from:{id:200},reply_to_message:{message_id:475},voice:{file_id:'test-ogg',duration:7}}}));
 await Promise.all(background);assert.equal(queued.length,1);assert.equal(queued[0].p_thread,'fixture-thread');
 console.log('PASS supplier voice webhook, scoped audio ticket and stream');
 const worker=config.BOT_WORKER_SECRET,hook=config.TELEGRAM_WEBHOOK_SECRET;
 delete config.BOT_WORKER_SECRET;delete config.TELEGRAM_WEBHOOK_SECRET;
 rows.bot_key_digests=[['worker',worker],['webhook',hook]].map(([kind,key])=>({kind,sha256:require('crypto').createHash('sha256').update(key).digest('hex')}));
 const install=(w,h)=>serve(new Request('https://unit.invalid/telegram-bot/configure-webhook',{method:'POST',headers:{'x-worker-secret':w,'x-podbor-install-secret':h}}));
 assert.equal((await install(hook,worker)).status,403);assert.equal((await install(worker,worker)).status,403);
 assert.equal((await serve(request({},worker))).status,403);
 webhookUrl='https://existing.invalid';assert.equal((await install(worker,hook)).status,409);assert.equal(registrations.length,0);
 webhookUrl='';const setup=await install(worker,hook);assert.equal(setup.status,200);
 assert.deepEqual(await setup.json(),{configured:true,bot:'sample_bot',bot_id:123,pending:2,menu_ready:true,text_model_configured:true});
 assert.equal(registrations[0].drop_pending_updates,false);assert.equal(registrations[0].secret_token,hook);
 assert.equal(webhookUrl,'https://unit.invalid/functions/v1/telegram-bot');assert.equal((await install(worker,hook)).status,200);
 console.log('PASS Vault keys, fixed Telegram webhook, preserves updates and existing foreign webhook');
 const modelProbe=(secret='',search='')=>serve(new Request('https://unit.invalid/telegram-bot/check-gigachat'+search,{method:'POST',headers:{'x-worker-secret':secret}}));
 assert.equal((await modelProbe(hook)).status,403);
 assert.equal((await modelProbe(worker)).status,503);
 config.GIGACHAT_AUTH_KEY='test-only';
 let modelCalls=0,voiceCalls=0;const voiceInputs=[];
 globals.createGigaChat=({key})=>{
  assert.equal(key,'test-only');
  return {complete:async(system,input)=>{
   assert.equal(system,readingInstructions);modelCalls++;voiceInputs.push(input);
   return {fields:input.task==='lead'?{model:'Camry',budget:3100000,filters:{gearbox:'Автомат'}}:{kind:'quote',purchase:2450000,currency:'RUB',logistics:40000}};
  },transcribe:async bytes=>{
   assert.equal(new TextDecoder().decode(bytes),'OggSfixture');voiceCalls++;
   return voiceCalls===1?'Ищу Toyota Camry.':'Доставка отдельно, сорок тысяч рублей.';
  }};
 };
 vm.runInNewContext(source,{...globals});
 assert.equal((await modelProbe(worker)).status,200);
 assert.equal((await modelProbe(worker,'?role=supplier')).status,200);
 assert.equal(modelCalls,2);
 console.log('PASS hosted GigaChat precedence and worker-only checks for both roles');
 const voiceEvent=(id,who,extra={})=>({update_id:id,message:{message_id:id,from:{id:who},chat:{type:'private',id:who},voice:{file_id:'test-ogg',duration:5,file_size:100},...extra}});
 const leadVoice=voiceEvent(21,100,{forward_origin:{type:'hidden_user',sender_user_name:'Fixture'}});
 const supplyVoice=voiceEvent(22,200,{reply_to_message:{message_id:475}});
 for(const ev of [leadVoice,supplyVoice,leadVoice]){
  await serve(request(ev));await Promise.all(background);
 }
 assert.equal(voiceCalls,2);
 assert.equal(reviews.at(-1).p_job,22);
 assert.deepEqual(voiceInputs.slice(-2).map(i=>[i.task,i.source]),[['lead','Ищу Toyota Camry.'],['supplier','Доставка отдельно, сорок тысяч рублей.']]);
 assert.equal(queued.length,1);assert.equal(receipts.length,0);
 console.log('PASS both roles transcribe through GigaChat, duplicate ignored, supplier stays in private review');
 // Load the deployed adapter with the same vendored libraries used in the CRM.
 const { pathToFileURL } = require('node:url');
 const local = file => pathToFileURL(require('node:path').resolve(file)).href;
 const replacements = {
   'npm:pdf-lib@1.17.1': local('assets/pdf-lib.min.js'),
   'npm:@pdf-lib/fontkit@1.1.1': local('assets/fontkit.umd.min.js'),
   './font.mjs': local('supabase/functions/telegram-bot/font.mjs'),
   './offer-layout.js': local('supabase/functions/telegram-bot/offer-layout.js')
 };
 let adapter = fs.readFileSync('supabase/functions/telegram-bot/pdf.mjs', 'utf8');
 // The vendored UMD build provides a default CommonJS export in Node.
 adapter = adapter.replace('import * as PDFLib', 'import PDFLib');
 for (const [specifier, url] of Object.entries(replacements)) adapter = adapter.replace(specifier, url);
 const { createOffer } = await import('data:text/javascript;base64,' + Buffer.from(adapter).toString('base64'));
 const PDFLib = require('../assets/pdf-lib.min.js');
 const checkedPhotos = [];
 const model = {number:17, createdAt:'2026-11-30T23:55:00-03:00', validUntil:'2026-12-07', client:'Ирина',
   manager:'Анна', dealer:{name:'Дилер'}, cars:[
     {title:'Toyota Camry', description:'Белый автомобиль', price:3500000, term:'В наличии', photo_ids:['removed','png']},
     {title:'Toyota Corolla', price:2100000}
   ]};
 const bytes = await createOffer(model, async id => {
   checkedPhotos.push(id);
   if (id === 'removed') throw Error('crm_not_found');
   return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWfoAAAAASUVORK5CYII=';
 });
 const pdf = await PDFLib.PDFDocument.load(bytes);
 assert.equal(pdf.getTitle(), 'КП № 17 от 30 ноября 2026 г.');
 assert.equal(pdf.getPageCount(), 2);
 assert.deepEqual(checkedPhotos, ['removed','png']);
 await assert.rejects(createOffer(model, async () => { throw Error('network error'); }), /network error/);
 assert(pdf.getPage(0).node.Resources().lookup(PDFLib.PDFName.of('XObject'), PDFLib.PDFDict).keys().length > 0);
 console.log('PASS server PDF: original issue number and date, embedded photo, missing attachment, offline Cyrillic font');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
