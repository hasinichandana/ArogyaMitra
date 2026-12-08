/**
 * Formatting and display helpers shared across ArogyaMitra UI modules.
 */

export function formatGoalLabel(goal) {
  if (!goal) return 'General Fitness';
  return String(goal)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatCurrencyINR(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return '₹0';
  }
  return `₹${Math.round(Number(amount))}`;
}

export function getTodayWeekday() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long' });
}

export function getWeekDatesMondayToSunday() {
  const today = new Date();
  const dayOfWeek = today.getDay(); // 0 = Sun, 1 = Mon
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + diffToMonday);

  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const iso = d.toISOString().split('T')[0];
    return {
      iso,
      dayName: d.toLocaleDateString('en-US', { weekday: 'long' }),
      shortDay: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dayNumber: d.getDate(),
      monthLabel: d.toLocaleDateString('en-US', { month: 'short' }),
      isToday: iso === today.toISOString().split('T')[0],
    };
  });
}
