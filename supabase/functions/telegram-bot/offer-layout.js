/* Shared by the static CRM pages and the Telegram Edge Function. */
(function () {
  'use strict';

  const carOutline = 'M 2 32 Q 3 25 13 23 L 37 18 L 55 6 Q 59 3 69 3 L 91 3 Q 101 3 110 10 L 124 19 L 146 22 Q 158 24 162 31 L 164 39 L 153 39 M 129 39 L 50 39 M 26 39 L 5 39 Q 2 39 2 32 M 44 18 L 118 18 M 79 5 L 79 18';

  function rows(text, font, size, limit) {
    const words = String(text ?? '').trim().split(/\s+/u).filter(Boolean);
    const result = [];
    let row = '';
    for (const word of words) {
      const next = row ? row + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) <= limit) {
        row = next;
        continue;
      }
      if (row) result.push(row);
      row = '';
      for (const character of word) {
        if (row && font.widthOfTextAtSize(row + character, size) > limit) {
          result.push(row);
          row = '';
        }
        row += character;
      }
    }
    if (row) result.push(row);
    return result;
  }

  function date(value, options = {}) {
    // Use the calendar date recorded on the offer on every device.
    const day = String(value).match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    return new Date(day || value).toLocaleDateString('ru-RU', {timeZone:'UTC', ...options});
  }

  function heading(number, createdAt) {
    const name = number ? 'КП № ' + number : 'КП';
    return name + ' от ' + date(createdAt, {day:'numeric', month:'long', year:'numeric'});
  }

  async function renderOffer(lib, fontkit, fontBytes, model, loadPhoto) {
    const doc = await lib.PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(fontBytes, { subset: true });
    const { rgb } = lib;
    const ink = rgb(.09, .15, .17);
    const secondary = rgb(.29, .34, .35);
    const accent = rgb(.59, .24, .12);
    const rule = rgb(.78, .80, .79);
    const pale = rgb(.94, .95, .94);
    const dealer = model.dealer || {};
    const template = model.letterhead;
    let stationery, background;
    if (template?.type === 'application/pdf') stationery = await lib.PDFDocument.load(template.data);
    if (template?.type === 'image/png') background = await doc.embedPng(template.data);
    if (template?.type === 'image/jpeg') background = await doc.embedJpg(template.data);

    let page, width, height, left, span, bottom, cursor, compactContacts;
    let continuation = '';
    const sheets = [];
    const amount = new Intl.NumberFormat('ru-RU');
    const title = heading(model.number, model.createdAt);
    const valid = date(model.validUntil);

    // Text uses top-origin baselines; images and rules share the same coordinates.
    function label(text, x, baseline, size, color = ink, bold = false) {
      if (bold) page.pushOperators(lib.pushGraphicsState(), lib.setStrokingRgbColor(color.red, color.green, color.blue),
        lib.setLineWidth(size * .026), lib.setTextRenderingMode(lib.TextRenderingMode.FillAndOutline));
      page.drawText(text, { x, y: height - baseline, size, color, font });
      if (bold) page.pushOperators(lib.popGraphicsState());
    }

    function line(x1, x2, top, color = rule, thickness = .65) {
      page.drawLine({ start: { x: x1, y: height - top }, end: { x: x2, y: height - top }, thickness, color });
    }

    async function newPage(continued = false) {
      page = stationery ? doc.addPage((await doc.copyPages(stationery, [0]))[0]) : doc.addPage([595.28, 841.89]);
      const size = page.getSize();
      if (background) page.drawImage(background, { x: 0, y: 0, width: size.width, height: size.height });
      const scale = Math.min(size.width / 595.28, size.height / 720);
      width = size.width / scale;
      height = size.height / scale;
      span = Math.min(width - 80, 570);
      left = (width - span) / 2;
      page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(scale, 0, 0, scale, 0, 0));
      const top = template ? 142 : 44;
      bottom = height - (template ? 126 : 70);
      const managerLines = rows(model.manager && 'Менеджер · ' + model.manager, font, 10, dealer.phone ? span * .59 : span);
      const phoneLines = rows(dealer.phone, font, 10, model.manager ? span * .37 : span);
      const contactLines = Math.max(managerLines.length, phoneLines.length);
      compactContacts = contactLines <= 3;
      const contactHeight = compactContacts && contactLines ? contactLines * 14 + 7 : 0;
      bottom -= contactHeight;
      sheets.push({page, height, left, span, bottom, contactHeight, managerLines, phoneLines});
      label(title, left, top, 15, ink, true);
      cursor = top + 14;
      line(left, left + span, cursor, ink, 1);
      cursor += 22;
      if (continued && continuation) {
        label(continuation, left, cursor + 10, 10, secondary);
        cursor += 23;
      }
    }

    async function room(space) {
      if (cursor + space > bottom) await newPage(true);
    }

    async function paragraph(text, size, {color = ink, bold = false, gap = 0, leading = size * 1.48} = {}) {
      for (const part of String(text ?? '').split(/\r?\n/u)) {
        for (const row of rows(part, font, size, span)) {
          await room(leading);
          label(row, left, cursor + size, size, color, bold);
          cursor += leading;
        }
      }
      cursor += gap;
    }

    async function imageFor(id) {
      if (!loadPhoto) return null;
      let data;
      try {
        data = await loadPhoto(id);
      } catch (error) {
        if ((error?.code || error?.message) === 'crm_not_found') return null;
        throw error;
      }
      if (!data) return null;
      try {
        return /^data:image\/png[;,]/i.test(data) ? await doc.embedPng(data) : await doc.embedJpg(data);
      } catch { return null; } // An unreadable attachment can still use the missing-photo layout.
    }

    function photo(image, x, top, w, h) {
      const y = height - top - h;
      page.drawRectangle({ x, y, width: w, height: h, color: pale });
      const cover = Math.max(w / image.width, h / image.height);
      const fit = Math.min(w / image.width, h / image.height);
      // Lightly crop matching landscape frames. Keep narrow/portrait photos intact.
      const scale = cover / fit < 1.24 ? cover : fit;
      const iw = image.width * scale, ih = image.height * scale;
      page.pushOperators(lib.pushGraphicsState(), lib.rectangle(x, y, w, h), lib.clip(), lib.endPath());
      page.drawImage(image, { x: x + (w - iw) / 2, y: y + (h - ih) / 2, width: iw, height: ih });
      page.pushOperators(lib.popGraphicsState());
    }

    function placeholder(top, frameHeight) {
      const baseline = height - top - frameHeight;
      page.drawRectangle({x:left, y:baseline, width:span, height:frameHeight, color:pale});
      const cx = left + span / 2;
      const stroke = rgb(.39, .46, .47);
      const pathTop = top + frameHeight / 2 - 34;
      const x = cx - 83;
      // A generic side profile, deliberately distinct from a photograph of a particular lot.
      page.drawSvgPath(carOutline, {
        x, y:height - pathTop, borderColor:stroke, borderWidth:1.4
      });
      for (const wheel of [38, 141]) {
        page.drawCircle({x:x + wheel, y:height - pathTop - 39, size:9.4, borderColor:stroke, borderWidth:1.4});
        page.drawCircle({x:x + wheel, y:height - pathTop - 39, size:3, borderColor:stroke, borderWidth:.9});
      }
      const caption = 'Фото пока нет';
      label(caption, cx - font.widthOfTextAtSize(caption, 11) / 2, pathTop + 74, 11, secondary);
    }

    for (const [index, car] of model.cars.entries()) {
      await newPage();
      if (model.client) await paragraph('Клиент · ' + model.client, 10, {color:secondary});
      cursor += 15;
      const option = 'Вариант ' + (index + 1) + ' из ' + model.cars.length;
      const runningTitle = option + ' · ' + String(car.title).replace(/\s+/g, ' ').trim();
      continuation = font.widthOfTextAtSize(runningTitle, 10) < span ? runningTitle : option;
      await paragraph(option.toUpperCase(), 9, {color:accent, bold:true, gap:2});
      await paragraph(car.title, 29, {leading:35, bold:true, gap:14});

      const ids = car.photo_ids || [];
      let first, next = 0;
      while (!first && next < ids.length) first = await imageFor(ids[next++]);
      const proposedHeight = first ? 286 : 154;
      // Keep the photograph and price together when a custom letterhead reduces usable space.
      if (bottom - cursor < 190) await newPage(true);
      const frameHeight = Math.min(proposedHeight, bottom - cursor - 84);
      if (first) photo(first, left, cursor, span, frameHeight);
      else placeholder(cursor, frameHeight);
      cursor += frameHeight + 18;

      const price = amount.format(car.price) + ' ₽';
      const priceSize = 26;
      const termLeft = left + Math.max(span * .53, font.widthOfTextAtSize(price, priceSize) + 20);
      label('Стоимость', left, cursor + 10, 10, secondary);
      label(price, left, cursor + 41, priceSize, ink, true);
      const termRows = rows(car.term, font, 14, left + span - termLeft);
      if (termRows.length && termRows.length <= 2 && termLeft < left + span - 80) {
        label('Срок поставки', termLeft, cursor + 10, 10, secondary);
        termRows.forEach((s, i) => label(s, termLeft, cursor + 36 + i * 18, 14));
      }
      cursor += 65;
      if (termRows.length > 2 || (termRows.length && termLeft >= left + span - 80)) {
        await paragraph('Срок поставки · ' + car.term, 12, {gap:8});
      }
      line(left, left + span, cursor);
      cursor += 12;
      if (car.description) await paragraph(car.description, 12, {gap:6});

      let galleryIndex = 0;
      const cellH = 119, cellW = (span - 8) / 2;
      for (; next < ids.length; next++) {
        const item = await imageFor(ids[next]);
        if (!item) continue;
        if (galleryIndex % 2 === 0) {
          await room(cellH + (galleryIndex === 0 ? 29 : 6));
          if (galleryIndex === 0) await paragraph('Другие фотографии', 10, {color:secondary, gap:6});
        }
        photo(item, left + (galleryIndex % 2) * (cellW + 8), cursor, cellW, cellH);
        if (++galleryIndex % 2 === 0) cursor += cellH + 6;
      }
      if (galleryIndex % 2) cursor += cellH + 6;
    }

    if (!page) await newPage();
    continuation = '';
    if (model.offerNote?.trim()) {
      await room(45);
      cursor += 6;
      await paragraph('Условия предложения', 11, {bold:true, gap:3});
      await paragraph(model.offerNote, 11, {gap:7});
    }
    const contactDetails = [
      !compactContacts && model.manager && 'Менеджер · ' + model.manager,
      !compactContacts && dealer.phone, dealer.address, dealer.inn && 'ИНН ' + dealer.inn
    ].filter(Boolean);
    if (contactDetails.length) {
      await room(53);
      cursor += 5;
      line(left, left + span, cursor);
      cursor += 10;
      for (const contact of contactDetails) {
        await paragraph(contact, 10, {color:secondary});
      }
    }

    for (const [index, sheet] of sheets.entries()) {
      ({ page, height, left, span, bottom } = sheet);
      line(left, left + span, bottom + 13);
      if (sheet.contactHeight) {
        sheet.managerLines.forEach((s, i) => label(s, left, bottom + 30 + i * 14, 10, ink, true));
        sheet.phoneLines.forEach((s, i) => label(s, left + span - font.widthOfTextAtSize(s, 10), bottom + 30 + i * 14, 10));
      }
      const footerBaseline = bottom + 30 + sheet.contactHeight;
      label('Цена действует до ' + valid, left, footerBaseline, 9, secondary);
      const count = (index + 1) + ' / ' + sheets.length;
      label(count, left + span - font.widthOfTextAtSize(count, 9), footerBaseline, 9, secondary);
      page.pushOperators(lib.popGraphicsState());
    }
    doc.setTitle(title);
    doc.setProducer('Подбор');
    return doc.save();
  }

  globalThis.PodborOfferLayout = { renderOffer, carOutline, heading, date };
})();
