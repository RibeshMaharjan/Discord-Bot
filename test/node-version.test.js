import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("project and lockfile advertise the Node minimum required by voice dependencies", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const { packages } = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  assert.equal(manifest.engines.node, ">=22.12.0");
  assert.equal(packages[""].engines.node, manifest.engines.node);
  for (const dependency of ["distube", "@discordjs/voice"]) {
    const minimum = packages[`node_modules/${dependency}`].engines.node;
    assert.match(minimum, /^>=\d+\.\d+\.\d+$/);
    assert.ok(manifest.engines.node.localeCompare(minimum, "en", { numeric: true }) >= 0, dependency);
  }
});
