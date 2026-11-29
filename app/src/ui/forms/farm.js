// نماذج المزرعة والدورة والتربية المشتركة، والتسجيل اليومي (كل الدورات في شاشة واحدة)، والجرد، وإضافة/خصم طيور، والإقفال.
import { h, clear } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { checkbox, chips, confirmDialog, dateInput, errorBox, field, intInput, moneyInput, monthSelect, openSheet, pickButton, qtyInput, textArea, textInput, toast } from '../components.js';
import { commitEntry, saveButton } from '../forms-common.js';
import { entity, isClosed, listEntities } from '../../core/engine.js';
import { BREEDS, CYCLE_KINDS, CYCLE_STATUS } from '../../core/modules/farms/config.js';
import { farmData, scopeOf } from '../../core/modules/farms/calc.js';
import { ME } from '../../core/modules/common.js';
import { activeCycles, clean, cycleById, cycleLabel, cyclePick, need } from './widgets.js';
import { sharesForm } from './partners.js';
import { collator } from '../widgets.js';

// ---------- المزرعة ----------
export function farmForm(farm = null, { onSaved = null } = {}) {
  openSheet(farm ? 'تعديل المزرعة' : 'مزرعة جديدة', (body, close) => {
    const err = errorBox();
    const name = textInput(farm?.name || '', 'مثال: مزرعة الطريق');
    const place = textInput(farm?.place || '', 'اختياري');
    const note = textArea(farm?.note || '');
    body.append(
      err,
      field('اسم المزرعة', name),
      field('المكان', place),
      field('ملاحظة', note),
      saveButton(
        'حفظ',
        async () => {
          const { result } = await ctx.store.run((b) => b.upsert('farm', clean({ id: farm?.id, name: name.value.trim(), place: place.value.trim(), note: note.value.trim() })));
          toast('تم حفظ المزرعة');
          close();
          onSaved?.(result);
        },
        err,
      ),
      farm && !farm.archived ? h('button', { class: 'btn block', style: { marginTop: '8px' }, text: 'أرشفة المزرعة', onclick: async () => (await ctx.store.run((b) => b.upsert('farm', { id: farm.id, archived: true })), toast('تمت الأرشفة'), close()) }) : null,
    );
  });
}

