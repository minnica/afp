import type { Prisma, CaptureEvent } from '@prisma/client';
import type { CaptureDb, CaptureInterpretation, Movement } from '@/lib/captureTypes';
import { captureInput } from '@/lib/captureJson';
import { captureProposal, captureSnapshot } from '@/lib/captureJson';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ApiAccessError } from '@/lib/apiAuth';
import { captureHash } from '@/lib/captureProtocol';
import { captureAmount, captureDate } from '@/lib/captureReview';
import { createExpenseInTransaction } from '@/lib/expenseService';
import { moneyCaptureKind, accountDebitNotice, bbvaDebitPurchaseParserKey, interpretMoneyNotice } from '@/lib/captureMoneyParsers';
import { captureAmount as parseNoticeAmount, captureNotificationDate } from '@/lib/captureParsers';
import { day, todayInMexico } from '@/lib/money/dates';
import { getCyclePaymentAmounts } from '@/lib/calculations/cardCyclePayments';
import { mutateMoney } from '@/lib/money/service';
import { payableCaptureCandidates, bbvaDebitEvidence } from './capturePayables';
import { cents, resolveRoute } from '@/lib/money/sources';

const text = z.string().trim().min(1).max(160);
const inputSchema = z.object({ fromAccountId: text, toAccountId: text.optional(), amount: captureAmount, date: captureDate, concept: text, categoryId: text.optional(), payableAccountId: text.optional(), currency: z.literal('MXN'), distinct: z.boolean().default(false) }).strict();
export const moneyPolicySchema = z.object({ action: z.literal('moneyPolicy'), kind: z.enum(['NU_TRANSFER', 'BBVA_NU_TRANSFER', 'BBVA_WITHDRAWAL', 'BBVA_DEBIT']), fromAccountId: text, toAccountId: text.nullable().optional(), destinationLabel: z.string().trim().max(160).default(''), accountLast4: z.string().regex(/^\d{4}$/).nullable().optional(), accountSuffixes: z.array(z.string().regex(/^\d{4,5}$/)).max(10).default([]), treatAsExpense: z.literal(true).optional(), pairByAmountAndTime: z.literal(true).optional(), currency: z.literal('MXN'), datePolicy: z.literal('NOTIFICATION_POSTED_AT'), mode: z.enum(['OBSERVATION', 'AUTOMATIC']), verifiedMovementId: z.string().uuid().nullable().optional() }).strict();

