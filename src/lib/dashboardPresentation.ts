import { daysUntilBankDate, mexicoDayNumber } from "./financialDates";

export const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export function formatMoney(value: unknown) {
  const numberValue = Number(value || 0);

  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(numberValue);
}

export function formatCompactDate(dateString: Date | string | null | undefined, today: Date) {
  if (!dateString) return "-";

  const date = new Date(dateString);
  const month = date.toLocaleDateString("es-MX", { month: "long", timeZone: "UTC" });
  const year = date.getUTCFullYear();
  const sameYear = year === new Date(mexicoDayNumber(today)).getUTCFullYear();
  const dateText = `${date.getUTCDate()} ${month}${sameYear ? "" : ` ${year}`}`;
  const diffDays = daysUntilBankDate(date, today);

  if (diffDays === 0) return `${dateText} [Hoy]`;
  if (diffDays > 0) return `${dateText} [+${diffDays}]`;

  return `${dateText} [${diffDays}]`;
}
