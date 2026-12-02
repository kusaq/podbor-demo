const duration = /(?:\d+|один|одного|два|две|двух|три|тр[её]х|четыре|пять|десять|несколько|пару)\s*(?:рабочих\s+)?(?:дн(?:ей|я)|день|сут[а-я]*|недел[а-я]*|месяц[а-я]*)/iu;
const availability = /в наличии|уже на складе|готов к выдаче|(?:доставим|привез[её]м|можно забрать)\s+(?:сегодня|завтра|сразу)/iu;
const unknownTerm = /срок[а-я ]{0,18}(?:неизвест|не (?:зна|скаж|обещ|назов)|уточн)|(?:не знаю|уточню)[ ,]+(?:пока )?срок/iu;
const feeNames = ['logistics','duty','commission','recycling','documents'];
const rubleAmount = /(\d+(?:[ \u00a0\u202f.,]\d{3})*)\s*(?:в\s+)?(?:руб[а-я.]*|₽|RUB)(?!\p{L})/giu;
const finalAnswer = /^(?:да[\s,!.]+)?(?:окончательн[а-я]*|итогов[а-я]*|(?:вс[её]\s+)?(?:включено|входит)|без доплат)[.! ]*$/iu;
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

export function applyDeliveryTerm(input, reply, history) {
  if (input.draft_question !== termQuestionText || input.previous?.kind !== 'quote') return null;
  const term = deliveryTermAnswer(reply);
  if (!term) return null;
  const fields={...input.previous,term};
  // Older drafts dropped the breakdown on every ETA retry. Recover amounts
  // from that same quote only if every intervening correction was just an ETA.
  if (history && fields.quote_mode==='turnkey' && !feeNames.some(key=>key in fields)) {
    const prefix=history.additions ? history.additions+'\n' : '';
    const additions=String(input.corrections || '');
    if (additions.startsWith(prefix) && additions.slice(prefix.length).split('\n').every(deliveryTermAnswer)) {
      for (const key of feeNames) if (key in history.fields) fields[key]=history.fields[key];
    }
  }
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

// Keep a mixed-currency quote private until the supplier resolves the actual amount.
export function checkSupplierQuote(input, draft) {
  const fields = {...draft.fields};
  const source = String(input.source || '');
  const corrections = String(input.corrections || '');
  const lastReply = corrections.trim().split('\n').at(-1)?.trim() || '';
  const prior = input.previous || {};
  const priorQuestion = String(input.draft_question || '');
  const askedFinal = /окончательн|итогов[а-я]* цен|цен[а-я ]+под ключ|сумм[а-я ]+под ключ/iu.test(priorQuestion);
  const needsAmount = /(?:какая|какую|назовите|укажите|напишите).{0,30}(?:цен|сумм)|цифрами/iu.test(priorQuestion);
  const answeredFinal = askedFinal && !needsAmount && (finalAnswer.test(lastReply) || /^да[.! ]*$/iu.test(lastReply) && !/или/iu.test(priorQuestion));
  const correctedPriceLine = corrections.split('\n').reverse().find(line => /пересч[её]т|(?:цена|машина стоит)|(?:итого|под ключ)\s*[:=]/iu.test(line) && [...line.matchAll(rubleAmount)].length===1);
  const correctedRubles = correctedPriceLine && Number([...correctedPriceLine.matchAll(rubleAmount)][0][1].replace(/\D/g,''));
  const cleanQuestion = typeof draft.question === 'string' && /\p{L}/u.test(draft.question) ? draft.question.trim() : '';
  const mixedCosts = /(?:накладн[а-я]*|остальн[а-я]*|дополнительн[а-я]*)\s+расход/iu.test(source)
    && /(?:курс[а-я]*|[$€]|доллар|евро|USD|EUR)/iu.test(source);
  if (fields.kind === 'unavailable' || (fields.kind !== 'quote' && !mixedCosts && !(answeredFinal && prior.purchase))) return {...draft, question:cleanQuestion};

  const answeringTerm=priorQuestion===termQuestionText;
  const termText = corrections.split(/\n/u).reverse().find(line => statedDeliveryTerm(line,answeringTerm) || duration.test(line) || availability.test(line) || unknownTerm.test(line)) || source;
  const explicitTerm=statedDeliveryTerm(termText,answeringTerm && termText!==source);
  const statedTerm = termText.match(duration)?.[0] || termText.match(availability)?.[0];
  const digits = fields.term && String(fields.term).match(/\d+/gu);
  const dateTerms = fields.term && /(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр|\d{1,2}[./-]\d{1,2})/iu.test(fields.term) && termText.toLowerCase().includes(String(fields.term).toLowerCase());
  const validTerm = fields.term && (dateTerms || statedTerm && (duration.test(fields.term) || availability.test(fields.term)) && (termText.toLowerCase().includes(String(fields.term).toLowerCase()) || !digits || digits.every(n => statedTerm.match(/\d+/gu)?.includes(n))));
  if (explicitTerm) {
    fields.term=explicitTerm;
  } else if (!validTerm) {
    if (statedTerm && !unknownTerm.test(termText)) fields.term = statedTerm;
    else delete fields.term;
  }
  const groupedForeign = /[$€]\s*\d{1,3}[.,]\d{3}(?!\d)|\d{1,3}[.,]\d{3}\s*(?:USD|EUR|доллар|евро)/iu.test(source);
  const cashAnswer = askedFinal && lastReply.match(/^(\d+(?:[ \u00a0\u202f.,]\d{3})*)\s*(₽|руб[а-я.]*|RUB|USD|EUR|JPY|CNY)[.! ]*$/iu);
  const lastAmount = cashAnswer || [...corrections.matchAll(/(?:итого(?:\s+под ключ)?|(?:цена|стоимость|итог)\s+под ключ|под ключ)\s*[:=–-]?\s*(\d+(?:[ \u00a0\u202f.,]\d{3})*)\s*(₽|руб[а-я.]*|RUB|USD|EUR|JPY|CNY)(?!\p{L})/giu)].at(-1);
  const verified = input.previous?.purchase && corrections && /(?:подтверждаю|цена верна|сумма верна)/iu.test(corrections) && fields.purchase===input.previous.purchase && fields.currency===input.previous.currency;
  let priceQuestion = '';
  let finalResolved = false;
  const mismatch = correctedRubles && (prior.currency!=='RUB' || Number(prior.purchase)!==correctedRubles);
  if (answeredFinal && mismatch) {
    fields.kind='quote'; fields.purchase=correctedRubles; fields.currency='RUB'; delete fields.quote_mode;
    for (const key of feeNames) delete fields[key];
    priceQuestion='В сообщении указано '+correctedRubles.toLocaleString('ru-RU')+' ₽, а в прошлом черновике была другая сумма. Напишите итоговую цену под ключ цифрами и валюту.';
  } else if (prior.purchase>0 && prior.currency && answeredFinal) {
    Object.assign(fields,{kind:'quote',purchase:prior.purchase,currency:prior.currency,quote_mode:'turnkey'});
    for (const key of feeNames) delete fields[key];
    finalResolved=true;
  } else if (mixedCosts || groupedForeign || draft.price_check || cashAnswer) {
    if (lastAmount && Number(lastAmount[1].replace(/\D/g,'')) > 0) {
      fields.kind='quote'; fields.purchase=Number(lastAmount[1].replace(/\D/g,''));
      fields.currency=/^(?:руб|₽)/iu.test(lastAmount[2])?'RUB':lastAmount[2].toUpperCase();
      fields.quote_mode='turnkey'; finalResolved=true;
      for (const key of feeNames) delete fields[key];
    } else if (mixedCosts) {
      delete fields.quote_mode;
      for (const key of feeNames) delete fields[key];
      if (correctedRubles) { fields.kind='quote'; fields.purchase=correctedRubles; fields.currency='RUB'; }
      const readPrice = Number(fields.purchase)>0 && ['USD','EUR','JPY','CNY','RUB'].includes(fields.currency) ? Number(fields.purchase).toLocaleString('ru-RU')+' '+fields.currency : '';
      priceQuestion=correctedRubles ? readPrice+' — окончательная цена со всеми расходами?' : (readPrice?'Цена машины '+readPrice+'. ':'')+'Какая итоговая цена со всеми расходами? Напишите сумму и валюту.';
    } else if (!verified) {
      priceQuestion='Проверьте цену автомобиля и валюту. Если сумма верна, напишите «Подтверждаю», иначе пришлите верную цену.';
    }
  }
  const termQuestion = !input.question && !fields.term && !unknownTerm.test(termText) ? termQuestionText : '';
  if (priceQuestion || termQuestion || finalResolved || mixedCosts || groupedForeign || (draft.fields.term && !validTerm)) {
    const summary = priceQuestion ? 'Сумму нужно сверить с поставщиком.' : fields.quote_mode==='turnkey' ? 'Поставщик указал итоговую цену под ключ.' : 'Поставщик предложил автомобиль.';
    return {fields:fields.kind==='quote'?fields:{kind:'clarification'},summary,question:priceQuestion || termQuestion};
  }
  const redundantTermQuestion=fields.term && /^(?:какой|уточните|укажите)\s+срок(?: поставки| доставки)?\s*[?.!]?(?:\s*Если пока неизвестен, так и напишите\.)?$/iu.test(cleanQuestion);
  return {...draft,fields,question:redundantTermQuestion?'':cleanQuestion};
}