async function ownedAccount(tx: Prisma.TransactionClient, userId: string, id: unknown) {
  const row = typeof id === 'string' && await tx.moneyAccount.findFirst({ where: { id, userId } });
  if (!row) throw new ApiAccessError('Cuenta no encontrada.', 404);
  return row;
}
export async function configureMoneyCapture(tx: Prisma.TransactionClient, userId: string, rawInput: unknown) {
  const input = captureInput(rawInput);
  const parsed = moneyPolicySchema.safeParse(input); if (!parsed.success) throw new ApiAccessError('Revisa las cuentas y la regla de movimientos.', 400);
  const { action: _action, treatAsExpense, pairByAmountAndTime, ...values } = parsed.data;
  void _action;
  await ownedAccount(tx, userId, values.fromAccountId);
  if (values.kind === 'BBVA_NU_TRANSFER') {
    const from = await ownedAccount(tx, userId, values.fromAccountId);
    const to = await ownedAccount(tx, userId, values.toAccountId);
    if (!pairByAmountAndTime || from.id === to.id || from.kind !== 'BANK' || !['BANK', 'SAVINGS'].includes(to.kind) || !values.accountSuffixes.length || values.destinationLabel || values.accountLast4 || treatAsExpense) throw new ApiAccessError('Confirma la cuenta BBVA de salida, la cuenta bancaria o de ahorro Nu, las terminaciones y la vinculación por importe y tiempo.', 400);
    values.accountSuffixes = [...new Set(values.accountSuffixes)];
  } else if (values.kind === 'NU_TRANSFER') {
    if (!values.destinationLabel || !values.toAccountId || values.toAccountId === values.fromAccountId || values.accountLast4) throw new ApiAccessError('Indica el destino exacto del aviso y dos cuentas distintas.', 400);
    await ownedAccount(tx, userId, values.toAccountId);
  } else if (values.kind === 'BBVA_DEBIT') {
    if (values.toAccountId || values.accountLast4 || values.destinationLabel || !values.accountSuffixes.length || !treatAsExpense) throw new ApiAccessError('Confirma que estos cargos se registren como gastos y las terminaciones de la cuenta.', 400);
    const from = await ownedAccount(tx, userId, values.fromAccountId);
    if (from.kind !== 'BANK') throw new ApiAccessError('Selecciona la cuenta bancaria de salida.', 400);
    values.accountSuffixes = [...new Set(values.accountSuffixes)];
  } else {
    if (values.toAccountId || !values.accountLast4 || values.destinationLabel) throw new ApiAccessError('Indica la cuenta de salida y sus cuatro cifras.', 400);
    if (values.mode === 'AUTOMATIC') {
      const sample = values.verifiedMovementId && await tx.captureMovement.findFirst({ where: { id: values.verifiedMovementId, userId }, include: { moneyPosting: { include: { withdrawal: true } } } });
      if (!sample || sample.parserKey !== 'bbva.atm-withdrawal.es.v1' || captureProposal(sample.proposal).accountLast4 !== values.accountLast4 || (sample.moneyPosting?.kind !== 'WITHDRAWAL' || sample.moneyPosting.withdrawal?.reversedAt) || captureSnapshot(sample.moneyPosting.snapshot).fromAccountId !== values.fromAccountId || sample.correction) throw new ApiAccessError('Primero revisa y registra un aviso real de retiro de esta cuenta. El cargo genérico no lo sustituye.', 409);
    }
  }
  if (!['BBVA_DEBIT', 'BBVA_NU_TRANSFER'].includes(values.kind) && values.accountSuffixes.length) throw new ApiAccessError('Estas terminaciones solo corresponden a cargos BBVA.', 400);
  if (values.kind !== 'BBVA_NU_TRANSFER' && pairByAmountAndTime) throw new ApiAccessError('Esta confirmación solo corresponde a transferencias BBVA a Nu.', 400);
  const identity = { userId, kind: values.kind, destinationLabel: values.destinationLabel };
  return tx.captureMoneyPolicy.upsert({ where: { userId_kind_destinationLabel: identity }, create: { ...values, userId, acceptedAt: new Date() }, update: { ...values, acceptedAt: new Date() } });
}
export async function completeMoneyCapture(tx: Prisma.TransactionClient, event: CaptureEvent, decoded: CaptureInterpretation, observationOnly: boolean = false) {
  const p = decoded.proposal;
  const debit = accountDebitNotice(decoded);
  if (!moneyCaptureKind(decoded) && !debit) return null;
  if (!p.amount || !p.date || !['MONEY_POLICY_REQUIRED', 'WITHDRAWAL_SAMPLE_REQUIRED', 'ACCOUNT_DEBIT_REVIEW'].includes(decoded.reason)) return { ...decoded, status: 'REVIEW' };
  const kind = debit ? 'BBVA_DEBIT' : p.movementType === 'MONEY_TRANSFER' ? 'NU_TRANSFER' : 'BBVA_WITHDRAWAL';
  const policy = await tx.captureMoneyPolicy.findUnique({ where: { userId_kind_destinationLabel: { userId: event.userId, kind, destinationLabel: kind === 'NU_TRANSFER' ? p.destinationLabel! : '' } } });
  if (!policy || (debit && !policy.accountSuffixes.includes(p.accountSuffix!)) || (kind === 'BBVA_WITHDRAWAL' && policy.accountLast4 !== p.accountLast4)) return { ...decoded, status: 'REVIEW' };
  const from = await tx.moneyAccount.findFirst({ where: { id: policy.fromAccountId, userId: event.userId } });
  const to = policy.toAccountId && await tx.moneyAccount.findFirst({ where: { id: policy.toAccountId, userId: event.userId } });
  const automatic = !observationOnly && policy.mode === 'AUTOMATIC' && policy.acceptedAt && policy.currency === 'MXN' && policy.datePolicy === 'NOTIFICATION_POSTED_AT' && (kind !== 'BBVA_WITHDRAWAL' || policy.verifiedMovementId);
  const reason = p.date > todayInMexico() ? 'MONEY_FUTURE' : !from || (kind === 'NU_TRANSFER' && !to) ? 'MONEY_ACCOUNT_REQUIRED' : p.date < day(from.asOf) || (to && p.date < day(to.asOf)) ? 'MONEY_BEFORE_REFERENCE' : automatic ? 'MONEY_READY' : 'MONEY_OBSERVATION';
  return { ...decoded, status: 'REVIEW', reason, proposal: { ...p, currency: 'MXN', fromAccountId: policy.fromAccountId, toAccountId: policy.toAccountId, moneyPolicyId: policy.id } };
}

