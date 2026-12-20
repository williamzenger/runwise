import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("README and lockfile match the package version", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
  const readme = readFileSync("README.md", "utf8");
  const label = encodeURIComponent(version).replaceAll("-", "--");
  assert.ok(
    readme.includes(`/badge/version-${label}-2563eb?labelColor=172033" alt="Version ${version}"`),
  );
});
