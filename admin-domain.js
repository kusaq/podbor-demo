(function () {
'use strict';
window.PodborDomain={create:function(ctx){
 const D={id:'',options:[],offers:[],count:0,page:0,settings:null,draft:null,dirty:false,busy:false,error:'',selected:new Set(),showArchive:false};
 let epoch=0;
 const root=ctx.root||document.getElementById('admin'),actor=ctx.actor,manage=()=>['admin','owner'].includes(actor()?.role);
 const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=n=>Number(n||0).toLocaleString('ru-RU')+' ₽';
 const labels={backend_bad_settings:'Проверьте настройки. Причины должны быть уникальными, инструкция поставщику должна быть без контактов.',crm_bad_data:'Проверьте поля и суммы расчёта.',backend_bad_data:'Проверьте поля и суммы расчёта.',backend_price_below_cost:'Цена клиенту не может быть ниже себестоимости.',backend_approval_required:'В выбранных вариантах есть цены без согласования.',backend_offer_stale:'После создания КП изменились варианты или правила. Создайте новую версию.',backend_offer_expired:'Срок цены в КП истёк. Создайте новую версию.',backend_archived:'Заявка в архиве. Сначала верните её в работу.',backend_closed:'Для нового предложения верните заявку в активный статус.',backend_limit:'Достигнут лимит вариантов в заявке.',crm_conflict:'Данные изменились. Обновите карточку перед сохранением.',crm_forbidden:'Для этого действия нет прав.',crm_not_found:'Запись недоступна. Обновите список.'};
 const msg=e=>labels[e.code]||'Не удалось выполнить действие. Проверьте соединение и повторите.';
 const call=(a,p={})=>ctx.api('backend.'+a,p);
 async function load(id,page=0){const ticket=++epoch;const changed=D.id!==id;D.id=id;D.page=page;if(changed){D.options=[];D.offers=[];D.settings=null;D.draft=null;D.dirty=false;D.showArchive=false;D.selected.clear()}D.error='';try{const j=await call('request.get',{request_id:id,page});if(D.id!==id||ticket!==epoch)return;D.options=j.options||[];D.offers=j.offers||[];D.count=j.offer_count||0;D.settings=j.settings;D.selected=new Set([...D.selected].filter(id=>D.options.some(o=>o.id===id&&!o.archived&&o.evaluation?.can_send)));}catch(e){if(ticket===epoch)D.error=msg(e)} }
 async function settingsLoad(){const ticket=++epoch;D.error='';D.draft=null;D.dirty=false;try{const j=await call('settings.get');if(ticket===epoch)D.settings=j.settings}catch(e){if(ticket===epoch)D.error=msg(e)} }
 function input(key,label,type='text',value='',full=false){
  const rules={...(D.draft&&(D.draft.message_id||D.draft.supplierCosts||D.draft.legacyAmount)?{purchase:'min="0.01" step="any"',duty:'min="0" step="any"',recycling:'min="0" step="any"',logistics:'min="0" step="any"',delivery_to:'maxlength="160"'}:{}),'pricing.margin_pct':'min="0" max="100" step="any"','pricing.median_pct':'min="0" max="100" step="any"','valid_days':'min="1" max="60" step="1"',
   'exchange.percent':'min="0" max="100000" step="any"','exchange.add':'min="0" max="100000" step="any"','exchange.fixed':'min="0.00000001" max="100000" step="any"'};
  return '<div class="field'+(full?' full':'')+'"><label for="domain-'+key+'">'+label+'</label><input id="domain-'+key+'" data-domain-field="'+key+'" type="'+type+'" value="'+esc(value)+'"'+(rules[key]?' required '+rules[key]:type==='number'?' min="0" step="any"':'')+'></div>'}
 function exchangeFor(currency){
  const rule=D.settings?.exchange;
  return rule?.fixed_rates?.[currency]!=null?{mode:'fixed',fixed:rule.fixed_rates[currency]}:rule;
 }
 function estimate(){
  const d=D.draft,e=exchangeFor(d.currency);
  const base=Number(d.base_rate)||0;
  const rate=d.currency==='RUB'?1:e.mode==='fixed'?Number(e.fixed):e.mode==='add'?base+Number(e.add):base*(1+Number(e.percent)/100);
  const purchase=Math.round((Number(d.purchase)||0)*rate*100)/100,delivery=Number(d.logistics)||0;
  const fees=(Number(d.commission)||0)+(Number(d.duty)||0)+(Number(d.recycling)||0)+(Number(d.documents)||0);

  return {purchase,delivery,fees,total:Math.round((purchase+delivery+fees)*100)/100};
 }
 function estimateView(){
  if(D.draft.currency!=='RUB'&&!exchangeFor(D.draft.currency))return '<p>Обновите карточку, чтобы загрузить правила курса.</p>';
  if(D.draft.currency!=='RUB'&&exchangeFor(D.draft.currency)?.mode!=='fixed'&&!(Number(D.draft.base_rate)>0))return '<p>Введите базовый курс для расчёта стоимости в рублях.</p>';
  const n=estimate();
  return '<dl class="cost-breakdown"><div><dt>Закупка в рублях</dt><dd>'+money(n.purchase)+'</dd></div><div><dt>Доставка</dt><dd>'+money(n.delivery)+'</dd></div><div><dt>Остальные расходы</dt><dd>'+money(n.fees)+'</dd></div><div><dt>Себестоимость с расходами</dt><dd id="domainEstimate">'+money(n.total)+'</dd></div></dl>';
 }
 function vehicleFields(d){
  if(!ctx.extended())return '';const v=d.vehicle||{};
  return '<details class="field full"><summary>Параметры для сравнения</summary><div class="fields">'+Object.entries(window.PodborLots.attrs).map(([k,label])=>input('vehicle_'+k,label,['mileage','year'].includes(k)?'number':'text',d['vehicle_'+k]??v[k]??'')).join('')+'</div></details>';
 }
 function optionForm(compact=false){
  const d=D.draft;if(!d)return '';
  const modes='<div class="field"><label for="domain-scenario">Расчёт</label><select id="domain-scenario" data-domain-field="scenario"><option value="rf"'+(d.scenario==='rf'?' selected':'')+'>Авто в РФ</option><option value="import"'+(d.scenario==='import'?' selected':'')+'>Импорт</option></select></div><div class="field"><label for="domain-currency">Валюта закупки</label><select id="domain-currency" data-domain-field="currency">'+(d.scenario==='rf'?['RUB']:['RUB','USD','EUR','CNY','JPY']).map(c=>'<option'+(d.currency===c?' selected':'')+'>'+c+'</option>').join('')+'</select></div>';
  const purchase=input('purchase','Цена автомобиля, '+esc(d.currency),'number',d.purchase)+(d.currency!=='RUB'&&exchangeFor(d.currency)?.mode!=='fixed'?input('base_rate','Текущий курс, ₽ за 1 единицу','number',d.base_rate):'');
  const expenses=input('recycling','Утильсбор, ₽','number',d.recycling)+input('duty','Таможенные платежи, ₽','number',d.duty)+input('logistics','Стоимость доставки, ₽','number',d.logistics)+input('delivery_to','Пункт доставки','text',d.delivery_to)+input('commission','Комиссия, ₽','number',d.commission)+input('documents','Оформление, ₽','number',d.documents);
  const title=input('title','Автомобиль','text',d.title,true);
  const description=input('description','Описание для клиента','text',d.description,true);
  const term=input('term','Наличие или срок','text',d.term);
  const source=input('source_name','Источник · только внутри компании','text',d.source_name);
  const client=input('client_price','Цена клиенту, ₽','number',d.client_price)+input('market_median','Медиана рынка, ₽ · вручную','number',d.market_median);
  const estimate='<div id="costEstimate">'+estimateView()+'</div>';
  const note=d.legacyAmount?'Ранее указана общая сумма '+esc(d.legacyAmount)+' '+esc(d.currency)+'. Введите отдельную цену машины и проверьте расходы.':'';
  const group=(label,content)=>'<section class="calc-group"><h4>'+label+'</h4><div class="fields">'+content+'</div></section>';
  const fields=compact?group('Автомобиль',title+description+term+vehicleFields(d))+group('Закупка',modes+purchase)+group('Расходы и доставка',expenses)+group('Цена для клиента',estimate+client)+ctx.photoPicker(d)+source:
    title+description+modes+purchase+expenses+ctx.photoPicker(d)+client+term+source+vehicleFields(d);
  return '<form id="domainOptionForm" class="domain-box'+(compact?' src-calculation':'')+'"><h3>'+(compact?'Расчёт варианта':d.id?'Редактировать вариант':'Новый вариант')+'</h3>'+
    (note||!compact?'<p class="footnote">'+(note||(d.message_id?'Проверьте суммы из ответа поставщика.':'Укажите закупку и расходы.'))+(compact?'':' Проверьте курс и назначьте цену клиенту.')+'</p>':'')+
    '<fieldset class="fields"'+(D.busy?' disabled':'')+'>'+fields+'</fieldset>'+(compact?'':estimate)+'<div class="detail-actions"><button class="btn primary" type="submit"'+(D.busy?' disabled':'')+'>Сохранить вариант</button><button type="button" class="btn ghost" data-domain="cancel">Отмена</button></div></form>';
 }
 function optionActions(o,can){
  return '<div class="detail-actions"><button class="btn small ghost" data-domain="edit" data-id="'+esc(o.id)+'">Изменить</button>'+(!o.archived&&!can&&(manage()||o.approval!=='pending')?'<button class="btn small" data-domain="review" data-id="'+esc(o.id)+'" data-decision="'+(manage()?'approved':'requested')+'">'+(manage()?'Подтвердить цену':'Запросить подтверждение')+'</button>'+(manage()?'<button class="btn small danger" data-domain="review" data-id="'+esc(o.id)+'" data-decision="rejected">Отклонить</button>':''):'')+'<button class="btn small ghost" data-domain="archive" data-id="'+esc(o.id)+'">'+(o.archived?'Вернуть':'Убрать')+'</button></div>';
 }
 function sourceOption(o,showTitle,readOnly){
  const can=!!o.evaluation?.can_send;
  const status=can?'Готов к КП':o.approval==='pending'?'На согласовании':o.approval==='rejected'?'Цена отклонена':'Нужно согласовать цену';
  return '<div class="src-option">'+(showTitle?'<strong>'+esc(o.title)+'</strong>':'')+'<div class="src-option-price"><b>Клиенту '+money(o.client_price)+'</b><small>'+status+'</small></div>'+
   (readOnly?'':optionActions(o,can))+'</div>';
 }
 function incomingHtml(content){
  const alert=D.error?'<p role="alert" class="error">'+esc(D.error)+'</p>':'';
  if(!D.settings)return alert+'<button class="btn" data-a="retryWork">Повторить загрузку</button>';
  return alert+(D.draft?optionForm():content);
 }
 function optionCards(options,selectable){
  return options.map(o=>{const e=o.evaluation||{},can=e.can_send;return '<article class="domain-box"><div class="row between"><label class="check">'+(selectable?'<input type="checkbox" data-domain-select="'+esc(o.id)+'"'+(D.selected.has(o.id)?' checked':'')+(o.archived||!can?' disabled':'')+'>':'')+'<b>'+esc(o.title)+'</b></label><span class="status '+(can?'won':o.approval==='rejected'?'lost':'think')+'">'+(o.archived?'Убран':can?'Готов к КП':o.approval==='pending'?'Ждёт решения':o.approval==='rejected'?'Отклонён':'Нужно согласование')+'</span></div><p>'+esc(o.description)+'</p><div class="domain-prices"><span>Себестоимость<b>'+money(o.total_cost)+'</b></span><span>Клиенту<b>'+money(o.client_price)+'</b></span></div><p class="footnote">Маржа от закупки '+Number(e.margin_pct||0).toLocaleString('ru-RU')+'%. Курс '+Number(o.calculation.effective_rate).toLocaleString('ru-RU')+' ₽. '+esc(o.term)+'</p>'+(!can&&!o.archived?'<p class="footnote">'+esc((e.reasons||[]).join('. '))+'</p>':'')+optionActions(o,can)+'</article>'}).join('');
 }
 function offerVersions(canMarkSent=true){
  return '<h3 class="section-title">Версии КП · '+D.count+'</h3>'+(D.offers.length?D.offers.map(f=>'<div class="domain-box"><div class="row between"><b>КП '+f.number+'</b><span class="status '+(f.sent_at?'won':'think')+'">'+(f.sent_at?'Отправлено':'Черновик')+'</span></div><p class="footnote">'+new Date(f.created_at).toLocaleString('ru-RU')+'</p><div class="detail-actions"><button class="btn small ghost" data-domain="copy" data-id="'+esc(f.id)+'">Текст КП</button><button class="btn small" data-domain="download" data-id="'+esc(f.id)+'">Скачать PDF</button>'+(!f.sent_at&&canMarkSent?'<button class="btn small ghost" data-domain="sent" data-id="'+esc(f.id)+'">Отметить отправку</button>':'')+'</div></div>').join(''):'<p class="footnote">Выберите варианты и создайте первую серверную версию КП.</p>')+(D.count>20?'<div class="row between"><button class="btn small" data-domain="page" data-page="'+(D.page-1)+'"'+(!D.page?' disabled':'')+'>Назад</button><span class="footnote">Страница '+(D.page+1)+'</span><button class="btn small" data-domain="page" data-page="'+(D.page+1)+'"'+((D.page+1)*20>=D.count?' disabled':'')+'>Далее</button></div>':'');
 }
 function composer(record){
  const ready=D.options.filter(o=>!o.archived&&o.evaluation?.can_send);
  const closed=!['search','think'].includes(record.status),archived=!!record.archived_at;
  const choices=ready.map(o=>'<label class="offer-choice"><input type="checkbox" data-domain-select="'+esc(o.id)+'"'+(D.selected.has(o.id)?' checked':'')+(archived?' disabled':'')+'><span><b>'+esc(o.title)+'</b>'+(o.term?'<small>'+esc(o.term)+'</small>':'')+'</span><strong>'+money(o.client_price)+'</strong></label>').join('');
  return '<div class="offer-compose">'+(D.error?'<p role="alert">'+esc(D.error)+' <button class="btn small" data-domain="reload">Обновить</button></p>':'')+
   (ready.length?'<h3>Варианты для клиента</h3><div class="offer-choices">'+choices+'</div>':D.error?'':'<p class="compose-note">Пока нет готовых вариантов. Сохраните машину в подборе и проверьте цену для клиента.</p>')+
   (archived?'<p class="compose-note">Заявка в архиве. Доступны сохранённые версии.</p>':'')+
   (ready.length&&!archived?'<button class="btn primary" data-domain="offer"'+(D.busy||!D.selected.size?' disabled':'')+'>Создать КП'+(D.selected.size?' · '+D.selected.size:'')+'</button>':'')+
   (D.count?offerVersions(!closed&&!archived):'')+'</div>';
 }
 function requestHtml(view='',record={}){
  if(!D.id)return '';
  if(view==='compose')return composer(record);
  const err=D.error?'<div class="error" role="alert">'+esc(D.error)+'</div>':'';
  const channel=['suppliers','market','stock'].includes(view);
  if(channel && D.draft)return '<section class="domain-area">'+err+optionForm(true)+'</section>';
  const all=!view;
  const options=D.options.filter(o=>((all||view==='saved')&&D.showArchive||!o.archived) && (!channel||ctx.optionChannel(o)===view));
  if(channel)return '<section class="domain-area">'+err+ctx.flowHtml(view,{options,sourceOption})+'</section>';
  const add=all||view==='saved';
  const newOption=add?'<button class="btn primary" data-domain="new"'+(D.busy?' disabled':'')+'>'+ (all?'＋ Вариант автомобиля':'Добавить вариант вручную')+'</button>':'';
  return '<section class="domain-area">'+(all?'<div class="divider"></div><div class="row between"><h3 class="section-title">Подбор и предложения</h3><button class="btn small" data-domain="reload">Обновить</button></div>':'')+
   err+ctx.flowHtml(view)+newOption+optionForm()+
   (view==='order'?'':'<div class="domain-options">'+optionCards(options,all)+'</div>')+
   (all||view==='saved'&&D.options.some(o=>o.archived)?'<label class="checkbox-filter"><input type="checkbox" id="domainShowArchived"'+(D.showArchive?' checked':'')+'> Показать убранные варианты</label>':'')+
   (all?'<div class="detail-actions"><button class="btn primary" data-domain="offer"'+(D.busy||!D.selected.size?' disabled':'')+'>Создать КП · '+D.selected.size+'</button></div><div class="divider"></div>'+offerVersions():'')+'</section>';
 }
 function settingsHtml(){
  const s=D.settings;
  const heading='<div class="heading"><h1 class="page-title">Настройки компании</h1><button class="btn ghost" data-domain="settingsReload">Обновить</button></div>';
  const err=D.error?'<p class="error" role="alert">'+esc(D.error)+'</p>':'';
  if(!s)return heading+'<section class="surface detail-body">'+(err?err+'<button class="btn" data-domain="settingsReload">Повторить загрузку</button>':'<p role="status">Загружаем настройки…</p>')+'</section>';
  const o=s.operations, disabled=!manage()||D.busy?' disabled':'';
  const sections=[];
  function section(id,title,fields,note=''){
   sections.push({id,title,html:'<section id="cfg-'+id+'" class="config-section"><h2>'+esc(title)+'</h2>'+(note?'<p class="footnote">'+esc(note)+'</p>':'')+'<fieldset class="fields" aria-label="'+esc(title)+'"'+disabled+'>'+fields+'</fieldset></section>'});
  }
  function toggle(key,label){return '<label class="check field full"><input type="checkbox" data-domain-check="'+key+'"'+(s.pricing[key]?' checked':'')+'> '+label+'</label>';}
  function area(key,label,value,attributes){return '<label class="field full">'+esc(label)+'<textarea data-operation="'+key+'" '+attributes+'>'+esc(value)+'</textarea></label>';}
  section('price','Цены и согласование',
   toggle('margin_enabled','Согласовывать низкую маржу')+input('pricing.margin_pct','Минимальная маржа от закупки, %','number',s.pricing.margin_pct)+
   toggle('median_enabled','Сверять цену с медианой рынка')+input('pricing.median_pct','Допустимое отклонение вниз, %','number',s.pricing.median_pct),
   'Маржа считается от закупочной цены после вычета всех расходов. При выходе за порог менеджер запрашивает согласование.');
  const modes=[['percent','Базовый курс + %'],['add','Базовый курс + ₽'],['fixed','Фиксированный курс']];
  const rateField={percent:['Наценка к базовому курсу, %',s.exchange.percent],add:['Надбавка к базовому курсу, ₽',s.exchange.add],fixed:['Курс, ₽ за единицу валюты',s.exchange.fixed]};
  const mode=s.exchange.mode,rate=rateField[mode];
  const overrides=o?'<details class="field full"><summary>Фиксированные курсы отдельных валют</summary><p class="footnote">Укажите рубли за единицу валюты. Пустое поле оставляет общее правило.</p><div class="fields">'+['JPY','CNY','USD','EUR'].map(code=>'<label class="field">'+code+'<input type="number" step="any" min="0.00000001" max="100000" data-fixed-rate="'+code+'" value="'+esc(s.exchange.fixed_rates?.[code]??'')+'"></label>').join('')+'</div></details>':'';
  section('exchange','Курс для импорта','<label class="field">Правило курса<select id="domain-exchange.mode" data-domain-field="exchange.mode">'+modes.map(([v,t])=>'<option value="'+v+'"'+(mode===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>'+input('exchange.'+mode,rate[0],'number',rate[1])+overrides);
  section('offer','Коммерческое предложение',input('dealer.name','Название дилера','text',s.dealer.name)+input('dealer.inn','ИНН','text',s.dealer.inn)+input('dealer.phone','Телефон','text',s.dealer.phone)+input('dealer.address','Адрес','text',s.dealer.address)+input('valid_days','Цена действует, дней','number',s.valid_days)+
   '<label class="field">Бланк КП · PDF, PNG или JPEG до 2 МБ<input type="file" id="domainAsset" accept="application/pdf,image/png,image/jpeg">'+(s.letterhead_id?'Бланк выбран':'Чистый лист')+'</label>'+(s.letterhead_id?'<button type="button" class="btn small ghost" data-domain="clearAsset">Использовать чистый лист</button>':'')+
   (o?area('offer_note','Условия в конце КП',o.offer_note,'rows="3" maxlength="700"'):''));
  if(o){
   section('sources','Источники поиска',[['stock','МойСклад'],['market','Выгрузка объявлений Авто.ру и Авито']].map(([key,title])=>'<label class="check field"><input data-source="'+key+'" type="checkbox"'+(o.active_sources.includes(key)?' checked':'')+'> '+title+'</label>').join(''),'Автопоиск работает при подключённом источнике. Менеджер всегда может добавить объявление вручную.');
   section('routing','Запрос поставщику',area('supplier_instruction','Что указать в ответе',o.supplier_instruction,'rows="3" maxlength="700" required'),
    'Эта инструкция появится после параметров машины. Номер запроса и выбранные фильтры добавляются автоматически.');
   section('clients','Причины отказа',area('loss_reasons','По одной причине на строку',o.loss_reasons.filter(v=>v!=='Другое').join('\n'),'rows="6"'),
    '«Другое» с комментарием доступно всегда. В закрытых заявках сохраняются прежние причины.');
   const events={assignment:'Назначение ответственного',reply:'Ответ поставщика',approval:'Запрос и результат согласования цены',order:'Выбор машины клиентом',supplier:'Повторный запрос поставщику',escalation:'Задержка ответа поставщика',feedback:'Обратная связь по КП',contact:'Запланированный звонок клиенту',listing:'Повторный звонок по объявлению'};
   section('telegram','Уведомления в Telegram',Object.entries(events).map(([key,title])=>'<label class="check field"><input type="checkbox" data-event="'+key+'"'+(o.muted_events.includes(key)?'':' checked')+'> '+esc(title)+'</label>').join(''),
    'Отметьте события, о которых бот должен писать участникам салона и поставщикам.');
  }
  const indexItems=sections.concat(manage()?[{id:'workflow',title:'Сроки и допуски'}]:[]);
  const mobileIndex='<label class="config-mobile-index">Раздел настроек<select data-config-jump>'+indexItems.map(item=>'<option value="'+item.id+'">'+esc(item.title)+'</option>').join('')+'</select></label>';
  const link=s=>'<a href="#cfg-'+s.id+'">'+esc(s.title)+'</a>';
  return heading+err+mobileIndex+'<div class="config-layout"><nav class="config-index" aria-label="Разделы настроек">'+sections.map(link).join('')+(manage()?link({id:'workflow',title:'Сроки и допуски'})+link({id:'catalog',title:'Каталог автомобилей'})+'<button class="btn small" data-action="nav" data-id="suppliers">Тарифы и марки поставщиков</button>':'')+'</nav><div><form id="domainSettingsForm" class="surface domain-settings detail-body">'+sections.map(s=>s.html).join('')+(manage()?'<div class="config-save"><span data-config-status role="status">'+(D.dirty?'Есть несохранённые изменения':'')+'</span><button class="btn primary" type="submit"'+disabled+'>Сохранить настройки</button></div>':'')+'</form>'+(manage()?'<div id="cfg-workflow">'+ctx.policyHtml()+'</div><dealer-vehicle-catalog id="cfg-catalog"></dealer-vehicle-catalog>':'')+'</div></div>';
 }

 function makeDraft(o){return o?{id:o.id,version:o.version,photo_ids:o.photo_ids, title:o.title,description:o.description,scenario:o.scenario,currency:o.currency,...o.input,...(o.input?.quote_mode==='turnkey'?{legacyAmount:o.input.purchase,purchase:'',quote_mode:undefined}:{}),supplierCosts:!!o.calculation?.supplier_thread,client_price:o.client_price,market_median:o.market_median||'',term:o.term,source_name:o.source_name}:{title:'',description:'',scenario:'rf',currency:'RUB',purchase:'',base_rate:1,logistics:0,duty:0,recycling:0,documents:0,commission:0,client_price:'',market_median:'',term:'',source_name:''}}
 async function run(fn,reload=true){if(D.busy||ctx.isBusy())return;D.busy=true;D.error='';ctx.render();try{await fn();if(reload){await load(D.id,D.page);await ctx.refreshRequest();}}catch(e){D.error=msg(e)}finally{D.busy=false;ctx.render()}}
 root.addEventListener('input',e=>{const t=e.target,k=t.dataset.domainField;
  if(t.closest('#domainSettingsForm')){D.dirty=true;const el=root.querySelector('[data-config-status]');if(el)el.textContent='Есть несохранённые изменения';}
  if(t.dataset.fixedRate){const rates=D.settings.exchange.fixed_rates??={};if(t.value==='')delete rates[t.dataset.fixedRate];else rates[t.dataset.fixedRate]=Number(t.value);return;}
  if(t.dataset.operation){
   const key=t.dataset.operation;
   D.settings.operations[key]=key==='loss_reasons'?t.value.split('\n'):t.value;
   D.dirty=true;return;
  }
  if(!k)return;D.dirty=true;if(D.draft){D.draft[k]=t.value;const el=document.getElementById('costEstimate');if(el)el.innerHTML=estimateView();}else{const parts=k.split('.');if(parts.length===2)D.settings[parts[0]][parts[1]]=t.value;else D.settings[k]=t.value}});
 root.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-config-jump]')){
   document.getElementById('cfg-'+t.value)?.scrollIntoView();
   return;
  }
  if(t.dataset.source||t.dataset.event){
   const key=t.dataset.source?'active_sources':'muted_events';
   const value=t.dataset.source||t.dataset.event;
   const belongs=t.dataset.source?t.checked:!t.checked;
   const chosen=new Set(D.settings.operations[key]);
   if(belongs)chosen.add(value);else chosen.delete(value);
   D.settings.operations[key]=[...chosen];D.dirty=true;
   return;
  }
  if(t.dataset.domainSelect){if(t.checked&&D.selected.size>=30){t.checked=false;ctx.flash('В одно КП можно включить до 30 машин');return;}t.checked?D.selected.add(t.dataset.domainSelect):D.selected.delete(t.dataset.domainSelect);ctx.render();return}if(t.id==='domainShowArchived'){D.showArchive=t.checked;ctx.render();return}if(t.dataset.domainCheck){D.settings.pricing[t.dataset.domainCheck]=t.checked;D.dirty=true;return}if(t.dataset.domainField){const k=t.dataset.domainField;if(D.draft){D.draft[k]=t.value;if(k==='currency'){D.draft.base_rate='';ctx.render()}if(k==='scenario'){D.draft.currency=t.value==='rf'?'RUB':'USD';D.draft.base_rate=t.value==='rf'?1:'';ctx.render()}}else{const p=k.split('.');if(p.length===2)D.settings[p[0]][p[1]]=t.value;else D.settings[k]=t.value;if(k==='exchange.mode')ctx.render()}D.dirty=true}if(t.id==='domainAsset'&&t.files?.[0])upload(t.files[0]);});
 async function upload(file){const ticket=epoch;if(file.size>2097152||!['application/pdf','image/png','image/jpeg'].includes(file.type)){D.error='Нужен PDF, PNG или JPEG до 2 МБ';ctx.render();return}const reader=new FileReader();reader.onerror=()=>{D.error='Не удалось прочитать бланк';ctx.render()};reader.onload=()=>{if(ticket!==epoch)return;return run(async()=>{const j=await call('asset.save',{name:file.name,content_type:file.type,data_url:reader.result});D.settings.letterhead_id=j.asset.id;D.dirty=true;ctx.flash('Бланк загружен. Сохраните настройки')},false)};reader.readAsDataURL(file)}
 root.addEventListener('click',async e=>{const el=e.target.closest('[data-domain]');if(!el||el.disabled||D.busy||ctx.isBusy())return;const action=el.dataset.domain,id=el.dataset.id;if(['new','edit','review','archive','offer','sent'].includes(action)&&!ctx.beforeMutation())return;if(action==='settingsReload'){if(D.dirty&&!window.confirm('Загрузить настройки с сервера и отменить несохранённые изменения?'))return;await run(settingsLoad,false);return}if(action==='new'||action==='edit'){if(D.dirty&&!window.confirm('Отменить несохранённые изменения варианта?'))return;D.draft=ctx.existingPhotos(makeDraft(id?D.options.find(o=>o.id===id):null));D.dirty=false;D.error='';ctx.render();return}if(action==='cancel'){D.draft=null;D.dirty=false;ctx.render();return}if(action==='clearAsset'){D.settings.letterhead_id=null;D.dirty=true;ctx.render();return}if(action==='reload'||action==='page'){if(D.dirty&&!window.confirm('Обновить и отменить несохранённые изменения?'))return;D.draft=null;D.dirty=false;await run(()=>load(D.id,action==='page'?Number(el.dataset.page):D.page),false);return}if(action==='review'){const o=D.options.find(o=>o.id===id);await run(()=>call('option.review',{request_id:D.id,id,version:o.version,decision:el.dataset.decision,note:''}));return}if(action==='archive'){const o=D.options.find(o=>o.id===id);await run(()=>call('option.archive',{request_id:D.id,id,version:o.version,archived:!o.archived}));return}if(action==='offer'){await run(async()=>{await call('offer.create',{request_id:D.id,option_ids:[...D.selected]});D.selected.clear();D.page=0;ctx.flash('Версия КП сохранена на сервере')});return}if(action==='sent'){await run(async()=>{await call('offer.sent',{id});await ctx.afterSent();},false);return}if(action==='copy'){
   await run(async()=>{
     const f=(await call('offer.get',{id})).offer,m=f.model;
     const text=[window.PodborOfferLayout.heading(f.number,m.createdAt),'Клиент · '+m.client,'',...m.cars.flatMap((c,i)=>[(i+1)+'. '+c.title,c.description,money(c.price)+(c.term?' · '+c.term:''),'']),'Цена действует до '+window.PodborOfferLayout.date(m.validUntil)].join('\n');
     try{await navigator.clipboard.writeText(text);ctx.flash('Текст КП скопирован');}
     catch{window.prompt('Скопируйте текст КП',text);}
   },false);return;
  }if(action==='download'){await run(async()=>{const f=(await call('offer.get',{id})).offer;const asset=f.letterhead_id?(await call('asset.get',{id:f.letterhead_id})).asset:null;if(!window.PodborPdf)throw new Error();const bytes=await window.PodborPdf.createOffer({...f.model,number:f.number,letterhead:asset},async id=>(await ctx.api('workflow.photo',{request_id:f.request_id,id})).data);window.PodborPdf.download(bytes,'podbor-kp-'+f.number+'.pdf')},false)}});
 root.addEventListener('submit',async e=>{if(e.target.id==='domainOptionForm'){e.preventDefault();if(!ctx.beforeMutation())return;const d=D.draft;if(d.currency!=='RUB'&&exchangeFor(d.currency)?.mode!=='fixed'&&!(Number(d.base_rate)>0)){ctx.flash('Введите базовый курс в рублях за единицу валюты');return;}if(d.loadingPhotos){ctx.flash('Дождитесь подготовки фото');return;}const data={request_id:D.id,id:d.id||null,version:d.version||null,title:d.title,description:d.description||'',scenario:d.scenario,currency:d.currency,input:Object.fromEntries(['purchase','base_rate','logistics','duty','recycling','documents','commission'].map(k=>[k,Number(d[k]||0)])),client_price:Number(d.client_price),market_median:d.market_median?Number(d.market_median):null,term:d.term||'',source_name:d.source_name||''};if(ctx.extended()){data.input.delivery_to=(d.delivery_to||'').trim();data.input.vehicle={...d.vehicle};for(const k of Object.keys(window.PodborLots.attrs))if(d['vehicle_'+k]!=null)data.input.vehicle[k]=d['vehicle_'+k];}await run(async()=>{if(!await ctx.savePhotos(d,data)){if(d.message_id){await ctx.api('workflow.option.fromReply',{request_id:D.id,message_id:d.message_id,terms_revision:d.terms_revision,photos:d.photos||[],option:data});}else await call('option.save',data);}D.draft=null;D.dirty=false})}if(e.target.id==='domainSettingsForm'){e.preventDefault();await run(async()=>{const s=D.settings;const ops=s.operations?{...s.operations,loss_reasons:[...s.operations.loss_reasons.map(v=>v.trim()).filter(v=>v&&v!=='Другое'),'Другое']}:null;const j=await call('settings.save',{...(ops?{operations:ops}:{}),revision:s.revision,dealer:s.dealer,pricing:{...s.pricing,median_pct:Number(s.pricing.median_pct),margin_pct:Number(s.pricing.margin_pct)},exchange:{...s.exchange,percent:Number(s.exchange.percent),add:Number(s.exchange.add),fixed:Number(s.exchange.fixed)},valid_days:Number(s.valid_days),letterhead_id:s.letterhead_id||null});D.settings=j.settings;D.dirty=false;ctx.flash('Настройки компании сохранены')},false)}});
 return {markDirty(){D.dirty=true;},startDraft(values){if(D.dirty&&!window.confirm('Заменить несохранённый вариант?'))return false;D.draft={...makeDraft(null),...values};D.dirty=true;D.error='';ctx.render();return true;},optionCards,incomingHtml,options:()=>D.options,getDraft:()=>D.draft,load,settingsLoad,requestHtml,settingsHtml,hasDirty:()=>D.dirty,isBusy:()=>D.busy,reset:()=>{epoch++;D.id='';D.draft=null;D.dirty=false;D.error='';D.options=[];D.offers=[];D.settings=null;D.showArchive=false;D.selected.clear()}};
}};
})();
