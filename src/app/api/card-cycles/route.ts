import { readPage, readYear, cycleExpenseWhere, monthWindow, relevantPurchaseIds, previousCycleReferences, dashboardCycleIds, dashboardWindow, subscriptionHistoryWhere } from "@/lib/historyWindow";
import type { Prisma } from "@prisma/client";
import { readFinancialInput } from "@/lib/financialContracts";
import { getCyclePaymentState, getStoredCycleStatus, parseCycleMoney } from "@/lib/calculations/cardCyclePayments";
import { mexicoDayNumber } from '@/lib/financialDates';
import { validDay } from '@/lib/money/dates';
import { apiResponse as NextResponse, requireApiUser, apiAccessErrorResponse, requireOwnedReferences, ApiAccessError } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { cycleCreditSelect } from "@/lib/calculations/cardCredits";
import { calculateCycleAmount } from "@/lib/calculations/cardCycles";
import { getCycleDates, projectCardCycles, startAfterCut } from "@/lib/calculations/cardCycleDates";
import { getCyclePeriodWarnings } from "@/lib/calculations/cycleDataQuality";
import { guardCapturedPaymentTotal } from "@/lib/capturePayments";

const cycleSelect = {
  usageReconciliation: true,
  id: true,
  userId: true,
  cardId: true,
  month: true,
  year: true,
  startDate: true,
  cutDate: true,
  dueDate: true,
  datesConfirmedAt: true,
  statementAmount: true,
  status: true,
  paidAt: true,
  paidAmount: true,
  postCutCreditAmount: true,
  postCutCreditDate: true,
  postCutCreditNotes: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  credits: {
    select: cycleCreditSelect,
    orderBy: { createdAt: "asc" },
  },
  card: {
    select: {
      id: true,
      name: true,
      usualCutDay: true,
      usualDueDay: true,
    },
  },
} satisfies Prisma.CardCycleSelect;

