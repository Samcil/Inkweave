# Inkweave 0.3 architecture

The host loads a small CommonJS bundle built from strict TypeScript. Pointer Events, Canvas 2D and DOM controls are available in Obsidian's WebView. Only the host integration imports Obsidian at runtime. The model and geometry can run under Node with no DOM. No network service, native bridge or runtime UI framework is required.

## Boundaries

| Module | Responsibility |
| --- | --- |
| main, inline, pad | Obsidian lifecycle, note launchers, picker, commands and save flow |
| toolbar, preferences | Tablet controls, typed actions, defaults and validated settings |
| input | Pointer capture, pressure, coalesced events, temporary eraser and cancellation |
| surface | Coordinate gesture previews, selection handles and commits |
| model | Page validation, edit history, stroke identity and links |
| geometry, eraser, shapes | Cached bounds, lasso tests, swept cuts and geometric fitting |
| render | Shared path tracing for preview, committed canvas and SVG |
| storage, markdown | Conflict checks, compensating writes and native note blocks |

A tool receives strokes and a sampled path and returns strokes plus an optional selection. Return the existing array on a miss. Stroke objects and point arrays are immutable once committed. Bounds caching, incremental redraw and linked preview invalidation depend on this invariant. Movement preserves IDs. Duplication and split fragments get fresh IDs. The notebook rejects deletion of a linked stroke until it is unlinked.

## Inline notes and native Canvas

The `inkweave` Markdown code block contains a page SVG reference. Obsidian calls the registered block processor in rendered Markdown. A MarkdownRenderChild owns the surface and cleans it up on unload. Inline notes and the original modal share the same editor. A file card on a native Canvas can render that note, subject to the host allowing interactive blocks. The public [JSON Canvas format](https://jsoncanvas.org/spec/1.0/) supports file, text, link and group nodes. Inkweave does not patch private Canvas methods or rewrite board coordinates.

Inline views of the same note share a Notebook and a serialized save loop keyed by the vault file. A page change schedules a save after 850 ms of inactivity. Explicit Save, hiding the document and unloading the last view also request a flush. A save tracks the page snapshot that reached storage and checks again for intervening edits. The JSON and SVG assets update separately. Normal writing leaves Markdown untouched. Converting an old preview and adding or removing equation links can change the note. Wait for Saved before closing the app.

## Drawing cost

The pointer adapter samples in page coordinates. A frame callback coalesces preview requests. A separate transparent canvas shows the current gesture. Ordinary pen commits append one stroke to the base canvas. Eraser previews process the newest sweep, clip the repaint to affected bounds and redraw intersecting neighbours. Pen-up commits a single operation over the full gesture for undo. Shape recognition runs at pen-up. The legacy modal writes on close. Inline SVG generation runs during autosave and still uses the main thread.

Run `npm run bench` to measure 500 strokes of 50 points each. The fixture uses a warm cache and records 50 samples after warmup. One Linux x64 Node 24 run measured the following times in milliseconds.

| Operation | Median | 95th percentile |
| --- | ---: | ---: |
| Append one stroke | 0.009 | 0.027 |
| 100-point lasso | 0.175 | 0.287 |
| 100-point area erase | 1.382 | 2.257 |
| 100-point whole erase | 0.424 | 0.734 |
| SVG export | 29.829 | 99.266 |

These measurements exclude browser painting, device input and disk I/O. The fixture generates roughly 1.47 million SVG characters. On a tablet, measure long-save pauses separately from continuous pen latency. A worker for export is worth testing if saving stalls the UI. Consider Rust or WebAssembly only for a demonstrated CPU bottleneck after including transfer and startup costs. Device button interception happens upstream of WebView and cannot be fixed by rewriting geometry.

## Device checks

1. Test side-button press before tip contact, during a stroke and while hovering. Check that releasing returns to the chosen pen without leaving a dot. Try resting a palm on the sheet.
2. Erase part of a joined letter, undo, redo and compare the result after reopening. Check bright and dark themes, portrait and landscape, and mobile toolbars.
3. Move a linked equation, save, follow the note link, check native backlinks and try the copied block link. Verify a version 0.1 note after a vault restart.
4. Measure sustained writing on a dense page, including p95 frame time and battery use. Repeat with coalesced events unavailable.

## Further modules

The editor remains a single fixed sheet. Multi-page editing, PDF annotation with intact document structure, searchable handwriting, formula recognition, graphing and media capture are separate future work. A new document mode should preserve source identity and page order. Keep recognition optional and outside the pointer path.
