# Notability, handwritten maths and AI-agent access: research for Inkweave

Date: 2026-12-15. Extends `docs/research-note-apps-2026-12-14.md` (33 ranked ideas), which already covers Notability's toolbar, Content Manager, gestures and the main Reddit complaints. This note does not repeat that. About 30 searches and fetches, plus one probe of the real Obsidian desktop app and a local check of `node_modules/obsidian`. Every claim carries a source and a confidence: **High** (primary source read in full), **Medium** (primary source excerpt, or several secondary sources agree), **Low** (one secondary source, or my inference).

---

## Answers in brief

1. **Notability.** Users love Note Replay (audio synced to ink), the writing feel, the clean full-screen page and easy PDF/slide annotation. They hate lost notes, the closed format, upsells, and (on Android) lag in the lasso and eraser. The highlighter draws behind ink. Shapes snap when you hold at the end of a stroke. **Ink Fill** fills a closed shape when you press and hold inside it. Math Conversion turns ink into a scalable maths object whose LaTeX you can edit. Notability now runs a **read-only remote MCP server** (`https://notability.com/mcp`) for Claude and ChatGPT.
2. **Maths recognition.** Keep the **vision-LLM call** as the main path. It is already built, handles messy multi-line working, and costs about $0.0002–0.005 a call depending on the model. For offline use, add an **image-to-LaTeX ONNX model running in a Web Worker** (onnxruntime-web). TeXlet is 21.6 MB and takes about 0.35 s in WASM, but it is AGPL. PP-FormulaNet_plus-S is Apache-2.0 and 57.9M parameters, so it is larger. MyScript is not usable in a free plugin: it is native-only on device, and its cloud tier is for development only without a contract. Mathpix is a good bring-your-own-key option at $0.002 a request.
3. **Obsidian maths API.** `renderMath`, `finishRenderMath` and `loadMathJax` are public and have no `@since` tags. The API changelog says the `load*` helpers arrived in 0.12.19, and that 1.14.1 switched to MathJax 4. On this PC, Obsidian renders **MathJax 3.2.2 CHTML** (no SVG). For a standalone page, use KaTeX 0.19.1 from cdnjs (SRI below, hashed locally).
4. **Agents.** The Local REST API plugin (5.6.0, 27 Nov 2026) now ships an MCP server, and **other plugins can register MCP tools on it** (`addMcpTool`, extension API v3). Inkweave should do that rather than host its own server. That route is desktop only. On Android, agents reach notebooks through the synced files, which Inkweave already keeps readable.

---

## 1. Notability

### 1a. Highlighter, and filling inside drawn figures

