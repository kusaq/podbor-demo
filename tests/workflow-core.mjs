import assert from 'node:assert/strict';
import {structuredReply,BotEngine} from '../supabase/functions/telegram-bot/core.mjs';
import {searchSource} from '../supabase/functions/telegram-bot/sources.mjs';
import {intakeFields} from '../supabase/functions/telegram-bot/intake.mjs';
import {formLeadFields} from '../lead-form.mjs';
import {applyQuotedAmount,readMoney,applyDeliveryTerm,checkSupplierQuote} from '../supabase/functions/telegram-bot/supplier-quote.mjs';
const supplierInput={source:'GT Mercedes, пробег 110.000, цвет синий. Стоит $9.500 по курсу на сегодня плюс-минус 88 + 750.000 все остальные накладные расходы чтобы под ключ доставить.'};
for(const value of ['100к','100тыс','100 тыс.','100k']){
 assert.equal(readMoney(value).amount,100000);
 assert.equal(intakeFields('Бюджет '+value).budget,100000);
 const offer=structuredReply('Цена авто: '+value+' USD\nДоставка: '+value+'\nСрок: 1.5 месяца','Rover');
 assert.deepEqual([offer.parsed.purchase,offer.parsed.currency,offer.parsed.logistics,offer.parsed.term],[100000,'USD',100000,'1,5 месяца']);
}
assert.equal(readMoney('100 км'),null);
assert.equal(applyQuotedAmount({previous:{kind:'quote'},draft_question:'Укажите стоимость доставки в рублях.'},'100тыс').fields.logistics,100000);
assert.equal(applyQuotedAmount({previous:{kind:'quote'},draft_question:'Укажите утильсбор и стоимость доставки.'},'100к'),null);
const incorrectQuote={fields:{kind:'quote',model:'Mercedes-Benz AMG GT',mileage:110000,purchase:9500,currency:'USD',logistics:750000,delivery_to:'Казань',term:'плюс-минус 88 дней'},summary:'Доставка включена. Срок 88 дней.',question:'}}'};
const pending=checkSupplierQuote(supplierInput,incorrectQuote);
assert.equal(pending.fields.term,undefined);assert.equal(pending.fields.logistics,undefined);assert.equal(pending.fields.purchase,undefined);
const standalone=checkSupplierQuote({source:'Общая сумма под ключ 2400000 RUB'},{fields:{kind:'quote',purchase:2400000,currency:'RUB'}});
assert.equal(standalone.fields.purchase,undefined);
const explicit=checkSupplierQuote({source:'Цена авто: 9500 USD'},{fields:{kind:'quote',purchase:9500,currency:'USD'}});
assert.equal(explicit.fields.purchase,9500);assert.equal(explicit.fields.logistics,undefined);
const rover={kind:'quote',model:'Range Rover',years:'2025',mileage:350,color:'Серый',delivery_to:'Казань',purchase:17000000,currency:'RUB',logistics:400000,duty:3500000,recycling:3500000};
const missingTerm=checkSupplierQuote({source:'Цена авто: 17000000 RUB'},{fields:rover,summary:''});
assert.match(missingTerm.question,/Какой срок поставки/);
const waitingForTerm={draft_question:missingTerm.question,previous:rover,previous_summary:missingTerm.summary};
for (const [reply,term] of [
  ['Гдето месяц','примерно месяц'],['где-то месяц','примерно месяц'],['около месяца','около месяца'],
  ['через неделю','через неделю'],['от 30 до 45 дней','от 30 до 45 дней'],['к 20 декабря','к 20 декабря'],
  ['1.5 месяца','1,5 месяца'],['1,5 месяца','1,5 месяца'],['1.5мес','1,5 мес.'],
  ['Пока не знаю','Пока неизвестен'],['уточню','Пока неизвестен'],
]) {
  const result=applyDeliveryTerm(waitingForTerm,reply);
  assert.deepEqual(result.fields,{...rover,term});
  assert.equal(result.question,'');
}
for(const reply of ['курс 88','месяц, а доставка теперь 500 000','Не месяц','кредит на месяц'])assert.equal(applyDeliveryTerm(waitingForTerm,reply),null);
assert.equal(applyDeliveryTerm({...waitingForTerm,draft_question:'Какая итоговая цена?'},'месяц'),null);
const noFees={...rover};delete noFees.logistics;delete noFees.duty;delete noFees.recycling;
const changedCosts={...waitingForTerm,previous:noFees,corrections:'Все расходы изменились\nгдето месяц'};
assert.deepEqual(applyDeliveryTerm(changedCosts,'гдето месяц',{fields:rover,additions:''}).fields,{...noFees,term:'примерно месяц'});
const withTerm=checkSupplierQuote({source:'Range Rover. Срок: где-то месяц.'},{fields:{...rover,term:'30 дней'},summary:'Автомобиль',question:'Какой срок поставки?'});
assert.deepEqual(withTerm.fields,{...rover,term:'примерно месяц'});assert.equal(withTerm.question,'');
const roverMessage=checkSupplierQuote({source:'17млн в рублях 3,3млн утиль + таможная и 400к доставка в мск. До МСК за 1.5мес доедет'},{fields:{...rover,term:'5 месяцев'}});
assert.equal(roverMessage.fields.term,'1,5 мес.');assert.equal(roverMessage.fields.duty,undefined);assert.equal(roverMessage.fields.recycling,undefined);
const cleanReply=checkSupplierQuote({source:'Доставка отдельно.'},{fields:{kind:'clarification'},summary:'Доставка отдельно.',question:'}}'});
assert.equal(cleanReply.question,'');
const withoutBudget='Ищу Volvo XC90. Пробег до 80 тыс км. С бюджетом ещё не определился. Белую не хочу.';
for (const fields of [intakeFields(withoutBudget), formLeadFields(withoutBudget,null,null)]) {
 assert.equal(fields.mileage,80000);assert.equal(fields.budget,undefined);assert.equal(fields.color,undefined);
}
assert.equal(intakeFields('Бюджет 2 450 000 руб. Пробег до 85 тыс км').budget,2450000);
assert.equal(intakeFields('Ищу Toyota Camry до 2 млн.').budget,2000000);
const m='Toyota Camry';
assert.deepEqual(structuredReply('Год: 2022\nПробег: 38 000 км\nЦена: 1 800 000 JPY\nСрок: 45 дней',m).parsed,{model:m,years:'2022',mileage:38000,purchase:1800000,currency:'JPY',term:'45 дней'});
assert.equal(structuredReply('Цена: 100 JPY\nКонтакт: @seller',m),null);
const events=[];
const bot=new BotEngine({actor:async()=>({role:'supplier',active:true}),resolveInput:async(a,m)=>m.reply_to_message?.message_id===7?{kind:'supplier'}:null,replyHelp:async()=>events.push('replyHelp'),readMessage:async(a,m,id)=>{events.push(['review',id]);return true},notice:async()=>events.push('notice')});
for(const message of [{photo:[{file_id:'fixture'}],media_group_id:'album',caption:'Машина'},{voice:{file_id:'voice',duration:12}},{text:'Да, входит'},{text:'90 дней',reply_to_message:{message_id:45}}])await bot.process({id:1,payload:{message}});
await bot.process({id:2,payload:{message:{text:'Да, входит',reply_to_message:{message_id:7}}}});
assert.deepEqual(events,['replyHelp','replyHelp','replyHelp','replyHelp',['review',2]]);
const stock={company:'dealer',model:m,source:'stock'};
const accounts={dealer:{stock_token:'test-secret',market_url:'https://feed.test/vehicles',market_token:'feed-secret'}};
assert.deepEqual(await searchSource({...stock,company:'other'},accounts,()=>assert.fail()),{state:'unconfigured',results:[]});
let result=await searchSource(stock,accounts,async(url,o)=>{assert.equal(url.hostname,'api.moysklad.ru');assert.equal(url.searchParams.get('filter'),'search=Toyota Camry;stockMode=positiveOnly');assert.equal(o.headers.Authorization,'Bearer test-secret');return Response.json({rows:[{name:m,stock:1,reserve:0,price:200000000},{name:'Reserved',stock:1,reserve:1,price:500}]});});
assert.equal(result.results.length,1);assert.equal(result.results[0].purchase,2000000);
result=await searchSource({...stock,source:'market',filters:{year_from:2021,gearbox:'Автомат'}},accounts,async(url,o)=>{assert.equal(url.searchParams.get('model'),m);assert.equal(url.searchParams.get('year_from'),'2021');assert.equal(url.searchParams.get('gearbox'),'Автомат');assert.equal(url.searchParams.has('fuel'),false);assert.equal(o.headers.Authorization,'Bearer feed-secret');return Response.json({rows:[{name:m,price:2800000,url:'https://example.test/a'}]});});
assert.equal(result.results[0].link,'https://example.test/a');
await assert.rejects(()=>searchSource(stock,accounts,async()=>Response.json({}, {status:503})));
console.log('PASS structured text, private photo fallback, stock quantities and units, per-dealer credentials, listing feed and failures');
