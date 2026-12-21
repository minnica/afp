// Una preferencia de presentación por cuenta y día civil. Solo contiene IDs.
export const DAY_ORDER_CHANGED = "afp:expense-order-changed";

export function dayOrderKey(userId: string, day: string) {
  return `afp:expense-order:v1:${userId}:${day}`;
}

export function completedDaysKey(userId: string) {
  return `afp:expense-days-complete:v1:${userId}`;
}

export function dayOrderSnapshot(key: string) {
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export function saveDayPreference(key: string, values: string[]) {
  if (values.length) window.localStorage.setItem(key, JSON.stringify(values));
  else window.localStorage.removeItem(key);
  window.dispatchEvent(new Event(DAY_ORDER_CHANGED));
}

export function setDayComplete(userId: string, day: string, complete: boolean) {
  const key = completedDaysKey(userId);
  const days = new Set(readDayPreference(window.localStorage.getItem(key)));
  if (days.has(day) === complete) return;
  if (complete) days.add(day);
  else days.delete(day);
  saveDayPreference(key, [...days]);
}

// La captura y la sincronización deben continuar si el navegador bloquea preferencias.
export function reopenExpenseDay(userId: string, day: string) {
  try { setDayComplete(userId, day, false); }
  catch { /* La preferencia local no afecta a la operación financiera. */ }
}

// Solo después de que el servidor confirme la baja o el cambio de fecha.
export function forgetPurchase(userId: string, expense: { id: string; date: string }) {
  const day = expense.date.slice(0, 10);
  reopenExpenseDay(userId, day);
  const key = dayOrderKey(userId, day);
  const order = readDayPreference(dayOrderSnapshot(key));
  if (!order.includes(expense.id)) return;
  try {
    saveDayPreference(key, order.filter(id => id !== expense.id));
  } catch {
    // La operación ya se confirmó. El día completo también descarta IDs ausentes.
  }
}

export function readDayPreference(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids) && ids.every((id): id is string => typeof id === "string" && !!id)) {
      return [...new Set(ids)];
    }
  } catch {
    // Una preferencia dañada no debe impedir consultar los gastos.
  }
  return [];
}

export function orderPositions(order: string[], wholeDay?: { id: string }[]) {
  // Solo descartar IDs ausentes si tenemos el día completo, nunca una página o filtro.
  const present = wholeDay && new Set(wholeDay.map(row => row.id));
  const positions = new Map<string, number>();
  for (const id of order) {
    if ((!present || present.has(id)) && !positions.has(id)) positions.set(id, positions.size + 1);
  }
  return positions;
}

export function sortByDayOrder<T extends { id: string }>(rows: T[], positions: Map<string, number>) {
  const rank = (row: T) => positions.get(row.id) ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

export function movePurchase(order: string[], index: number, target: number) {
  if (index === target || index < 0 || index >= order.length || target < 0 || target >= order.length) return order;
  const next = [...order];
  next.splice(target, 0, ...next.splice(index, 1));
  return next;
}
