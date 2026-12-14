# Inkweave 0.4 QA

Run `npm test`, `npm run browser`, `npm run bench` and `npm run package`. The browser harness runs the bundled plugin in Chromium with real CodeMirror 6, pointer input and Canvas 2D. Its Obsidian workspace, editor adapter, file manager, notices, vault and keyboard text input are simulated. The package builder checks the versions and tests each archive.

## Regression coverage

| Workflow | Automated check | Remaining physical device check |
| --- | --- | --- |
| Text and ink | Insert between words, undo/redo before insertion, close and resume, re-edit, erase all, preserve original file, refuse concurrent text changes | Live Preview placement, native Undo and redo after insertion, rotate with keyboard visible |
| Handwriting to text | Switch from active ink, focus CodeMirror, insert a sample recognised string at the caret | Choose Samsung Keyboard handwriting, enter words and punctuation, switch back to ink |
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

The 0.4 build passed 67 automated tests, the Chromium suite, TypeScript checking and package validation. A separate review reproduced failures in last-stroke removal, resizing, full local storage, and undo after unlink. These have regression coverage. Device checks remain open. A hover cursor or a passing synthetic button test alone cannot establish whether the system passes an S Pen button event to Obsidian.

The prototype retains a manual Add page button. Pull-to-create, a freely floating toolbar, laser pointer, dashed pens, extra marker nib styles, an eyedropper and automatic formula conversion remain outside this build. A formula can be typed with Obsidian math delimiters next to ink. Dense-page SVG export is synchronous. Measure device frame time and battery before claiming performance on a tablet.
