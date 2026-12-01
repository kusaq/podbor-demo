// The target comes from a message already delivered to this user by our outbox.
// Telegram text, the model and the most recently viewed card cannot select it.
export function messageTarget(row, supplier) {
  if (!row) return null;
  const body=row.body || {};
  if (body.input_target) return body.input_target;
  const key=row.dedupe_key || '';
  const buttons=(body.reply_markup?.inline_keyboard || []).flat().map(b=>b.callback_data || '');
  const draft=buttons.find(b=>b.startsWith('rdedit:'));
  if (draft) return {kind:'draft',revision:draft.slice(7)};
  const intake=buttons.find(b=>b.startsWith('leadno:'));
  if (intake && !supplier) return {kind:'intake',revision:intake.slice(7)};
  if (supplier && row.thread_id) {
    if (key.startsWith('reply:')) return {kind:'question',question:row.id};
    const photo=buttons.find(b=>b.startsWith('addpic:'));
    if (photo) return {kind:'photo',photo:photo.slice(7)};
    if (key.startsWith('dispatch:') || row.reminder==='supplier' || row.proposal_id && row.message_id) return {kind:'supplier'};
  }
  if (!supplier && row.request_id && (row.activity_id || row.reminder || key.startsWith('received:') || body.offer_id)) {
    return {kind:row.thread_id?'dialog':'request',offer:body.offer_id};
  }
  return null;
}

export function newLeadMessage(m) {
  const text=String(m.text || m.caption || '').trim();
  if (m.forward_origin || m.forward_from || m.forward_date || m.forward_sender_name) {
    return (!!text || !!m.voice) && !/^(?:да|нет|подтверждаю|окончательная|итого|\d+[ \u00a0]*(?:дн(?:ей|я)|недел[а-я]*|руб[а-я]*|₽))(?:[,.!\s]|$)/iu.test(text);
  }
  return /^(?:\/new(?:@\w+)?(?:\s|$)|(?:создай|создать|заведи|добавь|оформи)\s+(?:новую\s+)?заявку(?:[\s:.]|$)|новая заявка(?:[\s:.]|$)|клиент(?:у|ка)?\s+(?:ищет|нужен|нужна|хочет купить)\s+\S)/iu.test(text)
    || /(?:^|[.!?]\s+)(?:ищу|подберите|хочу купить|нужно подобрать)\s+\S/iu.test(text)
    || /(?:^|\n)\s*(?:имя|клиент|телефон)\s*:/iu.test(text) && /(?:^|\n)\s*(?:марка|модель|автомобиль)\s*:/iu.test(text);
}
