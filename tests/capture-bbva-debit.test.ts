import { plain,present,sparseCalculations,stringValue } from './helpers/financial-fixtures';
import { integrationLoader as sourceLoader,transactionFixture,withFixtureDb } from './helpers/integration-fixtures';

import type { CaptureInput } from './helpers/integration-fixtures';

import { array,record as objectValue } from './helpers/dynamic-values';

// Datos ficticios. PostgreSQL local, sin credenciales ni avisos personales.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expenseWithdrawalSource } from '../src/lib/expenseWithdrawal';
import { getPersonalExpenseAmount, isDebitLoan } from '../src/lib/sharedExpenses';
import { uiResponseSchemas } from '../src/lib/uiResponseSchemas';
import type { ExpenseRow } from '../src/lib/uiTypes';

test('Editar gasto solo ofrece retiro o préstamo para un cargo genérico identificado y sin vínculos', () => {
  const movement = { id: 'notice', parserKey: 'bbva.account-charge.es.v1', reason: 'BBVA_DEBIT_AUTOMATIC' };
  const expense: ExpenseRow = {
    id: 'expense', paymentMethod: 'DEBIT', debitAccountId: 'bank', date: '2026-10-25', concept: 'Nombre editado',
    updatedAt: '2026-10-26T12:34:56.000Z', amount: '187.50', categoryId: 'category', captureMovements: [movement],
  };
  assert.equal(expenseWithdrawalSource(expense)?.movementId, movement.id);
  const blocked: Partial<ExpenseRow>[] = [
    { captureMovements: [] }, { captureMovements: [movement, movement] }, { captureMovements: [{ ...movement, reason: 'USER_LINKED' }] },
    { captureMovements: [{ ...movement, parserKey: 'bbva.debit-purchase.es.v1' }] },
    { paymentMethod: 'CASH' }, { paymentMethod: 'CARD' }, { debitAccountId: null }, { _offlineStatus: 'pending' },
    { refundOriginalAmount: 300 }, { cashContributionAmount: '1' }, { reconciledAt: '2026-10-26' },
    { subscriptionId: 'sub' }, { receivableAccountId: 'recv' }, { payableAccountId: 'debt' }, { personId: 'person' },
  ];
  for (const change of blocked) assert.equal(expenseWithdrawalSource({ ...expense, ...change }), null);
});

