import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { financialWriteSchemas } from '../src/lib/financialResponses';
import { uiResponseSchemas } from '../src/lib/uiResponseSchemas';
import { financialLoader, fixedDate, testReply } from './helpers/financial-fixtures';
import { fixtureConnection, fixtureDatabase } from './helpers/fixture-database';

const connection = process.env.AFP_TEST_DATABASE_URL;

test('PostgreSQL: diciembre prepara el año siguiente y mantiene el consumo entre cortes', { skip: !connection }, async () => {
  const db = await fixtureDatabase(fixtureConnection(connection));
  const user = await db.user.create({ data: { email: `rollover-${randomUUID()}@example.test` } });
  const other = await db.user.create({ data: { email: `rollover-${randomUUID()}@example.test` } });
  const userId = user.id;
  const at = (instant: string) => financialLoader({
    '@/lib/prisma': { prisma: db },
    '@supabase/supabase-js': { createClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
    'next/server': { NextResponse: { json: testReply } },
  }, { Date: fixedDate(new Date(instant)), console });
  const headers = new Headers({ authorization: 'Bearer test' });
  const ensure = async (instant: string) => {
    const route = at(instant)('src/app/api/card-cycles/route.ts');
    const response = await route.POST({ headers, url: 'http://localhost/api/card-cycles',
      json: async () => ({ action: 'ENSURE_CYCLES', userId: other.id, year: 2040 }) });
    assert.equal(response.status, 200);
    financialWriteSchemas['card-cycles'].parse(response.body);
    return response.body.createdCount;
  };
  try {
    const fields = { name: 'Tarjeta de prueba', usualCutDay: 10, usualDueDay: 5,
      usagePolicy: { productKey: 'HSBC_ZERO', verifiedAt: '2026-11-01' } };
    const { id: cardId } = await db.card.create({ data: { ...fields, userId } });
    await db.card.create({ data: { ...fields, userId: other.id } });
    const { id: categoryId } = await db.category.create({ data: { userId, name: 'Compras' } });
    const december = await db.cardCycle.create({ data: { userId, cardId, month: 12, year: 2026,
      startDate: new Date('2026-11-11'), cutDate: new Date('2026-12-12'), dueDate: new Date('2027-01-05'),
      datesConfirmedAt: new Date('2026-12-12'), statementAmount: 400, paidAmount: 100 } });
    const data = { userId, cardId, categoryId, paymentMethod: 'CARD' as const };
    await db.dailyExpense.createMany({ data: [
      { ...data, date: new Date('2026-12-12'), amount: 400, concept: 'Hasta el corte' },
      { ...data, date: new Date('2026-12-13'), amount: 85.25, concept: 'Después del corte' },
    ] });

    assert.equal(await ensure('2026-12-01T05:59:59Z'), 0, 'aún es noviembre en México');
    assert.equal(await db.cardCycle.count({ where: { userId } }), 1, 'no rellena cortes vencidos');
    const results = await Promise.all([ensure('2026-12-01T06:00:00Z'), ensure('2026-12-01T06:00:00Z')]);
    assert.deepEqual(results.sort((a, b) => Number(a) - Number(b)), [0, 12]);
    assert.equal(await ensure('2026-12-20T18:00:00Z'), 0);
    assert.equal(await ensure('2027-01-01T06:00:00Z'), 0);
    assert.equal(await db.cardCycle.count({ where: { userId: other.id } }), 0);
    assert.deepEqual(await db.cardCycle.findUnique({ where: { id: december.id } }), december);
    const january = await db.cardCycle.findFirstOrThrow({ where: { cardId, year: 2027, month: 1 } });
    assert.equal(january.startDate.toISOString().slice(0, 10), '2026-12-13');
    assert.equal(january.cutDate.toISOString().slice(0, 10), '2027-01-10');
    assert.equal(january.dueDate.toISOString().slice(0, 10), '2027-02-05');
    assert.equal(january.datesConfirmedAt, null);

    const load = at('2026-12-20T18:00:00Z');
    const full = load('src/app/api/dashboard/route.ts');
    const summary = load('src/app/api/dashboard/summary/route.ts');
    const read = async (day: string) => {
      const response = await summary.GET({ headers, url: `http://localhost/api/dashboard/summary?clientDate=${day}` });
      assert.equal(response.status, 200);
      return uiResponseSchemas['dashboard/summary'].parse(response.body).cardUsageWaiversCurrent;
    };
    const [cutDay] = await read('2026-12-12');
    assert.equal(cutDay?.selectedCycle?.id, december.id);
    const current = await read('2026-12-20');
    const [item] = current;
    assert.ok(item && item.selectedCycle);
    assert.equal(item.selectedCycle.id, january.id);
    assert.equal(item.eligibleSpend, 85.25);
    assert.equal(item.isExempt, false);
    const dashboard = await full.GET({ headers, url: 'http://localhost/api/dashboard?year=2028&clientDate=2026-12-20' });
    assert.equal(dashboard.status, 200);
    assert.deepEqual(uiResponseSchemas.dashboard.parse(dashboard.body).cardUsageWaiversCurrent, current);
    assert.equal(await db.cardCycle.count({ where: { userId } }), 13);
    assert.equal(await db.dailyExpense.count({ where: { userId } }), 2);

    // Primera apertura en enero sin haber usado la aplicación en diciembre.
    const late = await db.card.create({ data: { ...fields, userId, name: 'Segunda tarjeta' } });
    await db.cardCycle.create({ data: { userId, cardId: late.id, month: 12, year: 2026,
      startDate: new Date('2026-11-11'), cutDate: new Date('2026-12-09'), dueDate: new Date('2027-01-05'),
      datesConfirmedAt: new Date('2026-12-10') } });
    const confirmed = await db.cardCycle.create({ data: { userId, cardId: late.id, month: 2, year: 2027,
      startDate: new Date('2027-01-11'), cutDate: new Date('2027-02-13'), dueDate: new Date('2027-03-05'),
      datesConfirmedAt: new Date('2027-01-01') } });
    assert.equal(await ensure('2027-01-02T18:00:00Z'), 11);
    const lateCycles = await db.cardCycle.findMany({ where: { cardId: late.id, year: 2027 }, orderBy: { month: 'asc' } });
    assert.equal(lateCycles[0]?.startDate.toISOString().slice(0, 10), '2026-12-10');
    assert.deepEqual(lateCycles[1], confirmed);
    assert.equal(lateCycles[2]?.startDate.toISOString().slice(0, 10), '2027-02-14');
    assert.equal(await db.cardCycle.count({ where: { userId, year: 2028 } }), 0);
  } finally {
    await db.user.deleteMany({ where: { id: { in: [userId, other.id] } } });
    await db.$disconnect();
  }
});
