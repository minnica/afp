import type { ImportantNotice } from './importantNotices';
import type { NamedRecord, Receivable } from './uiTypes';
import { pendingReceivableOccurrences, receivableOccurrenceWindow } from './receivableOccurrences';
import { validDay } from './money/dates';
import { todayInMexico } from './financialDates';

export interface IncomeDraft {
  date: string;
  incomeTypeId: string;
  source: string;
  concept: string;
  amount: string;
  receivableAccountId: string;
  notes: string;
}

export type ReceivableIncomeDraft = IncomeDraft & { receivableChargeDate?: string };

export function receivableIncomeHref(notice: Pick<ImportantNotice, 'type' | 'receivableAccountId' | 'date'>) {
  if (notice.type !== 'RECEIVABLE' || !notice.receivableAccountId) return null;
  const date = new Date(notice.date);
  if (!Number.isFinite(date.getTime())) return null;
  const params = new URLSearchParams({ receivableAccountId: notice.receivableAccountId, chargeDate: date.toISOString().slice(0, 10) });
  return `/ingresos?${params}`;
}

// Resolve only against the current owner's authenticated response, never URL amounts or names.
export function buildReceivableIncomeDraft(
  receivables: Pick<Receivable, 'id' | 'status' | 'pendingBalance' | 'expectedMonthlyPayment' | 'expectedChargeDays' | 'originDate' | 'noticeStartDate' | 'person' | 'concept' | 'incomes'>[],
  incomeTypes: NamedRecord[],
  accountId: string,
  chargeDate: string,
  now = new Date(),
): ReceivableIncomeDraft {
  if (!validDay(chargeDate)) throw new Error('La fecha del aviso no es válida. Abre un aviso actualizado.');
  const account = receivables.find(item => item.id === accountId);
  if (!account) throw new Error('La cuenta por cobrar ya no está disponible. Revisa tus cuentas por cobrar.');
  if (account.status === 'CANCELLED') throw new Error('Esta cuenta por cobrar está cancelada. Revisa tus cuentas por cobrar.');
  const pending = Math.round(Number(account.pendingBalance) * 100);
  if (account.status !== 'ACTIVE' || !Number.isFinite(pending) || pending <= 0) {
    throw new Error('Esta cuenta por cobrar ya está liquidada. Revisa los ingresos registrados.');
  }
  if (!receivableOccurrenceWindow(account, chargeDate)) {
    throw new Error('La programación de este cobro cambió. Abre un aviso actualizado.');
  }
  const occurrence = pendingReceivableOccurrences(account, now).find(item => item.date.toISOString().slice(0, 10) === chargeDate);
  if (!occurrence) throw new Error('Este vencimiento ya no tiene un aviso pendiente. Revisa los ingresos y la programación de la cuenta.');
  const today = todayInMexico(now);
  return {
    date: chargeDate.slice(0, 7) < today.slice(0, 7) ? today : chargeDate,
    incomeTypeId: incomeTypes.find(type => type.name.trim().toLocaleLowerCase('es-MX') === 'pago recibido')?.id || '',
    source: account.person?.name || '',
    concept: account.concept,
    amount: occurrence.remainingCents === null ? '' : (occurrence.remainingCents / 100).toFixed(2),
    receivableAccountId: account.id,
    receivableChargeDate: chargeDate,
    notes: '',
  };
}
