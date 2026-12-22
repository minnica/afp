import assert from 'node:assert/strict';
import { test } from 'node:test';
import { array, indexed, record } from './helpers/dynamic-values';
import { branch, present } from './helpers/financial-fixtures';
import { routeContext as context } from './helpers/legacy-route-context.ts';
import { projectCardCycles } from '../src/lib/calculations/cardCycleDates';
import { formatCompactDate } from '../src/lib/dashboardPresentation';
import { purchaseOptions } from '../src/lib/dashboardPurchaseOptions';
const ctx = context("dashboard");
const card = { id: "card", name: "Tarjeta", usualCutDay: 10 };
const cycle = (month: number) => ({ id: `cycle-${month}`, cardId: card.id, card, year: 2024, month,
  startDate: new Date(Date.UTC(2024, month - 2, 11, 12)).toISOString(),
  cutDate: new Date(Date.UTC(2024, month - 1, 10, 12)).toISOString(),
  dueDate: new Date(Date.UTC(2024, month - 1, 28, 12)).toISOString(),
});
const subscription = { id: "sub", categoryId: "cat1", amount: 100, chargeDay: 20,
  isActive: true, startYear: 2024, startMonth: 1, frequencyMonths: 1, paymentMethod: "CASH" as const };

test('compra de hoy: el menor pago y el mayor plazo usan el corte aplicable, aun al cambiar de año', () => {
  const period = { ...cycle(12), startDate: '2026-12-11', cutDate: '2027-01-10', dueDate: '2027-01-30',
    calculatedAmount: 80, statementAmount: null };
  const later = { ...period, cardId: 'later', card: { name: 'Plazo' }, dueDate: '2027-02-10', calculatedAmount: 500 };
  const old = { ...later, startDate: '2026-11-11', cutDate: '2026-12-10', dueDate: '2027-01-10', calculatedAmount: 0 };
  const next = { ...period, startDate: '2027-01-11', cutDate: '2027-02-10', dueDate: '2027-03-10', calculatedAmount: 0 };
  const { byPayment, byDeadline } = purchaseOptions([old, next, later, period], new Date('2027-01-01T05:59:59Z'));
  assert.deepEqual(byPayment.map(item => item.cycle.cardId), ['card', 'later']);
  assert.deepEqual(byDeadline.map(item => item.cycle.cardId), ['later', 'card']);
  assert.equal(byPayment[0]?.days, 30);
  assert.equal(byDeadline[0]?.days, 41);
});

test('compra de hoy: el corte incluye hoy hasta la medianoche de México y el saldo cero es válido', () => {
  const first = { ...cycle(1), calculatedAmount: 0, statementAmount: null };
  const following = { ...cycle(2), calculatedAmount: 120, statementAmount: null };
  const until = new Date('2024-01-11T05:59:59Z');
  const { byPayment } = purchaseOptions([first, following], until);
  assert.equal(byPayment.length, 1);
  assert.equal(byPayment[0]?.amount, 0);
  assert.equal(byPayment[0]?.cutsToday, true);
  assert.equal(purchaseOptions([first, following], new Date('2024-01-11T06:00:00Z')).byPayment[0]?.amount, 120);
  assert.equal(purchaseOptions([{ ...first, statementAmount: 0 }], until).byPayment.length, 0);
  assert.equal(purchaseOptions([first, { ...following, startDate: first.cutDate }], until).byPayment.length, 0);
  assert.equal(purchaseOptions([{ ...first, dueDate: first.startDate }], until).byPayment.length, 0);
});

test('compra de hoy: desempata por el otro criterio sin modificar el orden original', () => {
  const first = { ...cycle(1), calculatedAmount: 10.01, statementAmount: null };
  const second = { ...first, cardId: 'two', dueDate: '2024-02-03' };
  const third = { ...second, cardId: 'three', calculatedAmount: 10.02 };
  const list = [first, third, second];
  const result = purchaseOptions(list, new Date('2024-01-03T12:00:00Z'));
  assert.equal(result.byPayment[0]?.cycle, second);
  assert.equal(result.byDeadline[0]?.cycle, second);
  assert.deepEqual(list, [first, third, second]);
});