const { interpretCapture } = sparseCalculations(sourceLoader()('src/lib/captureParsers.ts'));
const notice = (body: unknown, extra = {}) => ({ sourcePackage: 'com.bancomer.mbanking', postedAt: '2026-10-26T04:06:00Z', receivedAt: '2026-10-26T04:07:00Z', fields: { 'android.title': 'BBVA', 'android.text': body, ...extra } });
test('BBVA: admite las variantes exactas de cuatro y cinco cifras, sin inferir receptor ni moneda', () => {
  for (const suffix of ['0123', '90123'] as const) {
    for (const body of [`Cargo a tu cuenta *${suffix} de $123.45 `, `Tienes un cargo a tu cuenta *${suffix} de $123.45. Información ficticia.`] as const) {
      const row = interpretCapture(notice(body));
      assert.equal(row.reason, 'ACCOUNT_DEBIT_REVIEW'); assert.equal(row.proposal.accountSuffix, suffix);
      assert.equal(row.proposal.amount, '123.45'); assert.equal(row.proposal.date, '2026-10-25');
      assert.equal(row.proposal.merchant, 'Cargo BBVA'); assert.equal(row.proposal.currency, undefined); assert.equal(row.proposal.cardId, undefined);
    }
  }
});
test('BBVA: importes ambiguos, moneda extranjera, devolución, contradicción y otra app quedan sin propuesta de gasto', () => {
  const base = 'Cargo a tu cuenta *90123 de $123.45';
  const events = [notice(base.replace('123.45', '1,23.45')), notice(base.replace('90123', '123456')), notice(base + ' USD'), notice(base, { 'android.subText': 'USD' }), notice(base, { 'android.subText': 'Devolución' }), notice(base, { 'android.bigText': base.replace('123.45', '321.00') }), { ...notice(base), sourcePackage: 'com.nu.production' }];
  for (const event of events) assert.notEqual(interpretCapture(event).reason, 'ACCOUNT_DEBIT_REVIEW');
});
const connectionString = process.env.AFP_TEST_DATABASE_URL;
test('BBVA: regla, efecto financiero, corrección e idempotencia con PostgreSQL', { skip: !connectionString }, async t => {
  const url = new URL(present(connectionString)); assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) && /^\/afp_test\w*$/.test(url.pathname));
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const users = await Promise.all(['owner', 'other'].map(x => db.user.create({ data: { email: `bbva-${x}-${randomUUID()}@example.test` } }))), [user, other] = users;
  const load = sourceLoader({ '@/lib/prisma': { prisma: db }, '@/lib/calendar/schedule': { scheduleCalendarSync() {} }, 'next/server': { NextResponse: { json: (body: unknown, opts = {}) => ({ body: plain(body), status: opts.status || 200 }) } }, '@supabase/supabase-js': { createClient: () => ({ auth: { getUser: async token => ({ data: { user: token === 'owner' ? user : other } }) } }) } });
  const protocol = sparseCalculations(load('src/lib/captureProtocol.ts')), service = load('src/lib/captureService.ts'), processing = load('src/lib/captureProcessing.ts');
  const config = load('src/lib/captureConfiguration.ts'), money = load('src/lib/money/service.ts'), sources = load('src/lib/money/sources.ts');
  const route = load('src/app/api/captures/movements/route.ts');
  const account = (u: { name: string | null; id: string; createdAt: Date; email: string; } | undefined, name: string) => db.moneyAccount.create({ data: { userId: present(u).id, name, kind: 'BANK', openingBalance: 10000, asOf: new Date('2026-10-24'), baseline: {} } });
  const bbva = await account(user, 'Cuenta QA'), destination = await account(user, 'Destino QA'), foreign = await account(other, 'Ajena QA');
  const device = await db.captureDevice.create({ data: { userId: present(user).id, name: 'QA', approvedAt: new Date(), secretHash: protocol.captureHash(randomBytes(32).toString('hex')) } });
  const credential = { id: device.id, secretHash: device.secretHash };
  const make = (amount: string, suffix = '90123') => protocol.validateCaptureEvent({ contractVersion: 1 as const, eventId: randomUUID(), notificationKeyHash: protocol.captureHash(randomUUID()), ...notice(`Cargo a tu cuenta *${suffix} de $${amount}`) });
  const send = async (event: CaptureInput) => { await service.receiveCaptureEvent(db, credential, event); return present((await db.captureEvent.findUnique({ where: { deviceId_eventId: { deviceId: device.id, eventId: event.eventId } }, include: { movement: true } }))).movement; };
  const rule = { action: 'moneyPolicy', kind: 'BBVA_DEBIT', fromAccountId: bbva.id, accountSuffixes: ['0123', '90123'], treatAsExpense: true, currency: 'MXN', datePolicy: 'NOTIFICATION_POSTED_AT', mode: 'AUTOMATIC' };
  const correct = (id: string, correction: unknown, owner = present(user).id) => processing.resolveCaptureMovement(db, owner, { id, action: 'correctDebitType', correction });
  const balances = async () => { const data = await money.loadMoneyData(db, present(user).id); return sources.accountBalances(data.accounts, sources.buildSources(data, '2026-10-26').events, '2026-10-26'); };
  const balance = async (id: string) => Number(present((await balances()).find(a => a.id === id)).balance);
  const request = (query: string, token = 'owner') => new Request(`http://localhost/api/captures/movements?${query}`, { headers: { authorization: `Bearer ${token}` } });
  let first: import('@prisma/client').CaptureMovement | null | undefined, cycle: import('@prisma/client').CardCycle;
  try {
    await t.test('requiere aceptación explícita y cuenta propia; no aplica avisos pasados al guardar', async () => {
      const row = await send(make('123.45')); assert.equal(present(row).reason, 'ACCOUNT_DEBIT_REVIEW');
      await assert.rejects(config.configureCapture(db, present(user).id, { ...rule, treatAsExpense: undefined }), e => objectValue(e).status === 400);
      await assert.rejects(config.configureCapture(db, present(user).id, { ...rule, fromAccountId: foreign.id }), e => objectValue(e).status === 404);
      await assert.rejects(config.configureCapture(db, present(user).id, { ...rule, accountSuffixes: [] }), e => objectValue(e).status === 400);
      await config.configureCapture(db, present(user).id, rule);
      assert.equal(await db.dailyExpense.count({ where: { userId: present(user).id } }), 0);
      const reinterpreted = await processing.resolveCaptureMovement(db, present(user).id, { id: present(row).id, action: 'reinterpret' }); assert.equal(present(reinterpreted).reason, 'MONEY_OBSERVATION');
      assert.equal(await db.dailyExpense.count({ where: { userId: present(user).id } }), 0);
      const registered = await processing.resolveCaptureMovement(db, present(user).id, { id: present(row).id, action: 'registerDebitExpense', money: { fromAccountId: bbva.id, amount: '123.45', date: '2026-10-25', concept: 'Cargo BBVA', currency: 'MXN' } });
      assert.equal(present(registered).status, 'REGISTERED');
    });
    await t.test('registra una sola vez, resta saldo y clasifica como débito sin buscar destinatario', async () => {
      const event = make('111.11'); const rows = await Promise.all(Array.from({ length: 4 }, () => send(event))); first = rows[0];
      assert.ok(rows.every(r => present(r).id === present(first).id && present(r).reason === 'BBVA_DEBIT_AUTOMATIC'));
      const expense = await db.dailyExpense.findUnique({ where: { id: present(present(first).expenseId) }, include: { category: true } });
      assert.equal(present(expense).paymentMethod, 'DEBIT'); assert.equal(present(expense).debitAccountId, bbva.id); assert.equal(present(expense).cardId, null); assert.equal(present(expense).category.name, 'Por clasificar'); assert.equal(present(expense).concept, 'Cargo BBVA');
      assert.equal(await balance(bbva.id), 9765.44);
      assert.equal(present((await send({ ...event, eventId: randomUUID() }))).id, present(first).id);
      assert.equal(present((await send(make('111.11')))).reason, 'MONEY_POSSIBLE_DUPLICATE');
      assert.equal(await balance(bbva.id), 9765.44);
      const revised = { ...event, eventId: randomUUID(), fields: { ...event.fields, 'android.text': 'Cargo a tu cuenta *90123 de $112.12' } };
      assert.equal(present((await send(revised))).reason, 'NOTIFICATION_REVISION');
      assert.equal(await balance(bbva.id), 9765.44);
      const short = await send(make('12.34', '0123')); assert.equal(present(short).reason, 'BBVA_DEBIT_AUTOMATIC');
      const detail = await route.GET(request(`id=${present(first).id}`)); assert.equal(detail.status, 200); assert.equal(objectValue(objectValue(detail.body.moneyDetail).posting).kind, 'DEBIT_EXPENSE');
    });
    await t.test('pausas, otras terminaciones y avisos previos al saldo no producen gastos', async () => {
      const before = await db.dailyExpense.count({ where: { userId: present(user).id } });
      assert.equal(present((await send(make('13.33', '80123')))).reason, 'ACCOUNT_DEBIT_REVIEW');
      const old = make('14.44'); old.postedAt = '2026-10-23T12:00:00Z'; assert.equal(present((await send(old))).reason, 'MONEY_BEFORE_REFERENCE');
      await config.configureCapture(db, present(user).id, { ...rule, mode: 'OBSERVATION' }); assert.equal(present((await send(make('15.55')))).reason, 'MONEY_OBSERVATION');
      assert.equal(await db.dailyExpense.count({ where: { userId: present(user).id } }), before); await config.configureCapture(db, present(user).id, rule);
    });
    await t.test('corregir a retiro conserva saldo e historial, retira el gasto y no se repite', async () => {
      const before = await balance(bbva.id);
      await Promise.all([correct(present(first).id, { kind: 'WITHDRAWAL' }), correct(present(first).id, { kind: 'WITHDRAWAL' })]);
      assert.equal(await balance(bbva.id), before); assert.equal(await db.dailyExpense.findUnique({ where: { id: present(present(first).expenseId) } }), null);
      assert.ok(await db.expenseTombstone.findUnique({ where: { expenseId: present(present(first).expenseId) } }));
      const row = await db.captureMoneyPosting.findUnique({ where: { movementId: present(first).id } }); assert.equal(present(row).kind, 'WITHDRAWAL'); assert.equal(present(row).originalRecordId, present(first).expenseId);
      await assert.rejects(correct(present(first).id, { kind: 'TRANSFER', toAccountId: destination.id }), e => objectValue(e).status === 409);
      await processing.resolveCaptureMovement(db, present(user).id, { id: present(first).id, action: 'registerDebitExpense', money: {} }); assert.equal(await balance(bbva.id), before);
      await money.mutateMoney(db, present(user).id, { action: 'REVERSE_WITHDRAWAL', operationId: randomUUID(), id: present(row).withdrawalId });
      assert.equal(await balance(bbva.id), Math.round((before + 111.11) * 100) / 100);
    });
    await t.test('corregir a transferencia mueve el destino sin otra salida y rechaza cuentas ajenas', async () => {
      const row = await send(make('222.22')), fromBefore = await balance(bbva.id), toBefore = await balance(destination.id);
      await assert.rejects(correct(present(row).id, { kind: 'TRANSFER', toAccountId: foreign.id }), e => objectValue(e).status === 404);
      await assert.rejects(correct(present(row).id, { kind: 'TRANSFER', toAccountId: bbva.id }), e => objectValue(e).status === 409);
      await assert.rejects(correct(present(row).id, { kind: 'WITHDRAWAL' }, present(other).id), e => objectValue(e).status === 404);
      await correct(present(row).id, { kind: 'TRANSFER', toAccountId: destination.id }); await correct(present(row).id, { kind: 'TRANSFER', toAccountId: destination.id });
      assert.equal(await balance(bbva.id), fromBefore); assert.equal(await balance(destination.id), toBefore + 222.22);
      const expenses = await route.GET(request('kind=EXPENSE&status=REGISTERED')); assert.equal(expenses.status, 200); assert.ok(!array(expenses.body.movements).some(r => [present(first).id, present(row).id].includes(stringValue(objectValue(r).id))));
      const movements = await route.GET(request('kind=MONEY&status=REGISTERED')); assert.ok(array(movements.body.movements).some(r => objectValue(r).id === present(row).id && objectValue(r).kind === 'MONEY'));
    });
    await t.test('corregir a pago abona el corte, conserva la salida y aparece solo en Pagos', async () => {
      const card = await db.card.create({ data: { userId: present(user).id, name: 'Crédito QA', usualCutDay: 10, usualDueDay: 25 } });
      cycle = await db.cardCycle.create({ data: { userId: present(user).id, cardId: card.id, month: 10, year: 2026, startDate: new Date('2026-09-11'), cutDate: new Date('2026-10-10'), dueDate: new Date('2026-10-25'), statementAmount: 500 } });
      const row = await send(make('333.33')), before = await balance(bbva.id);
      const detail = await route.GET(request(`id=${present(row).id}`)); assert.ok(array(objectValue(detail.body.moneyDetail).cycles).some(c => objectValue(c).id === cycle.id));
      await correct(present(row).id, { kind: 'CARD_PAYMENT', cycleId: cycle.id }); await correct(present(row).id, { kind: 'CARD_PAYMENT', cycleId: cycle.id });
      assert.equal(Number(present((await db.cardCycle.findUnique({ where: { id: cycle.id } }))).paidAmount), 333.33); assert.equal(await balance(bbva.id), before);
      const paymentRows = await route.GET(request('kind=PAYMENT&status=REGISTERED')); assert.ok(array(paymentRows.body.movements).some(r => objectValue(r).id === present(row).id && objectValue(r).kind === 'PAYMENT'));
      const expenseRows = await route.GET(request('kind=EXPENSE&status=REGISTERED')); assert.ok(!array(expenseRows.body.movements).some(r => objectValue(r).id === present(row).id));
      const saved = await route.GET(request(`id=${present(row).id}`)); assert.equal(objectValue(objectValue(objectValue(objectValue(objectValue(saved.body.moneyDetail).posting).cardPayment).cycle).card).name, 'Crédito QA');
    });
    await t.test('errores y duplicados conservan el gasto original, sin efectos parciales', async () => {
      const row = await send(make('444.44')), before = await balance(bbva.id);
      await assert.rejects(correct(present(row).id, { kind: 'CARD_PAYMENT', cycleId: randomUUID() }), e => objectValue(e).status === 404);
      await assert.rejects(correct(present(row).id, { kind: 'CARD_PAYMENT', cycleId: cycle.id }), e => objectValue(e).status === 409);
      assert.ok(await db.dailyExpense.findUnique({ where: { id: present(present(row).expenseId) } })); assert.equal(await balance(bbva.id), before);
      await db.moneyWithdrawal.create({ data: { userId: present(user).id, accountId: bbva.id, date: new Date('2026-10-25'), amount: '444.44', concept: 'Ya registrado QA' } });
      await assert.rejects(correct(present(row).id, { kind: 'WITHDRAWAL' }), e => objectValue(e).status === 409);
      const counts = await db.moneyTransfer.count({ where: { userId: present(user).id } });
      await assert.rejects(db.$transaction(async tx => { await withFixtureDb(processing.resolveCaptureMovement, transactionFixture(tx), present(user).id, { id: present(row).id, action: 'correctDebitType', correction: { kind: 'TRANSFER', toAccountId: destination.id } }); throw Error('rollback QA'); }), /rollback QA/);
      assert.ok(await db.dailyExpense.findUnique({ where: { id: present(present(row).expenseId) } })); assert.equal(await db.moneyTransfer.count({ where: { userId: present(user).id } }), counts);
      assert.equal(present((await send(make('444.44')))).reason, 'MONEY_POSSIBLE_DUPLICATE');
      await db.dailyExpense.update({ where: { id: present(present(row).expenseId) }, data: { amount: '1.23' } });
      await assert.rejects(correct(present(row).id, { kind: 'TRANSFER', toAccountId: destination.id }), e => objectValue(e).status === 409);
    });
    const cash = await db.moneyAccount.create({ data: { userId: present(user).id, name: 'Efectivo ficticio', kind: 'CASH', openingBalance: 1000, asOf: new Date('2026-10-24'), baseline: {} } });
    await t.test('Gastos ofrece el retiro al abrir y al filtrar, comprueba la versión y lo confirma una sola vez', async () => {
      const row = present(await send(make('800.00')));
      const query = 'startDate=2026-10-25&endDate=2026-10-25&pageSize=100';
      const history = load('src/app/api/expenses/route.ts');
      const bootstrap = load('src/app/api/gastos/bootstrap/route.ts');
      const initial = uiResponseSchemas['gastos/bootstrap'].parse((await bootstrap.GET(request(query))).body);
      const read = async () => uiResponseSchemas.expenses.parse((await history.GET(request(query))).body);
      const original = present(initial.expenses.find(e => e.id === row.expenseId));
      const source = present(expenseWithdrawalSource(original));
      assert.equal(source.movementId, row.id);
      assert.equal(initial.moneyAccounts.find(a => a.id === cash.id)?.kind, 'CASH');
      assert.deepEqual(expenseWithdrawalSource(present((await read()).expenses.find(e => e.id === row.expenseId))), source);
      const input = { id: source.movementId, action: 'correctDebitType', expenseId: source.expenseId, expectedExpenseUpdatedAt: source.expectedExpenseUpdatedAt,
        correction: { kind: 'WITHDRAWAL', cashAccountId: cash.id, cashAmount: '800.00' } };
      const submit = (body: unknown) => processing.resolveCaptureMovement(db, present(user).id, body);
      const bankBefore = await balance(bbva.id), cashBefore = await balance(cash.id);
      await assert.rejects(submit({ ...input, expenseId: 'otro' }), e => objectValue(e).status === 409);
      await db.dailyExpense.update({ where: { id: source.expenseId }, data: { notes: 'Cambio en otra sesión', updatedAt: new Date(Date.parse(source.expectedExpenseUpdatedAt) + 1000) } });
      await assert.rejects(submit(input), e => objectValue(e).status === 409);
      assert.equal(await balance(cash.id), cashBefore);
      const refreshed = present((await read()).expenses.find(e => e.id === source.expenseId));
      const current = { ...input, expectedExpenseUpdatedAt: refreshed.updatedAt };
      await submit(current);
      await submit(current);
      assert.equal((await read()).expenses.some(e => e.id === source.expenseId), false);
      assert.equal(await balance(bbva.id), bankBefore);
      assert.equal(await balance(cash.id), cashBefore + 800);
    });
    await t.test('préstamo desde Gastos: una sola cuenta por cobrar, un solo débito y cero gasto personal', async () => {
      const userId = present(user).id;
      const person = await db.person.create({ data: { userId, name: 'Marina QA' } });
      const stranger = await db.person.create({ data: { userId: present(other).id, name: 'Otra QA' } });
      const row = present(await send(make('5000.00')));
      const history = load('src/app/api/expenses/route.ts');
      const query = 'startDate=2026-10-25&endDate=2026-10-25&amount=5000';
      const read = async () => uiResponseSchemas.expenses.parse((await history.GET(request(query))).body);
      const original = present((await read()).expenses[0]);
      const source = present(expenseWithdrawalSource(original));
      const input = { id: row.id, action: 'correctDebitType', expenseId: source.expenseId, expectedExpenseUpdatedAt: source.expectedExpenseUpdatedAt,
        correction: { kind: 'LOAN', concept: 'Préstamo', personId: person.id } };
      const submit = (data: unknown) => processing.resolveCaptureMovement(db, userId, data);
      const before = await balance(bbva.id);
      await assert.rejects(submit({ ...input, expectedExpenseUpdatedAt: undefined }), e => objectValue(e).status === 400);
      await assert.rejects(submit({ ...input, expectedExpenseUpdatedAt: 'anterior' }), e => objectValue(e).status === 409);
      await assert.rejects(submit({ ...input, correction: { ...input.correction, personId: stranger.id } }), e => objectValue(e).status === 404);
      await assert.rejects(submit({ ...input, correction: { ...input.correction, amount: '1000' } }), e => objectValue(e).status === 400);
      await assert.rejects(submit({ ...input, correction: { ...input.correction, newPersonName: 'Otra' } }), e => objectValue(e).status === 400);
      assert.equal(await db.receivableAccount.count({ where: { userId } }), 0);
      const existing = await db.receivableAccount.create({ data: { userId, personId: person.id, originType: 'MANUAL',
        originalAmount: 5000, concept: 'Cuenta ya registrada', originDate: new Date('2026-10-25T12:00:00Z') } });
      await assert.rejects(submit(input), e => objectValue(e).status === 409);
      await db.receivableAccount.delete({ where: { id: existing.id } });
      const dashboard = load('src/app/api/dashboard/route.ts');
      const personal = async () => uiResponseSchemas.dashboard.parse(
        (await dashboard.GET(request('year=2026&clientDate=2026-10-25'))).body).monthlySummary.dailyExpensesTotal;
      const beforePersonal = await personal();
      await Promise.all([submit(input), submit(input)]);
      await assert.rejects(correct(row.id, { kind: 'WITHDRAWAL' }), e => objectValue(e).status === 409);
      await assert.rejects(submit({ ...input, correction: { ...input.correction, concept: 'Distinto' } }), e => objectValue(e).status === 409);
      const accounts = await db.receivableAccount.findMany({ where: { userId }, include: { incomes: true } });
      assert.equal(accounts.length, 1);
      const account = present(accounts[0]);
      assert.equal(account.status, 'ACTIVE');
      assert.equal(account.personId, person.id);
      assert.equal(account.originType, 'DAILY_EXPENSE');
      assert.equal(account.originId, source.expenseId);
      assert.equal(account.originDate.toISOString(), source.date);
      assert.equal(Number(account.originalAmount), 5000);
      assert.equal(account.incomes.length, 0);
      assert.equal(await balance(bbva.id), before);
      assert.equal(Math.round((beforePersonal - await personal()) * 100), 500000);
      const result = await read();
      assert.equal(result.total, 5000);
      assert.equal(result.personalTotal, 0);
      const updated = present(result.expenses[0]);
      assert.equal(updated.receivableAccountId, account.id);
      assert.equal(updated.personId, person.id);
      assert.equal(isDebitLoan(updated), true);
      assert.equal(getPersonalExpenseAmount(updated), 0);
      assert.equal(getPersonalExpenseAmount({ ...updated, id: 'otro-gasto' }), 5000);
      assert.equal(expenseWithdrawalSource(updated), null);
      const posting = await db.captureMoneyPosting.findUniqueOrThrow({ where: { movementId: row.id } });
      assert.equal(posting.expenseId, original.id);
      assert.equal(objectValue(objectValue(posting.snapshot).correction).kind, 'LOAN');
      const staleDelete = await history.DELETE(new Request('http://localhost/api/expenses?id=' + original.id, {
        method: 'DELETE', headers: { authorization: 'Bearer owner' },
      }));
      assert.equal(staleDelete.status, 409);
    });
    await t.test('persona nueva y préstamo se guardan juntos o se revierten juntos', async () => {
      const userId = present(user).id;
      const row = present(await send(make('567.89')));
      const expense = await db.dailyExpense.findUniqueOrThrow({ where: { id: present(row.expenseId) } });
      const input = { id: row.id, action: 'correctDebitType', expenseId: expense.id, expectedExpenseUpdatedAt: expense.updatedAt.toISOString(),
        correction: { kind: 'LOAN', newPersonName: 'Diego QA', concept: 'Préstamo por cobrar' } };
      await assert.rejects(db.$transaction(async tx => {
        await withFixtureDb(processing.resolveCaptureMovement, transactionFixture(tx), userId, input);
        throw Error('rollback loan QA');
      }), /rollback loan QA/);
      assert.equal(await db.person.count({ where: { userId, name: 'Diego QA' } }), 0);
      assert.equal(await db.receivableAccount.count({ where: { userId, originId: expense.id } }), 0);
      assert.equal((await db.dailyExpense.findUniqueOrThrow({ where: { id: expense.id } })).receivableAccountId, null);
      const submit = () => processing.resolveCaptureMovement(db, userId, input);
      await submit();
      await submit();
      assert.equal(await db.person.count({ where: { userId, name: 'Diego QA' } }), 1);
      assert.equal(await db.receivableAccount.count({ where: { userId, originId: expense.id } }), 1);
    });
    await t.test('corregir a retiro abona efectivo una vez, conserva el descuento y separa la comisión', async () => {
      for (const [total, received] of [['550.75', '550.75'], ['501.47', '500.00']] as const) {
        const row = present(await send(make(total))), fromBefore = await balance(bbva.id), cashBefore = await balance(cash.id);
        const correction = { kind: 'WITHDRAWAL', cashAccountId: cash.id, cashAmount: received };
        await Promise.all([correct(row.id, correction), correct(row.id, correction)]);
        await correct(row.id, { ...correction, cashAmount: String(Number(received)) });
        const posting = await db.captureMoneyPosting.findUniqueOrThrow({ where: { movementId: row.id } });
        const withdrawal = await db.moneyWithdrawal.findUniqueOrThrow({ where: { id: present(posting.withdrawalId) } });
        assert.equal(withdrawal.cashAccountId, cash.id); assert.equal(Number(withdrawal.cashAmount), Number(received)); assert.equal(Number(withdrawal.amount), Number(total));
        assert.equal(await balance(bbva.id), fromBefore); assert.equal(await balance(cash.id), cashBefore + Number(received));
        assert.equal(await db.dailyExpense.findUnique({ where: { id: present(row.expenseId) } }), null);
        assert.equal(await db.moneyWithdrawal.count({ where: { userId: present(user).id, accountId: bbva.id, amount: total } }), 1);
        assert.equal(objectValue(posting.snapshot).toName, cash.name); assert.equal(objectValue(posting.snapshot).cashAmount, received);
        const snapshotCorrection = objectValue(objectValue(posting.snapshot).correction);
        assert.equal(objectValue(snapshotCorrection.previousExpense).id, row.expenseId);
        await assert.rejects(correct(row.id, { ...correction, cashAmount: '1.00' }), e => objectValue(e).status === 409);
        await assert.rejects(correct(row.id, { kind: 'WITHDRAWAL' }), e => objectValue(e).status === 409);
        assert.equal(present(await send(make(total))).reason, 'MONEY_POSSIBLE_DUPLICATE');
        await money.mutateMoney(db, present(user).id, { action: 'REVERSE_WITHDRAWAL', operationId: randomUUID(), id: withdrawal.id });
        await money.mutateMoney(db, present(user).id, { action: 'REVERSE_WITHDRAWAL', operationId: randomUUID(), id: withdrawal.id });
        assert.equal(await balance(cash.id), cashBefore); assert.equal(await balance(bbva.id), Math.round((fromBefore + Number(total)) * 100) / 100);
      }
    });
    await t.test('destino de efectivo inválido, ajeno, incompleto o conciliado conserva gasto y saldos', async () => {
      const row = present(await send(make('601.47'))), fromBefore = await balance(bbva.id), cashBefore = await balance(cash.id);
      const base = { kind: 'WITHDRAWAL', cashAccountId: cash.id, cashAmount: '600.00' };
      const invalid = [
        { ...base, cashAccountId: foreign.id }, { ...base, cashAccountId: destination.id }, { ...base, cashAccountId: bbva.id },
        { ...base, cashAccountId: undefined }, { ...base, cashAmount: undefined }, { ...base, cashAmount: '601.48' },
        { ...base, cashAmount: '0' }, { ...base, cashAmount: '-1' }, { ...base, cashAmount: '600.001' },
        { ...base, kind: 'TRANSFER', toAccountId: destination.id }, { ...base, kind: 'CARD_PAYMENT', cycleId: cycle.id },
      ];
      for (const correction of invalid) await assert.rejects(correct(row.id, correction));
      await db.moneyAccount.update({ where: { id: cash.id }, data: { asOf: new Date('2026-10-26') } });
      await assert.rejects(correct(row.id, base), e => objectValue(e).status === 409);
      await db.moneyAccount.update({ where: { id: cash.id }, data: { asOf: new Date('2026-10-24') } });
      assert.ok(await db.dailyExpense.findUnique({ where: { id: present(row.expenseId) } }));
      assert.equal(await balance(bbva.id), fromBefore); assert.equal(await balance(cash.id), cashBefore);
      assert.equal(await db.moneyWithdrawal.count({ where: { userId: present(user).id, amount: '601.47' } }), 0);
    });
    await t.test('fallo tras corregir revierte retiro, abono de efectivo, borrado y comprobante juntos', async () => {
      const row = present(await send(make('701.47'))), fromBefore = await balance(bbva.id), cashBefore = await balance(cash.id);
      const correction = { kind: 'WITHDRAWAL', cashAccountId: cash.id, cashAmount: '700.00' };
      await assert.rejects(db.$transaction(async tx => {
        await withFixtureDb(processing.resolveCaptureMovement, transactionFixture(tx), present(user).id, { id: row.id, action: 'correctDebitType', correction });
        throw Error('rollback cash QA');
      }), /rollback cash QA/);
      assert.ok(await db.dailyExpense.findUnique({ where: { id: present(row.expenseId) } }));
      assert.equal(await db.expenseTombstone.findUnique({ where: { expenseId: present(row.expenseId) } }), null);
      assert.equal((await db.captureMoneyPosting.findUniqueOrThrow({ where: { movementId: row.id } })).kind, 'DEBIT_EXPENSE');
      assert.equal(await balance(bbva.id), fromBefore); assert.equal(await balance(cash.id), cashBefore);
      assert.equal(await db.moneyWithdrawal.count({ where: { userId: present(user).id, amount: '701.47' } }), 0);
      const response = await route.PATCH(new Request('http://localhost/api/captures/movements', { method: 'PATCH', headers: { authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: row.id, action: 'correctDebitType', correction }) }));
      assert.equal(response.status, 200);
      const posting = await db.captureMoneyPosting.findUniqueOrThrow({ where: { movementId: row.id } });
      await db.moneyAccount.update({ where: { id: cash.id }, data: { asOf: new Date('2026-10-26') } });
      await assert.rejects(money.mutateMoney(db, present(user).id, { action: 'REVERSE_WITHDRAWAL', operationId: randomUUID(), id: posting.withdrawalId }), e => objectValue(e).status === 409);
      assert.equal((await db.moneyWithdrawal.findUniqueOrThrow({ where: { id: present(posting.withdrawalId) } })).reversedAt, null);
    });
  } finally { await db.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } }); await db.$disconnect(); }
});