// ---------- الدورة ----------
export function cycleForm(cycle = null, { farmId = null } = {}) {
  openSheet(cycle ? 'تعديل الدورة' : 'دورة جديدة', (body, close) => {
    const err = errorBox();
    const farms = () => listEntities(ctx.state, 'farm').sort((a, b) => collator.compare(a.name, b.name));
    let farm = cycle?.farmId || farmId || farms()[0]?.id || '';
    const farmBox = h('div', { class: 'picker' });
    const drawFarm = () => {
      clear(farmBox);
      farmBox.append(
        pickButton([{ value: '', label: 'بدون مزرعة' }, ...farms().map((f) => ({ value: f.id, label: f.name }))], farm, { title: 'المزرعة', onChange: (v) => (farm = v) }),
        h('button', { type: 'button', class: 'btn small', text: '+ مزرعة', onclick: () => farmForm(null, { onSaved: (f) => ((farm = f.id), drawFarm()) }) }),
      );
    };
    drawFarm();
    let kind = cycle?.kind || 'layer';
    const name = textInput(cycle?.name || '', 'مثال: عنبر 2 - مايو 2026');
    const house = textInput(cycle?.house || '', 'اختياري');
    let breed = cycle?.breed || BREEDS[0];
    const breedBtn = pickButton(BREEDS.map((b) => ({ value: b, label: b })), breed, { title: 'السلالة', onChange: (v) => (breed = v) });
    const start = dateInput(cycle?.startDate);
    const birds = intInput(cycle?.birds ?? '');
    const age = intInput(cycle?.ageDays ?? '1');
    const lay = h('input', { type: 'date', value: cycle?.layStart || '' });
    const settle = monthSelect(cycle?.settleFrom || '', {});
    settle.prepend(h('option', { value: '', text: 'لم ينتظم الإنتاج بعد' }));
    settle.value = cycle?.settleFrom || '';
    let status = cycle?.status || 'active';
    const end = h('input', { type: 'date', value: cycle?.endDate || '' });
    const note = textArea(cycle?.note || '');
    const layerBox = h('div', {});
    const drawKind = () => {
      clear(layerBox);
      if (kind === 'layer')
        layerBox.append(
          field('بداية البيض (البشاير)', lay, 'قبل البشاير: تربية (رأس مال). من البشاير لحد أول شهر منتظم: «فترة البشاير» ككتلة واحدة.'),
          field('أول شهر منتظم في التسوية', settle, 'من الشهر ده: مكسب/خسارة كل شهر لوحده (بعد انتظام الإنتاج).'),
        );
      else layerBox.append(h('p', { class: 'muted small', text: 'التسمين: الدورة كلها كتلة واحدة، ونتيجتها بعد بيع الطيور (معامل التحويل وتكلفة الكيلو في المؤشرات).' }));
    };
    drawKind();
    body.append(
      err,
      field('المزرعة', farmBox),
      field('النوع', chips(Object.entries(CYCLE_KINDS).map(([value, label]) => ({ value, label })), kind, (v) => ((kind = v), drawKind()))),
      field('اسم مميز للدورة', name, 'العنبر + الشهر والسنة، حتى لا تختلط الدورات'),
      h('div', { class: 'grid2' }, field('العنبر', house), field('السلالة', breedBtn)),
      h('div', { class: 'grid2' }, field('تاريخ البداية', start), field('عدد الطيور', birds)),
      field('عمر الطائر عند البداية (يوم)', age),
      layerBox,
      cycle ? h('div', { class: 'grid2' }, field('الحالة', pickButton(Object.entries(CYCLE_STATUS).map(([value, label]) => ({ value, label })), status, { title: 'الحالة', onChange: (v) => (status = v) })), field('تاريخ النهاية', end)) : null,
      field('ملاحظة', note),
      saveButton(
        'حفظ',
        async () => {
          const b = birds.int();
          const a = age.int();
          need(b !== null && !Number.isNaN(b), 'أدخل عدد الطيور');
          need(a === null || !Number.isNaN(a), 'العمر غير صالح');
          const data = clean({ id: cycle?.id, name: name.value.trim(), farmId: farm || null, kind, house: house.value.trim(), breed, startDate: start.value, birds: b, ageDays: a ?? 0, layStart: kind === 'layer' ? lay.value || null : null, settleFrom: kind === 'layer' ? settle.value || null : null, status, endDate: end.value || null, note: note.value.trim() });
          for (const k of ['farmId', 'layStart', 'settleFrom', 'endDate', 'house']) if (!(k in data)) data[k] = null;
          const { result } = await ctx.store.run((bk) => bk.upsert('cycle', data));
          toast('تم حفظ الدورة');
          close();
          if (!cycle) {
            ctx.nav(`#/cycle/${result.id}/partners`);
            setTimeout(() => sharesForm(result.id, { fromDate: result.startDate, base: [{ personId: ME, num: 1, den: 1 }] }), 60);
          }
        },
        err,
      ),
      cycle && !cycle.archived ? h('button', { class: 'btn block', style: { marginTop: '8px' }, text: 'أرشفة (إخفاء من القوائم)', onclick: async () => (await ctx.store.run((bk) => bk.upsert('cycle', { id: cycle.id, archived: true })), toast('تمت الأرشفة'), close()) }) : null,
      cycle?.archived ? h('button', { class: 'btn block', style: { marginTop: '8px' }, text: 'إلغاء الأرشفة', onclick: async () => (await ctx.store.run((bk) => bk.upsert('cycle', { id: cycle.id, archived: false })), close()) }) : null,
    );
  });
}

// ---------- التربية المشتركة ----------
export function batchForm(batch = null) {
  openSheet(batch ? 'تعديل تربية مشتركة' : 'تربية مشتركة جديدة', (body, close) => {
    const err = errorBox();
    const name = textInput(batch?.name || '', 'مثال: تربية الطريق - يناير');
    const picked = new Set(batch?.cycleIds || []);
    const boxes = activeCycles({ include: [...picked] }).map((c) => {
      const chk = checkbox(cycleLabel(c), picked.has(c.id));
      chk.input.addEventListener('change', () => (chk.input.checked ? picked.add(c.id) : picked.delete(c.id)));
      return chk;
    });
    const note = textArea(batch?.note || '');
    body.append(
      err,
      h('p', { class: 'muted small', text: 'دورات بتتربى طيورها مع بعض في مكان واحد (وبعدين تتوزع). أي مصروف عليها يتقسم بعدد طيور كل دورة وقت المصروف. اختر «تربية مشتركة» في نموذج المصروف.' }),
      field('الاسم', name),
      h('div', { class: 'field' }, h('label', { text: 'الدورات' }), h('div', { class: 'lines' }, boxes)),
      field('ملاحظة', note),
      saveButton(
        'حفظ',
        async () => {
          await ctx.store.run((b) => b.upsert('batch', clean({ id: batch?.id, name: name.value.trim(), cycleIds: [...picked], note: note.value.trim() })));
          toast('تم الحفظ');
          close();
        },
        err,
      ),
      batch ? h('button', { class: 'btn block', style: { marginTop: '8px' }, text: batch.archived ? 'إلغاء الإيقاف' : 'إيقاف (التربية خلصت)', onclick: async () => (await ctx.store.run((b) => b.upsert('batch', { id: batch.id, archived: !batch.archived })), close()) }) : null,
    );
  });
}

