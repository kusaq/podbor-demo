import {newLeadMessage} from './routing.mjs';
// Transport-independent bot logic. Incoming text, supplier content and AI output are untrusted.
export const ACTIONS=['create_request','update_request','add_note','send_supplier_request','reply_supplier','supplier_option','create_offer','mark_offer_sent','unknown'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function cleanContact(text,known=[]){let s=String(text||'');const removed=[];for(const [name,re] of [['ссылка',/https?:\/\/\S+|www\.\S+/gi],['email',/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi],['ник',/@[a-z0-9_]+/gi],['телефон',/(?:\+\d[\d ()-]{8,}\d|\b[78](?:[ ()-]*\d){10}\b)/g]])s=s.replace(re,()=>{removed.push(name);return '[удалено: '+name+']'});for(const value of known.filter(x=>x&&x.length>2))s=s.split(value).join('[удалено: данные клиента]');return {text:s,removed:[...new Set(removed)]};}
export function supplierTemplate(r,code,instruction){const fields=[['Марка',r.brand],['Модель',r.model],['Поколение',r.generation],['Годы',r.years],['Пробег до, км',r.mileage],['Цвет',r.color],['Комплектация',r.trim]];return ['Запрос № '+code,...fields.filter(([,v])=>v!=null&&v!=='').map(([k,v])=>k+': '+v),'Назовите цену самой машины в исходной валюте или ориентир в рублях. Отдельно укажите утильсбор, таможенные платежи, стоимость доставки в рублях и пункт доставки. Если расхода нет, укажите 0.',instruction].filter(Boolean).join('\n');}
export function validateIntent(raw){if(!raw||typeof raw!=='object'||Array.isArray(raw)||!ACTIONS.includes(raw.action))throw Error('bad_intent');const allowed=['action','fields','text','question'];if(Object.keys(raw).some(k=>!allowed.includes(k)))throw Error('bad_intent');const fields=raw.fields||{};if(!fields||typeof fields!=='object'||Array.isArray(fields)||JSON.stringify(fields).length>12000)throw Error('bad_intent');for(const k of Object.keys(fields))if(!['client_name','phone','model','brand','budget','generation','years','mileage','spec','color','trim','status','reasons','main_reason','note','next_contact_at','scenario','currency','purchase','base_rate','logistics','duty','recycling','documents','commission','client_price','market_median','term','selected_numbers'].includes(k))throw Error('bad_intent');return {action:raw.action,fields,text:String(raw.text||'').slice(0,3000),question:String(raw.question||'').slice(0,1000)};}
export function privateUpdate(update){const m=update?.message;const cb=update?.callback_query;if(m)return m.chat?.type==='private'&&!m.from?.is_bot&&String(m.chat.id)===String(m.from?.id);if(cb)return cb.message?.chat?.type==='private'&&String(cb.message.chat.id)===String(cb.from?.id);return false;}
export class BotEngine{
 constructor(ports){this.p=ports;}
 async process(job){const u=job.payload;let actor=await this.p.actor(u.callback_query?.from?.id||u.message?.from?.id);if(!actor?.active){
   if(/^\/(start|help)(?:@\w+)?$/i.test(u.message?.text?.trim()||'')&&privateUpdate(u))await this.p.accessHelp(u.message.from.id);
   return;
  }
  if(u.callback_query){const data=String(u.callback_query.data||'');
   if(data==='nav:home'){await this.p.help(actor);return;}
   if(data==='nav:new'&&actor.role!=='supplier'){await this.p.startLead(actor,job.id);return;}
   const write=data.match(/^write:(.+)$/);
   if(write){if(UUID.test(write[1]))await this.p.openReply(actor,write[1],job.id);return;}
   const action=data.match(/^act:(note|edit|offer|dispatch|option|sent):(.+)$/);
   if(action){if(actor.role!=='supplier'&&UUID.test(action[2]))await this.p.openReply(actor,action[2],job.id,action[1]);return;}
   const cancel=data.match(/^(rdno|leadno|cancel|keep|drop):(.+)$/);
   if(cancel){
    if(UUID.test(cancel[2])){
     const kind={rdno:'reading',leadno:'intake',cancel:'proposal'}[cancel[1]];
     await this.p.cancelCheck(actor,job.id,kind||'',cancel[2],kind?'ask':cancel[1]);
    }
    return;
   }
   const review=data.match(/^rd(yes|send|noterm|skip|edit):(.+)$/);
   if(review){if(UUID.test(review[2]))await this.p.readDecision(actor,job.id,review[2],review[1]);return;}
   const list=data.match(/^nav:(requests|created|threads):(\d{1,5})$/);
   if(list){if(list[1]==='threads'||actor.role==='supplier')await this.p.threads(actor,Number(list[2]));else await this.p.requests(actor,Number(list[2]),list[1]==='created'?'created':'updated');return;}
   if(/^(leadpick|leadpage):/.test(data)){const [act,id,index]=data.split(':');if(UUID.test(id)&&/^\d{1,6}$/.test(index)&&actor.role!=='supplier')await this.p.intakeRoute(actor,job.id,id,act==='leadpick'?'toggle':'page',Number(index));return;}if(/^leadok:/.test(data)){const [action,id]=data.split(':');if(UUID.test(id)&&actor.role!=='supplier')await this.p.intakeDecision(actor,job.id,id,action==='leadok');return;}if(/^confirm:/.test(data)){const [action,id]=data.split(':');if(!UUID.test(id))return;await this.p.decide(actor,id,action==='confirm');return;}if(data.startsWith('addpic:')){const id=data.slice(7);if(UUID.test(id)&&actor.role==='supplier')await this.p.attachPhotos(actor,id,job.id);return;}if(data.startsWith('review:')){const id=data.slice(7);if(UUID.test(id)&&actor.role!=='supplier')await this.p.reviewSupplier(actor,id);return;}if(data.startsWith('request:')){const id=data.slice(8);if(!UUID.test(id))return;await this.p.selectRequest(actor,id);return;}if(data.startsWith('thread:')){const id=data.slice(7);if(!UUID.test(id))return;await this.p.selectThread(actor,id);return;}return;}
  let m=u.message;if(!m)return;let original=m.text||m.caption||'';if(/^\/(start|help)(?:@\w+)?$/.test(original.trim())){await this.p.help(actor);return;}
  if(/^\/requests(?:@\w+)?$/.test(original.trim())){await this.p.requests(actor);return;}
  if(/^\/threads(?:@\w+)?$/.test(original.trim())){await this.p.threads(actor);return;}
  if(m.voice&&(!m.voice.file_id||!Number.isInteger(m.voice.duration)||m.voice.duration<1||m.voice.duration>120||m.voice.file_size>8388608)){
   await this.p.notice(actor,'Пришлите голосовое до двух минут или напишите текстом.');return;
  }
  const supplier=actor.role==='supplier';
  const replyId=m.reply_to_message?.message_id;
  let bound=null;
  if(replyId || supplier && m.photo?.length && m.media_group_id){
    bound=await this.p.resolveInput(actor,m);
  }
  if((replyId || supplier) && !bound){await this.p.replyHelp(actor);return;}
  if(bound)actor={...actor,bound};
  if(bound?.kind==='photo' && !m.photo?.length){await this.p.replyHelp(actor);return;}
  if(!supplier&&!replyId&&/^\/new(?:@\w+)?$/i.test(original.trim())){await this.p.startLead(actor,job.id);return;}
  const hostedVoice = m.voice && this.p.transcribeVoice;
  if (hostedVoice) {
    try {
      original = job.transcript || await this.p.transcribeVoice(m.voice.file_id);
      if (!job.transcript) await this.p.saveTranscript(job.id, actor, original);
      m = { ...m, text: original };
    } catch {
      await this.p.notice(actor,'Не удалось расшифровать голосовое. Запишите его ещё раз или пришлите текст.');
      return;
    }
  }
  if(!supplier&&!bound){
    if(!newLeadMessage(m)){await this.p.replyHelp(actor);return;}
    actor={...actor,bound:{kind:'new'}};
  }
  const route=actor.bound;
  if(route.kind==='photo' || route.kind==='album'){
    if(!m.photo?.length || original.trim()){await this.p.notice(actor,'Прикрепите фотографии ответом на приглашение «Добавить фото». Для нового варианта откройте запрос.');return;}
    await this.p.supplierReply(actor,m,{text:''},job.id);return;
  }
  if(['new','intake','draft','supplier','question'].includes(route.kind)){
    if(!original.trim()&&!m.voice){await this.p.notice(actor,'Добавьте к фото описание машины и ответьте на сообщение бота.');return;}
    if(!await this.p.readMessage(actor,m,job.id,route.kind==='new'))await this.p.replyHelp(actor);
    return;
  }
  if(!original.trim() || this.p.isTextCommandAvailable===false && route.action!=='add_note'){await this.p.help(actor);return;}
  if(!hostedVoice)await this.p.saveTranscript(job.id,actor,original);
  const intent=route.kind==='dialog'?{action:'reply_supplier',fields:{},text:original}
    :route.action==='add_note'?{action:'add_note',fields:{note:original},text:original}:validateIntent(await this.p.understand(original,actor));
  if(route.action && intent.action!==route.action){await this.p.notice(actor,intent.question||'Уточните данные для выбранного действия.');return;}
  if(intent.action==='unknown'){await this.p.notice(actor,intent.question||'Что изменить в этой заявке?');return;}
  if(['create_request','reply_supplier'].includes(intent.action)&&route.kind!=='dialog'){await this.p.replyHelp(actor);return;}
  await this.p.propose(actor,intent,original,job.id);
 }
}
export async function boundedBytes(response,max){if(!response.ok)throw Error('download_failed');if(Number(response.headers.get('content-length'))>max)throw Error('file_too_large');const reader=response.body.getReader(),chunks=[];let total=0;try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>max)throw Error('file_too_large');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}const result=new Uint8Array(total);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}return result;}

