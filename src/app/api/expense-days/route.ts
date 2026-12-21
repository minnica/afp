import type { Prisma } from "@prisma/client";
import { apiAccessErrorResponse, apiResponse, requireApiUser } from "@/lib/apiAuth";
import { runDebtAccountOperation } from "@/lib/debtAccountService";
import { reviewChanges, sameOrder, type ReviewChange } from "@/lib/expenseDayReviews";
import { prisma } from "@/lib/prisma";

const select = { day: true, revision: true, orderedIds: true, complete: true } as const;

function readReviews(db: Prisma.TransactionClient, userId: string) {
  return db.expenseDayReview.findMany({ where: { userId }, select, orderBy: { day: "asc" } });
}

async function applyChanges(tx: Prisma.TransactionClient, userId: string, changes: ReviewChange[]) {
  const conflicts: string[] = [];
  for (const { day, revision, orderedIds, complete } of changes) {
    const where = { userId, day };
    const current = await tx.expenseDayReview.findUnique({ where: { userId_day: where }, select });
    // Repetir una operación cuya respuesta se perdió no crea una nueva revisión.
    if ((complete === undefined || complete === (current?.complete ?? false)) &&
        (!orderedIds || sameOrder(orderedIds, current?.orderedIds ?? []))) continue;
    if (revision !== (current?.revision ?? 0)) {
      conflicts.push(day);
      continue;
    }
    if (orderedIds?.length) {
      const date = { gte: new Date(`${day}T00:00:00Z`), lte: new Date(`${day}T23:59:59.999Z`) };
      const count = await tx.dailyExpense.count({ where: { userId, date, id: { in: orderedIds } } });
      if (count !== orderedIds.length) {
        // El mismo resultado para un ID ajeno, movido o eliminado.
        conflicts.push(day);
        continue;
      }
    }
    if (current) {
      const result = await tx.expenseDayReview.updateMany({
        where: { ...where, revision }, data: { orderedIds, complete, revision: { increment: 1 } },
      });
      if (!result.count) conflicts.push(day);
    } else {
      await tx.expenseDayReview.create({ data: { ...where, orderedIds, complete } });
    }
  }
  return { reviews: await readReviews(tx, userId), conflicts };
}

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    return apiResponse.json({ reviews: await readReviews(prisma, user.id), conflicts: [] });
  } catch (error) {
    return apiAccessErrorResponse(error) ?? apiResponse.json({ error: "No se pudieron leer los días revisados." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiUser(request);
    const parsed = reviewChanges.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiResponse.json({ error: "Orden o fecha no válidos." }, { status: 400 });
    return apiResponse.json(await runDebtAccountOperation(prisma, user.id, tx => applyChanges(tx, user.id, parsed.data)));
  } catch (error) {
    return apiAccessErrorResponse(error) ?? apiResponse.json({ error: "No se pudieron guardar los días revisados." }, { status: 500 });
  }
}