function sourceKey(event: CaptureEvent) { return captureHash(JSON.stringify([event.deviceId, event.sourcePackage, event.notificationKeyHash, new Date(event.postedAt).toISOString(), event.fields])); }
async function sameSourcePosting(tx: Prisma.TransactionClient, movement: Movement, event: CaptureEvent) {
  return tx.captureMoneyPosting.findUnique({ where: { userId_sourceKey: { userId: movement.userId, sourceKey: sourceKey(event) } } });
}
function duplicateWindow(date: string) {
  const start = Date.parse(`${date}T00:00:00Z`);
  return { gte: new Date(start - 86400000), lte: new Date(start + 2 * 86400000 - 1) };
}
async function duplicateCandidates(tx: Prisma.TransactionClient, userId: string, kind: string, values: z.output<typeof inputSchema>, event?: CaptureEvent) {
  const window = duplicateWindow(values.date);
  if (kind === 'TRANSFER') {
    const rows = await tx.moneyTransfer.findMany({ where: { userId, fromAccountId: values.fromAccountId, toAccountId: values.toAccountId, amount: values.amount, date: window },
      include: { capturePostings: { where: { userId }, include: { movement: { include: { events: { where: { userId } } } } } } } });
    const current = event && interpretMoneyNotice(event, parseNoticeAmount, captureNotificationDate);
    return rows.filter(row => {
      // An amount repeated on another Mexico day is not itself a duplicate.
      // Only independent, unedited Nu notices can release a nearby candidate;
      // manual transfers, reversals and ambiguous evidence still need review.
      if (!event || current?.reason !== 'MONEY_POLICY_REQUIRED' || current.parserKey !== 'nu.account-transfer.es.v1'
        || current.proposal.date !== values.date || cents(current.proposal.amount) !== cents(values.amount)
        || row.reversedAt || row.capturePostings.length !== 1) return true;
      const posting = row.capturePostings[0]!, movement = posting.movement, snapshot = captureSnapshot(posting.snapshot);
      if (posting.kind !== 'TRANSFER' || posting.originalRecordId !== row.id || movement.status !== 'REGISTERED'
        || movement.parserKey !== current.parserKey || movement.correction || movement.events.length !== 1
        || snapshot.automatic !== true || snapshot.correction || snapshot.fromAccountId !== row.fromAccountId
        || snapshot.toAccountId !== row.toAccountId || snapshot.date !== day(row.date)
        || cents(snapshot.amount) !== cents(row.amount) || snapshot.concept !== row.concept) return true;
      const previousEvent = movement.events[0]!, previous = interpretMoneyNotice(previousEvent, parseNoticeAmount, captureNotificationDate);
      return previous?.reason !== 'MONEY_POLICY_REQUIRED' || previous.parserKey !== current.parserKey
        || previous.proposal.date !== day(row.date) || previous.proposal.date === current.proposal.date
        || cents(previous.proposal.amount) !== cents(row.amount) || previous.proposal.destinationLabel !== current.proposal.destinationLabel
        || previousEvent.deviceId !== event.deviceId || previousEvent.notificationKeyHash === event.notificationKeyHash
        || Math.abs(previousEvent.postedAt.getTime() - event.postedAt.getTime()) <= 15 * 60_000;
    }).map(({ id }) => ({ id }));
  }
  if (kind === 'WITHDRAWAL') return tx.moneyWithdrawal.findMany({ where: { userId, accountId: values.fromAccountId, amount: values.amount, date: window, reversedAt: null }, select: { id: true } });
  const expenses = await tx.dailyExpense.findMany({ where: { userId, paymentMethod: 'DEBIT', debitAccountId: values.fromAccountId, amount: values.amount, date: window }, select: { id: true, amount: true, date: true, captureMovements: { where: { userId }, select: { parserKey: true, proposal: true, correction: true, events: { select: { fields: true, sourcePackage: true, postedAt: true, receivedAt: true } } } } } });
  const withdrawals = await tx.moneyWithdrawal.findMany({ where: { userId, accountId: values.fromAccountId, amount: values.amount, date: window, reversedAt: null }, select: { id: true } });
  const transfers = await tx.moneyTransfer.findMany({ where: { userId, fromAccountId: values.fromAccountId, amount: values.amount, date: window, reversedAt: null }, select: { id: true } });
  const payments = await tx.moneyCardPayment.findMany({ where: { userId, accountId: values.fromAccountId, amount: values.amount, date: window, reversedAt: null }, select: { id: true } });
  const operationAt = event && bbvaDebitEvidence(event)?.operationAt;
  const unresolved = expenses.filter(expense => {
    if (!operationAt || !expense.captureMovements.length) return true;
    const proofs = expense.captureMovements.map(row => {
      if (!accountDebitNotice(row) || row.correction || row.events.length !== 1 || !row.proposal) return null;
      const original = captureProposal(row.proposal), evidence = bbvaDebitEvidence(row.events[0]!);
      return evidence?.amount && cents(evidence.amount) === cents(expense.amount) && day(expense.date) === original.date ? evidence.operationAt || null : null;
    });
    // Distinct printed operation times prove separate debits. Missing clocks,
    // manual expenses and the same minute remain possible duplicates.
    return proofs.some(time => !time || time === operationAt);
  });
  const deleted = await tx.captureMoneyPosting.findMany({ where: { userId, kind: 'DEBIT_EXPENSE', expenseId: null },
    select: { originalRecordId: true, snapshot: true, movement: { select: { events: { select: { fields: true, sourcePackage: true, postedAt: true, receivedAt: true } } } } } });
  const deletedCandidates = deleted.filter(row => {
    const snapshot = captureSnapshot(row.snapshot), time = snapshot.date ? Date.parse(`${snapshot.date}T12:00:00Z`) : NaN;
    if (snapshot.fromAccountId !== values.fromAccountId || cents(snapshot.amount) !== cents(values.amount) || !Number.isFinite(time) || time < window.gte.getTime() || time > window.lte.getTime()) return false;
    const previousTime = row.movement.events.length === 1 ? bbvaDebitEvidence(row.movement.events[0]!)?.operationAt : null;
    return !operationAt || !previousTime || operationAt === previousTime;
  }).map(row => ({ id: row.originalRecordId }));
  return [...unresolved.map(({ id }) => ({ id })), ...withdrawals, ...transfers, ...payments, ...deletedCandidates];
}