test("proyección de cortes: respeta el día de México y no rellena el historial", () => {
  const cards = [{ ...card, usualCutDay: 31, usualDueDay: 5 }];
  const now = new Date("2027-01-01T05:59:59Z");
  const december = projectCardCycles(cards, [], 2026, now);
  assert.equal(december.length, 1);
  assert.equal(december[0]?.month, 12);
  assert.equal(formatCompactDate(december[0]?.cutDate, now), "31 diciembre [Hoy]");
  assert.equal(formatCompactDate(december[0]?.dueDate, now), "5 enero 2027 [+5]");
  assert.deepEqual(projectCardCycles(cards, [], 2026, new Date("2027-01-01T06:00:00Z")), []);
});

test("proyección de cortes: ajusta febrero y usa solo el corte inmediato de la misma tarjeta", () => {
  const cards = [{ ...card, usualCutDay: 31, usualDueDay: 30 }];
  const stored = [
    { cardId: card.id, year: 2026, month: 12, cutDate: "2026-12-15" },
    { cardId: "otra", year: 2027, month: 12, cutDate: "2027-12-12" },
    { cardId: card.id, year: 2028, month: 3, cutDate: "2028-03-28" },
  ];
  const result = projectCardCycles(cards, stored, 2028, new Date("2026-12-20T12:00:00Z"));
  assert.equal(result.length, 11);
  assert.equal(result[0]?.startDate.toISOString().slice(0, 10), "2028-01-01");
  assert.equal(result[0]?.dueDate.toISOString().slice(0, 10), "2028-02-29");
  assert.equal(result[1]?.cutDate.toISOString().slice(0, 10), "2028-02-29");
  assert.equal(result[2]?.month, 4);
  assert.equal(result[2]?.startDate.toISOString().slice(0, 10), "2028-03-29");
});

test("gastos compartidos: semanas, categorías y tarjetas usan la parte personal y el banco conserva el cargo", () => {
  const sharedCard = { ...card, usagePolicy: { productKey: "HSBC_ZERO" } };
  const sharedCycle = { ...cycle(10), year: 2026, startDate: "2026-10-01", cutDate: "2026-10-31", dueDate: "2026-11-20", card: sharedCard };
  const expenses = [
    { id: "18", date: "2026-10-18T12:00:00Z", amount: 600, cashContributionAmount: 500, categoryId: "food", cardId: card.id, paymentMethod: "CARD" as const, concept: "Restaurante" },
    { id: "19", date: "2026-10-19T12:00:00Z", amount: 250.50, cashContributionAmount: 100, categoryId: "food", cardId: card.id, paymentMethod: "CARD" as const, concept: "Cena" },
  ];
  const args = { expenses, currentYear: 2026, currentMonth: 10 };
  const weekly = ctx.buildWeeklyComparison(args);
  assert.equal(weekly.currMonthTotal, 250.50);
  assert.equal(present(weekly.weeks[2]).currTotal, 250.50);
  assert.equal(ctx.buildWeeklyComparison({ ...args, categoryId: "food" }).currMonthTotal, 250.50);
  const categories = ctx.buildCategoryBreakdown({ expenses, categories: [{ id: "food", name: "Comida" }], subscriptions: [], purchases: [], year: 2026, month: 10 });
  assert.equal(present(categories[0]).total, 250.50);
  assert.equal(present(categories[0]).percentage, 100);
  const amounts = ctx.calculateCycleAmount({ cycle: sharedCycle, expenses });
  assert.equal(amounts.calculatedAmount, 850.50);
  assert.equal(amounts.expensesAmount, 850.50);
  assert.equal(amounts.cashContributionsAmount, 600);
  const comparison = ctx.buildCardMonthlyComparison({ cyclesWithAmounts: [{ ...sharedCycle, ...amounts }], cards: [card], currentYear: 2026, currentMonth: 10 });
  assert.equal(present(comparison.data[0]).currAmount, 250.50);
  assert.equal(present(comparison.data[0]).currGrossAmount, 850.50);
  assert.equal(present(comparison.data[0]).currCashContribution, 600);
  const usage = ctx.buildCurrentCardUsageWaivers({ cards: [sharedCard], cyclesWithAmounts: [sharedCycle], expenses, subscriptions: [], purchases: [], now: new Date("2026-10-20T12:00:00Z") });
  assert.equal(branch(present(usage[0]), 'eligibleSpend').eligibleSpend, 850.50);
});

