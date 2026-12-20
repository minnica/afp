import type { Card } from "@prisma/client";
import { bankDay, mexicoDayNumber } from "../financialDates";
import type { DateValue, FinancialCycle } from "./types";

function dateInMonth(year: number, monthIndex: number, day: number) {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay), 12));
}

export function startAfterCut(cutDate: DateValue) {
  const start = new Date(bankDay(cutDate));
  start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(12);
  return start;
}

export function getCycleDates(year: number, monthIndex: number, cutDay: number, dueDay: number) {
  const cutDate = dateInMonth(year, monthIndex, cutDay);
  const startDate = startAfterCut(dateInMonth(year, monthIndex - 1, cutDay));
  let dueDate = dateInMonth(year, monthIndex, dueDay);
  if (dueDate <= cutDate) dueDate = dateInMonth(year, monthIndex + 1, dueDay);
  return { startDate, cutDate, dueDate };
}

// Solo se proyectan cortes pendientes de generar. Un corte antiguo separado
// por varios meses no debe extender el período de enero hasta ese histórico.
export function projectCardCycles(
  cards: Pick<Card, "id" | "name" | "usualCutDay" | "usualDueDay">[],
  stored: Pick<FinancialCycle, "cardId" | "year" | "month" | "cutDate">[],
  year: number,
  now: Date,
) {
  const today = mexicoDayNumber(now);
  if (year < new Date(today).getUTCFullYear()) return [];
  const cuts = new Map(stored.map(c => [`${c.cardId}:${c.year * 12 + c.month - 1}`, c.cutDate]));
  const projected = [];
  for (const card of cards) {
    if (!card.usualCutDay || !card.usualDueDay) continue;
    for (let index = 0; index < 12; index++) {
      const period = year * 12 + index;
      if (cuts.has(`${card.id}:${period}`)) continue;
      const dates = getCycleDates(year, index, card.usualCutDay, card.usualDueDay);
      if (bankDay(dates.cutDate) < today) continue;
      const previous = cuts.get(`${card.id}:${period - 1}`);
      if (previous) dates.startDate = startAfterCut(previous);
      if (dates.startDate >= dates.cutDate) continue;
      projected.push({
        id: `projected:${card.id}:${year}-${String(index + 1).padStart(2, "0")}`,
        cardId: card.id, card, year, month: index + 1, ...dates,
      });
    }
  }
  return projected;
}
