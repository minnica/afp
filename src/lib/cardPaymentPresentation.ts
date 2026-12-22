import type { CyclePaymentStatus } from './calculations/cardCyclePayments';
import type { DateValue, MoneyValue } from './calculations/types';
import { bankDay, daysUntilBankDate, mexicoDayNumber } from './financialDates';
/** Usa el estado de cuenta desde el día de corte; antes, conserva la estimación. */
export function getDashboardPayment(cycle: { cutDate?: DateValue; statementAmount?: MoneyValue; postCutCreditAmount?: MoneyValue; calculatedAmount?: MoneyValue }, today: Date) {
  const cutDay = bankDay(cycle.cutDate ?? new Date(NaN));
  const localDay = mexicoDayNumber(today);
  const isStatement = localDay >= cutDay && cycle.statementAmount != null;
  // El total del período descuenta devoluciones confirmadas, pero no los pagos.
  const amount = isStatement
    ? Math.max(0, Math.round(Number(cycle.statementAmount) * 100) - Math.round(Number(cycle.postCutCreditAmount ?? 0) * 100)) / 100
    : Number(cycle.calculatedAmount ?? 0);

  return { amount: Math.round(amount * 100) / 100, isStatement };
}

function paymentTiming(days: number) {
  if (days === 0) return "Es hoy";
  if (days === 1) return "Es mañana";
  if (days === -1) return "Fue ayer";
  return days > 1 ? `Es en ${days} días` : `Fue hace ${Math.abs(days)} días`;
}

const deadlineDate = new Intl.DateTimeFormat("es-MX", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});

export function getDashboardDeadline(cycle: { dueDate: DateValue; isSettled?: boolean; paymentStatus?: CyclePaymentStatus }, today: Date) {
  const date = new Date(cycle.dueDate);
  if (!Number.isFinite(date.getTime())) return null;

  const days = daysUntilBankDate(date, today);
  const timing = ["Hoy", "Mañana", "Pasado mañana"][days] ?? paymentTiming(days);
  // Las proyecciones no tienen saldo confirmado ni estado de liquidación.
  const urgency = cycle.isSettled !== false ? null
    : days < 0 ? "overdue" : days <= 2 ? "soon" : null;
  const showPaidIndicator = days < 0 && cycle.paymentStatus === "PAID" && cycle.isSettled === true;
  return { timing, dateLabel: deadlineDate.format(date), urgency, showPaidIndicator };
}

export function formatPaymentDeadline(dateString: DateValue | null | undefined, today: Date, { includePreposition = false, includeDate = true, includeYear = false } = {}) {
  if (!dateString) return "-";
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "-";

  const timing = paymentTiming(daysUntilBankDate(date, today));
  if (!includeDate) return timing;
  const month = new Intl.DateTimeFormat("es-MX", { month: "long", timeZone: "UTC" }).format(date);
  const dateLabel = `${date.getUTCDate()}${includePreposition ? " de " : " "}${month}${includeYear ? " " + date.getUTCFullYear() : ""}`;
  return `${timing} [${dateLabel}]`;
}
