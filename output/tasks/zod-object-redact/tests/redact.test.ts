import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod/v4";

test("object.redact() masks selected keys with default replacement after validation", () => {
  const userSchema = z.object({
    id: z.string(),
    email: z.string().email(),
    password: z.string().min(8),
    role: z.enum(["admin", "user"]),
  });

  const safeUser = userSchema.redact({ password: true });
  const parsed = safeUser.parse({
    id: "u1",
    email: "ada@example.com",
    password: "super-secret-password",
    role: "admin",
  });

  expect(parsed).toEqual({
    id: "u1",
    email: "ada@example.com",
    password: "[REDACTED]",
    role: "admin",
  });

  type Out = z.output<typeof safeUser>;
  expectTypeOf<Out>().toEqualTypeOf<{
    id: string;
    email: string;
    password: string;
    role: "admin" | "user";
  }>();

  // Original validation rules still run before redaction
  expect(safeUser.safeParse({ id: "u1", email: "ada@example.com", password: "short", role: "admin" }).success).toBe(
    false
  );
});

test("object.redact() supports custom static and callback replacements and preserves type changes", () => {
  const paymentSchema = z.object({
    cardNumber: z.string().min(4),
    cvv: z.number().int(),
    currency: z.string(),
  });

  const masked = paymentSchema.redact({ cvv: true }, null);
  const res1 = masked.parse({ cardNumber: "4111111111114242", cvv: 123, currency: "USD" });
  expect(res1).toEqual({ cardNumber: "4111111111114242", cvv: null, currency: "USD" });

  type Out1 = z.output<typeof masked>;
  expectTypeOf<Out1>().toEqualTypeOf<{
    cardNumber: string;
    cvv: null;
    currency: string;
  }>();

  const fnMasked = z.redact(paymentSchema, { cardNumber: true, currency: false }, (val) => `****${String(val).slice(-4)}`);
  expect(fnMasked.parse({ cardNumber: "4111111111114242", cvv: 123, currency: "USD" })).toEqual({
    cardNumber: "****4242",
    cvv: 123,
    currency: "USD",
  });
});

test("object.redact() ignores absent optional keys, throws on unrecognized mask keys, and supports parseAsync", async () => {
  const schema = z
    .object({
      name: z.string(),
      token: z.string().optional(),
      secret: z.string().refine(async (v) => v.startsWith("sec_")),
    })
    .strict();

  const redacted = schema.redact({ token: true, secret: true }, "***");

  const out = await redacted.parseAsync({ name: "Ada", secret: "sec_123" });
  expect(out).toEqual({ name: "Ada", secret: "***" });
  expect("token" in out).toBe(false);

  // strict() still rejects extra keys
  expect((await redacted.safeParseAsync({ name: "Ada", secret: "sec_123", extra: 1 })).success).toBe(false);

  // Unknown key in mask throws at schema construction
  expect(() => schema.redact({ nonexistent: true } as any)).toThrow(/Unrecognized key/);
});
