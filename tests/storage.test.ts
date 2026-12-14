import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile, Vault } from "obsidian";
import { blank, Notebook, pen } from "../src/model";
import { Storage } from "../src/storage";
import { svg } from "../src/render";
import { board, update, block } from "../src/markdown";

function fixture() {
  const note = { path: "Calculus.md" } as TFile;
  const files = new Map([[note.path, "# Calculus\r\n\r\nNotes\r\n"]]);
  const writes: string[] = [];
  const stub = {
    getAbstractFileByPath: () => true,
    getFileByPath: (path: string) => (files.has(path) ? { path } : null),
    read: ({ path }: TFile) => files.get(path),
    beforeWrite: (_path: string) => {},
    create: (path: string, body: string) => {
      stub.beforeWrite(path);
      assert.ok(!files.has(path));
      writes.push(path);
      files.set(path, body);
    },
    process: ({ path }: TFile, fn: (current: string) => string) => {
      stub.beforeWrite(path);
      const body = fn(files.get(path)!);
      writes.push(path);
      files.set(path, body);
      return body;
    },
  };
  const open = () => new Storage(stub as unknown as Vault, note);
  const store = open();
  const book = new Notebook(blank());
  book.apply(pen(), [
    { x: 10, y: 20, p: 0.4 },
    { x: 60, y: 120, p: 0.6 },
  ]);
  book.selection = [book.page.strokes[0].id];
  const region = book.link();
  store.links.set(region.id, "[[Power rule]]");
  const excerpt = "Inkweave/iw-region-" + region.id + ".svg";
  const preview = "Inkweave/iw-page-" + book.page.id + ".svg";
  const data = "Inkweave/" + book.page.id + ".json";
  return {
    files,
    stub,
    writes,
    book,
    region,
    preview,
    excerpt,
    data,
    note,
    open,
    store,
  };
}

test("moving linked ink updates the excerpt without rewriting Markdown", async () => {
  const { files, book, region, preview, excerpt, note, open, store, writes } =
    fixture();
  await store.save(book.page);
  assert.ok(!/(?<!\r)\n/.test(files.get(note.path)!));
  const before = files.get(excerpt);
  writes.length = 0;
  book.selection = region.ids;
  book.transform(20, 30, 2);
  await store.save(book.page);
  assert.notEqual(files.get(excerpt), before);
  assert.equal(files.get(excerpt), svg(book.page.strokes, region.ids));
  assert.ok(!writes.includes(note.path));
  writes.length = 0;
  book.change({ ...book.page, paper: "grid" });
  await store.save(book.page);
  assert.equal(files.get(preview), svg(book.page.strokes, undefined, "grid"));
  assert.ok(!writes.includes(excerpt));
  writes.length = 0;
  await store.save(book.page);
  assert.deepEqual(writes, []);
  assert.deepEqual(await open().load(), book.page);
});

test("partial initial save retries without duplicating links or losing concurrent prose", async () => {
  const { files, stub, book, excerpt, note, open, store } = fixture();
  stub.beforeWrite = (path) => {
    if (path === excerpt) throw Error("disk full");
  };
  await assert.rejects(store.save(book.page), /disk full/);
  assert.equal(board(files.get(note.path)!), undefined);
  stub.beforeWrite = (path) => {
    if (path === note.path)
      files.set(path, files.get(path) + "added during save");
  };
  book.apply(pen(), [{ x: 20, y: 20, p: 0.7 }]);
  await store.save(book.page);
  const text = files.get(note.path)!;
  assert.equal(board(text), book.page.id);
  assert.equal(text.split("Power rule").length, 2);
  assert.ok(text.includes("added during save"));
  assert.deepEqual(await open().load(), book.page);
});

test("a failed unlink restores prior JSON and preview, then a retry succeeds", async () => {
  const { files, stub, book, note, open, store } = fixture();
  await store.save(book.page);
  const baseline = new Map(files);
  book.change({ ...book.page, paper: "plain", regions: [] });
  stub.beforeWrite = (path) => {
    if (path === note.path) throw Error("write failed");
  };
  await assert.rejects(store.save(book.page), /write failed/);
  assert.deepEqual(files, baseline);
  stub.beforeWrite = () => {};
  await store.save(book.page);
  assert.ok(!files.get(note.path)!.includes("Power rule"));
  assert.deepEqual(await open().load(), book.page);
});

test("rollback never overwrites concurrent JSON edits", async () => {
  const { files, stub, book, preview, data, store } = fixture();
  await store.save(book.page);
  book.change({ ...book.page, paper: "ruled" });
  stub.beforeWrite = (path) => {
    if (path === preview) {
      files.set(data, "incoming sync");
      throw Error("offline");
    }
  };
  await assert.rejects(store.save(book.page), /Partial save/);
  assert.equal(files.get(data), "incoming sync");
});

test("edited or repeated block IDs are not removed automatically", () => {
  const { book, store, region } = fixture();
  const md = update("", null, book.page, store.links);
  const unlink = (s: string) =>
    update(s, book.page, { ...book.page, regions: [] }, store.links);
  assert.throws(() => unlink(md.trim() + " my edits"), /Edited/);
  assert.throws(() => unlink(md + "My own line " + block(region.id)), /Edited/);
});

test("Write here creates a stable inline block and later strokes leave the note alone", async () => {
  const { store, note, files, writes, open } = fixture();
  const book = new Notebook(await store.load());
  await store.save(book.page, true);
  const md = files.get(note.path)!;
  assert.ok(
    md.includes(
      "\r\n```inkweave\r\n![[Inkweave/iw-page-" +
        book.page.id +
        ".svg]]\r\n```\r\n",
    ),
  );
  assert.equal(board(md), book.page.id);
  writes.length = 0;
  book.apply(pen(), [{ x: 3, y: 4, p: 0.8 }]);
  await store.save(book.page);
  await store.save(book.page, true);
  assert.ok(!writes.includes(note.path));
  assert.deepEqual(await open().load(), book.page);
});

test("conversion preserves existing preview, links and ink, and rejects mixed prose or sample code", async () => {
  const { store, note, files, writes, open, book, preview } = fixture();
  await store.save(book.page);
  const base = files.get(note.path)!;
  const embed = "![[" + preview + "]]";
  for (const replacement of ["Inline " + embed, "```md\n" + embed + "\n```"]) {
    const md = base.replace(embed, replacement);
    files.set(note.path, md);
    await assert.rejects(store.save(book.page, true), /own line|code sample/);
    assert.equal(files.get(note.path), md);
  }
  files.set(note.path, base);
  writes.length = 0;
  await store.save(book.page, true);
  assert.deepEqual(writes, [note.path]);
  assert.equal(
    files.get(note.path),
    base.replace(embed, "```inkweave\r\n" + embed + "\r\n```"),
  );
  assert.deepEqual(await open().load(), book.page);
});
