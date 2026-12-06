import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod/v4";

test("z.summarizeError() aggregates nested paths, array indices, root issues, and codes deterministically", () => {
  const schema = z
    .object({
      username: z.string().min(5).regex(/^[a-z]+$/),
      tags: z.array(z.string().min(2)),
    })
    .refine((v) => v.username !== "admin", { message: "Reserved username" });

  const res = schema.safeParse({ username: "admin1", tags: ["a", "ok", ""] });
  expect(res.success).toBe(false);
  if (res.success) return;

  const summary = z.summarizeError(res.error);
  expectTypeOf(summary).toEqualTypeOf<z.ZodErrorSummary>();

  expect(summary.totalIssues).toBe(3);
  expect(summary.pathCount).toBe(3);
  expect(summary.byPath["tags[0]"]?.count).toBe(1);
  expect(summary.byPath["tags[2]"]?.count).toBe(1);
  expect(summary.byPath.username).toEqual({
    count: 1,
    codes: ["invalid_format"],
    messages: [expect.any(String)],
  });
  expect(summary.byCode.too_small).toBe(2);
  expect(summary.byCode.invalid_format).toBe(1);
  expect(summary.topPaths).toEqual(["tags[0]", "tags[2]", "username"].filter((p) => p in summary.byPath));
});

test("z.summarizeError() sorts topPaths by descending count with lexicographic tie-breaking", () => {
  const err = new z.ZodError([
    { code: "custom", path: ["beta"], message: "b1" },
    { code: "custom", path: ["alpha"], message: "a1" },
    { code: "custom", path: ["alpha"], message: "a2" },
    { code: "too_small", origin: "string", minimum: 3, path: ["alpha"], message: "a3" },
    { code: "custom", path: [], message: "root1" },
  ]);

  const full = z.summarizeError(err);
  expect(full.topPaths).toEqual(["alpha", "_root", "beta"]);
  expect(full.byPath.alpha).toEqual({
    count: 3,
    codes: ["custom", "too_small"],
    messages: ["a1", "a2", "a3"],
  });

  const capped = z.summarizeError(err, { maxIssuesPerPath: 1, includeRoot: false });
  expect(capped.totalIssues).toBe(5);
  expect(capped.pathCount).toBe(2);
  expect(capped.topPaths).toEqual(["alpha", "beta"]);
  expect(capped.byPath.alpha?.count).toBe(3);
  expect(capped.byPath.alpha?.messages).toEqual(["a1"]);
  expect(capped.byPath._root).toBeUndefined();
  expect(capped.byCode.custom).toBe(4);
});

test("z.summarizeError() supports custom rootKey, missing issue codes, and validates options", () => {
  const customSummary = z.summarizeError(
    { issues: [{ path: [], message: "boom" }] },
    { rootKey: "$root" }
  );
  expect(customSummary.byPath.$root).toEqual({
    count: 1,
    codes: ["custom"],
    messages: ["boom"],
  });

  const empty = z.summarizeError({ issues: [] });
  expect(empty).toEqual({
    totalIssues: 0,
    pathCount: 0,
    byPath: {},
    byCode: {},
    topPaths: [],
  });

  expect(() => z.summarizeError({ issues: [] }, { maxIssuesPerPath: 0 })).toThrow();
  expect(() => z.summarizeError({ issues: [] }, { maxIssuesPerPath: 1.5 })).toThrow();
});
