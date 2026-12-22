import { Prisma } from '@prisma/client';
import type { Movement } from '@/lib/captureTypes';
import { captureInput } from '@/lib/captureJson';
import { captureProposal, captureSnapshot } from '@/lib/captureJson';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ApiAccessError } from '@/lib/apiAuth';
import { accountDebitNotice } from '@/lib/captureMoneyParsers';
import { mutateMoney } from '@/lib/money/service';
import { day } from '@/lib/money/dates';
import { captureAmount } from '@/lib/captureReview';

const correctionSchema = z.union([z.object({
  kind: z.enum(['TRANSFER', 'WITHDRAWAL', 'CARD_PAYMENT']),
  toAccountId: z.string().min(1).max(160).optional(),
  cycleId: z.string().min(1).max(160).optional(),
  cashAccountId: z.string().min(1).max(160).optional(),
  cashAmount: captureAmount.optional(),
}).strict(), z.strictObject({
  kind: z.literal('LOAN'),
  personId: z.string().trim().min(1).max(160).optional(),
  newPersonName: z.string().trim().min(1).max(120).optional(),
  concept: z.string().trim().min(1).max(200),
}).refine(v => Boolean(v.personId) !== Boolean(v.newPersonName))]);

// Called inside the capture transaction, with the owner's financial lock held.
// Replace the expense and its effect together; keep the original notice and ID.
export async function correctDebitCapture(tx: Prisma.TransactionClient, movement: Movement, rawInput: unknown) {
  const input = captureInput(rawInput);
  const parsed = correctionSchema.safeParse(input.correction);
  if (!parsed.success) throw new ApiAccessError('Selecciona el tipo de movimiento y su destino.', 400);
  const v = parsed.data, userId = movement.userId;
  if (v.kind === 'LOAN') {
    if (!input.expenseId || !input.expectedExpenseUpdatedAt || movement.parserKey !== 'bbva.account-charge.es.v1') {
      throw new ApiAccessError('Abre el cargo original en Gastos para registrar un préstamo.', 400);
    }
  } else {
    if ((v.kind === 'TRANSFER') !== !!v.toAccountId || (v.kind === 'CARD_PAYMENT') !== !!v.cycleId) throw new ApiAccessError('Revisa el destino del movimiento.', 400);
    if (Boolean(v.cashAccountId) !== (v.cashAmount !== undefined) || (v.kind !== 'WITHDRAWAL' && (v.cashAccountId || v.cashAmount !== undefined))) throw new ApiAccessError('Indica la cuenta de efectivo y el importe recibido solo para un retiro.', 400);
  }
  const posting = await tx.captureMoneyPosting.findUnique({ where: { movementId: movement.id }, include: { expense: true } });
  if (!accountDebitNotice(movement) || !posting || posting.userId !== userId || movement.status !== 'REGISTERED') throw new ApiAccessError('Este aviso no tiene un gasto con débito para corregir.', 409);
  const expense = posting.expense, snapshot = captureSnapshot(posting.snapshot);
  const previous = snapshot.correction;
  if (previous) {
    if (v.kind === 'LOAN' && previous.kind === 'LOAN' && previous.personId === v.personId
      && previous.newPersonName === v.newPersonName && previous.concept === v.concept
      && expense?.id === input.expenseId && expense?.receivableAccountId && expense.receivableAccountId === previous.receivableAccountId) return movement;
    if (v.kind !== 'LOAN' && previous.kind === v.kind && previous.toAccountId === v.toAccountId && previous.cycleId === v.cycleId
      && previous.cashAccountId === v.cashAccountId && (previous.cashAmount === v.cashAmount || (previous.cashAmount != null && v.cashAmount != null && new Prisma.Decimal(previous.cashAmount).equals(v.cashAmount)))) return movement;
    throw new ApiAccessError('Este movimiento ya se corrigió. Revisa su registro en Mi dinero.', 409);
  }
  if ((input.expenseId !== undefined || input.expectedExpenseUpdatedAt !== undefined)
      && (!expense || expense.id !== input.expenseId || expense.updatedAt.toISOString() !== input.expectedExpenseUpdatedAt)) {
    throw new ApiAccessError('El gasto cambió desde que lo abriste. Actualiza la lista y revísalo antes de continuar.', 409);
  }
  if (posting.kind !== 'DEBIT_EXPENSE' || !expense || expense.userId !== userId || expense.paymentMethod !== 'DEBIT'
      || expense.debitAccountId !== snapshot.fromAccountId || Number(expense.amount) !== Number(snapshot.amount) || day(expense.date) !== snapshot.date
      || expense.refundOriginalAmount != null || expense.subscriptionId || expense.receivableAccountId || expense.payableAccountId || expense.personId
      || Number(expense.cashContributionAmount) || expense.reconciledAt) throw new ApiAccessError('El gasto cambió o tiene otros movimientos asociados. Revísalo desde Gastos antes de corregirlo.', 409);
  // La misma salida de débito respalda la cuenta por cobrar. No se vuelve
  // a descontar el dinero ni se genera un ingreso antes de recibir un abono.
  if (v.kind === 'LOAN') {
    if (movement.expenseId !== expense.id || !['BBVA_DEBIT_AUTOMATIC', 'DEBIT_EXPENSE_REGISTERED'].includes(movement.reason)
        || !expense.amount.gt(0)) throw new ApiAccessError('Este cargo ya no está disponible para registrar un préstamo.', 409);
    let person;
    if (v.newPersonName) {
      const exists = await tx.person.findFirst({ where: { userId, name: { equals: v.newPersonName, mode: 'insensitive' } } });
      if (exists) throw new ApiAccessError('Esta persona ya existe. Selecciónala en la lista.', 409);
      person = await tx.person.create({ data: { userId, name: v.newPersonName } });
    } else {
      person = await tx.person.findFirst({ where: { userId, id: v.personId } });
      if (!person) throw new ApiAccessError('Selecciona una persona de tu catálogo.', 404);
    }
    const start = new Date(`${snapshot.date}T00:00:00Z`);
    const duplicate = await tx.receivableAccount.findFirst({ where: { userId, OR: [
      { originType: 'DAILY_EXPENSE', originId: expense.id },
      { personId: person.id, originalAmount: expense.amount, originDate: { gte: start, lt: new Date(start.getTime() + 86400000) } },
    ] } });
    if (duplicate) throw new ApiAccessError('Ya hay una cuenta por cobrar con esos datos. Revísala antes de registrar otro préstamo.', 409);
    const account = await tx.receivableAccount.create({ data: {
      userId, personId: person.id, concept: v.concept, originalAmount: expense.amount, originDate: expense.date,
      originType: 'DAILY_EXPENSE', originId: expense.id, status: 'ACTIVE',
    } });
    await tx.dailyExpense.update({ where: { id: expense.id, userId }, data: {
      concept: v.concept, personId: person.id, receivableAccountId: account.id,
    } });
    await tx.captureMoneyPosting.update({ where: { id: posting.id }, data: { snapshot: {
      ...snapshot, correction: { ...v, at: new Date().toISOString(), receivableAccountId: account.id,
        previousExpense: { id: expense.id, concept: expense.concept } },
    } } });
    return tx.captureMovement.update({ where: { id: movement.id }, data: { reason: 'DEBIT_LOAN_REGISTERED' } });
  }
  const from = await tx.moneyAccount.findFirst({ where: { id: expense.debitAccountId!, userId } });
  if (!from || snapshot.date < day(from.asOf)) throw new ApiAccessError('El movimiento ya está incluido en un saldo de referencia posterior. Revisa la cuenta.', 409);
  const to = v.toAccountId ? await tx.moneyAccount.findFirst({ where: { id: v.toAccountId, userId } }) : null;
  if (v.toAccountId && !to) throw new ApiAccessError('Cuenta de destino no encontrada.', 404);
  if (to && (to!.id === from.id || snapshot.date < day(to.asOf))) throw new ApiAccessError('Selecciona otra cuenta con un saldo de referencia anterior al movimiento.', 409);
  const cash = v.cashAccountId ? await tx.moneyAccount.findFirst({ where: { id: v.cashAccountId, userId } }) : null;
  if (v.cashAccountId && !cash) throw new ApiAccessError('Cuenta de efectivo no encontrada.', 404);
  if (cash && (cash.kind !== 'CASH' || from.kind === 'CASH' || cash.id === from.id)) throw new ApiAccessError('Selecciona una cuenta bancaria de salida y una cuenta de efectivo de destino.', 400);
  if (cash && snapshot.date < day(cash.asOf)) throw new ApiAccessError('El retiro es anterior al saldo de referencia de la cuenta de efectivo. Revisa si ya está incluido.', 409);
  if (v.cashAmount !== undefined && new Prisma.Decimal(v.cashAmount).gt(expense.amount)) throw new ApiAccessError('El efectivo recibido no puede superar el total descontado.', 400);
  if (v.cycleId && !await tx.cardCycle.findFirst({ where: { id: v.cycleId, userId } })) throw new ApiAccessError('Corte de tarjeta no encontrado.', 404);
  const date = new Date(`${snapshot.date}T00:00:00Z`);
  const window = { gte: new Date(date.getTime() - 86400000), lte: new Date(date.getTime() + 2 * 86400000 - 1) };
  const common = { userId, amount: expense.amount, date: window, reversedAt: null };
  const candidate = v.kind === 'TRANSFER'
    ? await tx.moneyTransfer.findFirst({ where: { ...common, fromAccountId: from.id, toAccountId: to!.id } })
    : v.kind === 'WITHDRAWAL'
      ? await tx.moneyWithdrawal.findFirst({ where: { ...common, accountId: from.id } })
      : await tx.moneyCardPayment.findFirst({ where: { ...common, accountId: from.id, cycleId: v.cycleId } });
  if (candidate) throw new ApiAccessError('Ya hay un movimiento compatible en Mi dinero. Revisa si es el mismo antes de corregir el gasto.', 409);
  let record;
  if (v.kind === 'CARD_PAYMENT') {
    record = await mutateMoney({ transactionScope: 'existing', $transaction: async fn => fn(tx) }, userId, { action: 'CARD_PAYMENT', operationId: randomUUID(), accountId: from.id, cycleId: v.cycleId, amount: String(expense.amount), date: snapshot.date, additional: true });
  } else if (v.kind === 'TRANSFER') {
    record = await tx.moneyTransfer.create({ data: { userId, fromAccountId: from.id, toAccountId: to!.id, amount: expense.amount, date, concept: 'Transferencia entre mis cuentas' } });
  } else {
    record = await tx.moneyWithdrawal.create({ data: { userId, accountId: from.id, amount: expense.amount, date, concept: 'Retiro de efectivo', ...(cash ? { cashAccountId: cash.id, cashAmount: v.cashAmount } : {}) } });
  }
  await tx.expenseTombstone.upsert({ where: { expenseId: expense.id }, update: {}, create: { expenseId: expense.id, userId, cardId: expense.cardId, date: expense.date, amount: expense.amount, concept: expense.concept } });
  await tx.dailyExpense.delete({ where: { id: expense.id, userId } });
  await tx.captureMoneyPosting.update({ where: { id: posting.id }, data: {
    kind: v.kind, expenseId: null, transferId: v.kind === 'TRANSFER' ? record.id : null,
    withdrawalId: v.kind === 'WITHDRAWAL' ? record.id : null, cardPaymentId: v.kind === 'CARD_PAYMENT' ? record.id : null,
    snapshot: { ...snapshot, kind: v.kind, toAccountId: to?.id || null, toName: to?.name || cash?.name || null,
      ...(cash ? { cashAccountId: cash.id, cashAmount: v.cashAmount } : {}),
      correction: { ...v, at: new Date().toISOString(), previousExpense: { id: expense.id, concept: expense.concept, categoryId: expense.categoryId, amount: String(expense.amount), date: snapshot.date } } },
  } });
  return tx.captureMovement.update({ where: { id: movement.id }, data: { expenseId: null, reason: 'DEBIT_TYPE_CORRECTED', proposal: { ...captureProposal(movement.proposal), moneyKind: v.kind, toAccountId: to?.id || null,
    ...(cash ? { cashAccountId: cash.id, cashAmount: v.cashAmount } : {}), ...(v.cycleId ? { cycleId: v.cycleId } : {}) } } });
}