// ---------- التسجيل اليومي: كل الدورات الشغالة في شاشة واحدة ----------
export function dailyForm({ cycleId = null } = {}) {
  openSheet('تسجيل الإنتاج والنافق', (body, close) => {
    const err = errorBox();
    const date = dateInput();
    let days = 1;
    const unit = entity(ctx.state, 'category', 'feed')?.unit || '';
    const list = activeCycles().filter((c) => !cycleId || c.id === cycleId);
    const rows = list.map((c) => {
      const broiler = c.kind === 'broiler';
      const r = { c, trays: qtyInput(null), deaths: intInput(''), feed: qtyInput(null), weight: intInput('') };
      r.el = h(
        'div',
        { class: 'line' },
        h('div', { class: 'title', text: cycleLabel(c) }),
        h('div', { class: 'grid3' }, broiler ? field('متوسط الوزن (جم)', r.weight) : field('الإنتاج (طبق)', r.trays), field('النافق', r.deaths), field(`العلف المستهلك${unit ? ` (${unit})` : ''}`, r.feed)),
      );
      return r;
    });
    body.append(
      err,
      field('التاريخ', date),
      field('التسجيل ده يغطي', chips([{ value: 1, label: 'يوم واحد' }, { value: 7, label: 'أسبوع (7 أيام)' }], days, (v) => (days = v)), 'لو أسبوع: اكتب إجمالي الأسبوع والتاريخ = آخر يوم فيه'),
      rows.length ? h('div', { class: 'lines' }, rows.map((r) => r.el)) : h('div', { class: 'empty', text: 'لا توجد دورات شغالة' }),
      h('p', { class: 'muted small', text: 'سيب الخانة فاضية لو مش عارف. العلف المستهلك اختياري (يحسّن تقدير «العلف يكفي كام يوم»).' }),
      saveButton(
        'حفظ',
        async () => {
          const out = [];
          for (const r of rows) {
            const t = r.trays.units();
            const d = r.deaths.int();
            const f = r.feed.units();
            const w = r.weight.int();
            need([d, w].every((x) => x === null || (!Number.isNaN(x) && x >= 0)), `رقم غير صالح في ${r.c.name}`);
            need([t, f].every((x) => x === null || x >= 0), `رقم غير صالح في ${r.c.name}`);
            if (!t && !d && !f && !w) continue;
            out.push(clean({ kind: 'log', cycleId: r.c.id, date: date.value, days: days > 1 ? days : undefined, trays: t || undefined, deaths: d || undefined, feed: f || undefined, weight: w || undefined }));
          }
          need(out.length, 'اكتب رقم واحد على الأقل');
          await ctx.store.run((b) => b.addEntries(out));
          toast(`تم حفظ ${F.num(out.length)} تسجيل`);
          close();
        },
        err,
      ),
    );
  });
}

// تعديل تسجيل واحد.
export function logForm(old) {
  openSheet('تعديل تسجيل', (body, close) => {
    const err = errorBox();
    const date = dateInput(old.date);
    const days = intInput(old.days || 1);
    const trays = qtyInput(old.trays ?? null);
    const deaths = intInput(old.deaths ?? '');
    const feed = qtyInput(old.feed ?? null);
    const weight = intInput(old.weight ?? '');
    const note = textArea(old.note || '');
    body.append(
      err,
      h('div', { class: 'grid2' }, field('التاريخ', date), field('عدد الأيام', days)),
      h('div', { class: 'grid2' }, field('الإنتاج (طبق)', trays), field('النافق', deaths)),
      h('div', { class: 'grid2' }, field('العلف المستهلك', feed), field('متوسط الوزن (جم)', weight)),
      field('ملاحظة', note),
      saveButton(
        'حفظ',
        async () => {
          await commitEntry(clean({ kind: 'log', cycleId: old.cycleId, date: date.value, days: days.int() > 1 ? days.int() : undefined, trays: trays.units() || undefined, deaths: deaths.int() || undefined, feed: feed.units() || undefined, weight: weight.int() || undefined, note: note.value.trim() }), old);
          toast('تم الحفظ');
          close();
        },
        err,
      ),
    );
  });
}

