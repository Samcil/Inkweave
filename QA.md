# Inkweave 0.5 QA

Run `npm test`, `npm run browser`, `npm run bench` and `npm run package`. The browser harness runs the bundled plugin in Chromium with real CodeMirror 6, pointer input and Canvas 2D. Its Obsidian workspace, editor adapter, file manager, notices, vault and keyboard text input are simulated. The package builder checks the versions and tests each archive.

## Regression coverage

| Workflow | Automated check | Remaining physical device check |
| --- | --- | --- |
| Text and ink | Insert between words, undo/redo before insertion, close and resume, re-edit, erase all, preserve original file, refuse concurrent text changes | Live Preview placement, native Undo and redo after insertion, rotate with keyboard visible |
| Printed text | Draw Hi in CodeMirror, verify actual recognition, alternative selection, stale button removal, lasso conversion, correction after moving and deselecting, multi-line edits and native wikilink. Verify no attachment creation | Write familiar words and maths, correct errors, edit with native Undo and check text and backlinks with the plugin disabled |
| Native scrolling | Move beyond 1000 px on a nearly empty note, verify no padding in Markdown, resume the ink and caret, exercise input mapping at different zoom factors | Rotate with a wide draft, scroll with one finger, verify text placement on long notes |
| Native palette and drafts | Enter from Reading, drag the grip, open options, tour, pause recognition, switch back, rename note, protect YAML, retain drafts on concurrent and rejected edits | Verify appearance in a mobile theme, hover, sidebar interaction, keyboard and note switching |
| Layout | Preserve unrelated metadata across Grid, Dots, Ruled and Default | Check normal note width and theme in both Editing and Reading views |
| Draft recovery | Simulate local storage quota, retain on manual close and write a recovery copy on forced exit | Close app during edits, inspect vault and resume |
| Drawing | Pressure and uniform styles, shape fitting, conservative open curves, highlighter opacity, SVG consistency, palette, slider previews and favourites | Verify active pen matching, slider drags near sidebars, stylus hover and pressure range |
| Input | Synthetic tip, barrel, inverted eraser, cancellation and release. Touch scrolling, broad contact and multi-touch rejection | Hold before contact and during a stroke, rub across ink, release and keep writing. Look for Button held. Verify palm rejection with pen in range |
| Selection | Freeform, rectangle, full and partial containment, tap, drag, resize, duplicate and delete | Use small handles at different zoom levels |
| Links | Link, select, prevent linked deletion, unlink after rename, autosave, Undo, save and reopen | Follow links and copied return link. Verify native Backlinks and Canvas card behaviour |
| Sheets | Migration, distinct pages with independent paper and strokes, append races, unchanged prose, undo/redo and save feedback | Scroll with a finger over a sheet, add a second page, type between blocks, restart |
| Save failure | Reject conflicting changes, roll back partial failures, preserve local copy, immediately reopen external version | Test sync on a disposable vault. Ensure both versions remain available |
| Guidance | Hover, keyboard and touch tour, jump to a step, outside dismissal and toolbar docking | Check tooltips in both themes and a narrow split screen |
| Distribution | Type checking, bundle and archive integrity | Upgrade a backed-up vault, check settings persistence, toggle each optional tool, verify community plugin startup |

## Release review

The 0.5 build passed 88 automated tests and Chromium checks with a simulated Obsidian host. Separate review found stale character choices during recognition, accidental consumption of unselected ink, missing drafts on rename, narrow-screen clipping and a silent editor rejection. The regression suite checks these paths. Recognition measurements use a separate held-out writer split documented in [THIRD_PARTY.md](THIRD_PARTY.md). Test actual words and user corrections separately.

A hover cursor or a passing synthetic button test alone cannot establish whether the system passes an S Pen button event to Obsidian. Finger scrolling is direct with no momentum. Full handwriting recognition, native graph indexing, device latency and battery remain unverified. Optional drawing sheets still use Add page. Laser pointer, dashed pens, extra marker nib styles, individual tool reordering, an eyedropper and automatic formula conversion remain outside this build.
