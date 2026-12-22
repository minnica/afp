import type { ExpenseRow } from './uiTypes';

// Only offer a correction for a generic debit already posted by the capture flow.
// The server checks the original receipt again inside the financial transaction.
export function expenseWithdrawalSource(expense: ExpenseRow) {
  if (expense._offlineStatus || expense.paymentMethod !== 'DEBIT' || !expense.debitAccountId
    || !expense.updatedAt || expense.reconciledAt || expense.refundOriginalAmount != null
    || expense.subscriptionId || expense.receivableAccountId || expense.payableAccountId
    || expense.personId || Number(expense.cashContributionAmount) > 0) return null;

  const captures = expense.captureMovements?.filter(m => m.parserKey === 'bbva.account-charge.es.v1'
    && (m.reason === 'BBVA_DEBIT_AUTOMATIC' || m.reason === 'DEBIT_EXPENSE_REGISTERED'));
  if (captures?.length !== 1 || !captures[0]?.id) return null;
  return {
    movementId: captures[0].id, expenseId: expense.id, expectedExpenseUpdatedAt: expense.updatedAt,
    date: expense.date, amount: String(expense.amount), fromAccountId: expense.debitAccountId,
    fromName: expense.debitAccount?.name || 'tu cuenta de débito',
  };
}

export type ExpenseWithdrawalSource = NonNullable<ReturnType<typeof expenseWithdrawalSource>>;
