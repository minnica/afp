import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  DAY_ORDER_CHANGED, completedDaysKey, dayOrderKey, dayOrderSnapshot, forgetPurchase, movePurchase,
  orderPositions, readDayPreference, reopenExpenseDay, saveDayPreference, setDayComplete, sortByDayOrder,
} from "../src/lib/expenseDayOrder";

test("el orden queda separado por cuenta y día civil", () => {
  const key = dayOrderKey("ana", "2026-12-17");
  assert.notEqual(key, dayOrderKey("ana", "2026-12-18"));
  assert.notEqual(key, dayOrderKey("luis", "2026-12-17"));
});

test("el orden guardado tolera datos inválidos y elimina duplicados", () => {
  for (const value of [null, "{}", "{", '["a",45]', '[""]']) assert.deepEqual(readDayPreference(value), []);
  assert.deepEqual(readDayPreference('["b","a","b"]'), ["b", "a"]);
});

test("arrastrar entre extremos desplaza las filas intermedias y conserva el orden relativo", () => {
  const order = ["bus", "cine", "cena", "taxi"];
  const moved = movePurchase(order, 3, 0);
  assert.deepEqual(moved, ["taxi", "bus", "cine", "cena"]);
  assert.deepEqual(movePurchase(moved, 0, 3), order);
  assert.deepEqual(movePurchase(order, 1, 3), ["bus", "cena", "taxi", "cine"]);
  assert.equal(movePurchase(order, 2, 2), order);
});

test("se puede insertar una compra olvidada sin cambiar el orden anterior ni cruzar los extremos", () => {
  const before = ["bus", "cine", "comida"];
  const after = movePurchase(before, 2, 1);
  assert.deepEqual(after, ["bus", "comida", "cine"]);
  assert.deepEqual(movePurchase(after, 1, 2), before);
  assert.equal(movePurchase(before, 0, -1), before);
  assert.equal(movePurchase(before, 2, 3), before);
  assert.deepEqual(before, ["bus", "cine", "comida"]);
});

test("los filtros conservan las posiciones del día y las bajas se compactan con el día completo", () => {
  const order = ["bus", "comida", "cine"];
  const rows = [{ id: "cine" }, { id: "bus" }];
  assert.equal(orderPositions(order).get("cine"), 3);
  assert.deepEqual([...orderPositions(order, rows)], [["bus", 1], ["cine", 2]]);
  assert.equal(orderPositions(order, []).size, 0);
});

function browserStorage(t: TestContext) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map<string, string>();
  const events: string[] = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
    dispatchEvent: (event: Event) => events.push(event.type),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });
  return { values, events };
}

test("quitar un gasto de su día conserva la numeración al volver a filtrar y solo afecta a su propietario", t => {
  const { events } = browserStorage(t);
  const key = dayOrderKey("ana", "2026-12-17");
  const date = "2026-12-17T00:00:00.000Z";
  saveDayPreference(key, ["bus", "cine"]);
  forgetPurchase("luis", { id: "bus", date });
  assert.equal(dayOrderSnapshot(key), '["bus","cine"]');
  forgetPurchase("ana", { id: "bus", date });
  assert.equal(orderPositions(readDayPreference(dayOrderSnapshot(key))).get("cine"), 1);
  forgetPurchase("ana", { id: "cine", date });
  assert.equal(dayOrderSnapshot(key), null);
  assert.deepEqual(events, Array(3).fill(DAY_ORDER_CHANGED));
});

test("se puede completar y reabrir un día sin compras, manteniendo otros días y cuentas", t => {
  const { events } = browserStorage(t);
  const key = completedDaysKey("ana");
  setDayComplete("ana", "2026-12-17", true);
  setDayComplete("ana", "2026-12-17", true);
  setDayComplete("ana", "2026-12-18", true);
  assert.equal(events.length, 2);
  assert.equal(dayOrderSnapshot(completedDaysKey("luis")), null);
  assert.deepEqual(readDayPreference(dayOrderSnapshot(key)), ["2026-12-17", "2026-12-18"]);
  setDayComplete("ana", "2026-12-17", false);
  assert.deepEqual(readDayPreference(dayOrderSnapshot(key)), ["2026-12-18"]);
  reopenExpenseDay("ana", "2026-12-18");
  assert.equal(dayOrderSnapshot(key), null);
});

test("arrastrar y restablecer mantienen el día completo, una baja lo reabre", t => {
  browserStorage(t);
  const day = "2026-12-17";
  const key = dayOrderKey("ana", day);
  setDayComplete("ana", day, true);
  saveDayPreference(key, movePurchase(["primero", "segundo"], 1, 0));
  assert.deepEqual(readDayPreference(dayOrderSnapshot(key)), ["segundo", "primero"]);
  saveDayPreference(key, []);
  assert.deepEqual(readDayPreference(dayOrderSnapshot(completedDaysKey("ana"))), [day]);
  forgetPurchase("ana", { id: "primero", date: day });
  assert.equal(dayOrderSnapshot(completedDaysKey("ana")), null);
});

test("el bloqueo del almacenamiento local no interrumpe el registro o la baja de un gasto", () => {
  assert.doesNotThrow(() => reopenExpenseDay("ana", "2026-12-17"));
  assert.doesNotThrow(() => forgetPurchase("ana", { id: "bus", date: "2026-12-17" }));
});

test("las compras nuevas se muestran al final sin asignarles un lugar ni modificar importes o filas originales", () => {
  const rows = ["taxi", "cine", "café", "bus"].map(id => ({ id, amount: 50, date: "2026-12-17" }));
  const positions = orderPositions(["bus", "cine"], rows);
  assert.deepEqual(sortByDayOrder(rows, positions), [rows[3], rows[1], rows[0], rows[2]]);
  assert.deepEqual(rows.map(row => row.id), ["taxi", "cine", "café", "bus"]);
  assert.equal(positions.has("taxi"), false);
  assert.deepEqual(sortByDayOrder(rows, new Map()), rows);
});
