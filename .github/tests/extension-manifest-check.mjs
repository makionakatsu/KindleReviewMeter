import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));

assert.equal(manifest.manifest_version, 3);
assert.ok(manifest.action?.default_popup, "extension popup is missing");
assert.ok(manifest.background?.service_worker, "extension service worker is missing");
const entryPoints = [
  manifest.action.default_popup,
  manifest.background.service_worker,
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action.default_icon ?? {}),
  ...(manifest.content_scripts ?? []).flatMap(({ js = [], css = [] }) => [...js, ...css]),
];
for (const entryPoint of new Set(entryPoints)) {
  const asset = new URL(entryPoint, root);
  assert.ok(asset.href.startsWith(root.href), `entry point leaves the extension: ${entryPoint}`);
  assert.ok(statSync(asset).isFile(), `entry point is not a file: ${entryPoint}`);
}
console.log("Extension entry points are present.");