test("aportaciones: respeta el día UTC del corte, el estado cero y la cobertura completa", () => {
  const sharedCycle = { ...cycle(1), year: 2026, startDate: "2025-12-11T12:00:00Z", cutDate: "2026-01-10T12:00:00Z" };
  const expenses = [
    { id: "edge", cardId: card.id, date: "2026-01-10T23:59:59.999Z", amount: "0.30", cashContributionAmount: "0.20", categoryId: "cat" },
    { id: "before", cardId: card.id, date: "2025-12-11T00:00:00.000Z", amount: "0.30", cashContributionAmount: "0.10", categoryId: "cat" },
    { id: "after", cardId: card.id, date: "2026-01-11T00:00:00.000Z", amount: 600, cashContributionAmount: 600, categoryId: "cat" },
  ];
  const amounts = ctx.calculateCycleAmount({ cycle: sharedCycle, expenses });
  assert.equal(amounts.cashContributionsAmount, 0.30);
  assert.equal(amounts.calculatedAmount, 0.60);
  const args = { cyclesWithAmounts: [{ ...sharedCycle, ...amounts, statementAmount: 1 }], cards: [card], currentYear: 2026, currentMonth: 1 };
  assert.equal(present(ctx.buildCardMonthlyComparison(args).data[0]).currAmount, 0.70);
  present(args.cyclesWithAmounts[0]).statementAmount = 0;
  assert.equal(ctx.buildCardMonthlyComparison(args).data.length, 0);
  const weekly = ctx.buildWeeklyComparison({ expenses, currentYear: 2026, currentMonth: 1 });
  assert.equal(weekly.prevMonthTotal, 0.20);
  assert.equal(weekly.currMonthTotal, 0.10);
  assert.equal(present(weekly.weeks[1]).currTotal, 0.10);
});

test("cero bancario prevalece sobre estimación y no genera aviso de pago", () => {
  const prev = { ...cycle(6), statementAmount: 30, calculatedAmount: 50 };
  const current = { ...cycle(7), statementAmount: 0, calculatedAmount: 100 };
  const result = ctx.buildCardMonthlyComparison({ cyclesWithAmounts: [prev, current], cards: [card], currentYear: 2024, currentMonth: 7 });
  assert.equal(present(result.data[0]).currAmount, 0);
  assert.equal(present(result.data[0]).currIsStatement, true);
  const notices = ctx.buildCardPaymentNotices([{ card, currentPayment: current }], new Date("2024-07-28T12:00:00Z"));
  assert.equal(notices.length, 0);
});

test("cuotas mensuales no se acortan con pagos previos ni siguen fuera del plazo", () => {
  const purchase = { id: "p", cardId: card.id, card, purchaseDate: "2024-07-05T18:00:00Z", months: 12,
    initialPaymentsMade: 6, status: "ACTIVE" as const, totalAmount: 1200 };
  assert.equal(ctx.shouldIncludePurchaseInMonth(purchase, 2024, 6), false);
  assert.equal(ctx.shouldIncludePurchaseInMonth(purchase, 2025, 1), true);
  assert.equal(ctx.shouldIncludePurchaseInMonth(purchase, 2025, 6), true);
  assert.equal(ctx.shouldIncludePurchaseInMonth(purchase, 2025, 7), false);
  assert.equal(ctx.shouldIncludePurchaseInMonth({ ...purchase, status: "PAID_OFF" as const }, 2024, 7), true);
});

