import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { reviewChanges, reviewChangesSince, reviewResponse } from "../src/lib/expenseDayReviews";
import { fixtureConnection, fixtureDatabase } from "./helpers/fixture-database";
import { financialLoader, testHandler, testReply } from "./helpers/financial-fixtures";
import { record } from "./helpers/dynamic-values";

const day = "2026-12-17";
const nextDay = "2026-12-18";
const row = { day, orderedIds: ["bus", "comida"], complete: true, revision: 3 };

test("solo se envían los campos modificados desde la última revisión, incluidos reinicios", () => {
  assert.deepEqual(reviewChangesSince([row], [row]), []);
  assert.deepEqual(reviewChangesSince([{ ...row, complete: false }], [row]), [{ day, revision: 3, complete: false }]);
  assert.deepEqual(reviewChangesSince([{ ...row, orderedIds: [] }], [row]), [{ day, revision: 3, orderedIds: [] }]);
  assert.deepEqual(reviewChangesSince([row], []), [{ ...row, revision: 0 }]);
});

test("rechaza días imposibles, revisiones inválidas, duplicados y propietarios en el cuerpo", () => {
  for (const input of [[row, row], [{ ...row, day: "2026-02-30" }], [{ ...row, revision: -1 }],
    [{ ...row, orderedIds: ["bus", "bus"] }], [{ ...row, userId: "other" }], [{ day, revision: 0 }]]) {
    assert.equal(reviewChanges.safeParse(input).success, false);
  }
});

const connection = process.env.AFP_TEST_DATABASE_URL;
test("revisiones diarias por cuenta en PostgreSQL", { skip: !connection }, async t => {
  const db = await fixtureDatabase(fixtureConnection(connection));
  const user = await db.user.create({ data: { email: `day-${randomUUID()}@example.test` } });
  const other = await db.user.create({ data: { email: `day-${randomUUID()}@example.test` } });
  const load = financialLoader({
    "@/lib/prisma": { prisma: db },
    "next/server": { NextResponse: { json: testReply } },
    "@supabase/supabase-js": { createClient: () => ({ auth: { getUser: async (token: string) => ({
      data: { user: [user, other].find(owner => owner.id === token) || null },
    }) } }) },
  });
  const route = record(load("src/app/api/expense-days/route"));
  const call = async (changes?: unknown[], owner = user) => {
    const reply = await testHandler(changes ? route.PATCH : route.GET)({
      url: `http://localhost/api/expense-days?userId=${other.id}`,
      headers: new Headers({ authorization: `Bearer ${owner.id}` }), json: async () => changes,
    });
    assert.equal(reply.status, 200);
    return reviewResponse.parse(reply.body);
  };
  async function create(owner: typeof user, date = day) {
    const userId = owner.id;
    const category = await db.category.create({ data: { userId, name: randomUUID() } });
    return db.dailyExpense.create({ data: { userId, date: new Date(date + "T12:00:00Z"), concept: "Prueba",
      amount: 25, categoryId: category.id, paymentMethod: "CASH" } });
  }
  try {
    const a = await create(user);
    const b = await create(user);
    const foreign = await create(other);
    const elsewhere = await create(user, nextDay);
    const change = { day, orderedIds: [b.id, a.id], complete: true, revision: 0 };
    await t.test("el dueño puede ordenar y repetir sin tocar el gasto ni duplicar revisiones", async () => {
      assert.deepEqual((await call([change])).reviews, [{ ...change, revision: 1 }]);
      assert.deepEqual((await call([change])).reviews, [{ ...change, revision: 1 }]);
      assert.equal((await db.dailyExpense.findUniqueOrThrow({ where: { id: a.id } })).updatedAt.getTime(), a.updatedAt.getTime());
      assert.deepEqual((await call(undefined, other)).reviews, []);
    });
    await t.test("una cuenta o fecha ajena y una escritura atrasada conservan el orden de la cuenta", async () => {
      for (const id of [foreign.id, elsewhere.id, randomUUID()]) {
        assert.deepEqual((await call([{ day, orderedIds: [id], revision: 1 }])).conflicts, [day]);
      }
      assert.deepEqual((await call([{ day, revision: 0, complete: false }])).conflicts, [day]);
      assert.deepEqual((await call()).reviews, [{ ...change, revision: 1 }]);
    });
    await t.test("una captura nueva reabre, un traslado limpia ambos días y una baja quita el ID", async () => {
      await create(user);
      assert.equal((await call()).reviews[0]?.complete, false);
      await call([{ day, revision: 2, complete: true }, { day: nextDay, revision: 0, complete: true }]);
      await db.dailyExpense.update({ where: { id: b.id }, data: { date: elsewhere.date } });
      const result = await call();
      assert.deepEqual(result.reviews.map(r => r.complete), [false, false]);
      assert.deepEqual(result.reviews[0]?.orderedIds, [a.id]);
      await db.dailyExpense.delete({ where: { id: a.id } });
      assert.deepEqual((await call()).reviews[0]?.orderedIds, []);
    });
    await t.test("se puede completar una fecha sin compras", async () => {
      const empty = { day: "2026-12-16", revision: 0, complete: true };
      assert.deepEqual((await call([empty])).reviews[0], { ...empty, orderedIds: [], revision: 1 });
    });
  } finally {
    await db.user.deleteMany({ where: { id: { in: [user.id, other.id] } } });
    await db.$disconnect();
  }
});
