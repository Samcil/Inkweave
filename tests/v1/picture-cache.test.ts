// The engine's picture cache: an older load must never overwrite a newer one.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Pictures, type Picture } from "../../src/engine/pictures";

test("a stale load finishing after forget() does not overwrite the fresh one", async () => {
  const pending: { resolve: (p: Picture) => void; reject: (e: Error) => void }[] = [];
  const cache = new Pictures(() => new Promise<Picture>((resolve, reject) => pending.push({ resolve, reject })));
  assert.equal(cache.get("a.png"), "loading"); // load A
  cache.forget("a.png");
  assert.equal(cache.get("a.png"), "loading"); // load B
  const fresh = { width: 4, height: 4 } as Picture;
  pending[1].resolve(fresh);
  await Promise.resolve();
  await Promise.resolve();
  pending[0].reject(new Error("stale"));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(cache.get("a.png"), fresh);
});