// ---------- الجرد ----------
export function countForm({ cycleId = null, item = 'feed', old = null } = {}) {
  let it = old?.item || item;
  const unit = entity(ctx.state, 'category', 'feed')?.unit || '';
  openSheet('جرد', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    const cyc = cyclePick(old?.cycleId || cycleId);
    const qty = qtyInput(old?.qty ?? null);
    const amount = moneyInput(old?.amount ?? null);
    const note = textArea(old?.note || '');
    const box = h('div', {});
    const hint = h('div', { class: 'hint' });
    const draw = () => {
      clear(box);
      if (it === 'cash') {
        const exp = farmData(ctx.state, ctx.today());
        box.append(field('النقدية اللي معاك فعلاً (كل المزارع)', amount), h('div', { class: 'hint', text: 'التطبيق يقارنها بالمحسوب من الحركات لحد التاريخ ده.' }));
        void exp;
      } else box.append(field('الدورة', cyc), field(it === 'birds' ? 'عدد الطيور الحية' : `العلف الموجود في المخزن${unit ? ` (${unit})` : ''}`, qty), hint);
      hint.textContent = it === 'feed' ? 'من جردين ورا بعض + المشترى بينهم بيتحسب المستهلك فعلاً، وكام يوم العلف يكفي.' : it === 'birds' ? 'العدد ده بيبقى الأساس، والنافق والمباع بعده بيتخصم منه.' : '';
    };
    draw();
    body.append(
      err,
      old ? null : field('النوع', chips([{ value: 'feed', label: 'العلف في المخزن' }, { value: 'birds', label: 'الطيور الحية' }, { value: 'cash', label: 'النقدية معايا' }], it, (v) => ((it = v), draw()))),
      field('التاريخ', date),
      box,
      field('ملاحظة', note),
      saveButton(
        'حفظ الجرد',
        async () => {
          let e;
          if (it === 'cash') {
            const a = amount.units();
            need(a !== null, 'أدخل المبلغ');
            e = { kind: 'count', item: 'cash', date: date.value, amount: a };
          } else {
            need(cyc.value, 'اختر الدورة');
            const q = qty.units();
            need(q !== null && q >= 0, 'أدخل العدد/الكمية');
            e = { kind: 'count', item: it, cycleId: cyc.value, date: date.value, qty: it === 'birds' ? Math.round(q / 1000) * 1000 : q };
          }
          await commitEntry(clean({ ...e, note: note.value.trim() }), old);
          toast('تم حفظ الجرد');
          close();
        },
        err,
      ),
    );
  });
}

// ---------- إضافة/خصم طيور (بدون شريك جديد) ----------
export function flockForm({ cycleId, old = null } = {}) {
  openSheet('إضافة أو خصم طيور', (body, close) => {
    const err = errorBox();
    const date = dateInput(old?.date);
    let dir = old && old.count < 0 ? -1 : 1;
    const n = intInput(old ? Math.abs(old.count) : '');
    const note = textArea(old?.note || '');
    body.append(
      err,
      h('p', { class: 'muted small', text: 'لتصحيح عدد الطيور أو طيور اتنقلت. لو شريك داخل بطيوره استخدم «دخول شريك بطيور» من تبويب الشركاء (بيحسب النسب).' }),
      field('النوع', chips([{ value: 1, label: 'إضافة' }, { value: -1, label: 'خصم' }], dir, (v) => (dir = v))),
      field('العدد', n),
      field('التاريخ', date),
      field('السبب', note),
      saveButton(
        'حفظ',
        async () => {
          const v = n.int();
          need(v && v > 0, 'اكتب العدد');
          await commitEntry(clean({ kind: 'flock', cycleId: old?.cycleId || cycleId, date: date.value, count: dir * v, note: note.value.trim() }), old);
          toast('تم الحفظ');
          close();
        },
        err,
      ),
    );
  });
}

// ---------- إقفال الشهر وفتحه ----------
export async function toggleMonthClose(cycleId, month, totals = null) {
  const scope = scopeOf(cycleId);
  if (isClosed(ctx.state, scope, month)) {
    const reason = await confirmDialog({ title: `فتح شهر ${F.month(month)}`, message: 'الفتح يسمح بالإضافة والتعديل، ويتسجل السبب.', okText: 'فتح', input: { label: 'السبب', required: true } });
    if (!reason) return;
    await ctx.store.run((b) => b.dispatch('month.reopen', { scope, month, reason }));
    toast('تم فتح الشهر');
  } else {
    if (!(await confirmDialog({ title: `إقفال شهر ${F.month(month)}`, message: `${cycleById(cycleId)?.name}: بعد التحاسب. المقفول لا يُضاف عليه ولا يُعدَّل إلا بفتحه بسبب. الدفعات حرة ولا يمسها الإقفال.`, okText: 'إقفال' }))) return;
    await ctx.store.run((b) => b.dispatch('month.close', { scope, month, totals }));
    toast('تم إقفال الشهر');
  }
}