export const structuredExample='Цена авто: 1800000 JPY\nТаможня: 200000 RUB\nУтильсбор: 100000 RUB\nДоставка: 80000 RUB\nКуда: Казань';
export function structuredReply(text,model){
 const fields={model}, lines=String(text).trim().split(/\r?\n/);
 if(/^(нет в наличии|вариантов нет)[.!]?$/iu.test(text.trim()))return {text:'Вариантов нет',parsed:{}};
 for(const line of lines){
   const parts=line.trim().match(/^([^:]+):\s*(.+)$/u);
   if(!parts)return null;
   const key=parts[1].trim().toLowerCase(), value=parts[2].trim();
   if(key==='модель'&&value.toLowerCase()===model.toLowerCase())continue;
   if(key==='год'&&/^(19|20)\d\d$/.test(value)){fields.years=value;continue;}
   if(key==='пробег'&&/^\d[\d ]{0,9}(?:\s*км)?$/iu.test(value)){fields.mileage=Number(value.replace(/[^\d]/g,''));continue;}
   const price=value.match(/^(\d[\d ]{0,13}(?:[.,]\d{1,2})?)\s*(RUB|JPY|CNY|USD|EUR|₽)$/i);
   if(['цена','цена авто','цена машины','стоимость авто','цена автомобиля'].includes(key)&&price){if(fields.purchase)return null;fields.purchase=Number(price[1].replace(/ /g,'').replace(',','.'));fields.currency=price[2]==='₽'?'RUB':price[2].toUpperCase();continue;}
   if(['куда','до куда','город доставки','пункт доставки','куда доставка'].includes(key)&&/^[\p{L}][\p{L} .-]{0,100}$/u.test(value)){fields.delivery_to=value;continue;}
   const fee={доставка:'logistics',таможня:'duty',пошлина:'duty',утиль:'recycling',утильсбор:'recycling',оформление:'documents',комиссия:'commission'}[key];
   if(fee&&price&&['RUB','₽'].includes(price[2].toUpperCase())){fields[fee]=Number(price[1].replace(/ /g,'').replace(',','.'));continue;}
   const attr={кузов:'body',коробка:'gearbox',топливо:'fuel',привод:'drive',поколение:'generation',цвет:'color',комплектация:'trim'}[key];
   if(attr&&/^[\p{L}\d][\p{L}\d -]{0,40}$/u.test(value)&&!/\d[\d -]{8,}\d/.test(value)){fields[attr]=value;continue;}
   if(key==='срок'&&/^(в наличии|\d{1,3}(?:\s*-\s*\d{1,3})?\s*(?:дней|дня|день))$/iu.test(value)){fields.term=value;continue;}
   return null;
 }
 if(!['purchase','duty','recycling','logistics','delivery_to'].some(k=>k in fields))return null;
 const safe=[model,fields.years&&'Год: '+fields.years,fields.mileage!=null&&'Пробег: '+fields.mileage+' км',fields.purchase&&'Цена авто: '+fields.purchase+' '+fields.currency,fields.delivery_to&&'Пункт доставки: '+fields.delivery_to,fields.term&&'Срок: '+fields.term,...Object.entries({body:'Кузов',gearbox:'Коробка',fuel:'Топливо',drive:'Привод',generation:'Поколение',color:'Цвет',trim:'Комплектация',logistics:'Доставка, ₽',duty:'Пошлина, ₽',recycling:'Утильсбор, ₽',documents:'Оформление, ₽',commission:'Комиссия, ₽'}).filter(([key])=>fields[key]!=null).map(([key,label])=>label+': '+fields[key])].filter(Boolean).join('\n');
 return {text:safe,parsed:fields};
}
