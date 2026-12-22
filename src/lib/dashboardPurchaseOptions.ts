import { bankDay, mexicoDayNumber } from './financialDates';
import { getDashboardPayment } from './cardPaymentPresentation';

type Period = {
  cardId: string;
  card: { name: string };
  startDate: string;
  cutDate: string;
  dueDate: string;
  calculatedAmount: number;
  statementAmount: number | null;
};

// The date of a new charge belongs to the cycle through its cut day, inclusive.
// A previous statement can still be due, but won't receive today's purchase.
export function purchaseOptions<T extends Period>(cycles: readonly T[], now: Date) {
  const today = mexicoDayNumber(now);
  const active = new Map<string, T | null>();
  for (const cycle of cycles) {
    if (!(bankDay(cycle.startDate) <= today && today <= bankDay(cycle.cutDate))) continue;
    // Don't pick one of two overlapping periods by accident.
    active.set(cycle.cardId, active.has(cycle.cardId) ? null : cycle);
  }
  const choices = [...active.values()].flatMap(cycle => {
    if (!cycle || !(bankDay(cycle.dueDate) > bankDay(cycle.cutDate))) return [];
    const payment = getDashboardPayment(cycle, now);
    if (payment.isStatement || !Number.isFinite(payment.amount)) return [];
    return [{ cycle, amount: payment.amount, days: (bankDay(cycle.dueDate) - today) / 86400000,
      cutsToday: bankDay(cycle.cutDate) === today }];
  });
  const byName = (a: typeof choices[number], b: typeof choices[number]) =>
    a.cycle.card.name.localeCompare(b.cycle.card.name, 'es-MX') || a.cycle.cardId.localeCompare(b.cycle.cardId);
  return {
    byPayment: [...choices].sort((a, b) => a.amount - b.amount || b.days - a.days || byName(a, b)),
    byDeadline: [...choices].sort((a, b) => b.days - a.days || a.amount - b.amount || byName(a, b)),
  };
}
