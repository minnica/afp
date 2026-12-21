import { z } from "zod";
import { calendarDaySchema } from "./financialValidation";

const ids = z.array(z.string().min(1).max(128)).max(5000)
  .refine(values => new Set(values).size === values.length);
const review = z.object({
  day: calendarDaySchema,
  revision: z.number().int().nonnegative(),
  orderedIds: ids,
  complete: z.boolean(),
});
const change = review.partial({ orderedIds: true, complete: true }).strict()
  .refine(item => item.orderedIds !== undefined || item.complete !== undefined);
export const reviewChanges = z.array(change).min(1).max(50)
  .refine(items => new Set(items.map(item => item.day)).size === items.length);
export const reviewList = z.array(review);
export const reviewResponse = z.object({ reviews: reviewList, conflicts: z.array(calendarDaySchema) });
export type DayReview = z.infer<typeof review>;
export type ReviewChange = z.infer<typeof change>;

export function sameOrder(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export function reviewChangesSince(current: DayReview[], previous: DayReview[]) {
  const baseline = new Map(previous.map(row => [row.day, row]));
  const changes: ReviewChange[] = [];
  for (const { day, orderedIds, complete } of current) {
    const old = baseline.get(day);
    const change: ReviewChange = { day, revision: old?.revision ?? 0 };
    if (complete !== (old?.complete ?? false)) change.complete = complete;
    if (!sameOrder(orderedIds, old?.orderedIds ?? [])) change.orderedIds = orderedIds;
    if (change.complete !== undefined || change.orderedIds !== undefined) changes.push(change);
  }
  return changes;
}