test("gasto vinculado sustituye previsión también al cambiar categoría o método", () => {
  const expense = { id: "e", categoryId: "cat2", subscriptionId: "sub", amount: 80, date: "2024-07-20T18:00:00Z", cardId: card.id, paymentMethod: "CARD" as const };
  const args = { expenses: [expense], subscriptions: [subscription], purchases: [], currentYear: 2024, currentMonth: 7 };
  const weeks = ctx.buildWeeklyComparison(args);
  assert.equal(weeks.currMonthTotal, 80);
  assert.equal(weeks.weeks.reduce((sum, row) => sum + row.currTotal, 0), 80);
  assert.equal(ctx.buildWeeklyComparison({ ...args, categoryId: "cat1" }).currMonthTotal, 0);
  assert.equal(ctx.buildWeeklyComparison({ ...args, categoryId: "cat2" }).currMonthTotal, 80);
  const categories = ctx.buildCategoryBreakdown({ ...args, categories: [{ id: "cat1" }, { id: "cat2" }], year: 2024, month: 7 });
  assert.equal(categories.length, 1);
  assert.equal(present(categories[0]).id, "cat2");
  assert.equal(present(categories[0]).total, 80);
});

test("baja en el mismo día conserva cargo en resúmenes y desglose", () => {
  const sub = { ...subscription, isActive: false, deactivatedAt: "2024-07-20T00:00:00Z" };
  assert.equal(ctx.isSubscriptionChargeableInMonth(sub, 2024, 7), true);
  assert.equal(ctx.isSubscriptionChargeableInMonth(sub, 2024, 8), false);
});

test("descuento conciliado conserva importe en categorías, semanas y ciclo", () => {
  const sub = { ...subscription, cardId: card.id, paymentMethod: "CARD" as const };
  const august = { ...cycle(8), usageReconciliation: { version: 1, source: "estado.pdf", sourceSha256: "a".repeat(64),
    startDate: "2024-07-11", cutDate: "2024-08-10", subscriptionCharges: [{ subscriptionId: sub.id, date: "2024-07-20", amount: 70, applyToCycleAmount: true }] } };
  const args = { expenses: [], subscriptions: [sub], purchases: [], cycles: [august], currentYear: 2024, currentMonth: 7 };
  assert.equal(ctx.buildWeeklyComparison(args).currMonthTotal, 70);
  assert.equal(present(ctx.buildCategoryBreakdown({ ...args, categories: [{ id: "cat1" }], year: 2024, month: 7 })[0]).total, 70);
  assert.equal(ctx.calculateCycleAmount({ cycle: august, subscriptions: [sub] }).subscriptionsAmount, 70);
});

test("fechas consecutivas, solapadas y con huecos se distinguen sin mutar ciclos", () => {
  const june = cycle(6), july = cycle(7);
  const before = JSON.stringify([june, july]);
  assert.equal(ctx.getCyclePeriodWarnings(july, [june, july]).length, 0);
  assert.match(present(ctx.getCyclePeriodWarnings({ ...july, startDate: june.cutDate }, [june, july])[0]), /superpone/);
  assert.match(present(ctx.getCyclePeriodWarnings({ ...july, startDate: "2024-06-12" }, [june, july])[0]), /1 día\(s\) sin cubrir/);
  assert.equal(JSON.stringify([june, july]), before);
});

test("API listado/detalle devuelve mismos importes y obtiene vínculos de gastos", async () => {
  const cycles = [cycle(1), cycle(7), cycle(8)];
  const purchase = { id: "p", cardId: card.id, purchaseDate: "2024-07-05", totalAmount: 100, months: 1, status: "ACTIVE" as const };
  const fake = { cardCycle: { findMany: async ({ where }: { where: { id?: string } }) => cycles.filter(c => !where.id || c.id === where.id) },
    dailyExpense: { findMany: async ({ select }: { select: { subscriptionId: boolean; paymentMethod: boolean } }) => { assert.equal(select.subscriptionId, true); assert.equal(select.paymentMethod, true); return []; } },
    subscription: { findMany: async () => [] }, installmentPurchase: { findMany: async () => [purchase] } };
  const route = context("card-cycles", { prisma: fake, NextResponse: { json: (body) => body } });
  const list = await route.GET({ url: "http://localhost/api/card-cycles?userId=u" });
  const detail = await route.GET({ url: "http://localhost/api/card-cycles?userId=u&cycleId=cycle-8" });
  assert.equal(record(array(list.cycles).find(c => record(c).id === "cycle-8")).calculatedAmount, 0);
  assert.equal(record(detail.cycle).calculatedAmount, 0);
  assert.equal(array(record(detail.cycle).includedPurchases).length, 0);
});

