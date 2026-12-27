// After logging in, a user may only be sent back to one of our own pages (app/next-path.ts).
import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/app/next-path";

describe("safeNextPath", () => {
  it.each(["/chat", "/profile"])("allows %s", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    ["another site", "https://evil.example/chat"],
    ["a protocol-relative link", "//evil.example"],
    ["a backslash trick", "/\\evil.example"],
    ["a page we do not list", "/api/cart"],
    ["an extra query", "/chat?x=1"],
    ["an empty value", ""],
  ])("refuses %s", (_, path) => {
    expect(safeNextPath(path)).toBeNull();
  });

  it("refuses a missing or repeated parameter", () => {
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath(["/chat", "/profile"])).toBeNull();
  });
});
