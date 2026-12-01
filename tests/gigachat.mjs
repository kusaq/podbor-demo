import assert from 'node:assert/strict';
import { createGigaChat } from '../supabase/functions/telegram-bot/gigachat.mjs';

let time = Date.now();
let tokens = 0, chats = 0, rejectToken = false;
let reply = { message: { content: '{"fields":{}}' }, finish_reason: 'stop' };
let responseStatus = 200;
const pauses = [];
const {complete} = createGigaChat({
  key: 'test-key', now: () => time, wait: async ms => { pauses.push(ms); },
  send: async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    if (url === 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth') {
      assert.equal(options.headers.Authorization, 'Basic test-key');
      assert.match(options.headers.RqUID, /^[a-f0-9-]{36}$/);
      assert.equal(options.body, 'scope=GIGACHAT_API_PERS');
      tokens++;
      return Response.json({ access_token: 'test-token-' + tokens, expires_at: Math.floor(time / 1000) + 1800 });
    }
    assert.equal(url, 'https://api.giga.chat/v1/chat/completions');
    assert.match(options.headers.Authorization, /^Bearer test-token-/);
    assert.equal(JSON.parse(options.body).model, 'GigaChat-2-Pro');
    chats++;
    if (rejectToken) { rejectToken = false; return new Response(null, { status: 401 }); }
    return Response.json({ choices: [reply] }, { status: responseStatus });
  },
});
const run = () => complete('Верни JSON', { text: 'Команда' });
assert.deepEqual(await Promise.all([run(), run()]), [{ fields: {} }, { fields: {} }]);
assert.equal(tokens, 1);
rejectToken = true;
await run();
assert.equal(tokens, 2);
assert.equal(chats, 4);
time += 29.5 * 60000;
reply.message.content = '```json\n{"ok":true}\n```';
assert.deepEqual(await run(), { ok: true });
assert.equal(tokens, 3);
responseStatus = 429;
await assert.rejects(run, /gigachat_chat_429/);
assert.equal(chats, 8);
assert.deepEqual(pauses, [2000, 5000]);
responseStatus = 200;
reply.finish_reason = 'length';
await assert.rejects(run, /gigachat_incomplete/);
reply.finish_reason = 'stop';
for (const content of ['[]', 'null', 'bad output']) {
  reply.message.content = content;
  await assert.rejects(run, /gigachat_invalid_object/);
}

for (const [task, name] of [['lead', 'preview_client_request'], ['supplier', 'preview_supplier_reply']]) {
  const args = { fields: task === 'lead' ? { model: 'XC90' } : { kind: 'clarification' }, summary: 'Пример' };
  reply = { message: { function_call: { name, arguments: args } }, finish_reason: 'function_call' };
  assert.deepEqual(await complete('Черновик', { task }), args);
  reply.message.function_call.name = 'different_action';
  await assert.rejects(() => complete('Черновик', { task }), /gigachat_invalid_draft/);
}

reply = { finish_reason: 'function_call', message: { function_call: {
  name: 'preview_client_request',
  arguments: {
    fields: { filters: { gearbox: 'Автомат', fuel: 'Бензин', drive: 'Полный' } },
    filter_evidence: { gearbox: 'на автомате', fuel: 'на бензине' }, summary: 'Пример',
  },
} } };
assert.deepEqual((await complete('Черновик', { task: 'lead', source: 'Хочу на автомате', previous: { filters: { drive: 'Полный' } } })).fields.filters,
  { gearbox: 'Автомат', drive: 'Полный' });

let oauthCalls = 0;
const leadInput={task:'lead',source:'Ищу Volvo XC90. Телефон сообщу позже, бюджет пока не определил.'};
const optional={fields:{model:'XC90',phone:'уточнить',budget:0},summary:'Ищет Volvo XC90'};
reply.message.function_call.arguments=JSON.stringify(optional);
assert.deepEqual((await complete('Черновик',leadInput)).fields,{model:'XC90'});
reply.message.function_call.arguments={...optional,fields:{phone:'+7 (999) 001-00-01'}};
assert.equal((await complete('Черновик',{...leadInput,corrections:'Мой номер 8 999 001-00-01'})).fields.phone,'+7 (999) 001-00-01');
reply.message.function_call.arguments={fields:{city:'Москва',color:'Белый',filters:{color:'Белый'}},filter_evidence:{color:'Белую'},summary:'Ищет машину',question:'}}'};
assert.deepEqual(await complete('Черновик',{task:'lead',source:'Ищу Volvo XC90. Белую не хочу.'}),{fields:{filters:{}},summary:'Ищет машину'});
const {complete: badKey} = createGigaChat({ key: 'wrong', send: async () => {
  oauthCalls++;
  return Response.json({ detail: 'sensitive contents' }, { status: 401 });
} });
for (let n = 0; n < 2; n++) await assert.rejects(() => badKey('', {}), { message: 'gigachat_oauth_401' });
assert.equal(oauthCalls, 2);
console.log('PASS GigaChat OAuth, concurrent renewal, expiry, 401 recovery, rate limit, incomplete and invalid responses');

const fileId = 'acb818ad-6471-44fa-aa6a-0fdc63020511';
let speechResult = 'Доставка отдельно.', uploads = 0, deletes = 0;
const speaker = createGigaChat({key: 'test', send: async (url, options) => {
  if (url.endsWith('/oauth')) return Response.json({access_token:'test',expires_at:Date.now()+1800000});
  if (url.endsWith('/files')) {
    uploads++;
    assert.equal(options.body.get('purpose'),'general');
    const file = options.body.get('file');
    assert.equal(file.type,'audio/x-ogg');
    assert.equal(await file.text(),'OggSfixture');
    return Response.json({id:fileId});
  }
  if (url.endsWith('/' + fileId + '/delete')) { deletes++; return new Response(null,{status:204}); }
  assert.equal(url,'https://api.giga.chat/v1/chat/completions');
  const {messages} = JSON.parse(options.body);
  assert.deepEqual(messages[1].attachments,[fileId]);
  return Response.json({choices:[{message:{content:speechResult},finish_reason:'stop'}]});
}});
const ogg = new TextEncoder().encode('OggSfixture');
assert.equal(await speaker.transcribe(ogg),'Доставка отдельно.');
speechResult = '[тишина]';
await assert.rejects(()=>speaker.transcribe(ogg),/gigachat_unreadable_voice/);
assert.equal(uploads,2);
assert.equal(deletes,2);
console.log('PASS private Ogg upload, attachment transcription, silent recording and cleanup');