// Tarjetas puede guardar el pago en el total del corte antes de que llegue
// el aviso bancario. Mi dinero solo atribuye al total la parte sin recibos.
// Los pagos con cuenta explícita ya se comprueban en duplicateCandidates.
async function recordedCardPayments(tx: Prisma.TransactionClient, userId: string, v: z.output<typeof inputSchema>) {
  const window = duplicateWindow(v.date);
  const cycles = await tx.cardCycle.findMany({
    where: { userId, OR: [
      { paidAt: window, paidAmount: { gte: v.amount } },
      { payments: { some: { userId, reversedAt: null, amount: v.amount, date: window } } },
    ] },
    select: {
      id: true, cardId: true, card: { select: { name: true } }, paidAmount: true, paidAt: true,
      payments: { where: { userId, reversedAt: null }, select: { id: true, amount: true, date: true } },
      moneyPayments: { where: { userId, reversedAt: null }, select: { amount: true } },
    },
  });
  const matches = cycles.flatMap(cycle => {
    const receipts = [...cycle.payments, ...cycle.moneyPayments].reduce((sum, row) => sum + cents(row.amount), 0);
    const remainder = cents(cycle.paidAmount) - receipts;
    const parts = cycle.payments.map(row => ({ key: `payment:captured:${row.id}`, date: row.date, amount: cents(row.amount) }));
    if (cycle.paidAt && remainder > 0) parts.push({ key: `payment:legacy:${cycle.id}`, date: cycle.paidAt, amount: remainder });
    return parts.filter(p => p.amount === cents(v.amount) && p.date >= window.gte && p.date <= window.lte)
      .map(p => ({ key: p.key, cardId: cycle.cardId, cardName: cycle.card.name, date: day(p.date) }));
  });
  if (!matches.length) return [];
  const keys = matches.flatMap(p => [p.key, `card:${p.cardId}`, 'default:card']);
  const routes = await tx.moneyRoute.findMany({ where: { userId, key: { in: keys } } });
  return matches.filter(p => {
    const route = resolveRoute({ routes }, [p.key, `card:${p.cardId}`, 'default:card']);
    return !route.excluded && (!route.accountId || route.accountId === v.fromAccountId);
  });
}

