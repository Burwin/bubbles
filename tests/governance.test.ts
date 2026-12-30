import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");

describe("repo governance and deploy rules", () => {
  it("BUB-7: bubbles is open source (MIT LICENSE and package metadata)", () => {
    const license = readFileSync(resolve(root, "LICENSE"), "utf8");
    expect(license).toContain("MIT License");
    const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
    expect(pkg.license).toBe("MIT");
  });

  it("BUB-5: bubbles is configured to run on the owner's Google Cloud (harris-family-archive, us-central1)", () => {
    expect(existsSync(resolve(root, "Dockerfile"))).toBe(true);
    expect(existsSync(resolve(root, "docs/deploy-plan.md"))).toBe(true);
    const plan = readFileSync(resolve(root, "docs/deploy-plan.md"), "utf8");
    expect(plan).toContain("harris-family-archive");
    expect(plan).toContain("us-central1");
    expect(plan).toContain("Cloud Run");
  });
});
