import type { DateValue, MoneyValue } from './calculations/types';
import { bankDay, mexicoDayNumber } from './financialDates';
import { expenseCents } from './sharedExpenses';

const DAY_MS = 86400000;
// A notice first appears two days before its scheduled collection.
export const RECEIVABLE_ADVANCE_DAYS = 2;

type CollectionSchedule = { expectedChargeDays?: readonly number[]; originDate?: DateValue; noticeStartDate?: DateValue };
type CollectionIncome = { date: DateValue; receivableChargeDate?: DateValue | null };
type CollectionAccount = CollectionSchedule & {
  expectedMonthlyPayment?: MoneyValue;
  pendingBalance: number;
  incomes?: readonly (CollectionIncome & { amount: MoneyValue })[];
};

function scheduledDays(schedule: CollectionSchedule, year: number, month: number) {
  const last = new Date(0);
  last.setUTCFullYear(year, month + 1, 0);
  const lastDay = last.getUTCDate();
  return [...new Set((schedule.expectedChargeDays || [])
    .filter(day => Number.isInteger(day) && day >= 1 && day <= 31)
    .map(day => last.getTime() - Math.max(0, lastDay - day) * DAY_MS))].sort((a, b) => a - b);
}

/** Disjoint collection intervals: anticipations count once, even across months. */
export function receivableOccurrenceWindow(schedule: CollectionSchedule, chargeDate: DateValue) {
  const due = bankDay(chargeDate);
  if (!Number.isFinite(due)) return null;
  const date = new Date(due);
  const year = date.getUTCFullYear(), month = date.getUTCMonth();
  const dates = [-1, 0, 1].flatMap(offset => scheduledDays(schedule, year, month + offset));
  const index = dates.indexOf(due);
  const previous = dates[index - 1], next = dates[index + 1];
  if (index < 0 || previous === undefined || next === undefined) return null;
  const origin = schedule.originDate ? bankDay(schedule.originDate) : -Infinity;
  if (due < origin) return null;
  // Closely spaced dates retain their own day. Never consume an on-time payment
  // of the previous occurrence as an anticipation of this occurrence.
  const start = Math.max(due - RECEIVABLE_ADVANCE_DAYS * DAY_MS, previous + DAY_MS, origin);
  const end = Math.max(next - RECEIVABLE_ADVANCE_DAYS * DAY_MS, due + DAY_MS);
  return { start, end };
}

export function receivableOccurrenceIncomes<T extends CollectionIncome>(
  account: CollectionSchedule & { incomes?: readonly T[] }, chargeDate: DateValue, now = new Date(),
): T[] {
  const window = receivableOccurrenceWindow(account, chargeDate);
  if (!window) return [];
  const today = mexicoDayNumber(now);
  const due = bankDay(chargeDate);
  return (account.incomes || []).filter(income => {
    const day = bankDay(income.date);
    if (!Number.isFinite(day) || day > today || day < window.start) return false;
    return income.receivableChargeDate ? bankDay(income.receivableChargeDate) === due : day < window.end;
  });
}

export function receivableNoticeStart(schedule: CollectionSchedule, now: Date) {
  if (schedule.noticeStartDate) return bankDay(schedule.noticeStartDate);
  const today = new Date(mexicoDayNumber(now));
  return Date.parse(today.toISOString().slice(0, 7) + '-01');
}

export function receivableOccurrencePaidCents(account: Omit<CollectionAccount, 'pendingBalance'>, chargeDate: DateValue, now: Date) {
  return receivableOccurrenceIncomes(account, chargeDate, now).reduce((sum, income) => sum + expenseCents(income.amount), 0);
}

/** Oldest installments have first claim on the remaining debt. */
export function pendingReceivableOccurrences(account: CollectionAccount, now: Date) {
  const occurrences: { date: Date; remainingCents: number | null; paidCents: number }[] = [];
  if (!account.expectedChargeDays?.length || account.pendingBalance <= 0) return occurrences;

  const start = Math.max(receivableNoticeStart(account, now), account.originDate ? bankDay(account.originDate) : -Infinity);
  const through = mexicoDayNumber(now) + RECEIVABLE_ADVANCE_DAYS * DAY_MS;
  const first = new Date(start);
  first.setUTCDate(1);
  const expectedCents = expenseCents(account.expectedMonthlyPayment);
  let balance = expenseCents(account.pendingBalance);
  for (const month = first; month.getTime() <= through && balance > 0; month.setUTCMonth(month.getUTCMonth() + 1)) {
    for (const due of scheduledDays(account, month.getUTCFullYear(), month.getUTCMonth())) {
      if (due < start || due > through || balance <= 0) continue;
      const date = new Date(due + DAY_MS / 2);
      const paidCents = receivableOccurrencePaidCents(account, date, now);
      const remainder = expectedCents > 0 ? Math.min(balance, Math.max(0, expectedCents - paidCents)) : null;
      if (remainder === 0 || (remainder === null && paidCents > 0)) continue;
      occurrences.push({ date, remainingCents: remainder, paidCents });
      balance -= remainder || 0;
    }
  }
  return occurrences;
}
