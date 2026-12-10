// الأسعار شهراً بشهر من الحركات نفسها: طبق البيض، العلف، كيلو اللحم.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { sectionTitle, table } from '../components.js';
import { entity, listEntities } from '../../core/engine.js';
import { priceHistory } from '../../core/modules/farms/dashboard.js';

// سعر كل نوع علف شهراً بشهر (الأنواع اللي اتشرت بس).
function feedTypesTable(rows, unit) {
  const used = new Set(rows.flatMap((r) => Object.keys(r.feedByType || {})));
  const types = listEntities(ctx.state, 'feedType', { archived: true })
    .filter((t) => used.has(t.id))
    .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  if (!types.length) return null;
  const shown = rows.filter((r) => Object.keys(r.feedByType || {}).length);
  return h('div', {}, sectionTitle(`سعر ال${unit} لكل نوع علف`), table([{ label: 'الشهر' }, ...types.map((t) => ({ label: t.name, num: true }))], shown.map((r) => [F.month(r.month), ...types.map((t) => (r.feedByType[t.id] ? F.money(r.feedByType[t.id]) : '—'))]), { pg: 'other' }));
}

export function pricesScreen() {
  const rows = priceHistory(ctx.state, 12, ctx.today()).reverse();
  const unit = entity(ctx.state, 'category', 'feed')?.unit || 'وحدة';
  return {
    title: 'الأسعار',
    body: h(
      'div',
      {},
      table(
        [{ label: 'الشهر' }, { label: 'طبق عادي', num: true }, { label: `علف/${unit}`, num: true }, { label: 'كيلو لحم', num: true }],
        rows.map((r) => [F.month(r.month), r.egg ? F.money(r.egg) : '—', r.feed ? F.money(r.feed) : '—', r.meat ? F.money(r.meat) : '—']),
        { pg: 'other' },
      ),
      feedTypesTable(rows, unit),
      h('p', { class: 'muted small', text: 'متوسطات مرجّحة بالكميات من كل الدورات: سعر الطبق من بيع البيض العادي، العلف من مشتريات العلف بكمية، واللحم من بيع الطيور بالوزن.' }),
    ),
  };
}
