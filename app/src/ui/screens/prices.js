// الأسعار شهراً بشهر من الحركات نفسها: طبق البيض، العلف، كيلو اللحم.
import { h } from '../dom.js';
import { ctx, F } from '../ctx.js';
import { table } from '../components.js';
import { entity } from '../../core/engine.js';
import { priceHistory } from '../../core/modules/farms/dashboard.js';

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
      h('p', { class: 'muted small', text: 'متوسطات مرجّحة بالكميات من كل الدورات: سعر الطبق من بيع البيض العادي، العلف من مشتريات العلف بكمية، واللحم من بيع الطيور بالوزن.' }),
    ),
  };
}
