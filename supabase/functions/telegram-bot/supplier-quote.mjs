const duration = /(?:\d+|один|одного|два|две|двух|три|тр[её]х|четыре|пять|десять|несколько|пару)\s*(?:рабочих\s+)?(?:дн(?:ей|я)|день|сут[а-я]*|недел[а-я]*|месяц[а-я]*)/iu;
const availability = /в наличии|уже на складе|готов к выдаче|(?:доставим|привез[её]м|можно забрать)\s+(?:сегодня|завтра|сразу)/iu;
const unknownTerm = /срок[а-я ]{0,18}(?:неизвест|не (?:зна|скаж|обещ|назов)|уточн)|(?:не знаю|уточню)[ ,]+(?:пока )?срок/iu;
const termQuestionText = 'Какой срок поставки? Если пока неизвестен, так и напишите.';
const estimate = /^(?:(?:через|за|до|около|примерно|ориентировочно|приблизительно|в течение|от|к)\s+)*(?:(?:\d{1,3}|один|одна|одну|одного|одной|два|две|двух|три|тр[её]х|четыре|пять|десять|несколько|пару|полтора|полторы)(?:\s*(?:[-–—]|до)\s*\d{1,3})?\s+(?:рабочи[хе]\s+)?(?:день|дня|дней|сутки|суток|недел(?:я|ю|и|ь)|месяц(?:а|ев)?)|месяц(?:а)?|недел(?:я|ю|и)|полмесяца|завтра|сегодня|в наличии)(?:\s+плюс-минус)?$/iu;
const unknownAnswer = /^(?:срок(?:и|а)?\s+)?(?:пока\s+)?(?:не\s*(?:знаю|знаем|извест(?:ен|но|ны))|уточн(?:ю|им|яется)|ещ[её] не знаю|без срока)$/iu;
const arrivalDate = /^(?:(?:к|до|после|ориентировочно|примерно)\s+)?(?:[1-9]|[12]\d|3[01])\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+20\d{2})?$/iu;

// Only consume a whole answer to the dedicated delivery-time question. A
// correction containing a new price, a qualification or a refusal still goes to the reader.
export function deliveryTermAnswer(text) {
  const value = String(text || '').toLowerCase().trim().replace(/[.!]+$/u,'').trim()
    .replace(/^(?:срок(?: поставки| доставки)?|доставка|поставка)\s*[:–—-]\s*/u,'')
    .replace(/^(?:где[\s-]*то|плюс[\s-]*минус)\s+/u,'примерно ')
    .replace(/\s+/gu,' ');
  if (unknownAnswer.test(value)) return 'Пока неизвестен';
  return estimate.test(value) || arrivalDate.test(value) ? value : '';
}

export function applyDeliveryTerm(input, reply) {
  if (input.draft_question !== termQuestionText || input.previous?.kind !== 'quote') return null;
  const term = deliveryTermAnswer(reply);
  if (!term) return null;
  if (input.previous.quote_mode==='turnkey') return null;
  const fields={...input.previous,term};
  return {
    fields,
    summary:[input.previous_summary?.trim(), 'Срок поставки: '+term+'.'].filter(Boolean).join('\n').slice(-3000),
    question:'',
  };
}

function statedDeliveryTerm(text, answeringTerm) {
  for (const part of text.split(/[;,\n.!?]/u).reverse()) {
    const mention=part.trim().match(/(?:^|\s)(?:срок(?:и)?(?: поставки| доставки)?|доставка|поставка|доставим|привез[её]м)(?:\s*[:–—-]\s*|\s+)(.+)$/iu);
    const term=deliveryTermAnswer(mention?.[1] || (answeringTerm ? part : ''));
    if (term) return term;
  }
  return '';
}

// The purchase is the vehicle alone. The database collects the missing charges and destination.
export function checkSupplierQuote(input,draft) {
  const cleanQuestion=/\p{L}/u.test(draft.question||'')?String(draft.question).trim():'';
  const previous=input.previous||{};
  if(draft.fields.kind!=='quote')return {...draft,question:cleanQuestion};
  const fields={...(previous.kind==='quote'?previous:{}),...draft.fields};
  const corrections=String(input.corrections||'');
  const source=String(input.source||'');
  const text=[source,corrections].filter(Boolean).join('\n');
  const aggregate=/(?:под\s+ключ|со всеми расходами|всё включено|все включено)/iu;
  const vehicleOnly=/(?:цена (?:самого )?(?:авто(?:мобиля)?|машины)|(?:машина|авто(?:мобиль)?) (?:стоит|отдельно)|(?:без расходов|без сборов)|(?:^|\n)цена\s*:)/iu;
  delete fields.quote_mode;
  if((previous.quote_mode==='turnkey'&&!vehicleOnly.test(corrections)) || (aggregate.test(text)&&!vehicleOnly.test(text))){
    delete fields.purchase;delete fields.currency;
  }
  if(/(?:накладные|общие|остальные) расходы/iu.test(text) && !/(?:логистика|доставка|доставк[ау] до [\p{L} -]+)\s*[:=–-]?\s*\d/iu.test(text))delete fields.logistics;
  const answeringTerm=input.draft_question===termQuestionText;
  const termLine=corrections.split('\n').reverse().find(line=>statedDeliveryTerm(line,answeringTerm)||duration.test(line)||availability.test(line))||source;
  const term=statedDeliveryTerm(termLine,answeringTerm && termLine!==source)||termLine.match(duration)?.[0]||termLine.match(availability)?.[0];
  if(term)fields.term=term;
  else if(previous.term)fields.term=previous.term;
  else if(!fields.term||!text.toLowerCase().includes(String(fields.term).toLowerCase())||!arrivalDate.test(fields.term))delete fields.term;
  const last=corrections.trim().split('\n').at(-1)||'';
  const amount=last.match(/^(?:(?:цена(?: машины| авто)?|авто отдельно)\s*[:=]?\s*)?(\d+(?:[ \u00a0\u202f]\d{3})*)\s*(₽|руб(?:лей|ля)?|RUB|USD|EUR|CNY|JPY)[.! ]*$/iu);
  const priceAmbiguous=draft.price_check || /[$€]\s*\d{1,3}[.,]\d{3}(?!\d)/u.test(source);
  if(amount && /цен[ау]|стоимость|валют/iu.test(input.draft_question||'')){
    fields.purchase=Number(amount[1].replace(/\s/gu,''));fields.currency=/^(?:руб|₽)/iu.test(amount[2])?'RUB':amount[2].toUpperCase();
  }else if(priceAmbiguous && !previous.purchase && !vehicleOnly.test(corrections)){
    delete fields.purchase;delete fields.currency;
  }
  const supplied=fields.purchase>0&&fields.currency&&['logistics','duty','recycling'].every(k=>fields[k]!=null)&&fields.delivery_to;
  const question=!supplied?'':(!input.question&&!fields.term&&!unknownTerm.test(text)?termQuestionText:'');
  return {fields,summary:'Предложение поставщика.',question};
}