const cycleExpenseSelect = {
  reconciliationStatus: true, reconciledAt: true,
  captureMovements: { select: { events: { select: { sourcePackage: true } } } },
  subscriptionCharge: { select: { month: true } },
  subscriptionId: true,
  paymentMethod: true,
  id: true,
  cardId: true,
  concept: true,
  amount: true,
  cashContributionAmount: true,
  date: true,
  category: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.DailyExpenseSelect;

const cycleSubscriptionSelect = {
  charges: { select: { month: true, status: true, expenseId: true } },
  id: true,
  paymentMethod: true,
  cardId: true,
  name: true,
  amount: true,
  chargeDay: true,
  frequencyMonths: true,
  startMonth: true,
  startYear: true,
  isActive: true,
  deactivatedAt: true,
  category: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.SubscriptionSelect;

const cyclePurchaseSelect = {
  reconciliationStatus: true, reconciledAt: true,
  captureMovements: { select: { events: { select: { sourcePackage: true } } } },
  id: true,
  cardId: true,
  concept: true,
  totalAmount: true,
  purchaseDate: true,
  months: true,
  manualMonthlyPayment: true,
  statementReconciliations: true,
  initialPaymentsMade: true,
  status: true,
  category: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.InstallmentPurchaseSelect;

function groupBy<T, K>(items: T[], getKey: (item: T) => K) {
  const map = new Map<K, T[]>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }

  return map;
}

function generationYears(now: Date) {
  const day = new Date(mexicoDayNumber(now));
  const year = day.getUTCFullYear();
  // El período que corta en enero ya puede estar en curso en diciembre.
  return day.getUTCMonth() === 11 ? [year, year + 1] : [year];
}

// La preparación automática solo agrega cortes pendientes. No reconstruye
// meses vencidos ni modifica fechas, estados de cuenta o pagos guardados.
async function ensureUpcomingCycles(userId: string, now: Date) {
  const years = generationYears(now);
  return prisma.$transaction(async tx => {
    // Mismo bloqueo que al confirmar un corte. El orden evita que dos
    // pestañas bloqueen las mismas tarjetas en secuencias distintas.
    const cards = await tx.$queryRaw<{ id: string; name: string; usualCutDay: number; usualDueDay: number }[]>`
      SELECT id, name, "usualCutDay", "usualDueDay" FROM cards
      WHERE "userId" = ${userId} ORDER BY id FOR UPDATE`;
    if (!cards.length) return 0;
    const stored = await tx.cardCycle.findMany({
      where: { userId, OR: [{ year: { in: years } }, { year: years[0]! - 1, month: 12 }] },
      select: { cardId: true, month: true, year: true, cutDate: true },
    });
    const missing = years.flatMap(year => projectCardCycles(cards, stored, year, now));
    if (!missing.length) return 0;
    const created = await tx.cardCycle.createMany({
      data: missing.map(({ cardId, year, month, startDate, cutDate, dueDate }) =>
        ({ userId, cardId, year, month, startDate, cutDate, dueDate })),
      skipDuplicates: true,
    });
    return created.count;
  });
}

function adjacentCycleMonth(year: number, month: number, offset: -1 | 1) {
  const index = year * 12 + month - 1 + offset;
  return { year: Math.floor(index / 12), month: index % 12 + 1 };
}

type CyclePeriod = Prisma.CardCycleGetPayload<{ select: {
  id: true; startDate: true; cutDate: true; datesConfirmedAt: true;
} }>;

async function alignCycleStart(tx: Prisma.TransactionClient, userId: string, cycle: CyclePeriod, previousCut: Date) {
  if (cycle.datesConfirmedAt) return;
  const startDate = startAfterCut(previousCut);
  if (startDate.toISOString().slice(0, 10) >= new Date(cycle.cutDate).toISOString().slice(0, 10)) {
    throw new ApiAccessError("El corte real no deja un período válido para el ciclo siguiente. Revisa su fecha de corte antes de guardar.", 409);
  }
  if (startDate.toISOString().slice(0, 10) === new Date(cycle.startDate).toISOString().slice(0, 10)) return;
  // Inheriting the start does not confirm the next cycle's cut or due dates.
  await tx.cardCycle.update({ where: { id: cycle.id, userId, datesConfirmedAt: null }, data: { startDate } });
}

async function alignFollowingCycle(tx: Prisma.TransactionClient, userId: string, cycle: { cardId: string; month: number; year: number; cutDate: Date }) {
  const next = await tx.cardCycle.findUnique({ where: {
    userId, cardId_month_year: { cardId: cycle.cardId, ...adjacentCycleMonth(cycle.year, cycle.month, 1) },
  } });
  if (next) await alignCycleStart(tx, userId, next, cycle.cutDate);
}

// A dashboard projection has no database ID. Rebuild it from this owner's
// card and previous cut, using the same calendar as the annual view.
async function projectedDetail(userId: string, cycleId: string, clientDate: string | null) {
  const match = /^projected:([^:]+):(\d{4})-(0[1-9]|1[0-2])$/.exec(cycleId);
  if (!match || (clientDate !== null && !validDay(clientDate))) return [];
  const cardId = match[1]!, year = Number(match[2]), month = Number(match[3]);
  if (year < 1900 || year > 9998) return [];
  const card = await prisma.card.findFirst({ where: { id: cardId, userId }, select: cycleSelect.card.select });
  if (!card) return [];
  const stored = await prisma.cardCycle.findMany({
    where: { userId, cardId, OR: [{ year, month }, adjacentCycleMonth(year, month, -1)] },
    select: { cardId: true, year: true, month: true, cutDate: true },
  });
  const now = clientDate ? new Date(`${clientDate}T12:00:00Z`) : new Date();
  const projection = projectCardCycles([card], stored, year, now).find(item => item.id === cycleId);
  if (!projection) return [];
  return [{
    ...projection, userId, status: 'OPEN' as const, datesConfirmedAt: null,
    statementAmount: null, paidAt: null, paidAmount: null, postCutCreditAmount: 0,
    postCutCreditDate: null, postCutCreditNotes: null, notes: null,
  }];
}

async function loadCycles(request: Request, generated = false, owner?: string) {
  try {
    const userId = owner ?? (await requireApiUser(request)).id;
    const url = new URL(request.url);
    if (generated) { url.search = ""; url.searchParams.set("year", String(new Date(mexicoDayNumber()).getUTCFullYear())); }
    const searchParams = url.searchParams;
    const cycleId = searchParams.get("cycleId");
    const month = searchParams.get("month");
    const includeBreakdown =
      Boolean(cycleId) || searchParams.get("includeBreakdown") === "true";

    let pagination;
    let year: number;
    try {
      pagination = readPage(searchParams);
      year = readYear(searchParams.get("year"), new Date(mexicoDayNumber()).getUTCFullYear());
      if (month !== null && !/^(?:0?[1-9]|1[0-2])$/.test(month)) throw new Error("Mes no válido.");
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Filtros no válidos." }, { status: 400 });
    }
    const where: Prisma.CardCycleWhereInput = { userId };
    if (cycleId) {
      where.id = cycleId;
    } else if (month !== null) {
      where.year = year;
      where.month = Number(month);
    } else if (searchParams.has("year")) {
      where.year = year;
    } else {
      const extra = await dashboardCycleIds(prisma, userId,
        dashboardWindow(new Date(mexicoDayNumber()), false), new Date(mexicoDayNumber() + 86400000));
      where.OR = [{ year }, { id: { in: extra.map(item => item.id) } }];
    }
    const order: Prisma.CardCycleOrderByWithRelationInput[] = month !== null
      ? [{ dueDate: "asc" }]
      : [{ year: "asc" }, { month: "asc" }];
    const query = {
      where, select: cycleSelect,
      orderBy: [...order, { card: { name: "asc" } }, { id: "asc" }],
    } satisfies Prisma.CardCycleFindManyArgs;
    // Un mes tiene como máximo un ciclo por tarjeta. Solo se pagina el historial.
    const projected = cycleId?.startsWith("projected:");
    const { cycles, ...pageInfo } = projected && cycleId
      ? { cycles: await projectedDetail(userId, cycleId, searchParams.get("clientDate")) }
      : cycleId || month !== null
      ? { cycles: await prisma.cardCycle.findMany(query) }
      : await prisma.$transaction(async tx => {
          const totalCount = await tx.cardCycle.count({ where });
          const pageCount = Math.max(1, Math.ceil(totalCount / pagination.pageSize));
          const page = Math.min(pagination.page, pageCount);
          const cycles = await tx.cardCycle.findMany({ ...query, take: pagination.pageSize, skip: (page - 1) * pagination.pageSize });
          return { cycles, totalCount, page, pageCount, pageSize: pagination.pageSize };
        }, { isolationLevel: "RepeatableRead" });
    const metadata = { year, totalCount: cycles.length, ...pageInfo };
    if (!cycles.length) return NextResponse.json(cycleId ? { cycle: null } : { cycles: [], ...metadata });
    const windows = cycles.map(cycle => monthWindow(cycle.startDate, cycle.cutDate));
    const monthRanges = windows.map(item => ({ month: { gte: item.start.toISOString().slice(0, 7), lt: item.end.toISOString().slice(0, 7) } }));
    const purchaseIds = await relevantPurchaseIds(prisma, userId, windows);
    const [expenses, subscriptions, purchases, previous] = await Promise.all([
      prisma.dailyExpense.findMany({ where: cycleExpenseWhere(userId, cycles), select: cycleExpenseSelect }),
      prisma.subscription.findMany({ where: { ...subscriptionHistoryWhere(userId, windows), cardId: { in: cycles.map(cycle => cycle.cardId) } }, select: { ...cycleSubscriptionSelect, charges: { ...cycleSubscriptionSelect.charges, where: { OR: monthRanges } } } }),
      prisma.installmentPurchase.findMany({ where: { userId, id: { in: purchaseIds.map(item => item.id) } }, select: cyclePurchaseSelect }),
      // Una consulta para los predecesores de todos los ciclos, sin N+1.
      projected ? [] : previousCycleReferences(prisma, userId, cycles.map(cycle => cycle.id)),
    ]);
    const context = [...cycles, ...previous.map(item => ({ ...cycles.find(cycle => cycle.cardId === item.cardId)!, ...item }))];

    const expensesByCardId = groupBy(expenses, (expense) => expense.cardId);
    const subscriptionsByCardId = groupBy(
      subscriptions.filter((subscription) => subscription.cardId),
      (subscription) => subscription.cardId,
    );
    const purchasesByCardId = groupBy(purchases, (purchase) => purchase.cardId);

    const targetCycles = cycleId ? cycles.filter((cycle) => cycle.id === cycleId) : cycles;
    const cyclesWithAmounts = targetCycles.map((cycle) => {
      const amounts = calculateCycleAmount({
        cycle,
        expenses,
        subscriptions,
        purchases,
        expensesByCardId,
        subscriptionsByCardId,
        purchasesByCardId,
        includeBreakdown,
      });

      return {
        ...cycle,
        ...getCyclePaymentState(cycle),
        dataWarnings: getCyclePeriodWarnings(cycle, context),
        ...amounts,
      };
    });

    if (cycleId) {
      return NextResponse.json({ cycle: cyclesWithAmounts[0] || null });
    }

    return NextResponse.json({ ...(generated ? { ok: true } : {}), cycles: cyclesWithAmounts, ...metadata });
  } catch (error) {
    const accessResponse = apiAccessErrorResponse(error);
    if (accessResponse) return accessResponse;
    console.error("Error loading card cycles:", error);

    return NextResponse.json(
      { error: "No se pudieron cargar los ciclos." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const userId = user.id;
    const body = readFinancialInput(await request.json());
    await requireOwnedReferences(prisma, userId, body, []);

    const now = new Date();
    if (body.action === "ENSURE_CYCLES") {
      const createdCount = await ensureUpcomingCycles(userId, now);
      return NextResponse.json({ ok: true, createdCount });
    }

    const cards = await prisma.card.findMany({
      where: { userId },
    });

    const targetMonths = generationYears(now).flatMap(year =>
      Array.from({ length: 12 }, (_, monthIndex) => ({ year, monthIndex, month: monthIndex + 1 })));

    for (const card of cards) {
      await prisma.$transaction(async tx => {
        // Generation and date confirmation share the same card lock, including
        // when the following cycle does not exist yet.
        await tx.$queryRaw`SELECT id FROM cards WHERE id = ${card.id} AND "userId" = ${userId} FOR UPDATE`;
        const first = targetMonths[0]!;
        let previous = await tx.cardCycle.findUnique({ where: {
          userId, cardId_month_year: { cardId: card.id, ...adjacentCycleMonth(first.year, first.month, -1) },
        } });
        for (const target of targetMonths) {
          const dates = getCycleDates(target.year, target.monthIndex, card.usualCutDay, card.usualDueDay);
          if (previous?.datesConfirmedAt) dates.startDate = startAfterCut(previous.cutDate);
          const cycle = await tx.cardCycle.upsert({
            where: { userId, cardId_month_year: { cardId: card.id, month: target.month, year: target.year } },
            update: {},
            create: { userId, cardId: card.id, month: target.month, year: target.year, ...dates },
          });
          if (previous?.datesConfirmedAt) await alignCycleStart(tx, userId, cycle, previous.cutDate);
          previous = cycle;
        }
        if (previous?.datesConfirmedAt) await alignFollowingCycle(tx, userId, previous);
      });
    }

    return loadCycles(request, true, userId);
  } catch (error) {
    const accessResponse = apiAccessErrorResponse(error);
    if (accessResponse) return accessResponse;
    console.error("Error generating card cycles:", error);

    return NextResponse.json(
      { error: "No se pudieron generar los ciclos." },
      { status: 500 },
    );
  }
}

// Serializa cambios de importe, pago y fechas para recalcular sobre la última fila.
type CycleUpdate = Partial<{ startDate: Date; cutDate: Date; dueDate: Date; datesConfirmedAt: Date; statementAmount: number; paidAmount: number | null; paidAt: Date | null; postCutCreditAmount: number; postCutCreditDate: Date | null; postCutCreditNotes: string | null }>;
async function updateCycle(userId: string, id: string, getData: (current: Prisma.CardCycleGetPayload<object>) => CycleUpdate, syncFollowingStart = false) {
  return prisma.$transaction(async (tx) => {
    if (syncFollowingStart) {
      await tx.$queryRaw`SELECT id FROM cards WHERE id = (SELECT "cardId" FROM card_cycles WHERE id = ${id} AND "userId" = ${userId}) AND "userId" = ${userId} FOR UPDATE`;
    }
    await tx.$queryRaw`SELECT id FROM card_cycles WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
    const current = await tx.cardCycle.findUnique({ where: { id, userId } });
    if (!current) throw new ApiAccessError("Ciclo no encontrado.", 404);
    const data = getData(current);
    await guardCapturedPaymentTotal(tx, current, data);
    const next = { ...current, ...data };
    if (Number(next.postCutCreditAmount ?? 0) > 0) {
      if (next.statementAmount == null || Math.round(Number(next.postCutCreditAmount) * 100) > Math.round(Number(next.statementAmount) * 100)) {
        throw new ApiAccessError("La devolución aplicada no puede superar el estado de cuenta. Revisa primero las devoluciones de este corte.", 409);
      }
      if (new Date(next.postCutCreditDate!).toISOString().slice(0, 10) <= new Date(next.cutDate).toISOString().slice(0, 10)) {
        throw new ApiAccessError("La fecha de aplicación debe ser posterior al corte; los créditos incluidos en el estado de cuenta no se descuentan de nuevo.", 409);
      }
    }
    const now = new Date();
    const status = getStoredCycleStatus({ ...current, ...data }, now);
    const cycle = await tx.cardCycle.update({
      where: { id, userId }, data: { ...data, status }, select: cycleSelect,
    });
    if (syncFollowingStart) await alignFollowingCycle(tx, userId, cycle);
    return { ...cycle, ...getCyclePaymentState(cycle, now) };
  });
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiUser(request);
    const userId = user.id;
    const body = readFinancialInput(await request.json());
    await requireOwnedReferences(prisma, userId, body, []);

    const { id, statementAmount, paidAt, paidAmount, action } = body;

    if (!id || !action) {
      return NextResponse.json(
        { error: "Faltan id o action." },
        { status: 400 },
      );
    }

    const includesDates = body.startDate !== undefined || body.cutDate !== undefined || body.dueDate !== undefined;
    if (action === "UPDATE_DATES" || (action === "UPDATE_STATEMENT" && includesDates)) {
      const { startDate, cutDate, dueDate } = body;

      if (!startDate || !cutDate || !dueDate) {
        return NextResponse.json(
          { error: "Faltan fechas del ciclo." },
          { status: 400 },
        );
      }

      const parsedStartDate = new Date(`${startDate}T12:00:00.000Z`);
      const parsedCutDate = new Date(`${cutDate}T12:00:00.000Z`);
      const parsedDueDate = new Date(`${dueDate}T12:00:00.000Z`);

      if (
        Number.isNaN(parsedStartDate.getTime()) ||
        Number.isNaN(parsedCutDate.getTime()) ||
        Number.isNaN(parsedDueDate.getTime())
      ) {
        return NextResponse.json(
          { error: "Alguna fecha no es válida." },
          { status: 400 },
        );
      }

      if (parsedStartDate >= parsedCutDate) {
        return NextResponse.json(
          { error: "La fecha de inicio debe ser menor a la fecha de corte." },
          { status: 400 },
        );
      }

      if (parsedCutDate >= parsedDueDate) {
        return NextResponse.json(
          { error: "La fecha límite debe ser posterior al corte." },
          { status: 400 },
        );
      }

      const amount = action === "UPDATE_STATEMENT" ? parseCycleMoney(statementAmount) : undefined;
      if (amount === null) {
        throw new ApiAccessError("El estado de cuenta debe ser un importe no negativo con hasta dos decimales.", 400);
      }
      const cycle = await updateCycle(userId, id, () => ({
        startDate: parsedStartDate, cutDate: parsedCutDate, dueDate: parsedDueDate,
        // Guardar también confirma las fechas cuando coinciden con las previstas.
        datesConfirmedAt: new Date(),
        ...(amount !== undefined ? { statementAmount: amount } : {}),
      }), true);

      return NextResponse.json({ cycle });
    }

    if (action === "UPDATE_STATEMENT") {
      const amount = parseCycleMoney(statementAmount);
      if (amount === null) {
        throw new ApiAccessError("El estado de cuenta debe ser un importe no negativo con hasta dos decimales.", 400);
      }
      const cycle = await updateCycle(userId, id, () => ({ statementAmount: amount }));
      return NextResponse.json({ cycle });
    }

    if (action === "MARK_AS_PAID") {
      const amount = parseCycleMoney(paidAmount);
      if (amount === null) {
        throw new ApiAccessError("El total pagado debe ser un importe no negativo con hasta dos decimales.", 400);
      }
      // Cero no crea una fecha ni un movimiento de pago ficticio.
      let paidDate: Date | null = null;
      if (amount > 0) {
        paidDate = typeof paidAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(paidAt)
          ? new Date(`${paidAt}T12:00:00.000Z`) : new Date(NaN);
        if (!Number.isFinite(paidDate.getTime()) || paidDate.toISOString().slice(0, 10) !== paidAt) {
          throw new ApiAccessError("Fecha de pago no válida.", 400);
        }
      }
      const cycle = await updateCycle(userId, id, (current) => {
        if (current.statementAmount == null) {
          throw new ApiAccessError("Captura el estado de cuenta antes de registrar el total pagado.", 409);
        }
        return { paidAt: paidDate, paidAmount: amount === 0 ? null : amount };
      });
      return NextResponse.json({ cycle });
    }

    if (action === "UPDATE_POST_CUT_CREDIT") {
      const amount = parseCycleMoney(body.postCutCreditAmount);
      if (amount === null) {
        throw new ApiAccessError("La devolución debe ser un importe no negativo con hasta dos decimales.", 400);
      }
      let date: Date | null = null;
      let notes: string | null = null;
      if (amount > 0) {
        const value = body.postCutCreditDate;
        date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? new Date(`${value}T12:00:00.000Z`) : new Date(NaN);
        if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || value > new Date().toISOString().slice(0, 10)) {
          throw new ApiAccessError("Indica una fecha de aplicación válida, que no sea futura.", 400);
        }
        if (typeof body.postCutCreditNotes !== "string" || !body.postCutCreditNotes.trim() || body.postCutCreditNotes.length > 2000) {
          throw new ApiAccessError("Indica el concepto o referencia de las devoluciones (máximo 2000 caracteres).", 400);
        }
        notes = body.postCutCreditNotes.trim();
      }
      const cycle = await updateCycle(userId, id, (current) => {
        if (amount > 0 && current.statementAmount == null) {
          throw new ApiAccessError("Captura el estado de cuenta antes de aplicar una devolución.", 409);
        }
        return { postCutCreditAmount: amount, postCutCreditDate: date, postCutCreditNotes: notes };
      });
      return NextResponse.json({ cycle });
    }

    if (action === "UNMARK_AS_PAID") {
      const cycle = await updateCycle(userId, id, () => ({ paidAt: null, paidAmount: null }));
      return NextResponse.json({ cycle });
    }

    return NextResponse.json(
      { error: "Acción no permitida." },
      { status: 400 },
    );
  } catch (error) {
    const accessResponse = apiAccessErrorResponse(error);
    if (accessResponse) return accessResponse;
    console.error("Error updating card cycle:", error);

    return NextResponse.json(
      { error: "No se pudo actualizar el ciclo." },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) { return loadCycles(request); }