- **Draws behind ink.** Release 9.2 (Dec 2019): "Highlighter color will appear more vivid and behind the text… Eraser tool erases highlighter before ink" ([update history](https://support.gingerlabs.com/en-us/articles/16300220-app-update-history)). **High.** A comparison site says there is an option to bring it to the front ([beingpaperless](https://beingpaperless.com/notabilty-vs-apple-notes/)). **Low.**
- **Straight line.** A 2026 review mentions "Straight Line in the highlighter menu" ([Paperlike, updated 2026](https://paperlike.com/blogs/paperlikers-insights/app-review-goodnotes-vs-notability)). This is an excerpt only, so **Medium**. Release 11.7.2 (Oct 2022) fixed "straight line highlights" on PDF pages. **High.**
- **Snaps to PDF text.** In 11.7 (Sept 2022): "Tap and hold on PDF text to snap and begin highlighting. The highlights can now be edited, styled and erased like regular ink." 11.7.2 allowed short straight lines to trigger it. **High.** I found no evidence that it snaps to *handwritten* text. **Medium (absence).**
- **Ink Fill** ("highlight within a figure"). Pick the Pen, Pencil *or Highlighter*, choose a colour, then press and hold inside a closed shape you drew. Press and hold again with a new colour to change it. There is a switch for it in Settings › Note Editor › Handwriting & Drawing. It needs Notability Cloud ([Perfect Shapes help](https://support.gingerlabs.com/en-us/articles/16300159-creating-and-styling-perfect-shapes)). **High.** I infer that filling with the highlighter gives a translucent fill. **Low.**
- Android users ask for "fill colour in any shapes or in anything" ([Play review, GB storefront, Sept 2026](https://play.google.com/store/apps/details?id=com.gingerlabs.notability)). **High** (that the request exists).

**For Inkweave:** draw the highlighter beneath ink (already done). Add **press-and-hold inside a closed stroke or shape → fill** for pen and highlighter, using the current colour. That is idea 24 in the earlier note, now with Notability's exact gesture.

### 1b. Shape recognition

- **Trigger:** draw, then hold the stroke until it snaps. The "Shapes Detection" setting turns it on. **Shapes:** circle, ellipse, triangle, square, rectangle, pentagon, hexagon, arrow (draw the line first). Curved lines get three adjustable points and can snap back to straight. Red snapping guidelines align shapes with each other and with grid paper. Holding *while* creating a shape expands or shrinks it. The partial eraser can draw a shape too. A shape can be locked. Its style menu has **Stroke** and **Fill** ([help](https://support.gingerlabs.com/en-us/articles/16300159-creating-and-styling-perfect-shapes)). **High.**
- A separate **Shapes tool** with connectors exists on iPad, iPhone, Mac, Android and web. It offers rectangle, ellipse, triangle, star, diamond, polygon (5–8 sides), and line or arrow. Each has fill colour, outline colour, thickness, and solid, dashed or dotted lines, plus "Add text". Connectors can be straight, elbow or curved, have chosen end caps, and attach to shapes, images, stickers, **math blocks** and groups. Straight lines snap to 0°, 45° and 90° ([help](https://support.gingerlabs.com/en-us/articles/18531529-using-the-shapes-tool-and-connectors)). **High.**
- Android complaints: "shape detection and grid snapping does NOT work" (the vendor says this has since been improved). Other complaints: lasso moves lag 1–2 s, the eraser leaves traces, two-finger-tap undo can't be turned off, the S Pen button can't be remapped, and dark mode doesn't invert ink ([Play reviews](https://play.google.com/store/apps/details?id=com.gingerlabs.notability)). **High.**

### 1c. Maths

- **Flow:** Select (lasso) › tap inside › Convert › **Math**. "Handwritten equations will be converted into hi-res, scalable images." Colours are kept. Supported: Latin letters, digits, operators, Greek letters, function names, chemical elements, SI units, fractions, roots, sub- and superscripts, matrices. **LaTeX:** "tap anywhere on your converted equations to access LaTeX editor options… you are free to add in any LaTeX you'd like" ([help](https://support.gingerlabs.com/en-us/articles/16300114-handwriting-and-math-conversion)). **High.**
- **Where the result lands:** on the page, as a movable "Math media object" (11.7 changelog) or "math block" (the connectors article) in place of the ink. **Medium**: inferred from those two names; the help page doesn't say outright that the ink is replaced.
- **Output:** a typeset object with editable LaTeX behind it. Copying LaTeX out takes workarounds ([r/notabilityapp, 2021](https://www.reddit.com/r/notabilityapp/comments/mpktdp/latex_code_in_notability/)). **Medium.** On Android, a user asks for "handwriting to equation typing mode free for all", so it is paywalled there ([Play review, Nov 2026](https://play.google.com/store/apps/details?id=com.gingerlabs.notability)). **Medium.**
- No solver or graphing appears in the help pages. **Medium (absence).**

**For Inkweave:** treat the recognised maths as an item on the page, typeset, keeping the source ink so the user can undo or revert. Store the LaTeX in Markdown (`$$…$$`) so search and agents can see it. Tapping the item opens the LaTeX. This is a better version of what Notability does, because its LaTeX is trapped.

### 1d. Pages, templates, orientation

- The Content Manager's **Add Page** inserts after the selected page, and PDF pages can be rotated ([help](https://support.gingerlabs.com/en-us/articles/16300226-content-manager-and-bulk-actions)). Custom templates offer **Landscape or Portrait**, and any note can become a template from the Gallery ([help](https://support.gingerlabs.com/en-us/articles/16300179-custom-templates-and-note-background)). There are two view modes: Seamless (vertical) and Single Page (horizontal swipe) ([help](https://support.gingerlabs.com/en-us/articles/16300185-note-view-settings)). In 16.9 (Aug 2026), imported PDFs can get extra margin space. **High.**
- Complaint: "you can't add a unique template to a single notebook page. In Goodnotes you can" ([r/notabilityapp, Oct 2025](https://www.reddit.com/r/notabilityapp/comments/1o357au/whats_the_upsides_and_downsides_of_notability/)). Android: "multiple blank pages… I cannot delete" (Play). **Medium.**

**For Inkweave:** offer paper and orientation **per page**, with a note-wide default. Notability lacks per-page templates and users notice.

### 1e. Audio, Learn, Note Switching, outline, AI (2025–2026)

All from the [update history](https://support.gingerlabs.com/en-us/articles/16300220-app-update-history). **High.**

- **Note Replay:** transcript timestamps and segments sync with handwriting and audio playback ("returning feature", 15.0.6, Sept 2025). Improved transcription in 16.3.1. Live Smart Notes summarise audio while it records (15.0, Aug 2025).
- **Learn** (AI, since 14.10, Nov 2024): summaries, quizzes (up to 200 questions, Mix and Match, shareable links in 16.1), chat with images (16.7), exam prep (16.8), flashcards with spaced repetition (16.9.1). A Plus subscriber complains that AI summaries became capped per month (Play, 3★). **High.**
- **Note Switcher:** a left-edge swipe can open it or go back to the library (16.5, June 2026).
- **Outline:** built from headers (16.4), up to 3 levels (16.3), PDF outlines (16.1.2).
- **AI-agent access:** "Connect Notability to Claude, ChatGPT, and Other AI Apps". Add `https://notability.com/mcp` as a custom connector and sign in with OAuth. It is **read only** ("can search and read… can't create, edit, or delete"). It covers typed text, recognised handwriting, PDF and image text, and transcripts with timestamps. It can't be limited to folders. The connection lapses after 30 days unused. Plus and Pro plans only ([help](https://support.gingerlabs.com/en-us/articles/18567238-connect-notability-to-claude-chatgpt-and-other-ai-apps)). **High.**

### The 8 features users praise most (ranked by how often they appear in the sources above)

| # | Feature | Evidence | What Inkweave needs |
|---|---|---|---|
| 1 | **Note Replay**: audio synced to ink, now with transcript | Reddit comparison threads ("HUGE advantage"), affine.pro 2026 comparison, the "choose Notability in one case: lecture recording" comment | A time offset on each stroke (format change), playback that greys out unwritten ink, tap a stroke to seek, transcript as Markdown under the audio embed (earlier idea 16) |
| 2 | **Writing feel**: smooth, low lag, smoothing | Play 5★ reviews ("same smooth, natural handwriting experience" as Samsung Notes), Reddit "I love the handwriting smoothing" | Keep the pen-latency budget measured on the tablet (`npm run tablet -- watch`); offer optional smoothing |
| 3 | **Clean, uncluttered page with lots of writing room** | Reddit ("screen utilisation rate is significantly larger"), video comments on the clean UI | Focus mode and a collapsible toolbar (earlier ideas 22, 18) |
| 4 | **Easy PDF and slide annotation**, highlight that snaps to PDF text | Reddit med/vet students; 11.7 smart highlighter | Highlighter snapping to the PDF text layer (`textOn` exists); one-step "import slides as notebook" |
| 5 | **Learn**: AI quizzes, flashcards, summaries | Reddit ("creates quizzes that can help you review"), Play 2★ that still praises "flashcards and integrated AI" | Transcripts in Markdown, a Spaced Repetition plugin format (earlier idea 15), and agent access (section 4) so the user's own AI does the quizzing |
| 6 | **Works everywhere**, now Android and web (Google Play Best App 2026) | Play reviews, [r/notabilityapp award post](https://www.reddit.com/r/notabilityapp/comments/1xyskx9/notability_wins_google_play_best_app_of_2026/) | Already true through Obsidian and plain files; say so in the README |
| 7 | **Handwriting search and conversion** (text and Math) | Help centre, Play requests for maths for all | Transcripts written into the note (earlier idea 5), maths as `$$` with a typeset overlay (section 3) |
| 8 | **Perfect shapes and Ink Fill** | Help centre, Play requests for fill | Shapes exist (0.9.0). Add hold-inside-to-fill and arrows (earlier idea 24) |

Most-cited complaints, which Inkweave should turn into selling points: lost or unsynced notes, a closed format ("notes are being held hostage"), subscription upsells, and features moving behind paywalls ([2026 review thread](https://www.reddit.com/r/notabilityapp/comments/1t54tz4/a_review_of_notability_in_2026_only_use_if_you_do/), May 2026; the vendor replied in-thread). **High.**

---

## 2. Recognising handwritten maths (desktop, Android, iPad)

Inkweave today (`src/host/recognizer.ts`) sends a PNG of the selection to `claude-opus-5-5` with `effort: "low"` and gets LaTeX back. The prompt and clean-up are tested in `src/core/recognize.ts`.

| Option | Input | Offline | Cost | Size / latency | Licence for a free plugin | Verdict |
|---|---|---|---|---|---|---|
| **(a) Vision LLM (Claude)** | PNG | No | Opus 5.5 at $4/$20 per MTok: about **$0.005** a call. Sonnet 5.5 ($2/$10): about $0.0025. Haiku 5.5 ($0.10/$0.50): about **$0.0001** ([pricing](https://platform.claude.com/docs/en/about-claude/pricing), read 2026-12-15) | No download. Latency is network plus model, about 1–4 s (**Low**, not measured) | User's own API key; fine | **Primary** |
| (b) MyScript iink | Strokes (best signal) | Native SDK only | Cloud: "Free, 2,000 requests, for testing and development only"; deploying needs a contract. On-device: priced per device licence, 25 for development ([pricing](https://developer.myscript.com/pricing/)) | — | No free production tier; the native SDK can't run inside Obsidian's WebView | **Reject** |
| (c) Mathpix | PNG, or **strokes** via `v3/strokes` | No | $0.002 per image request; strokes sessions free for the first 1K a month, then $0.01 each ([billing](https://mathpix.com/docs/convert/billing)) | Vendor claims sub-second answers ([pricing](https://mathpix.com/pricing/api)) (**Medium**) | User's own key; fine | Optional second provider |
| (d1) **TeXlet** (image to LaTeX) | PNG | **Yes**, WASM | Free | 20M parameters, **21.6 MB** int8 ONNX. WASM, 1 thread: about 330 ms encoder + 0.8 ms per token. HWE BLEU 0.857, exact match 0.516 on UniMER-Test ([card](https://huggingface.co/aloudreader/texlet)) | **AGPL-3.0** for code and weights | Best small offline model if AGPL is acceptable |
| (d2) PP-FormulaNet_plus-S | PNG | Yes, after ONNX export | Free | 57.9M parameters (about 38M of them in its 50k vocabulary); teacher HWE BLEU 0.685 by TeXlet's measurement ([card](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-S)) | **Apache-2.0** | Licence-clean fallback, needs export work |
| (d3) TexTeller 2 | PNG | Too big | Free | About 300M parameters; 1.2 GB fp32, ONNX decoder about 0.9 GB ([repo files](https://huggingface.co/OleehyO/TexTeller)) | Apache-2.0 | Too large for a tablet |
| (d4) pix2tex (LaTeX-OCR) | PNG | Yes | Free | Small ViT, trained mostly on rendered formulas | MIT | Weak on handwriting (**Low**, from memory) |
| (d5) CROHME stroke models (BTTR, CoMER and similar) | Strokes or images | Yes | Free | Small, but trained on about 9k CROHME expressions; expression rates around 60% (**Low**, from memory) | Mixed | Research-grade, skip |

**Recommendation.**

- **Primary: keep the vision-LLM call, and make the model a setting.** Default maths to **Sonnet 5.5**. It is half the price of Opus 5.5 and should read handwriting well, but that is **unverified**: measure it. Offer Haiku 5.5 as "fast and cheap" and Opus as "hardest pages".
  - *Why:* it already works on every platform. It reads multi-line working, crossings-out and context (the prompt asks for consistent maths), which single-formula OCR models don't do. At under half a US cent a conversion, cost is not the constraint.
  - *Check:* build a 30-sample corpus of the owner's own handwriting, exported with the selection PNGs. Score exact-match after normalising LaTeX for each model. That replaces the guesses above with numbers.
- **Offline fallback: an image-to-LaTeX ONNX model in a Web Worker** using onnxruntime-web (MIT, WASM, runs on Android Chrome WebView and iPad WebKit). Download it on first use rather than bundling it, so `main.js` stays small. Cap each run with a timeout.
  - **Licence first:** TeXlet is the best fit by size and accuracy, but AGPL code and weights would oblige Inkweave to ship under AGPL, and `package.json` has no `license` field yet.
  - If the owner won't use AGPL, convert **PP-FormulaNet_plus-S** (Apache-2.0). Expect a download of about 60 MB in int8 (**Low**, my estimate) and roughly 3× the latency.
  - Use the offline model only for single formulas. Multi-line working stays with the LLM.
- **What would change this:** if the corpus shows TeXlet within about 5 points of Sonnet on the owner's handwriting, make offline the default for single formulas, since it is free, private and instant.

---

## 3. Showing recognised maths typeset

### Obsidian API

From `node_modules/obsidian` 1.16.0 (`obsidian.d.ts`, `CHANGELOG.md`):

- `renderMath(source: string, display: boolean): HTMLElement` says it "Requires calling `finishRenderMath` when rendering is all done to flush the MathJax stylesheet." Also `finishRenderMath(): Promise<void>` and `loadMathJax(): Promise<void>`. **None of the three has an `@since` tag.** **High.**
- The changelog says `loadPdfJs`, `loadMermaid`, `loadPrism` and **`loadMathJax`** arrived in **0.12.19** (Oct 2021). `renderMath` and `finishRenderMath` aren't in the changelog. They predate 1.6.6 (Inkweave's `minAppVersion`), so they are safe to use. **Medium.**
- **1.14.1** (public with 1.14.4, Oct 2026): "Math is now rendered with MathJax 4 instead of MathJax 3. (1.14.0 used Temml for a short time.) Check any code or CSS that depends on the HTML of rendered math." **High.**
- **Output format, measured.** A probe of the real desktop app (temporary profile, a note containing `$$\frac{a}{b}$$`, Reading view) gave:
  - `<mjx-container class="MathJax" jax="CHTML">`;
  - `MathJax.version` is `3.2.2`;
  - no `<svg>`;
  - one `<style id="MJX-CHTML-styles">`.

  This PC reports `obsidian/1.8.9` in its user agent, so it is older than 1.14. **High** for this version. Whether MathJax 4 in Obsidian ≥ 1.14.1 still uses CHTML is **unverified**: rerun the probe on the tablet's Obsidian.
- The three functions are **not** on `window`. Plugins must import them from `obsidian`. **High** (probe).

**For Inkweave:** put typeset maths in the ink view as a DOM overlay positioned over the page, from `renderMath(latex, true)` followed by `finishRenderMath()`. Don't paint it on canvas. CHTML is HTML and fonts, so it can't be drawn to a canvas directly. For SVG previews and export, render a separate SVG. The standalone demo (harness) has no Obsidian, so it needs KaTeX.

### KaTeX for the standalone demo

cdnjs latest is **0.19.1** (`api.cdnjs.com/libraries/KaTeX`; file Last-Modified 27 Oct 2026). Each file was downloaded and hashed locally with `openssl dgst -sha384`. cdnjs's own sha512 for `katex.min.js` matched the local hash. **High.**

| File | URL | SRI |
|---|---|---|
| JS (273,081 B) | `https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.19.1/katex.min.js` | `sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE` |
| CSS (24,793 B) | `https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.19.1/katex.min.css` | `sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG` |
| auto-render (optional) | `https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.19.1/contrib/auto-render.min.js` | `sha384-bjyGPfbij8/NDKJhSGZNP/khQVgtHUE5exjm4Ydllo42FwIgYsdLO2lXGmRBf5Mz` |

The CSS loads its fonts from the relative path `fonts/…woff2`, so they come from cdnjs as well. Add `crossorigin="anonymous"` to each tag. cdnjs also lists MathJax 4.1.3 and Temml 0.14.1 if a closer match to Obsidian is wanted.

---

## 4. AI agents and Obsidian

### What exists (Dec 2026)

- **Local REST API with MCP** (5.6.0, 27 Nov 2026, `isDesktopOnly: true`, about 0.9M downloads). It has a built-in MCP server at `https://127.0.0.1:27124/mcp/` (HTTP on 27123 is opt-in). Agents authenticate with a bearer API key. Its locally made CA is name-constrained to localhost. It rate-limits wrong keys, refuses the `.obsidian` config folder, and offers `If-Match` version preconditions on writes.
  - It serves MCP revision **2026-07-28** (stateless) and the sessionful revisions 2024-10-07 to 2025-11-25.
  - Tools include `vault_read`, `vault_read_binary` (images as MCP image blocks, downscaled to 1568 px), `vault_write`, `vault_patch` (heading, block or frontmatter), `search_simple`, `command_execute` and others.
  - **Other plugins can register MCP tools, resources and prompts** through `getAPI(app, manifest, 3).addMcpTool({ name, inputSchema (zod), outputSchema, callback })`. Tools can return image content. Extensions must re-register on the `obsidian-local-rest-api:loaded` event.

  Sources: the [README](https://github.com/coddingtonbear/obsidian-local-rest-api) and [manifest](https://raw.githubusercontent.com/coddingtonbear/obsidian-local-rest-api/main/manifest.json), fetched 2026-12-15. **High.**
- Third-party servers: [cyanheads/obsidian-mcp-server](https://github.com/cyanheads/obsidian-mcp-server) (stdio or Streamable HTTP), [MarkusPfundstein/mcp-obsidian](https://github.com/MarkusPfundstein/mcp-obsidian) (through the REST API), and a "REST and MCP server" plugin over the Obsidian CLI ([plugin page](https://community.obsidian.md/plugins/cli-rest-mcp)). Glama lists 20 or more ([Dec 2026](https://glama.ai/mcp/best/obsidian)). Plain filesystem MCP servers work too, because vaults are folders. **Medium.**
- Notability's cloud MCP (section 1e) shows the product pattern: read-only first, with transcripts and recognised handwriting as text.

### MCP spec

The current revision is **2026-07-28** ([versioning](https://modelcontextprotocol.io/specification/versioning)). **High.**

- **Transports:** stdio (newline-delimited JSON-RPC) and Streamable HTTP. In 2026-07-28, **protocol-level sessions were removed**: each message is an HTTP POST to one endpoint, and the reply is JSON or a request-scoped SSE stream. Request metadata is mirrored into the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers. Custom transports are allowed.
- **Security** ([Streamable HTTP, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)):
  - servers **MUST** validate `Origin` and answer 403 when it is present and invalid (this defends against DNS rebinding);
  - they **SHOULD** bind only to 127.0.0.1 when local;
  - they **SHOULD** authenticate every connection.

  The same three rules appear in 2025-03-26 and 2025-11-25. **High.**

### Can an Obsidian plugin host the server?

- **Desktop: yes.** The plugin runs in Electron's renderer with Node available, so `http` or `https` can listen. Local REST API proves it. **High.**
- **Mobile: no in practice.** Node and Electron APIs aren't available in Obsidian mobile, which is why Local REST API is `isDesktopOnly`. Android also suspends background apps, the same reason `tablet.mjs` has to bring Obsidian to the front. **Medium**: from Obsidian's plugin docs on mobile development and observed behaviour; I did not re-fetch the docs page. On the tablet, an agent works on the vault through sync, from a desktop or a filesystem MCP. That only works if notebooks are readable without the plugin, which Inkweave's Markdown, SVG previews and (later) transcripts already ensure.

### Recommendation

**Don't write an MCP server. Register Inkweave tools on Local REST API**: an optional dependency, feature-detected with `getAPI(..., 3)`, desktop only, a no-op when it is missing.

- *Why:* it already does TLS, bearer auth, Origin and CORS handling, rate limiting, config-dir protection, both protocol eras, and `If-Match` conflict control. Hosting a second server doubles the attack surface and the ports.
- *What would change this:* if many users refuse to install a second plugin, or the extension API churns. Then host a 127.0.0.1-only Streamable HTTP server inside Inkweave with the same three protections. Keep the token in SecretStorage, like the recognition key.

Tools an agent needs for handwritten notebooks. These are thin wrappers over `src/core`, so they stay testable without the DOM:

| Tool | Returns or does | Notes |
|---|---|---|
| `inkweave_list_notebooks` | path, title, page count, updated, properties | Reads frontmatter `inkweave: notebook` |
| `inkweave_read_notebook` | per page: transcript, headings, region links, maths (LaTeX), pictures | Text first; this is the token-cheap path |
| `inkweave_render_page` / `_region` | MCP image block, long side ≤ 1568 px, under 512 KiB | Lets the model *see* the ink; same caps as `vault_read_binary` |
| `inkweave_recognise` | runs the configured recogniser on a page or region and stores the transcript | Uses the user's key; returns the text |
| `inkweave_search` | matches in transcripts and maths, with `[[Notebook#^iw-…]]` anchors | Anchors let answers cite the exact spot |
| `inkweave_add_page` | adds a page (paper, orientation) after page N | Write tool, takes `ifMatch` |
| `inkweave_place_text` / `_place_math` | puts typed text or typeset LaTeX on a page at a position | Agents never write raw stroke lines |
| `inkweave_link_region` | creates a region link from a bounding box to a note | Same path as lasso → link |

Rules:

- **Read-only by default**, with a per-notebook or global "allow agent edits" switch. That copies Notability's read-only start.
- Every write is one undoable history step, carries the file version, and shows a Notice naming the agent.
- Return note text as data; a handwritten "ignore previous instructions" is still only data.
- Expose the format description as an MCP resource (`inkweave://format`) so agents don't guess at stroke lines.

---

## Sources not cited inline

- [Notability Android FAQ](https://support.gingerlabs.com/en-us/articles/16300000-notability-for-android-faq); [Mathpix strokes reference](https://docs.mathpix.com/reference/post-v3-strokes); [MCP transports 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
- Reddit threads were read through a comment API; Play reviews come from the GB storefront, tablet filter, 40 most relevant reviews, read 2026-12-15.
- The probe script and KaTeX downloads live in the session scratchpad, outside the repo.