test("API conserva diciembre anterior para enero sin mezclar diciembre futuro", async () => {
  const expense = (id: string, date: string, amount: number) => ({ id, date, amount, categoryId: "cat", paymentMethod: "CASH" as const });
  const fake = {
    card: { findMany: async () => [] },
    cardCycle: { findMany: async () => [] },
    dailyExpense: { findMany: async () => [expense("anterior", "2025-12-20T12:00:00Z", 125.43), expense("enero", "2026-01-20T12:00:00Z", 50), expense("futuro", "2026-12-20T12:00:00Z", 999)] },
    subscription: { findMany: async () => [] },
    installmentPurchase: { findMany: async () => [] },
    income: { findMany: async () => [] },
    category: { findMany: async () => [{ id: "cat", name: "Gastos" }] },
    receivableAccount: { findMany: async () => [] },
    payableAccount: { findMany: async () => [] },
  };
  const route = context("dashboard", { prisma: fake, NextResponse: { json: (body) => body } });
  const response = await route.GET({ url: "http://localhost/api/dashboard?userId=u&clientDate=2026-10-13" });
  assert.equal(record(array(record(response.categoryBreakdownByMonth)[-1])[0]).total, 125.43);
  assert.equal(record(array(indexed(response.categoryBreakdownByMonth)[0])[0]).total, 50);
  assert.equal(record(array(indexed(response.categoryBreakdownByMonth)[11])[0]).total, 999);
  assert.equal(array(response.cardUsageWaiversCurrent).length, 0);
  assert.equal(array(response.cardUsageWaiverHistory).length, 0);
});

test("API separa consumo vigente e historial sin cambiar los cortes financieros", async () => {
  const usageCard = { ...card, usagePolicy: { productKey: "HSBC_ZERO" } };
  const storedCycles = [
    { ...cycle(10), card: usageCard, year: 2026, startDate: "2026-09-11", cutDate: "2026-10-10", dueDate: "2026-10-28" },
    { ...cycle(11), card: usageCard, year: 2026, startDate: "2026-10-11", cutDate: "2026-11-10", dueDate: "2026-11-28" },
  ];
  const fake = {
    card: { findMany: async () => [usageCard] }, cardCycle: { findMany: async () => storedCycles },
    dailyExpense: { findMany: async () => [{ id: "actual", concept: "Compra", date: "2026-10-12", amount: 100, cardId: card.id, paymentMethod: "CARD" as const }] },
    subscription: { findMany: async () => [] }, installmentPurchase: { findMany: async () => [] },
    income: { findMany: async () => [] }, category: { findMany: async () => [] }, receivableAccount: { findMany: async () => [] },
    payableAccount: { findMany: async () => [] },
  };
  const route = context("dashboard", { prisma: fake, NextResponse: { json: (body) => body } });
  const before = JSON.stringify(storedCycles);
  const response = await route.GET({ url: "http://localhost/api/dashboard?userId=u&clientDate=2026-10-13" });
  assert.equal(record(record(array(response.cardUsageWaiversCurrent)[0]).selectedCycle).id, "cycle-11");
  assert.equal(record(array(response.cardUsageWaiversCurrent)[0]).remainingAmount, 200);
  assert.equal(record(record(array(response.cardUsageWaiverHistory)[0]).selectedCycle).id, "cycle-10");
  assert.equal(record(record(array(indexed(response.cardUsageWaiversByMonth)[9])[0]).selectedCycle).id, "cycle-10");
  assert.equal(array(response.cycles).length, 2);
  assert.equal(JSON.stringify(storedCycles), before);
});

test("omitir o confirmar por período retira la previsión y el aviso de efectivo", () => {
  for (const decision of [{ status: "SKIPPED" as const, expenseId: null }, { status: "CONFIRMED" as const, expenseId: "e" }]) {
    const sub = { ...subscription, charges: [{ ...decision, month: "2024-07" }] };
    assert.equal(ctx.getMonthlySubscriptions([sub], [], [], 2024, 7).length, 0);
    assert.equal(ctx.getMonthlySubscriptions([sub], [], [], 2024, 8).length, 1);
    assert.equal(ctx.buildSubscriptionNotices([sub], new Date("2024-07-21T12:00:00Z")).length, 0);
  }
});
