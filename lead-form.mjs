import { intakeFields } from './supabase/functions/telegram-bot/intake.mjs';

function localFields(source) {
  const fields = intakeFields(source);
  const client = source.match(/(?:^|\s)для клиента\s+([А-ЯЁ][а-яё-]{1,39})(?=[\s,.;!?]|$)/u);
  if (!fields.client_name && client && /[бвгджзклмнпрстфхцчшщ]а$/u.test(client[1])) fields.client_name = client[1].slice(0, -1);

  const budget = source.match(/бюджет(?:ом)?\s*[:,]?\s*(?:(?:где[- ]то|примерно|около|в районе|до|порядка)\s+)*(\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?\s*(?:млн|миллион[а-я]*|тыс[а-я.]*)?)(?!\d)/iu);
  if (budget) {
    const value = intakeFields('Бюджет: ' + budget[1]).budget;
    if (value) fields.budget = value;
  }
  const shortYear = source.match(/(?:^|\s)год\s+(\d{2}|(?:19|20)\d{2})(?:-?(?:й|ый|ой))?\s+(минимум|максимум)(?=[\s.,;!?]|$)/iu);
  if (!fields.years && shortYear) {
    const n = Number(shortYear[1]);
    const year = shortYear[1].length === 4 ? n : n <= new Date().getFullYear() % 100 + 1 ? 2000 + n : null;
    if (year) fields.years = (shortYear[2].toLowerCase() === 'минимум' ? 'от ' : 'до ') + year;
  }
  return fields;
}

export function formLeadFields(source, reading, catalog) {
  const simple = !/(?:^|\s)(?:не|кроме|или|вместо)(?:\s|$)/iu.test(source);
  const fields = reading?.fields
    ? {...(simple ? localFields(source) : {}), ...reading.fields}
    : localFields(source);
  if (fields.phone) {
    const digits = String(fields.phone).replace(/\D/g,'').slice(-10);
    if (!Array.from(source.matchAll(/\+?\d(?:[ ()-]*\d){9,14}(?!\d)/g)).some(([number])=>number.replace(/\D/g,'').endsWith(digits))) delete fields.phone;
  }
  const sameBrand = !fields.brand || fields.brand.toLowerCase() === catalog?.brand.toLowerCase();
  // Only promote an unambiguous catalog match. Keep the revision separate for supplier routing.
  if (catalog && sameBrand && simple) {
    fields.brand = catalog.brand;
    fields.model = catalog.model;
    if (!fields.trim && catalog.trim) fields.trim = catalog.trim;
  }
  if (fields.model && fields.brand && !fields.model.toLowerCase().startsWith(fields.brand.toLowerCase() + ' ') && fields.model.toLowerCase() !== fields.brand.toLowerCase()) {
    fields.model = fields.brand + ' ' + fields.model;
  }
  const filters = {...fields.filters};
  if (filters.year_from || filters.year_to) fields.years = window.PodborLotTools.yearsText(filters);
  if (filters.mileage_to != null) fields.mileage = filters.mileage_to;
  if (!fields.color && filters.color) fields.color = filters.color;
  // The form lets the manager edit these. Derive their filter values again when saving.
  for (const key of ['year_from', 'year_to', 'mileage_to', 'color']) delete filters[key];
  fields.filters = filters;
  return fields;
}
