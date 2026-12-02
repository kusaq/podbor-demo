'use strict';
// Source screens for a single request in the Telegram Mini App.
window.mobileSourceHtml = function({view, pane, inbox, request, thread, writable, values, messages, listingFields, input, action, esc, stamp, icon, options, sourceOption, callDrafts}) {
  const button = (name, label, value='', primary=false) => action(name,label,value,primary?'primary':'ghost');
  const refresh = (label) => '<button type="button" class="src-icon" data-flow="refresh" aria-label="'+label+'">'+icon('undo','i-s')+'</button>';
  const heading = (name, side='') => '<div class="src-heading"><h3>'+esc(name)+'</h3>'+side+'</div>';
  const empty = (title, hint) => '<div class="src-empty"><b>'+esc(title)+'</b><p>'+esc(hint)+'</p></div>';
  const safeLink = value => /^https:\/\//i.test(value||'');
  const external = (url, label) => '<a class="src-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+icon('next','i-s')+'</a>';
  const price = (amount,currency) => amount>0?Number(amount).toLocaleString('ru-RU')+' '+(currency==='RUB'?'₽':currency||''):'Цена по запросу';
  const delivery = t => window.requestProgress({threads:[{state:t.delivery,followup:t.followup,replied:t.messages.some(m=>m.incoming)}]},[],[]).rows[0].label;

  const showOption=(o,withTitle=false)=>sourceOption(o,withTitle,!!request.archived_at);
  const savedGroup=rows=>rows.length?'<section class="src-saved">'+heading('Ранее сохранённые расчёты')+'<div class="src-rows">'+rows.map(o=>showOption(o,true)).join('')+'</div></section>':'';

  if(view==='suppliers'){
    const threads=inbox.threads||[], spec=inbox.spec||{};
    if(pane==='dispatch'){
      return '<form class="src-sheet" id="wf-dispatch">'+heading('Параметры рассылки')+
        '<div class="fields">'+input('brand','Марка',values.brand??spec.brand)+input('color','Цвет',values.color??spec.color)+
        input('trim','Комплектация',values.trim??spec.trim)+'</div><p class="footnote">На следующем шаге выберите, кому отправить запрос.</p>'+
        '<button class="btn primary">Выбрать получателей</button></form>';
    }
    if(pane==='thread'&&thread){
      const log=messages(thread,writable,true,id=>{const o=options.find(o=>o.id===id);return o?showOption(o,true):null;});
      const reply=writable?'<details class="src-reply"'+(values.reply?' open':'')+'><summary>Написать поставщику</summary><form id="wf-reply">'+
        '<label class="field">Сообщение для '+esc(thread.name)+'<textarea data-wf="reply" required maxlength="2500" placeholder="Например, сколько стоит доставка?">'+esc(values.reply||'')+'</textarea></label>'+
        '<button class="btn primary">Отправить поставщику</button></form></details>':'';
      return '<section class="src-thread wf-inbox">'+heading(thread.name,refresh('Обновить ответы'))+'<span class="src-state">'+esc(delivery(thread))+'</span>'+reply+
        (log?'<ol class="wf-log src-log">'+log+'</ol>':empty('Ответов пока нет','Когда поставщик ответит, сообщение появится здесь.'))+'</section>';
    }
    const rows=[...threads].sort((a,b)=>String(b.messages.at(-1)?.at||'').localeCompare(String(a.messages.at(-1)?.at||''))).map(t=>{
      const last=t.messages.at(-1);
      const preview=last&&(last.text||(last.photos?.length?'Фото автомобиля':''));
      return '<button class="src-thread-row" data-flow="conversation" data-value="'+esc(t.id)+'"><span><strong>'+esc(t.name)+'</strong><small>'+esc(delivery(t))+'</small>'+
        (preview?'<span class="src-preview">'+esc(preview)+'</span>':'')+'</span><span class="src-aside">'+(last?'<time>'+esc(stamp(last.at))+'</time>':'')+icon('next','i-s')+'</span></button>';
    }).join('');
    const noRoute=Object.hasOwn(inbox,'eligible')&&!inbox.eligible;
    return '<section class="src-home wf-inbox">'+heading('Диалоги'+(threads.length?' · '+threads.length:''),refresh('Обновить ответы'))+
      (rows?'<div class="src-rows">'+rows+'</div>':empty('Запрос ещё не отправлен',noRoute?'Попросите администратора добавить поставщика для этой марки и модели.':'Выберите получателей, чтобы запрос ушёл в Telegram.'))+
      (writable&&(!noRoute||threads.length)?button('dispatchForm',threads.length?'Запросить у других поставщиков':'Выбрать получателей','',!threads.length):'')+'</section>'+savedGroup(options.filter(o=>!threads.some(t=>t.messages.some(m=>m.option_id===o.id))));
  }

  const stock=view==='stock', source=(inbox.sources||[]).find(s=>s.source===view);
  const listings=stock?[]:inbox.listings||[];
  const state=source?.state||'absent';
  const statusText={disabled:'Автопоиск выключен в настройках салона',unconfigured:stock?'МойСклад не подключён':'Выгрузка площадок не подключена',pending:'Поиск в очереди',running:'Идёт поиск',ready:'Поиск завершён',failed:'Не удалось загрузить результаты',absent:'Поиск ещё не запускался'};
  const resultRows=(source?.results||[]).map((lot,i)=>({lot,i})).filter(({lot})=>stock||!lot.link||!listings.some(l=>l.link===lot.link));

  const sourceStatus='<div class="src-connection"><span>'+esc(statusText[state]||'Статус неизвестен')+'</span>'+refresh('Обновить результаты')+'</div>';
  const linked=new Set();
  function vehicle(lot,index,manual){
    const val=(manual?'manual':view)+':'+index;
    const callPrice=lot.calls?.find(c=>c.actual_price!=null)?.actual_price;
    const facts=[lot.vehicle?.year,lot.vehicle?.mileage!=null?Number(lot.vehicle.mileage).toLocaleString('ru-RU')+' км':'',lot.vehicle?.color,lot.term].filter(Boolean);
    const url=safeLink(lot.link)?lot.link:null;
    const calculations=url?options.filter(o=>(o.input?.vehicle?.listing_url||o.source_name)===url):[];
    for(const o of calculations)linked.add(o.id);
    let site='';
    if(url){try{site=new URL(url).hostname.replace(/^www\./,'');}catch{/* invalid legacy URL */}}
    const call=manual&&inbox.manager_flow?window.PodborLots.callDetails(lot,index,writable,callDrafts.get(lot.link)):'';
    const contact=window.PodborLots.callLink(lot);
    return '<article class="src-lot"><div class="src-lot-head"><strong>'+esc(lot.title)+'</strong><b>'+esc(price(callPrice??lot.purchase,lot.currency))+'</b></div>'+
      (facts.length?'<p>'+esc(facts.join(' · '))+'</p>':'')+
      (manual&&inbox.manager_flow?'<small>'+esc(window.PodborLots.callStatus(lot))+'</small>':'')+
      '<div class="src-actions">'+(!calculations.length&&writable?button('source','Рассчитать вариант',val,true):'')+
      (contact||'')+(url?external(url,site||'Объявление'):'')+
      (!stock&&!manual&&writable&&url&&lot.currency==='RUB'?button('saveListing','В обзвон',String(index)):'')+'</div>'+call+calculations.map(o=>showOption(o,o.title!==lot.title)).join('')+'</article>';
  }
  if(!stock && pane==='listing' && writable){
    return '<form class="src-sheet" id="wf-listing">'+heading('Новое объявление')+'<div class="fields">'+
      input('listingUrl','Ссылка на объявление *',values.listingUrl,'url','required placeholder="https://…"')+
      input('listingTitle','Автомобиль *',values.listingTitle??request.model,'text','required')+
      input('listingPrice','Цена объявления, ₽',values.listingPrice,'number','min="1"')+listingFields(values)+'</div><button class="btn primary">Сохранить объявление</button></form>';
  }
  const found=resultRows.map(({lot,i})=>vehicle(lot,i,false)).join('');
  const saved=listings.map((lot,i)=>vehicle(lot,i,true)).join('');
  const searchLinks=!stock&&writable?'<div class="src-market-tools">'+button('listingForm','Добавить объявление','',true)+'<div class="src-market-links">'+
    external('https://www.avito.ru/rossiya/avtomobili?q='+encodeURIComponent(request.model||''),'Найти на Авито')+external('https://auto.ru/cars/all/','Открыть Авто.ру')+'</div></div>':'';
  const description=stock?{ready:'По модели из заявки совпадений нет.',unconfigured:'Попросите администратора подключить учётную запись склада.',disabled:'Администратор может включить поиск по складу в настройках.',pending:'Обновите результаты чуть позже.',running:'Обновите результаты чуть позже.',failed:'Можно повторить поиск или вернуться к другим источникам.'}:{ready:'По параметрам заявки совпадений нет.',unconfigured:'Можно найти машину на площадке и добавить ссылку вручную.',disabled:'Объявления по ссылке можно добавлять вручную.',pending:'Результаты появятся после завершения поиска.',running:'Результаты появятся после завершения поиска.'};
  const intro=stock?'Автомобили в наличии':'Результаты автопоиска';
  const retry=writable&&['failed','ready'].includes(state)?'<details class="src-retry"><summary>Повторный поиск</summary><p class="footnote">Поиск обновит остатки склада и выгрузку площадок для этой заявки.</p>'+button('retry','Запустить поиск')+'</details>':'';
  return '<div class="src-home">'+searchLinks+(saved?'<section class="lot-calls">'+heading('Сохранённые объявления · '+listings.length)+'<div class="src-rows">'+saved+'</div></section>':'')+
    '<section>'+heading(intro+(found?' · '+resultRows.length:''))+sourceStatus+
    (found?'<div class="src-rows">'+found+'</div>':'<p class="src-note">'+esc((!stock&&!writable&&['disabled','unconfigured'].includes(state)?'Для этой заявки доступны ранее сохранённые объявления.':description[state])||(stock?'Результатов по этой заявке пока нет.':'Объявлений из выгрузки пока нет.'))+'</p>')+
    retry+'</section>'+savedGroup(options.filter(o=>!linked.has(o.id)))+'</div>';
};
