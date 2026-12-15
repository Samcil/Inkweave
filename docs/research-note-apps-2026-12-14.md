# Handwriting note apps: a feature and screen study for Inkweave

Date: 2026-12-14. Research budget: 40 web searches and page fetches, mostly official help centres and release notes, plus Obsidian forum threads, GitHub issues and Reddit post titles and excerpts. Each claim says where it comes from. **Unverified** marks claims taken from secondary sources, search snippets or general knowledge. Inkweave's current state comes from `PLAN-v1.md` (0.8.0) and `docs/device-feedback-2026-12-14.md`.

**How to read this.** Part 1 goes through the apps one at a time. Part 2 compares them in a table. Part 3 lists ranked recommendations, with a section on the knowledge graph. Part 4 covers touch and tablet pitfalls inside a host app. Part 5 lists what to skip.

---

## Executive summary

1. **The gap Inkweave can own is linking handwriting into a knowledge graph.** No leading app links *from* handwriting or *to* a spot on a page. GoodNotes' help page says so plainly: links work on typed text only, and "you cannot link to a specific section or location on a page" ([GoodNotes links](https://support.goodnotes.com/hc/en-us/articles/7353743248143-Create-external-and-internal-links)). Inkweave already stores region links as Markdown (`[[Target]] ![[region.svg]] ^iw-…`). Handwritten links, tags, headings and tasks that become real Markdown would give Obsidian's search, backlinks, graph, outline and Bases something no stylus app has.
2. **The Obsidian plugins compete on where the ink lives, not on features.** In a September 2026 forum thread, the deciding question was "where the ink lives" and whether it survives removing the plugin ([forum](https://forum.obsidian.md/t/which-plugin-is-the-best-for-freehand-stylus-annotations-within-a-note/118217)). The Handwriting plugin keeps ink in a hidden `.handwriting/` folder. Obsidian Sync, iCloud and Dropbox skip that folder by default, and Obsidian Sync also skips `.json` ([plugin page](https://community.obsidian.md/plugins/handwriting)). Inkweave keeps ink inside the `.md` file and makes SVG previews, so it avoids that problem. Say this loudly in the README and the store listing.
3. **Notability's 2026 releases show where the category is heading:** outlines built from headings, version history, configurable left-edge swipe, focus mode, note covers, flashcards with spaced repetition, and code blocks and quotes typed with Markdown shortcuts ([update history](https://support.gingerlabs.com/en-us/articles/16300220-app-update-history)). Obsidian already does most of these. Inkweave only has to connect the ink to them.
4. **On the Samsung tablet, the binding constraints are input conflicts, not features:**
   - Obsidian's sidebar swipe has no off switch.
   - Android's back gesture reaches into the page from the screen edge.
   - Air Command takes a side-button press while the pen hovers.
   - The side button isn't reliably reported to plugins mid-stroke ([forum request, Dec 2026](https://forum.obsidian.md/t/android-expose-stylus-side-button-events-to-community-plugins-s-pen-including-mid-stroke-presses/122610)).

   Part 4 gives concrete mitigations for each.

---

## Part 1. App by app

### 1.1 Notability (Ginger Labs), versions 15.x to 16.9.1 (Dec 2025 to Aug 2026)

Platforms: iPad, iPhone, Mac, web, Android. The help centre has Android and web sections ([help home](https://support.gingerlabs.com/en-us/)). There are two back-ends: classic iCloud and "Notability Cloud", and several new features ship on Notability Cloud only.

#### Toolbar ("Toolbox")

- **Position:** a movable Toolbox. The style tray gives one-tap access to favourite styles, and each tool has its own presets ([Getting started](https://support.gingerlabs.com/en-us/articles/16300108-getting-started-with-notability)). Since 10.0 (2020) a separate **Favorites toolbar** holds 8 pen, highlighter and eraser styles and can be placed anywhere or hidden ([10.0 post](https://blog.notability.com/post/our-biggest-release-in-10-years-notability-10-0)). Inkweave's earlier notes say the 14.0 redesign removed that bar and users missed it. The current help page describes a style tray instead.
- **Items, in help-page order:**
  1. Pen, with a pressure-sensitivity toggle in its popover
  2. Pencil, textured and pressure-sensitive
  3. Highlighter
  4. Eraser, with Partial and Whole modes
  5. Text: tap anywhere to type, movable text boxes
  6. Selection: Freeform and Rectangle, with convert-to-text
  7. Media: Photos, Camera, Stickers, GIFs, Sticky Notes, Image Playground
  8. Play and Record (audio)
  9. Hand: view-only navigation
  10. Zoom View
  11. Tape
  12. Ruler
  13. Laser pointer
  14. Settings

  Tools that don't fit are reached by swiping the Toolbox left.
- **Top bar:** undo and redo, the Options menu (export, template, view mode), Learn (AI study), and the Content Manager (pages). When the bar is too narrow, items move into an overflow menu in a fixed order. The Content Manager is the last to move, after Redo and Share. That is a deliberate priority list: page access matters most.
- **Customisation** ([Customize your Toolbox](https://support.gingerlabs.com/en-us/articles/16300068-customize-your-toolbox)):
  - Swipe left on the toolbox, then tap Settings.
  - Drag handles reorder tools.
  - **Duplicate** a tool (Pen, Pencil, Highlighter, Eraser) to keep two of it, each with its own style and colour. Since 16.8 the selection tool can be duplicated too, so Boxed and Freeform can sit side by side.
  - The eye icon hides a tool. Hidden tools move to a **Hidden Tools** section, and a + adds them back.

#### Tool behaviour and settings

From [Settings: Appearances, Tools & Gestures](https://support.gingerlabs.com/en-us/articles/16300218-settings-appearances-tools-gestures):
- **Straight Lines:** draw a line and hold to straighten it.
- **Shapes Detection:** draw and hold. Since 10.0 this also covers perfect arrows and curves.
- **Palm Detection.**
- **Ink Fill:** press and hold inside a closed shape to fill it (Notability Cloud only).
- **Auto-Deselect Eraser:** after erasing, return to the last tool.
- Apple Pencil Pro haptics and hover preview of the tool. 16.2.3 added a setting for hover previews.
- Ruler units. 15.5 added angle measurement: tap and hold the ruler centre.
- Dotted and dashed brushes for pen and highlighter (10.0).
- **Calligraphy pen** that responds to stroke angle (16.9, Aug 2026).
- **Mirror Ink:** duplicate and flip ink in one tap (15.4).
- **Locked objects:** images, text boxes, sticky notes and shapes (15.4, 15.4.2).
- **Tape:** custom colours and patterns (15.5), 12 widths (16.8.1).
- **Laser:** tail or no tail, custom colours (15.4.3, 16.4).
- **Convert images to ink** (15.3.7).
- **Math Conversion** toggle, and handwriting recognition in 23 languages (10.0 Shop add-on).

#### Pages: the Content Manager

From [Content Manager & Bulk Actions](https://support.gingerlabs.com/en-us/articles/16300226-content-manager-and-bulk-actions):
- Opened from a page icon at the top right. Shows **All Pages** thumbnails, with filters for **Bookmarks** and **Notes** (annotated pages only), and a grid view toggle.
- **Each thumbnail has a visible ⋯ button** with: Add Page (after this one), Cut, Copy (paste into another note), Create Template (from this page), Clear Page, Delete Page. PDF pages also get Rotate and Copy Background.
- **Bulk:** tap Select, tap pages (or Select All), then Copy, Duplicate or more.
- **Reorder:** hold a thumbnail and drag. Since 16.8.1, moving a page carries its typed text with it.
- **Views:** a default note view of **Seamless** (continuous) or **Single page**, plus Narrow Margins. 16.9 lets you add extra space beside imported PDFs for writing.
- **Templates:** Plain, Rule, Grid, Dot, custom templates, and Scan (camera) as a PDF background.

#### Gestures

- Undo and redo have two configurable schemes: **2-finger tap = undo, 3-finger tap = redo**, or **3-finger swipe left/right**.
- **Pinch to Zoom can be turned off** "to stop pinches from zooming your notes by accident".
- Tap and hold enters Zoom View.
- **4-finger tap = Focus Mode.** In 16.7 (July 2026) Focus Mode got a draggable pill.
- **Left-edge swipe** inside a note can be set to open the Note Switcher or go back to the library (16.5, June 2026). Notability treats the edge as its own gesture and lets the user choose what it does.
- 14.1.2 (Aug 2023) *removed* a two-finger gesture that showed the ruler, because it caused accidents.

#### Documents and media

- PDF import and annotation. Import from PowerPoint and spreadsheets.
- PDF outlines, up to 3 levels (16.1.3, 16.3).
- Outline from typed headers (16.4).
- Bulk import of whole folders (16.9).
- Up to 10 photos at once (16.5.2).
- **Audio:** "Record lectures and meetings with Audio Recording; Note Replay automatically syncs recordings with ink." In the help centre's words: during playback, tap a word, sketch or photo to hear what was being said. Live Transcript and AI "Smart Notes" come from recordings.
- 16.8.1 added **code blocks** (started by typing three backticks) and **block quotes** (started by `> `). Notability is borrowing Markdown habits.

#### Organisation, linking, AI

- Library with folders. In 16.0 "subjects and dividers have become folders". Nested folders are browsable (16.9.1). Note covers (16.9).
- Handwriting search.
- Shareable note links.
- **Version History** with restore (16.5.3, Notability Cloud).
- Learn panel: quizzes, flashcards with spaced repetition (16.9.1), Chat with your Notes, Study Timer.
- A settings article is titled "Connect Notability to Claude, ChatGPT, and Other AI Apps". I saw only its title.
- No links between notes, pages or regions appear in the help pages I read (**unverified absence**).

#### Sync, export, business

- iCloud sync or Notability Cloud. Live Collaboration and Shared Libraries (16.0, Mar 2026).
- Export via the Options menu.
- Pricing: one-time "Classic" purchase returned in 16.6.1 (July 2026) after years of subscription only.

#### What users say (r/notabilityapp, ranked by how often it appears in search results)

1. **Data loss and sync failures.** This dominates. Titles include "Notability just updated and wiped out all of the 3+ years of notes", "I just lost the note I was working on", "Notes specifically not syncing", "Lost all notes after disabling iCloud backup" ([search set](https://www.reddit.com/r/notabilityapp/comments/1wbx4xf/notability_just_updated_and_wiped_out_all_of_the/)).
2. **Subscription changes locking features**, for example "iCloud sync is locked behind a subscription" ([2026 review thread](https://www.reddit.com/r/notabilityapp/comments/1t54tz4/a_review_of_notability_in_2026_only_use_if_you_do/)). Long-time one-time buyers are confused about what they own.
3. **Latency regressions** ("The latency has increased").
4. **Weak computer access.** The 2026 review is titled "Only use if you do not want to use your computer".
5. Loved: audio sync to ink (Note Replay), simplicity, the seamless page view.

**For Inkweave:** plain files in the user's own vault answer complaints 1 and 2 directly. Reassuring sync and safety messages are worth real effort.

---

### 1.2 Samsung Notes (One UI 7, 8 and 8.5; Galaxy Tab S11 Ultra)

The official help pages are dated May to June 2026. The toolbar description comes from the user's own screen recordings as summarised in `PLAN-v1.md` §0.7, which is primary evidence for this exact device.

#### Toolbar

- A slim dark strip, centred, with small white line icons. The highlighter icon is yellow and the laser green.
- **Order:** text mode | pen, highlighter, eraser, lasso, auto-fix | **3 recent colour dots**, thickness bar | undo, redo | clean up, handwriting help, S Pen to text, tape, laser, change style, easy writing pad, auto-fix shapes, lock canvas | more. "Customise toolbar" reorders tools by drag.
- The Insert (+) button sits at the top right: Image, PDF, voice recording and more ([features page](https://www.samsung.com/us/support/answer/ANS10001384/)).
- **Toolbar add-ons** in Settings, for example **Neat shapes**, which polishes hand-drawn shapes automatically ([Samsung Insights, Mar 2025](https://insights.samsung.com/2025/03/27/10-tips-for-increased-productivity-with-samsung-notes/)).
- **Favourites:** tap the star in the pen selector ([same source](https://insights.samsung.com/2025/03/27/10-tips-for-increased-productivity-with-samsung-notes/)).
- A frequent complaint is that **only 3 colour slots** fit on the toolbar ([r/GalaxyTab](https://www.reddit.com/r/GalaxyTab/comments/t7uegk/any_way_to_add_more_than_3_colors_in_the_samsung/); [Samsung Community](https://r2.community.samsung.com/t5/Tablets/Samsung-Notes-improvement-needed/m-p/14166970)).

#### Popovers

From the recordings in `PLAN-v1.md` and from [S Pen handwriting functions](https://www.samsung.com/us/support/answer/ANS10003634/).

**Pen card**, compact and dark:
- Head: pen settings, a favourite star, minimise and close.
- Five upright pen drawings (fountain, calligraphy, ballpoint, pencil, marker). The chosen one is raised.
- A `− dotted slider +` with the value on the thumb. The pencil adds a "Variable opacity" slider.
- Line pills: solid, pressure, dashed, dotted.
- A "Straighten lines" switch.
- Colour dots, an eyedropper, a palette grid, and page dots for more palettes.

**Highlighter card:** chisel and marker tips, size and opacity, Straighten lines (on by default), "Adjust thickness to text".

**Eraser card** ("Handwriting eraser"):
- Stroke eraser or Area eraser, with a size slider.
- **Erase highlighter only**, Erase tape only.
- **Erase all handwriting.**

Samsung's own note: "Even when using a small area eraser, you may not be able to precisely erase the intended handwriting."

**Selection mode** (double-tap the lasso icon):
- Lasso or Rectangle, and **Include partially selected objects**.
- Actions: Cut, Copy, Delete, Change style (colour and thickness).
- The ⋮ menu adds: Convert to text, **Align handwriting** (straightens lines of writing into neat paragraphs), Move forward, Move backward.
- Drag to move. Corners resize.

**Clean up handwriting** (a pen-with-wand icon): Align handwriting, Convert to text (drag arrows to choose the range), Copy. **Handwriting help** adds guidelines and corrects letter shapes. It works with the pen, not the highlighter.

**Side button:** hold it while hovering for the eraser, release to return to the previous tool. Holding it while tapping or dragging also erases.

#### Pages

From [Organize notes and PDFs, dated 2026-06-15](https://www.samsung.com/us/support/answer/ANS10004548/) and [Features and settings](https://www.samsung.com/us/support/answer/ANS10001384/):
- **The note style is chosen at creation:** **Individual pages** (fixed separators, page count visible) or **Infinite scrolling page**, then a Layout and **Scroll direction**. The style also decides how imported PDFs display.
- **Templates:** twelve page templates, plus custom templates from the Gallery. Templates can't be applied to notes imported from a PDF. A default background colour can be set.
- **Orientation lock:** a landscape note can't take portrait PDFs or pages, and the reverse.
- **Sort pages** is a separate menu mode ([Samsung Insights](https://insights.samsung.com/2025/03/27/10-tips-for-increased-productivity-with-samsung-notes/)). Third-party guides and Reddit say it appears only in Individual-pages style (**unverified**, [r/galaxynote10](https://www.reddit.com/r/galaxynote10/comments/lpghxc/how_to_get_the_sort_pages_option_for_pdfs/)).

#### Gestures

- Pinch to zoom.
- Pen versus finger is set by S Pen-only modes.
- **Samsung's own warning:** "When Pen mode is selected, the S Pen may not be recognized in the Edge panel area." Samsung yields the Edge panel handle to the OS.
- System-wide there is **"Block gestures with S Pen"** (Settings › Display › Navigation bar › Swipe gestures › More options). It stops the pen from triggering back and home swipes, and it works on One UI 7 ([Samsung troubleshooting](https://www.samsung.com/us/support/troubleshoot/TSG10003236/); [XDA](https://xdaforums.com/t/how-to-set-what-gestures-are-blocked-with-the-s-pen.4707166/)).

#### Documents, AI, organisation

- PDF import: hold "Create note" and choose Import PDF, or use Insert › PDF. Since One UI 8.5, My Files opens PDFs in its own viewer by default.
- Images, camera, **voice recordings with a Transcript Assist** speech-to-text view inside the note. The transcript can be dragged elsewhere ([Note Assist](https://www.samsung.com/us/support/answer/ANS10000941/)).
- Galaxy AI Note Assist: auto format, summarise, translate (including whole PDFs), sticky memos, **Math Solver**. The math solver reached phones in One UI 8.5 (**unverified**, Reddit title).
- **Action icons:** phone numbers, emails, URLs and equations in handwriting become tappable icons. This is entity detection on ink, and the closest any app gets to "links in handwriting".
- Folders and **subfolders with colours**, favourites, pin favourites, locked notes, sort by title or date, search.
- Export as Samsung Notes file, PDF, Word, PowerPoint, image or text. Sync through Samsung Cloud and optionally to Microsoft OneNote. Add a note to the Home screen or as a reminder.

#### What users say (r/GalaxyTab, Samsung Community)

1. Too few colour slots on the bar, and colours not nested under each tool.
2. Locked into the Samsung ecosystem. Sync only through Samsung Cloud or OneNote. Desktop app limited to Galaxy Books (**partly unverified**).
3. PDF page sorting and orientation limits.
4. A resting hand scrolls the page, hence "Lock canvas" (from the user's recordings).
5. Loved: the S Pen button eraser, how fast it feels, "erase highlighter only", neat shapes, the pen cards.

---

### 1.3 GoodNotes 6 (redesigned UI, 2025)

Platforms: iPad, iPhone, Mac, Android, Windows, web.

#### Layout

From [Improved User Interface](https://support.goodnotes.com/hc/en-us/articles/13682253498767-Improved-User-Interface):
- **Document Tabs Bar:** open documents as tabs, plus a way back to the Library.
- **Navigation Bar, left section:** Sidebar (pages and special content such as audio transcripts), Search, Goodnotes AI, View Mode (Edit or Read-only).
- **Navigation Bar, middle section (the toolbar):**
  1. **Lasso.** It is always first and can't be moved or hidden.
  2. **Tools**, with an overflow that keeps the last-used tool on the top-level bar.
  3. **Accessories:** Audio Recording (fixed), Zoom Window, Time Keeper, Ruler.
  4. **Active Tool Menu:** a floating secondary bar with the active tool's options, **draggable to any of the four screen edges**. Tapping Writing Tools hides it.
- **Navigation Bar, right section:** Add Page, Share & Export, More.

#### Customisation

From [Customize the toolbar](https://support.goodnotes.com/hc/en-us/articles/8900755183631-Customize-the-toolbar):
- A red − hides a tool and a green + shows it again. Long-press and drag reorders.
- Reset to the default layout.
- Undo and redo can sit on the left or the right.
- It applies to all notebooks. There are no presets, and the Apple Pencil quick toolbar can't be customised.
- Users have asked for any tool to sit anywhere ([feedback forum](https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes-apple/suggestions/50583833--toolbar-support-customization)).

#### Sticky and non-sticky tools

This is a clever model:
- Lasso, the writing tools, eraser, tape and laser stay selected.
- Images, Elements, Shapes, Sticky Notes and Textbox **revert to Lasso after one use**, because an inserted item usually needs editing next. A text box enters typing straight away.
- **Universal Object Menu:** selecting anything (a finger tap, or finishing a lasso) pops a context menu above it at once, with no extra tap.
- Quick Selection: tap a different object to switch to it without deselecting first.

#### Lasso

From [Lasso Tool](https://support.goodnotes.com/hc/en-us/articles/7353695644175-Select-Move-and-Edit-Content-With-the-Lasso-Tool):
- Freehand or rectangular.
- An **"Included in Selection"** filter for the content types the lasso picks up.
- **Circle to Lasso:** with the *pen*, draw a circle, lift, then touch and hold it until it turns into a dotted selection. No tool switch.
- **Alignment guides** while moving: dashed for centres, solid for edges. They can be turned off.
- Rotation handle. Option/Alt scales from the centre. Shift keeps proportions.
- Object Menu: cut, copy, duplicate, delete, arrange, resize, rotate, recolour, screenshot, create an Element, ask AI. For handwriting: **convert to text or maths, edit as text**.
- Moving a selection across pages is supported.

#### Pages

- Sidebar thumbnails.
- **Reorder:** touch and hold a thumbnail until it lifts. **Add more pages with other fingers while holding**, then drag them all ([Reorder pages](https://support.goodnotes.com/hc/en-us/articles/7353718659343-Reorder-Pages-in-a-Goodnotes-Document)).
- Add Page in the nav bar, which can also import files as pages.
- Outlines: More › Add Page to Outline ([Outlines](https://support.goodnotes.com/hc/en-us/articles/7353757101071-Create-and-manage-document-outlines)).

#### Gestures

From [Undo/Redo gestures](https://support.goodnotes.com/hc/en-us/articles/14069931315983-Quick-gestures-for-Undo-and-Redo) and [Zoom](https://support.goodnotes.com/hc/en-us/articles/6554036735631-Zoom-pan-and-scroll-through-pages-in-Goodnotes):
- **Undo: double tap with two fingers. Redo: double tap with three fingers.** A double tap is less accident-prone than a single tap.
- There is **no in-app toggle** to turn tap gestures off. The advice is to put your palm down first, then write.
- On Windows the 3-finger double tap clashes with the system's "Three- and four-finger touch gestures". The fix is to turn the system feature off. Some Android builds clash in the same way.
- Pinch zoom, and double-tap to zoom.

#### Linking

- Links from **typed text only**, to a website or to a page in a notebook or whiteboard.
- **Not from handwriting, not to a location on a page**, not from images.
- Links survive flattened-PDF export.

#### Documents and organisation

- Audio recording with transcripts in the sidebar.
- Imported PDF hyperlinks work (hold the link, or use read-only mode).
- Collaboration by share link. Elements (stickers), tape, laser, Time Keeper.

#### What users say (r/GoodNotes)

1. **Bugs, crashes and lag after updates**, especially on older iPads: "GoodNotes 6 is getting worse and worse", "Is This the End of Goodnotes?" ([thread](https://www.reddit.com/r/GoodNotes/comments/1o3oi9v/is_this_the_end_of_goodnotes/)).
2. **Monetisation and upselling:** "victim of corporate greed: unethical marketing" ([thread](https://www.reddit.com/r/GoodNotes/comments/1oghmb1/goodnotes_has_become_yet_another_victim_of/)).
3. **UI churn:** the lasso position, the text tool's formatting ([thread](https://www.reddit.com/r/GoodNotes/comments/1om4poe/i_am_rage_switching_from_goodnotes/); [lasso suggestion](https://www.reddit.com/r/GoodNotes/comments/1occyfr/suggestion_move_the_lasso_tool_to_the_writing/)).
4. **Huge file sizes**, and a table of contents that can't nest ([rant](https://www.reddit.com/r/GoodNotes/comments/165faqp/a_rant_on_goodnotes_6/)).
5. Loved: pen feel, the polished pen and highlighter, the template ecosystem.

---

### 1.4 Noteshelf 3 (brief)

Sources: [noteshelf.net](https://www.noteshelf.net/), [Favorites toolbar help](https://noteshelf-support.fluidtouch.biz/hc/en-us/articles/360060909814-Favorites-Toolbar-How-to-add-rearrange-and-delete-favorites), and a [2026 review](https://paperlike.com/blogs/paperlikers-insights/noteshelf-review). Details beyond the titles are **unverified**.
- A fully customisable toolbar.
- A **Favorites toolbar** where pen presets are added, rearranged and deleted.
- Lasso described as "the most important after the pen".
- AI to summarise, translate and email handwritten notes.
- Custom templates, audio recording.

It is Notability-like, with a stronger favourites bar.

### 1.5 OneNote (inking, brief)

Source: [Take handwritten notes](https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/take-handwritten-notes-in-onenote).
- A Draw tab in the ribbon. **Lasso Select, then Ink to Text.**
- **Ink to Math** with Math Assistant ([Math Assistant](https://support.microsoft.com/en-us/education/onenote/create-math-equations-using-ink-or-text-with-math-assistant-in-onenote)).
- **Ink Replay:** strokes play back in order.
- A free, infinite page that mixes typed paragraphs and ink. This is the model the Obsidian forum asker wanted ("something like how OneNote works").
- Pages sit inside sections inside notebooks. Links to pages and paragraphs exist (general knowledge, **unverified** here).
- Complaints seen: Ink to Text failing on new iPads ([Q&A](https://learn.microsoft.com/en-ca/answers/questions/5840398/onenote-ios-ipados-ink-to-text-not-working-on-ipad)).

### 1.6 Apple Notes and Freeform (brief)

From [Notes on iPad](https://support.apple.com/guide/ipad/add-drawings-and-handwriting-ipada87a6078/ipados), [Use Notes](https://support.apple.com/en-us/118442) and the [iPadOS 18 newsroom](https://www.apple.com/newsroom/2024/06/ipados-18-introduces-powerful-intelligence-features-and-apps-for-apple-pencil/):
- **Smart Script** refines handwriting as you write. You can add space, scratch out, and paste typed text in your own handwriting, and the paragraph reflows.
- **Math Notes** solves written expressions in your handwriting.
- **Handwriting search.**
- **Links between notes:** type `>>` and a title. This is the only mainstream notes app with note-to-note links, but they come from typed text.
- Collapsible headings.

Freeform is an infinite canvas for boards (general knowledge).

**Lesson:** Apple treats handwriting as text that reflows. That sets the bar for "insert space" and for scratch-out.

### 1.7 Obsidian handwriting plugins and approaches

| Plugin | Where the ink lives | Model | Notes |
| --- | --- | --- | --- |
| **Ink** ([plugin](https://community.obsidian.md/plugins/ink), [repo](https://github.com/daledesilva/obsidian_ink)) | Separate files embedded between paragraphs | tldraw canvas per embed | About 1.4k stars, still 0.x, about 3 years old. Licence CC BY-NC-ND, so no forks (per [forum](https://forum.obsidian.md/t/which-plugin-is-the-best-for-freehand-stylus-annotations-within-a-note/118217)) |
| **Handwriting** ([plugin](https://community.obsidian.md/plugins/handwriting)) | `.handwriting/` sidecar JSON per note, plus a `handwriting-page-id` frontmatter line | Transparent overlay over the live editor, OneNote-style | About 22k downloads, released Aug 2026, fast-moving (1.4.18 within 3 weeks) |
| **Excalidraw** | `.excalidraw.md` files, embedded with `![[...]]` | Diagram canvas with freedraw | About 7.6k stars, mature. Pen-versus-pan bugs ([#2201](https://github.com/zsviczian/obsidian-excalidraw-plugin/issues/2201)) |
| Handwritten Notes, Ink-Annotation, Xournalpp | PDF or external files | Notebook or annotation | Smaller. Some need an external editor ([overview](https://www.handwritingocr.com/blog/handwritten-notes-in-obsidian)) |
| A native iPad companion app (beta) | `.inkd` files in the vault, ink saved into PDFs as standard annotations | Separate app | [forum, 2026](https://forum.obsidian.md/t/i-built-a-native-ipad-app-for-apple-pencil-handwriting-in-your-obsidian-vault-free-beta/119236) |

**Handwriting plugin features worth noting:**
- Movable toolbar with auto-hide and **nine dock positions**.
- **Insert space**, which moves both ink and text.
- **Attach ink to text**: lassoed ink follows a paragraph when it reflows.
- Snip a lasso selection to a PNG with a link.
- Ten snap shapes, with resize and rotate while still holding after the snap.
- Per-note paper or infinite canvas, plus page guides.
- Ink colours that adapt to the theme (black shown white in dark mode), set separately for notes, flattened PDFs and exports.
- A keyboard button that turns pen input off so a tap places the caret.
- Ink on slides.
- A Boox (e-ink) mode.
- Hotkey commands for presets.

**Android side button:** "android's side button lacks the functionality required for hold to erase … you have to hover and click the side button to switch to eraser mode". On iPad, it tells users to turn off Scribble.

**Ink plugin complaints** (open issues, [list](https://github.com/daledesilva/obsidian_ink/issues), Dec 2026):
- Lag on e-readers (#76, 40 comments, the most discussed).
- Drawing jitter (#230), "pen became wonky after updating" (#219).
- Palm rejection (#177).
- Samsung S Pen button (#216), Wacom eraser regression on Windows (#193).
- iPhone stylus (#235), iPad Scribble conflict (#218).
- Ability to turn off pressure sensitivity for a fixed width (#201).
- Straight lines and shapes (#226).
- Paste from clipboard (#173), render embedded images (#225), keep grid background (#217).
- Selection tool doesn't scroll (#208).
- Self-hosted transcription such as Ollama (#233).

**Obsidian-level problems:**
- No setting to turn off the sidebar swipes on mobile. There are feature requests ([96806](https://forum.obsidian.md/t/settings-to-disable-the-swipe-left-right-action/96806), "Allow plugins to control swipe actions" 110074) and a community workaround that patches `trigger("swipe")` ([106627](https://forum.obsidian.md/t/disable-opening-the-left-and-right-sidebars-on-mobile-via-swipe/106627)).
- Side-button events aren't exposed reliably on Android ([122610](https://forum.obsidian.md/t/android-expose-stylus-side-button-events-to-community-plugins-s-pen-including-mid-stroke-presses/122610)). The poster's workaround is a Shizuku service that reads the Linux input device and streams it over a WebSocket.

---

## Part 2. Comparison table

Legend: ✔ yes · ◐ partial or limited · ✖ no · ? not verified. The Inkweave column reflects 0.8.0 per `PLAN-v1.md`.

| Feature | Notability | Samsung Notes | GoodNotes 6 | Noteshelf 3 | OneNote | Apple Notes | Ink (Obs.) | Handwriting (Obs.) | **Inkweave 0.8** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Movable or dockable toolbar | ✔ | ◐ (fixed strip) | ◐ (active-tool menu to any edge) | ✔ | ✖ ribbon | ◐ | ? | ✔ 9 spots | ✔ 4 edges |
| Reorder or hide tools | ✔ drag, hidden tray | ✔ customise toolbar | ✔ (lasso fixed) | ✔ | ✖ | ✖ | ✖ | ◐ | ◐ show/hide, no drag |
| Duplicate a tool with its own preset | ✔ | ✖ | ✖ | ? | ✖ | ✖ | ✖ | ◐ presets 1–4 | ✖ |
| Favourites bar | ✔ (8, since 10.0) | ◐ star | ✖ | ✔ | ✖ | ✖ | ✖ | ✔ | ◐ in panel |
| Pen kinds (fountain, pencil, calligraphy, marker) | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ◐ | ◐ | ✔ |
| Dashed and dotted lines | ✔ | ✔ | ? | ? | ✖ | ✖ | ✖ | ✖ | ✔ |
| Hold to shape, straight line | ✔ (+ arrows, curves) | ✔ neat shapes | ✔ | ✔ | ◐ | ✔ | ✖ (#226) | ✔ 10 shapes | ✔ (no arrows) |
| Ink fill | ✔ (Cloud) | ✖ | ? | ? | ✖ | ✖ | ✖ | ✖ | ✖ |
| Eraser modes (partial, whole, highlighter only, erase all) | ◐ partial and whole | ✔ all | ✔ | ✔ | ✔ | ✔ | ◐ | ◐ 2 modes | ✔ |
| Lasso: freehand and rectangle | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Selection filter or include-partial | ? | ✔ partial | ✔ type filter | ? | ✖ | ✖ | ✖ | ✖ | ✔ partial |
| Circle to lasso with the pen | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Alignment guides | ✔ snap guides | ✖ | ✔ | ? | ✖ | ✖ | ✖ | ✖ | ✖ |
| Insert space, reflow | ✖ | ✖ | ✖ | ✖ | ✔ | ✔ Smart Script | ✖ | ✔ | ✖ |
| Tape (hide and reveal) | ✔ | ✔ | ✔ | ? | ✖ | ✖ | ✖ | ✖ | ✖ |
| Laser pointer | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✔ |
| Ruler | ✔ angles | ✖ | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ |
| Zoom window or writing pad | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Page thumbnails with per-page menu | ✔ ⋯ per thumb | ◐ sort mode | ✔ | ✔ | ✔ page list | n/a | ✖ | ◐ | ✔ (jump, reorder, delete, duplicate) |
| Bulk page actions | ✔ Select | ? | ✔ multi-finger drag | ? | ✔ | n/a | ✖ | ✖ | ✖ |
| Bookmarks or annotated-pages filter | ✔ | ✖ | ✔ outline | ? | ✖ | ✖ | ✖ | ✖ | ✖ |
| Seamless vs single page, scroll direction | ✔ | ✔ | ✔ | ✔ | infinite | inline | per-embed infinite | ✔ | ✔ (no infinite) |
| Page templates and custom templates | ✔ (create from a page) | ✔ (+ Gallery) | ✔ | ✔ | ◐ | ✖ | ◐ grid | ◐ 3 papers | ◐ paper types |
| PDF annotate | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ | ✔ (+ text highlight) | ✔ (+ text snap, quote) |
| PDF outline or TOC | ✔ (3 levels) | ✖ | ✔ outlines | ? | ✖ | ✖ | ✖ | ✖ | ✔ Contents tab |
| Audio recording | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✔ (no sync) |
| **Audio synced to ink** | ✔ Note Replay | ✖ | ✔ | ? | ◐ | ✖ | ✖ | ✖ | ✖ |
| Transcript | ✔ live | ✔ | ✔ | ? | ✔ | ✔ | ✖ | ✖ | ✖ |
| Handwriting search | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ (deferred) |
| Handwriting to text | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ | ✔ (Claude API) |
| Maths to LaTeX or solver | ✔ conversion | ✔ solver | ✔ | ? | ✔ | ✔ Math Notes | ✖ | ✖ | ✔ LaTeX (no on-page render) |
| Links between notes | ✖ (share links) | ✖ | ◐ typed text to page | ? | ✔ | ✔ `>>` | ✖ | ✖ | ✔ region → note |
| **Links from handwriting** | ✖ | ◐ action icons | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ◐ lasso → link |
| **Link to a spot on a page** | ✖ | ✖ | ✖ | ✖ | ◐ paragraph | ✖ | ✖ | ✖ | ✔ `^iw-` block |
| Embed ink elsewhere | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ inline | ◐ snip PNG | ✔ region SVG |
| Tags | ✖ | ✖ | ✖ | ? | ✔ | ✔ | via note | via note | via note |
| Version history | ✔ (Cloud) | ✖ | ? | ? | ✔ | ✖ | via vault | via vault | via vault, git, File recovery |
| Plain open files | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ◐ | ◐ sidecar JSON | ✔ Markdown + SVG |
| Works without the app or plugin | PDF export | export | export | export | ✖ | ✖ | ◐ | text stays, ink hidden | ✔ SVG previews render |

---

## Part 3. Recommendations for Inkweave (ranked)

Ranking principle: first fix whatever stops the user writing on the S11 Ultra (the binding constraint). Next comes what no rival has: ink in the knowledge graph. Then parity with the features users miss most. Effort: S is under a day, M is a few days, L is a week or more. "Obsidian tie-in" names the Obsidian feature that makes the item better than in a standalone app.

### Tier A: writing must never be interrupted on the tablet

1. **Edge-swipe guard inside the ink view.** Pen strokes must never open Obsidian's sidebars. While the ink view is active, hook Obsidian's swipe the way the community workaround does (patch `trigger` on `app.workspace`, `rootSplit` and the leaf, and drop `"swipe"` events with `direction === "x"`). Drop the swipe only when the gesture began on the canvas with a pen, or when Lock canvas is on. Fingers starting in an outer gutter of about 20 px still open sidebars. Restore the hook on unload, using the same "only if outermost" discipline as `setViewState`. *Why:* no setting exists ([106627](https://forum.obsidian.md/t/disable-opening-the-left-and-right-sidebars-on-mobile-via-swipe/106627)), users complain on Android and iOS, and Notability made its left-edge swipe configurable (16.5). *Effort:* S. *Tie-in:* it keeps sidebar swipes for fingers. *Risk:* undocumented API. Guard it with an Obsidian check.
2. **Side-button strategy that matches Android.** Detect at runtime whether `buttons & 2` arrives while touching (pen probe). If it does, use hold-to-erase. If not, fall back to **hover + click to toggle the eraser**, the Handwriting plugin's approach, and show a status pill. Add a one-time tablet tip covering Samsung's Air Command (it took the hover press in recording B) and **Block gestures with S Pen**. *Why:* the device feedback and the [forum request](https://forum.obsidian.md/t/android-expose-stylus-side-button-events-to-community-plugins-s-pen-including-mid-stroke-presses/122610). *Effort:* S. The exact Air Command setting name needs checking on the device.
3. **Pressure curve and fixed-width option.** In a live session, normal writing peaked at a pressure of 0.19–0.50. Offer a curve (gamma, or "light, normal, firm") and a "constant width" switch per pen. *Why:* the device data, and Ink issue #201. *Effort:* S.
4. **Gesture safety settings,** following Notability's: undo as a tap or a **double tap** (GoodNotes' choice, fewer accidents), or off. A pinch-zoom on/off switch. A 4-finger tap for focus mode (recommendation 22). *Why:* GoodNotes users can't turn gestures off and must "put the palm down first", and Notability offers these switches. *Effort:* S.

### Tier B: ink in the knowledge graph (the differentiator)

5. **Searchable handwriting written into the Markdown.** In the background, or on demand per page, recognise each page or region and store the transcript as text in the generated section, for example `- [[Target]] ![[r.svg]] ^iw-r` followed by an indented transcript line, or a `%%`-hidden line. Obsidian search, Omnisearch, **unlinked mentions** and quick switcher previews then find handwriting. Support a local or self-hosted engine as well as the Claude provider (Ink issue #233 asks for Ollama). *Why:* every rival has handwriting search, and Inkweave has none yet. *Effort:* M. **Check:** whether Obsidian search matches text inside `%% %%` comments (I believe it does, **unverified**). If not, use a visible callout folded by default.
6. **Handwritten headings become Markdown headings.** Lasso a line, choose "Make heading H1–H3", and Inkweave writes `## <transcript> ^iw-r` into the generated section. The Outline pane, `[[Notebook#Heading]]` links, the quick switcher's heading search and the page panel's Contents tab all show the notebook's structure. *Why:* Notability 16.4 builds an outline from headers, and GoodNotes users ask for nested tables of contents. *Effort:* S–M.
7. **Handwritten `[[links]]`.** Write `[[`word`]]` or circle a word and hold. Recognition offers a fuzzy match against vault note names, plus "create note". It becomes a region link exactly like today's lasso → link, so backlinks and the graph pick it up. *Why:* no app links from handwriting (GoodNotes says so explicitly). Inkweave already has the region-link plumbing. *Effort:* M.
8. **Handwritten `#tags`.** A `#word` written on the page, or "Tag" in the lasso menu, adds `#tag` on the region line, and optionally in frontmatter `tags`. The tag pane, tag search and Bases filters see it. *Effort:* S.
9. **Handwritten tasks.** A drawn box followed by text becomes `- [ ] <transcript> [[Notebook#^iw-r]]` in the note. Tasks and Bases list it with a link back to the exact spot on the page. Ticking it in Markdown draws a tick on the page (one-way at first). *Why:* Samsung's "Action icons" turn handwritten entities into actions, and this does the same with Obsidian's own task system. *Effort:* M.
10. **Page and region anchors everywhere.** Give every page a stable `^iw-p<id>` anchor. Add "Copy link to page", "Copy link to selection" and "Copy embed" to the lasso and thumbnail menus. Hovering a `[[Notebook#^iw-…]]` link shows the region SVG through Page preview. *Why:* "link to a location on a page" is impossible in GoodNotes. *Effort:* S.
11. **Extract selection to a new note.** Lasso, choose "New note from selection": create a note containing the region embed and its transcript, and link it from the source region. That backlink is the round trip. *Why:* it brings Obsidian's Note composer to ink, and Atomic and Zettelkasten users want it. *Effort:* S.
12. **Send selection or page to Canvas.** Add a file node with `subpath: "#^iw-r"` to an open or new `.canvas`, so handwriting sits beside notes on a board. *Why:* nobody else turns ink into a whiteboard card. JSON Canvas file nodes support `subpath` (**check** that Canvas renders a block-ref subpath of an SVG-embedding line nicely). *Effort:* S–M.
13. **A notebook library built on Bases.** Write properties (`cover`, `course`, `pages`, `updated`, `pdf`, `audio`) and ship an optional `Notebooks.base` with a card view that uses `cover` as the image. The result looks like Notability's library and covers (16.9), built from Obsidian's own pieces. *Effort:* S–M. **Check** that Bases card views take an image from a property on 1.9+ (**unverified**).
14. **Daily page.** A "Today's page" command adds a dated page to a chosen journal notebook and links it from the daily note (`![[Journal#^iw-p…]]`). *Effort:* S.
15. **Tape with spaced repetition.** A tape tool for hide and reveal, as in Notability, GoodNotes and Samsung. Each taped region can write a flashcard line (`front :: ![[region.svg]]`, or the Spaced Repetition plugin's format) so it joins review. *Why:* Notability 16.9.1 added flashcards with spaced repetition, and Samsung has "Erase tape only". *Effort:* M (format change).

### Tier C: parity users notice

16. **Audio synced to ink (Note Replay).** Stamp each stroke with its offset from the recording start (the recording is already saved). Playback greys out ink not yet written and lights it up as it arrives. Tapping a stroke seeks the audio. Store the transcript as Markdown under the audio embed so search sees it. *Why:* Notability's signature feature, also in GoodNotes, and in `PLAN-v1.md`'s deferred list. *Effort:* M–L (format change: a time field on stroke lines).
17. **Page manager parity.**
    - A **visible ⋯ on every thumbnail** (Add after, Duplicate, Copy to another notebook, Clear, Delete, Make template, Bookmark).
    - A **Select** mode for bulk actions.
    - Filters for Bookmarked and Annotated pages.
    - Long-press drag as an accelerator.
    - Undo toasts instead of confirm dialogs.

    *Why:* Notability's Content Manager is the clearest touch design studied. *Effort:* M.
18. **Drag to reorder the toolbar, with a hidden-tools tray and an overflow order.** Overflow goes from the right in a fixed order (Notability keeps page access on the bar longest). Allow a second copy of the pen, highlighter or lasso with its own preset. *Why:* Notability, GoodNotes and Samsung all have it, and it is deferred in the plan. *Effort:* M.
19. **Floating favourites bar.** Up to 8 presets in a small bar that can be docked or hidden, separate from the main strip. It also solves Samsung's "only 3 colours" complaint. *Effort:* S–M (favourites exist already, this only surfaces them).
20. **Zoom writing pad.** A magnified strip at the bottom that auto-advances (Samsung's easy writing pad, Notability's Zoom View, GoodNotes' Zoom Window). *Why:* the user asked for it. *Effort:* M.
21. **Insert space.** Drag a line down to push everything below it. *Why:* Handwriting plugin, Apple Smart Script. *Effort:* S–M.
22. **Focus mode.** Hide Obsidian's chrome (ribbon, tab bar, status bar, sidebars) while writing, with a small pill to leave it. A 4-finger tap toggles it. *Why:* Notability 16.7. It also reduces edge conflicts. *Effort:* S.
23. **Circle to lasso.** With the pen, circle some ink and hold: a selection appears. This must not fight hold-to-shape. Rule: if the closed loop surrounds existing ink, offer a two-button chip, "Select" or "Shape". *Why:* GoodNotes. *Effort:* S–M.
24. **More shapes, and ink fill.** Arrows and curves (Notability 10.0, and missing from Inkweave). Hold inside a closed shape to fill it. *Effort:* M.
25. **Alignment guides and a selection filter.** Centre and edge guides while moving. "Include: ink, highlighter, pictures". *Why:* GoodNotes. *Effort:* S–M.
26. **Text boxes and sticky notes on pages.** Typed text on the page is the prerequisite for typed links on the page, the way GoodNotes does it. *Effort:* M (format change, deferred in the plan).
27. **Render maths on the page.** Show recognised LaTeX as a clean overlay on the page, with the `$$…$$` kept in Markdown for search. Later, an optional solver (Samsung Math Solver, Apple Math Notes, OneNote Math Assistant). *Effort:* M–L.
28. **Page templates from any page.** "Make template from this page" (Notability), plus Cornell and planner papers. Templates are stored as notebooks in a templates folder so they sync. *Effort:* M.
29. **Infinite-canvas pages.** A per-notebook option (Samsung's infinite scrolling, OneNote, the Handwriting plugin). *Effort:* L. It touches layout, thumbnails and export.
30. **Export.** Flatten to PDF keeping links (GoodNotes keeps them in flattened PDFs) and to SVG or PNG per page. Ink colours adapt to the theme on export (the Handwriting plugin's three colour settings). *Effort:* M.
31. **Safety and sync messages.** The biggest complaint across the category is lost notes. Show "Saved · in your vault" and a conflict banner when the three-way merge ran. Add an "Earlier versions" entry that points to Obsidian's File recovery or git. *Effort:* S. *Why:* Notability's version history (16.5.3), and the Reddit evidence.
32. **Ruler with angle readout.** *Effort:* M. Low priority.
33. **Mirror and lock objects.** Notability 15.4. *Effort:* S each. Low priority.

### Knowledge-graph ideas worth prototyping (speculative)

- **Graph colouring for handwritten links.** Region links are ordinary links, so graph groups can colour notebooks by the `inkweave: notebook` property. Pages don't become nodes, because the graph shows files, not headings. That is fine: headings (6) and anchors (10) give finer jumps.
- **"Mentioned in your handwriting."** Once transcripts exist (5), Obsidian's unlinked mentions will show notebooks that mention a note by name. Add a one-tap "Link it" that turns the mention into a region link.
- **Backlinks panel inside the ink view.** Pins on page regions that other notes link to, like a heat-map, so you can see which parts of a lecture are cited elsewhere.
- **Embed a live region.** It already works through the SVG. Add a "Open at region" click-through from the embed, which needs a post-processor in Reading view.
- **Properties from handwriting.** Lasso "Due 12 Jan" and choose "Set property → due", which writes frontmatter.
- **Semantic map of a lecture.** Each heading region is a Canvas card, built automatically from (6) plus (12).

## Part 4. Touch and tablet pitfalls inside a host app

**Edge swipes (Obsidian).** Obsidian mobile opens the left and right sidebars with a one-finger horizontal swipe from *anywhere*, not just the edge. Users on Android report text selection turning into sidebar swipes ([89889](https://forum.obsidian.md/t/disable-sidebars-on-android-mobile/89889)). iOS users ask for lower sensitivity ([90544](https://forum.obsidian.md/t/ios-reduce-sensitivity-of-swipe-to-open-sidebar-gesture/90544)). There is no setting. The community fix patches the workspace's `trigger` and drops `"swipe"` events. Two-finger horizontal swipes navigate back and forward ("remove `data.points === 1`" turns those off too). What Inkweave should do:
- (a) Swallow swipes that begin on the canvas while a pen is in use, or always when Lock canvas is on.
- (b) Stop propagation of `touchstart` and `pointerdown` from the canvas, and keep `touch-action: none` on it.
- (c) Leave a gutter of about 20 px at both edges where finger swipes still work.
- (d) Long-pressing ⋮ in the header still opens the right sidebar ([tip](https://forum.obsidian.md/t/disable-opening-the-left-and-right-sidebars-on-mobile-via-swipe/106627)). Mention it in help.
- (e) Write a tablet check that starts a pen stroke 5 px from each edge and asserts no sidebar opens.

**Edge swipes (Android and Samsung).**
- Android's back gesture comes in from the left and right edges. A WebView plugin can't set gesture-exclusion rectangles, because that needs Obsidian's native layer.
- Samsung's **Block gestures with S Pen** setting stops the pen from triggering navigation gestures ([Samsung](https://www.samsung.com/us/support/troubleshoot/TSG10003236/)). Recommend it in onboarding.
- Samsung Notes itself says the S Pen "may not be recognized in the Edge panel area". Advise moving or hiding the Edge panel handle, and don't put toolbar targets under it.
- Notability turns the left edge into a chosen app action (16.5). Inkweave can't: Obsidian owns the edge.

**Side button and hover.**
- Air Command opens on a button press while hovering (seen on the device). Samsung's "hold the button to erase" works inside Samsung Notes because the OS gives it the event.
- Plugins on Android can't rely on mid-stroke button state ([forum](https://forum.obsidian.md/t/android-expose-stylus-side-button-events-to-community-plugins-s-pen-including-mid-stroke-presses/122610)).
- The Handwriting plugin settled on "hover-click toggles the eraser". See recommendation 2. Also remember the CLAUDE.md gotcha: a touch with the button held arrives as `button=2, buttons=2`, so contact is tracked with pointerdown and pointerup.

**Multi-finger gestures.**
- Notability: a single 2- or 3-finger tap, or 3-finger swipes, configurable.
- GoodNotes: double taps, no off switch, and conflicts with Windows and Android 3- and 4-finger system gestures.
- Notability removed a 2-finger ruler gesture after accidents.

Lesson: make undo and redo gestures optional and configurable, and prefer a double tap when palms are a problem.

**Palms and resting hands.**
- Inkweave treats touches within 400 ms of a pen event as palms.
- Samsung adds Lock canvas because a resting hand scrolls the page. Notability has a Palm Detection setting. Ink has an open "Better palm rejection" issue.
- Keep auto pen mode, where fingers navigate once a pen has been seen, and Lock canvas. Consider a "palm area" learnt from contact size if the WebView reports `width` and `height` (pen probe).

**Sliders and panels.** Dragging a slider must not scroll or swipe Obsidian. That is fixed in 0.5 by stopping propagation; keep it in tablet checks. Obsidian's `.is-tablet button` padding breaks round buttons; the fix is already in `styles.css`.

**Keyboard and caret.** On a pen-first surface, a tap can't both draw and place the caret. The Handwriting plugin has a "keyboard button" that turns pen input off. Inkweave shows the Markdown above the pages (F), so make sure a finger tap there opens the keyboard and a pen tap writes.

**iPad.** Turn off Scribble, or iOS draws its own ink and scratch-out deletes strokes (Handwriting plugin note, Ink #218).

**How the apps expose page management on touch:**
- **Notability:** a ⋯ button on each thumbnail, visible without a long-press. Select mode for bulk actions. Hold and drag to reorder. Filters for Bookmarks and annotated Notes. Add Page inserts after the chosen page.
- **GoodNotes:** a sidebar of thumbnails. Hold until the thumbnail lifts, then drag. Gather more pages with *other fingers* while holding. Add Page lives in the nav bar, with file import as pages.
- **Samsung:** a separate "Sort pages" mode from the ⋮ menu (only in Individual-pages style, **unverified**). Add a page by pulling past the end, which Inkweave already has.

Recommendation: a visible ⋯ per thumbnail as the main path, long-press drag as the accelerator, a Select mode for bulk, a "+" between thumbnails and after the last one, and an undo toast after deletes (no modal). Make every target at least 44 px. Obsidian's tablet button padding will otherwise distort small circular targets.

---

## Part 5. What to skip (or defer indefinitely)

- **AI study suites** (Notability Learn quizzes and chat, GoodNotes AI, Samsung summarise and translate). They are costly, off-mission, and Obsidian's AI plugins already cover them. Keep only recognition, which feeds search and links.
- **Stickers, GIFs, shops and themed skins.** Low value, and the commodity race the founder brief warns against.
- **Real-time collaboration** (Notability Business, GoodNotes share links). Obsidian has no real-time layer. Union merges and git suffice.
- **Image generation** (Image Playground and Image Wand).
- **Live pressure-dependent textures beyond pencil.** Diminishing returns.

## Sources (all accessed 2026-12-14)

- **Notability:**
  - [Getting started](https://support.gingerlabs.com/en-us/articles/16300108-getting-started-with-notability)
  - [Customize toolbox](https://support.gingerlabs.com/en-us/articles/16300068-customize-your-toolbox)
  - [Settings & gestures](https://support.gingerlabs.com/en-us/articles/16300218-settings-appearances-tools-gestures)
  - [Content Manager](https://support.gingerlabs.com/en-us/articles/16300226-content-manager-and-bulk-actions)
  - [App update history](https://support.gingerlabs.com/en-us/articles/16300220-app-update-history)
  - [10.0 blog](https://blog.notability.com/post/our-biggest-release-in-10-years-notability-10-0)
- **Samsung:**
  - [S Pen handwriting functions](https://www.samsung.com/us/support/answer/ANS10003634/)
  - [Organize notes and PDFs](https://www.samsung.com/us/support/answer/ANS10004548/)
  - [Features and settings](https://www.samsung.com/us/support/answer/ANS10001384/)
  - [Note Assist](https://www.samsung.com/us/support/answer/ANS10000941/)
  - [S Pen not recognised / Block gestures](https://www.samsung.com/us/support/troubleshoot/TSG10003236/)
  - [Samsung Insights tips](https://insights.samsung.com/2025/03/27/10-tips-for-increased-productivity-with-samsung-notes/)
- **GoodNotes:**
  - [Customize toolbar](https://support.goodnotes.com/hc/en-us/articles/8900755183631-Customize-the-toolbar)
  - [Improved UI](https://support.goodnotes.com/hc/en-us/articles/13682253498767-Improved-User-Interface)
  - [Lasso](https://support.goodnotes.com/hc/en-us/articles/7353695644175-Select-Move-and-Edit-Content-With-the-Lasso-Tool)
  - [Undo gestures](https://support.goodnotes.com/hc/en-us/articles/14069931315983-Quick-gestures-for-Undo-and-Redo)
  - [Reorder pages](https://support.goodnotes.com/hc/en-us/articles/7353718659343-Reorder-Pages-in-a-Goodnotes-Document)
  - [Links](https://support.goodnotes.com/hc/en-us/articles/7353743248143-Create-external-and-internal-links)
  - [Outlines](https://support.goodnotes.com/hc/en-us/articles/7353757101071-Create-and-manage-document-outlines)
- **Others:**
  - [OneNote handwriting](https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/take-handwritten-notes-in-onenote)
  - [OneNote Math Assistant](https://support.microsoft.com/en-us/education/onenote/create-math-equations-using-ink-or-text-with-math-assistant-in-onenote)
  - [Apple Notes on iPad](https://support.apple.com/guide/ipad/add-drawings-and-handwriting-ipada87a6078/ipados)
  - [Apple Notes links](https://support.apple.com/en-us/118442)
  - [Noteshelf favourites](https://noteshelf-support.fluidtouch.biz/hc/en-us/articles/360060909814-Favorites-Toolbar-How-to-add-rearrange-and-delete-favorites)
- **Obsidian:**
  - [Handwriting plugin](https://community.obsidian.md/plugins/handwriting)
  - [Ink plugin](https://community.obsidian.md/plugins/ink)
  - [Ink issues](https://github.com/daledesilva/obsidian_ink/issues)
  - Forum threads [118217](https://forum.obsidian.md/t/which-plugin-is-the-best-for-freehand-stylus-annotations-within-a-note/118217), [122610](https://forum.obsidian.md/t/android-expose-stylus-side-button-events-to-community-plugins-s-pen-including-mid-stroke-presses/122610), [106627](https://forum.obsidian.md/t/disable-opening-the-left-and-right-sidebars-on-mobile-via-swipe/106627), [89889](https://forum.obsidian.md/t/disable-sidebars-on-android-mobile/89889)
  - [Excalidraw #2201](https://github.com/zsviczian/obsidian-excalidraw-plugin/issues/2201)
- **Reddit (titles and excerpts only; full threads not readable by the fetcher):** r/notabilityapp, r/GoodNotes, r/GalaxyTab threads linked inline.
