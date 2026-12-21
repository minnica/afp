import { apiFetch } from "./apiFetch";
import { completedDaysKey, DAY_ORDER_CHANGED, dayOrderKey, readDayPreference } from "./expenseDayOrder";
import { reviewChangesSince, reviewList, reviewResponse, sameOrder, type DayReview } from "./expenseDayReviews";
import { isCalendarDay } from "./financialValidation";
import { isLocalDataClosed, localDataGeneration } from "./localFinancialData";

// La última respuesta confirmada permite recuperar cambios locales sin conexión,
// también si se cerró la pestaña antes de que terminara la escritura.
function localReviews(userId: string, baseline: DayReview[]) {
  const storage = window.localStorage;
  const complete = new Set(readDayPreference(storage.getItem(completedDaysKey(userId))));
  const days = new Set([...baseline.map(row => row.day), ...complete]);
  const prefix = dayOrderKey(userId, "");
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) days.add(key.slice(prefix.length));
  }
  return [...days].filter(isCalendarDay).map(day => ({
    day, revision: 0, complete: complete.has(day),
    orderedIds: readDayPreference(storage.getItem(dayOrderKey(userId, day))),
  }));
}

function cache(key: string, values: string[]) {
  if (values.length) window.localStorage.setItem(key, JSON.stringify(values));
  else window.localStorage.removeItem(key);
}

export async function syncExpenseDays(userId: string, signal: AbortSignal) {
  const generation = localDataGeneration(userId);
  const storage = window.localStorage;
  const key = `afp:expense-days-synced:v1:${userId}`;
  const raw = storage.getItem(key);
  const previous = reviewList.parse(JSON.parse(raw ?? "[]"));
  const local = localReviews(userId, previous);
  const pending = reviewChangesSince(local, previous);
  const batch = pending.slice(0, 50);
  const response = await apiFetch("/api/expense-days", {
    expectedUserId: userId, signal, errorMode: "inline",
    ...(batch.length ? { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch) } : {}),
    validateResponse: value => reviewResponse.parse(value),
  });
  const { reviews, conflicts } = reviewResponse.parse(await response.json());
  signal.throwIfAborted();
  if (isLocalDataClosed(userId) || generation !== localDataGeneration(userId)) return;
  if (storage.getItem(key) !== raw) return { again: true, conflicts: [] };

  const before = new Map(local.map(row => [row.day, row]));
  const latest = new Map(localReviews(userId, previous).map(row => [row.day, row]));
  const remote = new Map(reviews.map(row => [row.day, row]));
  const deferred = new Set(pending.slice(batch.length).map(row => row.day));
  const complete = new Set(readDayPreference(storage.getItem(completedDaysKey(userId))));
  let changed = false;
  // No pisar otro arrastre ni una marca realizada mientras respondía el servidor.
  for (const day of new Set([...before.keys(), ...remote.keys()])) {
    if (deferred.has(day)) continue;
    const start = before.get(day);
    const now = latest.get(day);
    const saved = remote.get(day);
    if (sameOrder(start?.orderedIds ?? [], now?.orderedIds ?? []) &&
        !sameOrder(now?.orderedIds ?? [], saved?.orderedIds ?? [])) {
      cache(dayOrderKey(userId, day), saved?.orderedIds ?? []);
      changed = true;
    }
    if (!!start?.complete === !!now?.complete && !!now?.complete !== !!saved?.complete) {
      if (saved?.complete) complete.add(day);
      else complete.delete(day);
      changed = true;
    }
  }
  if (changed) cache(completedDaysKey(userId), [...complete]);
  // Un lote posterior debe comparar con la revisión que vio el usuario.
  const next = JSON.stringify(deferred.size ? [
    ...reviews.filter(row => !deferred.has(row.day)),
    ...previous.filter(row => deferred.has(row.day)),
  ] : reviews);
  if (next !== raw) storage.setItem(key, next);
  if (changed) window.dispatchEvent(new CustomEvent(DAY_ORDER_CHANGED, { detail: "remote" }));
  return { again: !!deferred.size, conflicts };
}
