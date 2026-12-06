import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod/v4";

test("z.slug() accepts valid default kebab-case slugs", () => {
  const schema = z.slug();
  expect(schema.parse("hello-world")).toBe("hello-world");
  expect(schema.parse("v4")).toBe("v4");
  expect(schema.parse("release-2026-04")).toBe("release-2026-04");

  type Out = z.output<typeof schema>;
  expectTypeOf<Out>().toEqualTypeOf<string>();
});

test("z.slug() rejects empty, leading/trailing/consecutive separators, uppercase, and wrong separator", () => {
  const schema = z.slug();
  for (const bad of ["", "-leading", "trailing-", "double--dash", "hello_world", "Hello-World", "hello world", "a/b"]) {
    const res = schema.safeParse(bad);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.code).toBe("invalid_format");
      expect((res.error.issues[0] as any)?.format).toBe("slug");
    }
  }
});

test("z.slug() supports underscore separator, allowUppercase, maxSegmentLength, and allowNumericSegments", () => {
  const snake = z.slug({ separator: "_" });
  expect(snake.safeParse("user_profile_v2").success).toBe(true);
  expect(snake.safeParse("user-profile").success).toBe(false);

  const upper = z.slug({ allowUppercase: true });
  expect(upper.safeParse("Feature-Alpha-1").success).toBe(true);

  const bounded = z.slug({ maxSegmentLength: 4 });
  expect(bounded.safeParse("api-v4-docs").success).toBe(true);
  expect(bounded.safeParse("api-route-docs").success).toBe(false);

  const noNum = z.slug({ allowNumericSegments: false });
  expect(noNum.safeParse("post-v2").success).toBe(true);
  expect(noNum.safeParse("post-2026").success).toBe(false);
  expect(noNum.safeParse("1234").success).toBe(false);
});

test("z.slug() supports custom errors, chaining, and toJSONSchema()", () => {
  const custom = z.slug("Invalid URL slug").min(3).max(20);
  const res = custom.safeParse("Bad Slug");
  expect(res.success).toBe(false);
  if (!res.success) {
    expect(res.error.issues[0]?.message).toBe("Invalid URL slug");
  }
  expect(custom.safeParse("ok").success).toBe(false);
  expect(custom.safeParse("valid-slug-1").success).toBe(true);

  const json = z.toJSONSchema(z.slug());
  expect(json.type).toBe("string");
  expect(json.format).toBe("slug");
});
