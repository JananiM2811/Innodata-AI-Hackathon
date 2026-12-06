import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod/v4";

test("schema.recover() returns primary value without calling strategies when primary succeeds", () => {
  let called = 0;
  const schema = z.number().int().recover(() => {
    called += 1;
    return 0;
  });

  expect(schema.parse(42)).toBe(42);
  expect(called).toBe(0);

  type Out = z.output<typeof schema>;
  expectTypeOf<Out>().toEqualTypeOf<number>();
});

test("schema.recover() tries ordered strategies, runs validateWith, and triggers onRecover", () => {
  const events: Array<{ attempt: number; value: number; issueCount: number }> = [];
  const schema = z
    .number()
    .int()
    .positive()
    .recover(
      [
        z.string().transform((s) => Number(s)),
        () => -5,
        ({ input }) => (typeof input === "boolean" ? 1 : 99),
      ],
      {
        validateWith: z.number().int().positive(),
        onRecover: (ev) => {
          events.push({ attempt: ev.attempt, value: ev.recoveredValue, issueCount: ev.primaryError.issues.length });
        },
      }
    );

  expect(schema.parse("12")).toBe(12);
  expect(events[0]).toEqual({ attempt: 0, value: 12, issueCount: 1 });

  // String "nope" produces NaN (fails validateWith), attempt 1 returns -5 (fails validateWith), attempt 2 succeeds with 1
  expect(schema.parse(true)).toBe(1);
  expect(events[1]).toEqual({ attempt: 2, value: 1, issueCount: 1 });
});

test("schema.recover() supports async strategies and aggregates primary + fallback failures", async () => {
  const asyncSchema = z.recover(
    z.string().email(),
    [
      async () => {
        throw new Error("lookup service offline");
      },
      async ({ input }) => `${String(input)}@fallback.local`,
    ],
    { validateWith: z.string().email() }
  );

  expect(await asyncSchema.parseAsync("alice")).toBe("alice@fallback.local");

  const failing = z.string().min(5).recover([
    () => {
      throw new Error("first failed");
    },
    z.number().transform((n) => String(n)),
  ]);

  const res = failing.safeParse("no");
  expect(res.success).toBe(false);
  if (!res.success) {
    expect(res.error.issues.length).toBeGreaterThanOrEqual(2);
    expect(res.error.issues.some((i) => i.message.includes("first failed"))).toBe(true);
  }

  expect(() => z.string().recover([])).toThrow(/at least one/);
});
