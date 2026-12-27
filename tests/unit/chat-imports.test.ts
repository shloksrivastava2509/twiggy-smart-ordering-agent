// The chat screen runs in the browser: it may import server code only as types, apart
// from the client API and two pure files with no imports (lib/genie/language.ts, options.ts).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const ALLOWED = ["@/lib/client/", "@/lib/genie/language", "@/lib/genie/options"];

const files = readdirSync(join(root, "components/chat"), { recursive: true })
  .map(String)
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => join("components/chat", f));

describe("chat files import server code only as types", () => {
  it("finds the files", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(files)("%s", (file) => {
    const source = readFileSync(join(root, file), "utf8");
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gm)];
    const serverValueImports = imports
      .filter(([, isType, from]) => !isType && from.startsWith("@/lib/") && !ALLOWED.some((ok) => from.startsWith(ok)))
      .map(([statement]) => statement);
    expect(serverValueImports).toEqual([]);
  });

  it.each(["language.ts", "options.ts"])("keeps lib/genie/%s free of imports", (file) => {
    expect(readFileSync(join(root, "lib/genie", file), "utf8")).not.toMatch(/^import\s/m);
  });
});
