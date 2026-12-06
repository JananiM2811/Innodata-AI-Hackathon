import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod/v4";

test("exportRegistryManifest() exports deterministically sorted entries with metadata and JSON Schemas", () => {
  const reg = z.registry<{ id?: string; title?: string; tag?: string }>();
  const user = z.object({ id: z.string(), age: z.number().int() });
  const status = z.enum(["active", "paused"]);

  reg.add(user, { id: "User", title: "User Account", tag: "public" });
  reg.add(status, { id: "Status", title: "Account Status", tag: "internal" });

  const manifest = z.exportRegistryManifest(reg, { version: "2.1.0" });
  expectTypeOf(manifest).toEqualTypeOf<z.RegistryManifest>();

  expect(manifest.version).toBe("2.1.0");
  expect(manifest.count).toBe(2);
  expect(Object.keys(manifest.entries)).toEqual(["Status", "User"]);
  expect(manifest.entries.User?.meta).toEqual({ id: "User", title: "User Account", tag: "public" });
  expect((manifest.entries.User?.jsonSchema as any)?.type).toBe("object");
  expect((manifest.entries.Status?.jsonSchema as any)?.enum).toEqual(["active", "paused"]);
});

test("exportRegistryManifest() supports filter, includeJsonSchema=false, anonymous IDs, and remove()/clear()", () => {
  const reg = z.registry<{ id?: string; tag?: string }>();
  const s1 = z.string();
  const s2 = z.date();
  const s3 = z.boolean();

  reg.add(s1, { tag: "keep" });
  reg.add(s2, { id: "Timestamp", tag: "keep" });
  reg.add(s3, { id: "Removed", tag: "drop" });
  reg.remove(s3);
  const afterRemove = z.exportRegistryManifest(reg, { includeJsonSchema: false });
  expect(afterRemove.count).toBe(2);
  expect(afterRemove.entries.Removed).toBeUndefined();

  const filtered = z.exportRegistryManifest(reg, {
    includeJsonSchema: false,
    filter: ({ meta }) => meta?.tag === "keep",
  });
  expect(filtered.count).toBe(2);
  expect(Object.keys(filtered.entries)).toEqual(["Timestamp", "anonymous_1"]);
  expect(filtered.entries.Timestamp?.jsonSchema).toBeUndefined();

  // Unrepresentable types like z.date() default to "any" ({}), not throwing
  const withJson = z.exportRegistryManifest(reg, { unrepresentable: "any" });
  expect(withJson.entries.Timestamp?.jsonSchema).toBeDefined();

  reg.clear();
  expect(z.exportRegistryManifest(reg).count).toBe(0);
});

test("exportRegistryManifest() enforces strictIds on missing or duplicate IDs", () => {
  const reg = z.registry<{ id?: string }>();
  reg.add(z.string(), { id: "Item" });
  reg.add(z.number(), {});

  expect(() => z.exportRegistryManifest(reg, { strictIds: true })).toThrow(/non-empty string 'id'/);

  const dupReg = z.registry<{ id?: string }>();
  dupReg.add(z.string(), { id: "SameId" });
  dupReg.add(z.number(), { id: "SameId" });
  expect(() => z.exportRegistryManifest(dupReg, { strictIds: true })).toThrow(/Duplicate registry IDs/);
});