async function cardPaymentCandidates(tx: Prisma.TransactionClient, userId: string, v: z.output<typeof inputSchema>) {
  const date = new Date(`${v.date}T00:00:00Z`), dateMs = date.getTime();
  const cycles = await tx.cardCycle.findMany({ where: { userId, statementAmount: { not: null },
    cutDate: { lt: new Date(dateMs + 86400000) },
    dueDate: { gte: new Date(dateMs - 86400000), lt: new Date(dateMs + 2 * 86400000) } },
    include: { card: { select: { id: true, name: true } } } });
  const matches = cycles.flatMap(cycle => {
    const pending = getCyclePaymentAmounts(cycle).pendingAmount;
    const difference = pending == null ? null : cents(v.amount) - cents(pending);
    return pending != null && pending > 0 && difference != null && Math.abs(difference) <= 100
      ? [{ cycleId: cycle.id, cardId: cycle.card.id, cardName: cycle.card.name, dueDate: day(cycle.dueDate),
        pendingAmount: pending.toFixed(2), difference: (difference / 100).toFixed(2), tolerance: '1.00',
        dayOffset: Math.round((dateMs - Date.parse(`${day(cycle.dueDate)}T00:00:00Z`)) / 86400000) }] : [];
  });
  return matches;
}
async function matchCardPayment(tx: Prisma.TransactionClient, movement: Movement, event: CaptureEvent, v: z.output<typeof inputSchema>, from: { id: string; name: string }, matches: Awaited<ReturnType<typeof cardPaymentCandidates>>) {
  const p = captureProposal(movement.proposal);
  if (matches.length > 1) return tx.captureMovement.update({ where: { id: movement.id }, data: {
    reason: 'BBVA_PAYMENT_MATCH_AMBIGUOUS', proposal: { ...p, paymentMatchCandidates: matches },
  } });
  const match = matches[0]!;
  const record = await mutateMoney({ transactionScope: 'existing', $transaction: async fn => fn(tx) }, movement.userId,
    { action: 'CARD_PAYMENT', operationId: randomUUID(), accountId: from.id, cycleId: match.cycleId,
      amount: v.amount, date: v.date, additional: true }, todayInMexico(), { matchedPaymentOverage: true });
  if (!record.id) throw new ApiAccessError('No se pudo registrar el pago identificado. Vuelve a revisar el aviso.', 409);
  await tx.captureMoneyPosting.create({ data: { id: randomUUID(), userId: movement.userId, movementId: movement.id,
    sourceKey: sourceKey(event), kind: 'CARD_PAYMENT', cardPaymentId: record.id, originalRecordId: record.id,
    snapshot: { ...v, kind: 'CARD_PAYMENT', automatic: true, fromName: from.name, toName: match.cardName,
      destinationSource: 'PENDING_AMOUNT_AND_DUE_DATE', paymentMatch: match } } });
  return tx.captureMovement.update({ where: { id: movement.id }, data: {
    status: 'REGISTERED', reason: 'BBVA_PAYMENT_MATCHED', cardId: match.cardId, resolvedAt: new Date(),
    proposal: { ...p, moneyKind: 'CARD_PAYMENT', cardId: match.cardId, cycleId: match.cycleId,
      merchant: `Pago de tarjeta ${match.cardName}`, paymentEvidence: 'PENDING_AMOUNT_AND_DUE_DATE', paymentMatch: match },
  } });
}
async function post(tx: Prisma.TransactionClient, movement: Movement, kind: 'TRANSFER' | 'WITHDRAWAL' | 'DEBIT_EXPENSE', rawInput: unknown, automatic: boolean = false, originEvent: CaptureEvent | null = null) {
  const input = captureInput(rawInput);
  const existing = await tx.captureMoneyPosting.findUnique({ where: { movementId: movement.id } });
  if (existing) return movement;
  if (!['REVIEW', 'OBSERVED'].includes(movement.status) || movement.originalExpenseId || movement.expenseId || movement.installmentPurchaseId) throw new ApiAccessError('Este aviso ya está resuelto. Revisa su registro.', 409);
  const parsed = inputSchema.safeParse(input); if (!parsed.success) throw new ApiAccessError('Revisa cuenta, fecha, importe MXN y concepto.', 400);
  const v = parsed.data, p = captureProposal(movement.proposal), userId = movement.userId;
  if (v.date > todayInMexico() || v.date !== p.date || Number(v.amount) !== Number(p.amount)) throw new ApiAccessError('Conserva la fecha y el importe del aviso; los cambios requieren una revisión aparte.', 409);
  const from = await ownedAccount(tx, userId, v.fromAccountId), to = kind === 'TRANSFER' ? await ownedAccount(tx, userId, v.toAccountId) : null;
  if (to?.id === from.id) throw new ApiAccessError('Selecciona cuentas distintas.', 400);
  if (v.date < day(from.asOf) || (to && v.date < day(to.asOf))) throw new ApiAccessError('El aviso es anterior al saldo de referencia. Revisa si ya está incluido antes de registrarlo.', 409);
  const events = originEvent ? [originEvent] : await tx.captureEvent.findMany({ where: { userId, movementId: movement.id }, orderBy: { createdAt: 'asc' } });
  if (events.length !== 1) throw new ApiAccessError('Revisa las evidencias de este aviso antes de registrarlo.', 409);
  const prior = await sameSourcePosting(tx, movement, events[0]!);
  if (prior) {
    await tx.captureEvent.update({ where: { id: events[0]!.id }, data: { movementId: prior.movementId } });
    await tx.captureMovement.update({ where: { id: movement.id }, data: { status: 'DISCARDED', reason: 'MONEY_REPEATED_NOTICE', resolvedAt: new Date() } });
    return (await tx.captureMovement.findUnique({ where: { id: prior.movementId } }))!;
  }
  if (automatic && kind === 'DEBIT_EXPENSE') {
    const revisions = await tx.captureEvent.findMany({ where: { userId, deviceId: events[0]!.deviceId, sourcePackage: events[0]!.sourcePackage,
      notificationKeyHash: events[0]!.notificationKeyHash, postedAt: events[0]!.postedAt, id: { not: events[0]!.id } } });
    const currentTime = bbvaDebitEvidence(events[0]!)?.operationAt;
    if (revisions.some(revision => { const previousTime = bbvaDebitEvidence(revision)?.operationAt; return !currentTime || !previousTime || currentTime === previousTime; })) return tx.captureMovement.update({ where: { id: movement.id }, data: { reason: 'NOTIFICATION_REVISION' } });
  }
  // Un cargo genérico no identifica al destinatario. Ante una coincidencia,
  // no crear otro gasto ni volver a abonar un corte, aunque ya esté liquidado.
  if (kind === 'DEBIT_EXPENSE' && movement.parserKey === 'bbva.account-charge.es.v1' && !v.distinct) {
    const recordedPayments = await recordedCardPayments(tx, userId, v);
    if (recordedPayments.length) {
      if (!automatic) throw new ApiAccessError('Ya hay un pago de tarjeta por ese importe. Confirma que es otro movimiento para guardarlo como gasto.', 409);
      return tx.captureMovement.update({ where: { id: movement.id }, data: {
        status: 'REVIEW', reason: 'BBVA_PAYMENT_ALREADY_RECORDED', proposal: { ...p, recordedPayments },
      } });
    }
  }
  const candidates = await duplicateCandidates(tx, userId, kind, v, events[0]);
  if (candidates.length && !v.distinct) {
    if (!automatic) throw new ApiAccessError('Hay un movimiento cercano con el mismo importe y cuentas. Confirma que es otro movimiento.', 409);
    return tx.captureMovement.update({ where: { id: movement.id }, data: { reason: 'MONEY_POSSIBLE_DUPLICATE', proposal: { ...p, moneyCandidates: candidates } } });
  }
  let payableMatch: Awaited<ReturnType<typeof payableCaptureCandidates>>[number] | undefined;
  if (kind !== 'DEBIT_EXPENSE' && v.payableAccountId) throw new ApiAccessError('Solo un gasto con débito puede pagar esta deuda.', 400);
  if (kind === 'DEBIT_EXPENSE' && ((automatic && movement.parserKey !== bbvaDebitPurchaseParserKey) || v.payableAccountId)) {
    const payableMatches = await payableCaptureCandidates(tx, userId, from.id, v.amount, v.date);
    if (v.payableAccountId) {
      payableMatch = payableMatches.find(row => row.id === v.payableAccountId);
      if (!payableMatch) throw new ApiAccessError('La cuenta por pagar no coincide en propietario, fecha, saldo pendiente y cuenta bancaria.', 409);
    } else {
      const cardMatches = await cardPaymentCandidates(tx, userId, v);
      if (payableMatches.length > 1 || (payableMatches.length && cardMatches.length)) return tx.captureMovement.update({ where: { id: movement.id }, data: {
        reason: cardMatches.length ? 'BBVA_DESTINATION_MATCH_AMBIGUOUS' : 'BBVA_PAYABLE_MATCH_AMBIGUOUS',
        proposal: { ...p, payableMatchCandidates: payableMatches, paymentMatchCandidates: cardMatches },
      } });
      if (cardMatches.length) return matchCardPayment(tx, movement, events[0]!, v, from, cardMatches);
      payableMatch = payableMatches[0];
    }
  }
  let record;
  if (kind === 'TRANSFER') record = await tx.moneyTransfer.create({ data: { userId, fromAccountId: from.id, toAccountId: to!.id, amount: v.amount, date: new Date(`${v.date}T12:00:00Z`), concept: v.concept } });
  else if (kind === 'WITHDRAWAL') record = await tx.moneyWithdrawal.create({ data: { userId, accountId: from.id, amount: v.amount, date: new Date(`${v.date}T12:00:00Z`), concept: v.concept } });
  else {
    const category = v.categoryId ? await tx.category.findFirst({ where: { id: v.categoryId, userId } }) : await tx.category.findUnique({ where: { userId_name: { userId, name: 'Por clasificar' } } });
    const categoryId = category?.id || (!v.categoryId && (await tx.category.create({ data: { userId, name: 'Por clasificar' } })).id);
    if (!categoryId) throw new ApiAccessError('Categoría no encontrada.', 404);
    record = (await createExpenseInTransaction(tx, userId, { date: v.date, paymentMethod: 'DEBIT', debitAccountId: from.id, concept: payableMatch ? `Pago · ${payableMatch.concept}` : v.concept, amount: v.amount, categoryId, ...(payableMatch ? { payableAccountId: payableMatch.id } : {}) }, { id: true }, 'CONFIRMED')).expense;
  }
  await tx.captureMoneyPosting.create({ data: { id: randomUUID(), userId, movementId: movement.id, sourceKey: sourceKey(events[0]!), kind,
    transferId: kind === 'TRANSFER' ? record!.id : null, withdrawalId: kind === 'WITHDRAWAL' ? record!.id : null, expenseId: kind === 'DEBIT_EXPENSE' ? record!.id : null,
    originalRecordId: record!.id, snapshot: { ...v, ...(p.operationAt ? { operationAt: p.operationAt } : {}), ...(payableMatch ? { payableAccountId: payableMatch.id, payableMatch: { ...payableMatch, matchedBy: 'EXACT_DATE_AND_PENDING_AMOUNT' } } : {}), kind, automatic, fromName: from.name, toName: to?.name || null, destinationSource: 'USER_POLICY_OR_CONFIRMATION' } } });
  return tx.captureMovement.update({ where: { id: movement.id }, data: { status: 'REGISTERED', reason: payableMatch ? 'BBVA_PAYABLE_MATCHED' : automatic && kind === 'DEBIT_EXPENSE' ? 'BBVA_DEBIT_AUTOMATIC' : kind === 'TRANSFER' ? 'MONEY_TRANSFER_REGISTERED' : kind === 'WITHDRAWAL' ? 'MONEY_WITHDRAWAL_REGISTERED' : 'DEBIT_EXPENSE_REGISTERED', resolvedAt: new Date(), proposal: { ...p, ...(payableMatch ? { payableAccountId: payableMatch.id, merchant: `Pago · ${payableMatch.concept}`, payableMatch: { ...payableMatch, matchedBy: 'EXACT_DATE_AND_PENDING_AMOUNT' } } : {}), moneyKind: kind, fromAccountId: from.id, toAccountId: to?.id || null, currency: 'MXN' }, ...(kind === 'DEBIT_EXPENSE' ? { expenseId: record!.id, originalExpenseId: record!.id } : {}) } });
}
export async function automateMoneyCapture(tx: Prisma.TransactionClient, event: CaptureEvent, movement: Movement) {
  if (movement.reason !== 'MONEY_READY') return movement;
  const p = captureProposal(movement.proposal);
  const kind = accountDebitNotice(movement) ? 'DEBIT_EXPENSE' : p.movementType === 'MONEY_TRANSFER' ? 'TRANSFER' : 'WITHDRAWAL';
  return post(tx, movement, kind, { fromAccountId: p.fromAccountId, ...(p.toAccountId ? { toAccountId: p.toAccountId } : {}), amount: p.amount, date: p.date, concept: p.merchant, currency: 'MXN' }, true, event);
}
export async function resolveMoneyCapture(tx: Prisma.TransactionClient, movement: Movement, rawInput: unknown) {
  const input = captureInput(rawInput);
  const type = captureProposal(movement.proposal)?.movementType;
  if (input.action === 'registerDebitExpense' && !accountDebitNotice(movement)) throw new ApiAccessError('Este aviso no corresponde a un cargo genérico de cuenta.', 409);
  if (input.action === 'registerMoneyTransfer' && type !== 'MONEY_TRANSFER') throw new ApiAccessError('Este aviso no corresponde a una transferencia entre cuentas.', 409);
  if (input.action === 'registerMoneyWithdrawal' && !['CASH_WITHDRAWAL', 'ACCOUNT_DEBIT'].includes(type ?? '')) throw new ApiAccessError('Este aviso no corresponde a una salida de cuenta.', 409);
  return post(tx, movement, input.action === 'registerMoneyTransfer' ? 'TRANSFER' : input.action === 'registerMoneyWithdrawal' ? 'WITHDRAWAL' : 'DEBIT_EXPENSE', input.money);
}
export async function moneyCaptureDetail(tx: CaptureDb, userId: string, movement: Movement) {
  const posting = await tx.captureMoneyPosting.findFirst({ where: { userId, movementId: movement.id }, include: { transfer: true, withdrawal: true, cardPayment: { include: { cycle: { select: { month: true, year: true, card: { select: { name: true } } } } } }, expense: { select: { id: true, concept: true, amount: true, paymentMethod: true, debitAccountId: true } } } });
  const cycles = posting?.kind === 'DEBIT_EXPENSE' && posting.expense ? await tx.cardCycle.findMany({ where: { userId, statementAmount: { not: null } }, orderBy: [{ year: 'desc' }, { month: 'desc' }], select: { id: true, month: true, year: true, statementAmount: true, paidAmount: true, postCutCreditAmount: true, card: { select: { name: true } } } }) : [];
  return { posting, cycles: cycles.filter(c => Number(c.statementAmount) - Number(c.paidAmount) - Number(c.postCutCreditAmount) > 0) };
}
