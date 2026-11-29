// تجميع عبر الوحدات: التذكيرات. كل وحدة تساهم بدالتها، والواجهة لا تحسب شيئاً.
import { MODULES } from './modules/index.js';
import { todayISO, cmp } from './util.js';

export function allReminders(state, today = todayISO()) {
  const out = [];
  for (const m of MODULES) if (m.reminders) for (const r of m.reminders(state, today)) out.push({ module: m.id, ...r });
  const rank = { overdue: 0, today: 1, upcoming: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || cmp(a.due, b.due));
}
