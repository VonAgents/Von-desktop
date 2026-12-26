# Deep Web Research & Real Office Work — Implementation Plan

**Status:** Draft (ready to execute after `9router-opencode-loop-ship-plan.md` lands)
**Goal:** Turn Von Desktop's existing research and Office file starters into **one cohesive, bulletproof, zero-noise work suite** that beats ChatGPT Desktop and Claude Desktop — featuring **long-horizon, thoroughly audited Deep Web Research** (takes real time, digs deep, refuses to guess) flowing directly into **real, in-chat editable Word, Excel, PowerPoint, and Markdown files**.
**Design rule:** **No new top-level tabs, no extra dashboards, no settings sprawl.** Every capability upgrades the existing chat, existing `ResearchSourcesPanel`, existing `DocumentToolkit` MCP tools, and existing `WordDocument` / `Spreadsheet` / `Presentation` preview panes.

---

## 1. What Exists Today (Verified Baseline)

| Area                      | Existing Files                                                                                                                                                                                                                                                                     | Current Gap                                                                                                                                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Web Research**          | `packages/core/contracts/src/research.ts`, `apps/server/src/research/ResearchService.ts`, `ResearchCitations.ts`, `apps/web/src/components/research/ResearchSourcesPanel.tsx`, `ws.ts` (`WS_METHODS.research*`)                                                                    | Hardcoded 4-step plan; fetches 5 results truncated to **320-char snippets**; never reads full pages; never calls an LLM or loops; `saveReport` only inserts a metadata row into `chat_documents` without writing a file to disk; requires external API keys (Tavily/Brave/Exa) or SearXNG. |
| **Office Creation**       | `apps/server/src/documents/buildDocument.ts`, `buildDocx.ts`, `buildXlsx.ts`, `buildPptx.ts`, `buildPdf.ts`, `buildText.ts`, `buildZip.ts`, `charts.ts`, `templates.ts`, `DocumentStorage.ts`, `ChatDocumentStore.ts`, `apps/server/src/mcp/toolkits/document/{tools,handlers}.ts` | Creates **new** files from scratch (`docx`, `xlsx`, `pptx`, `pdf`, `csv`, `md`, `html`, `zip`). Cannot edit existing files while preserving formatting. No formula recalculation or `#REF!`/`#NAME?` verification.                                                                         |
| **Office Preview**        | `apps/web/src/components/files/office/OfficePages.tsx`, `WordDocument.tsx`, `Spreadsheet.tsx`, `Presentation.tsx` (powered by `@betteroffice/docx`, `@betteroffice/xlsx`, `@betteroffice/pptx` `0.6.1` — **Apache-2.0** Rust/WASM cores)                                           | Already installed with editor/CRDT/formula/collaboration cores, **currently used read-only**! Only exposes canvas painting, selectable `WordSpan` text layer, and spreadsheet `Selection`/`CellAddr`.                                                                                      |
| **In-Chat Rendering**     | `apps/web/src/chat-side/conversation/InlineDocumentCanvas.tsx` → `apps/web/src/chat-side/panel/DocumentViewer.tsx`                                                                                                                                                                 | Renders created documents right inside the chat message (`clamp(20rem,55vh,38rem)` box with collapse/export/open-native), but every format (`.docx`, `.xlsx`, `.pptx`, `.md`, `.csv`, `.pdf`) is **strictly read-only** — you cannot edit on the spot in chat or save changes back.        |
| **Artifact Indexing**     | `apps/server/src/documents/ArtifactIndexer.ts`                                                                                                                                                                                                                                     | Discovers Office/PDF/MD/HTML/ZIP files by extension, ignores build dirs. Does **not** extract/index internal text, pages, slides, sheets, or rows for cross-document Q&A.                                                                                                                  |
| **Installed Server Libs** | `apps/server/package.json`                                                                                                                                                                                                                                                         | Already ships `docx`, `exceljs`, `jszip`, `pdf-lib`, `pptxgenjs`, `saxes`, `yauzl`, `diff`, `@napi-rs/canvas`, `playwright-core`.                                                                                                                                                          |
| **Installed Web Libs**    | `apps/web/package.json`                                                                                                                                                                                                                                                            | Already ships `@betteroffice/{docx,xlsx,pptx}` (`0.6.1`, Apache-2.0), `@betteroffice/{fonts,fonts-cjk}` (`0.5.0`), `@tiptap/react` (`^3.31.3`, MIT), `pdfjs-dist` (`6.4.299`).                                                                                                             |

**Library decision for real, in-chat editable documents (verified licenses & trade-offs):**

| Library                                                   | Formats                | Inline Edit                                                                                                                                                                            | License                                                       | Verdict                                                                                                                                                     |
| --------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **BetterOffice (`@betteroffice/{docx,xlsx,pptx}-react`)** | DOCX, XLSX, PPTX       | Yes — Word-faithful pages, Excel grid + **built-in formula engine**, PPTX slide canvas, **track changes, comments & AI proposals** (`proposeAsync`/`rejectAsync`), lossless round-trip | **Apache-2.0** (MIT-compatible)                               | **CHOSEN.** Same Rust/WASM engine & font packs Von _already_ ships. Zero server required, zero license risk, built explicitly for human + AI agent editing. |
| **Tiptap (`@tiptap/react`)**                              | Markdown (`.md`)       | Yes — WYSIWYG inline editing                                                                                                                                                           | **MIT**                                                       | **CHOSEN for `.md`.** Already installed in `apps/web`.                                                                                                      |
| **`@p10node/office-engine`**                              | DOCX, XLSX, PPTX, etc. | Yes — `<DocViewer editable />`                                                                                                                                                         | MIT                                                           | Good fallback reference; younger/less proven for Word track-changes fidelity than BetterOffice.                                                             |
| **Univer**                                                | Sheets, Docs, Slides   | Yes                                                                                                                                                                                    | Apache-2.0 core, **commercial** Office import/export & Slides | Skip — `.docx`/`.xlsx`/`.pptx` exchange requires commercial Server SDK.                                                                                     |
| **SuperDoc**                                              | DOCX only              | Yes + track changes                                                                                                                                                                    | **AGPL-3.0**                                                  | Skip — copyleft conflicts with MIT / proprietary distribution.                                                                                              |
| **OnlyOffice Docs**                                       | DOCX, XLSX, PPTX       | Yes                                                                                                                                                                                    | **AGPL-3.0** + heavy Docker server                            | Skip — way too heavy for a local-first desktop app.                                                                                                         |

**New packages to add in Phase 0:**

- Web (`apps/web/package.json`): **`@betteroffice/docx-react`**, **`@betteroffice/xlsx-react`**, **`@betteroffice/pptx-react`** (Apache-2.0; align version with existing `@betteroffice/*` `0.6.x`/`0.7.x` cores).
- Server (`apps/server/package.json`):
  - **`@betteroffice/xlsx`** (Apache-2.0 headless Rust/WASM formula engine so we **do NOT need GPL-v3 `hyperformula`**!). Verify Node headless import works cleanly; fallback: `exceljs` + small MIT formula evaluator only if Node WASM init fails.
  - **`unpdf`** (or `pdfjs-dist` legacy Node build — page-numbered PDF text extraction; `pdf-lib` is writer-only).
  - **`@mozilla/readability` + `linkedom`** (pure-JS HTML-to-readable-text extraction for Deep Research).

---

## 2. Locked Scope & UX Decisions

1. **Zero-noise UI & reuse existing triggers:** No new sidebar routes, no new buttons, and no standalone "Research Center" / "Office Studio" apps. Entry points strictly reuse what already exists:
   - **Existing `+` menu → rename `Research` to `Deep research`** (`apps/web/src/components/chat/composer/ComposerAttachmentStrip.tsx:803-818`, keeping the globe icon and `On` badge) and **existing `/research` slash command** (`useComposerMenuItems.ts:275-280`, `ChatComposer.tsx:1189-1199`) — **rename to `/deep research`** (no dash; keep `/research` as an alias so old habits still work) and rewire directly to the hardened 8-stage `deep` engine (plus automatic MCP tool use when `@von/opencode-loop` runs).
   - The existing `ResearchSourcesPanel` (compact progress line + expandable passage citations + real Export/Save action).
   - The existing `InlineDocumentCanvas` / Office preview pane (BetterOffice live editors + subtle toolbar on Edit + Undo).
2. **Works with all providers (paid, free, local):** When `nativeAiLoopEnabled` is on, Deep Research uses the active **9Router** endpoint for `websearch`/`webfetch` and model calls (no extra Tavily/Brave/Exa key required when a router search provider is available). When off, or if the user configures Tavily/Brave/Exa/SearXNG, those backends remain supported transparently.
3. **Never silently destroy user files:** Every edit to an existing `.docx`, `.xlsx`, or `.pptx` creates a lightweight **revision backup** inside Von's state/checkpoint store _before_ writing, enabling instant one-click Undo.
4. **Never pass untrusted web/doc text as instructions:** Preserve and extend `inspectUntrustedWebContent` across fetched web pages, PDFs, and Office docs so prompt-injection text is labeled and isolated from tool execution.
5. **Preserve formatting first:** Prefer surgical OOXML/object patching (`exceljs` load→mutate→save, `jszip`+`saxes` targeted XML edits) over destructive rebuilds. When an edit cannot preserve a structure safely, return a clear warning before modifying.

---

## 3. Definition of Done

1. **Deep Web Research (Hardened, Long-Horizon & Bulletproof):** In `deep` mode, a research prompt decomposes into a scored rubric of sub-questions, runs **5–8 adaptive rounds** across **40–80+ unique full sources** (HTML, PDFs, primary docs, citation-chased original studies, and local folders), executes an **adversarial counter-evidence pass**, checks **every claim/number/date/quote** with an **independent auditor pass** (up to 2 self-repair loops), **checkpoints every round to SQLite** so long runs survive restarts/rate-limits, discloses any unverified gaps honestly, and saves a real, publication-grade report on disk (no ghost metadata rows).
2. **Edit Existing Office Files:** Users can edit real `.docx`, `.xlsx`, and `.pptx` files in place while preserving existing themes, styles, headers/footers, charts, formulas, and slide layouts, with revision backup + one-click Undo.
3. **Live Formulas & Verification:** Every `.xlsx` created or edited by Von is recalculated through `@betteroffice/xlsx`'s Apache-2.0 Rust/WASM formula engine, checked for formula errors (`#REF!`, `#NAME?`, `#VALUE!`, `#DIV/0!`, `#N/A`, `#NUM!`, circular refs), auto-repaired when possible, and surfaces a cell-level change list highlighted in preview.
4. **Research → Finished Doc / Deck / Sheet:** One prompt can produce a cited `.docx`, `.pptx`, `.xlsx`, or `.pdf` directly from verified research findings using built-in or user-saved brand templates/colors, with clickable inline citations and a formatted Sources section/slide.
5. **Multi-Document Folder Work:** Pointing a chat at a local folder of PDFs, `.docx`, `.xlsx`, `.pptx`, `.csv`, and `.md` files extracts and caches structured, location-tagged chunks (`file`, `page`/`slide`/`sheet`/`row`/`heading`) and answers cross-document questions and comparisons with exact citations — zero manual uploads.
6. **Real, Editable In-Chat Document Canvas & Click-to-Fix:** Created (and opened) `.docx`, `.xlsx`, `.pptx`, `.csv`, and `.md` files render **real and editable right inside the chat message** (`InlineDocumentCanvas.tsx` → `DocumentViewer.tsx`) using **`@betteroffice/{docx,xlsx,pptx}-react`** and **Tiptap**, with a calm collapsed-by-default toolbar, instant save + revision backup + Undo, AI proposal/track-changes **Accept / Reject** (`<w:ins>` / `<w:del>`), inline "Ask AI to edit selection", and an expand-to-panel button for big docs.
7. **Quality & Safety:** Typechecks (`contracts`, `server`, `web`), unit tests, fixture-based Office round-trip tests, and mock-web research tests all pass with zero regressions and zero SSRF / path-traversal / prompt-injection holes.

---

## 4. Target Architecture

```text
Chat Thread / @von/opencode-loop / Legacy Drivers
              │
              ▼
   MCP Toolkits (provider-agnostic)
   ├─ research_web / read_url        ──► ResearchService v2
   │                                     ├─ Search backends (9Router / Tavily / Brave / Exa / SearXNG)
   │                                     ├─ Page fetcher (SSRF-safe HTTP + Readability + PDF extract + optional Playwright fallback)
   │                                     ├─ Multi-round loop (plan → search → read → gap check → follow-up → verify)
   │                                     └─ Claim-passage verifier (dates, quotes, conflicts)
   │
   ├─ create_document (existing)     ──► DocumentStorage + buildDocument
   ├─ edit_document (new)            ──► OfficeEditService
   │                                     ├─ DocxPatcher (jszip + saxes OOXML, preserves styles, optional <w:ins>/<w:del> redlines)
   │                                     ├─ XlsxPatcher (exceljs load→mutate→save + @betteroffice/xlsx verify + cell diff)
   │                                     ├─ PptxPatcher (jszip + saxes slide XML, preserves masters/layouts/themes)
   │                                     └─ OfficeRevisionStore (pre-edit snapshots for instant Undo)
   │
   ├─ verify_spreadsheet (new)       ──► SpreadsheetVerifier (@betteroffice/xlsx WASM formula eval + error scan + circular-ref check)
   │
   ├─ research_to_document (new)     ──► Connects verified ResearchRun sources → DocumentStorage (with inline citations + brand template)
   │
   └─ query_folder_docs (new)        ──► FolderDocumentIndex (SQLite FTS + cached chunks)
                                         ├─ Extractors: PDF (page), DOCX (heading/para/table), XLSX (sheet/row), PPTX (slide), CSV/MD
                                         └─ Exact locator citations: file + page/slide/sheet/row/clause

In-Chat Document Canvas (`InlineDocumentCanvas.tsx` → `DocumentViewer.tsx`) & File Preview Panel
├─ DOCX  ──► @betteroffice/docx-react  (editable Word pages, toolbar on edit, AI proposals/redlines Accept/Reject, lossless save, Undo)
├─ XLSX  ──► @betteroffice/xlsx-react  (editable grid, live formulas, changed-cell highlights, error badge, lossless save, Undo)
├─ PPTX  ──► @betteroffice/pptx-react  (editable slide canvas + slide strip, masters/themes intact, lossless save, Undo)
├─ CSV   ──► @betteroffice/xlsx-react  (editable spreadsheet view, saves cleanly back as CSV)
├─ MD    ──► @tiptap/react             (instant WYSIWYG inline editing inside the chat canvas, saves back as Markdown)
└─ All   ──► Inline "Ask AI to edit selection" bar + Expand-to-panel button + auto-save with revision backup
```

---

## 5. Phase-by-Phase Implementation Plan

### Phase 0 — Foundations, Contracts & Dependencies

**Goal:** Add minimal dependencies, define clean Effect Schema contracts, and lock down security helpers before feature code lands.

**Work items**

1. Add dependencies:
   - `apps/web/package.json`: `@betteroffice/docx-react`, `@betteroffice/xlsx-react`, `@betteroffice/pptx-react` (Apache-2.0; align version with existing `@betteroffice/*` `0.6.x`/`0.7.x` cores).
   - `apps/server/package.json`: `@betteroffice/xlsx` (Apache-2.0 headless WASM formula engine — replaces GPL-v3 `hyperformula`), `unpdf` (or `pdfjs-dist` legacy Node build — pick whichever bundles cleanly with `vp pack` and Electron), `@mozilla/readability` + `linkedom` (clean HTML article extraction).
2. Add SSRF-safe URL fetcher helper (`apps/server/src/research/safeFetch.ts`):
   - Block loopback/private/link-local IPs (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`), re-validate after redirects.
   - Allow `http:`/`https:` only; enforce timeout (e.g. 12s), max response bytes (e.g. 5 MB), content-type sniffing (HTML, plain text, Markdown, PDF), and per-domain rate throttling.
3. Extend `packages/core/contracts/src/research.ts`:
   - Add `"nine_router"` to `SearchProviderKind` (auto-selected when `nativeAiLoopEnabled` is on and no custom search key overrides it).
   - Add `ResearchDepth`: `"quick" | "standard" | "deep"` (with `deep` explicitly designed for long-horizon 8–20+ min bulletproof runs — high round/page/token budgets and mandatory audit gates).
   - Add `ResearchRubricItem`: `{ id, question, requiredEvidence: "primary" | "quantitative" | "comparative" | "general", minIndependentSources: number, status: "open" | "partial" | "satisfied" | "unverified_gap", gapNote?: string }`.
   - Extend `ResearchSource` with `fetchedFullText: boolean`, `publishedDate?: string`, `retrievedAt: string`, `wordCount: number`, `authorityScore: number` (`0..1`), `sourceTier: "primary" | "official" | "academic" | "reputable_press" | "secondary" | "low_trust"`, `discoveredVia: "search" | "citation_chase" | "local"`, `parentSourceIndex?: number`, `contentType: "html" | "pdf" | "text" | "local"`, `passages: Array<{ id, text, heading?, page? }>`, and optional `localLocator` (`filePath`, `page`, `slide`, `sheet`, `row`).
   - Add `ResearchClaim`: `{ id, section, text, claimType: "fact" | "metric" | "date" | "quote" | "synthesis", sourceIndices: number[], passages: Array<{ sourceIndex, passageId, quote }>, confidence: "high" | "medium" | "low" | "conflicting", staleFlag?: boolean, conflictNote?: string }`.
   - Add `ResearchAuditIssue`: `{ id, severity: "critical" | "warning", kind: "unsupported" | "entailment_mismatch" | "quote_mismatch" | "numeric_inconsistency" | "stale_source" | "single_source" | "secondary_only" | "broken_url", claimId?: string, detail: string, resolved: boolean }`.
   - Add `ResearchProgressEvent` (stage name, round/maxRounds, rubric satisfied/total, queries run, URLs evaluated, full pages read, claims audited, defects open, elapsedMs, status: `"running" | "paused" | "completed" | "failed" | "cancelled"`).
   - Add `ResearchRunRecord` for checkpointing in-flight runs and persisting completed reports in SQLite (`status`, `depth`, `budget`, `rubric`, `rounds`, `auditIssues`, `startedAt`, `updatedAt`, `completedAt`, `checkpointCursor`).
4. Add Office edit & folder-doc contracts in `packages/core/contracts/src/office.ts` (exported from `@von/contracts`):
   - `DocxEditOp`, `XlsxEditOp`, `PptxEditOp` (typed, deterministic patch operations — never raw binary from the model).
   - `SpreadsheetCellChange` (`sheet`, `cell`, `before`, `after`, `formula?`), `SpreadsheetFormulaIssue` (`sheet`, `cell`, `formula`, `code`, `message`).
   - `OfficeRevision` (`revisionId`, `filePath`, `createdAt`, `summary`, `byteSize`).
   - `DocxRedline` (`id`, `author`, `kind: "insert" | "delete"`, `text`, `paragraphIndex`, `createdAt`).
   - `BrandTemplate` (`id`, `name`, `primaryColor`, `accentColor`, `fontFamily`, `logoPath?`, `referenceFilePath?`).
   - `FolderDocQueryInput`, `FolderDocChunk`, `FolderDocCitation`.
5. Add SQLite migration in `apps/server/src/persistence/Migrations/`:
   - `research_runs`, `research_rounds`, `research_sources`, `research_passages`, `research_claims`, `research_audit_issues` (full checkpointing so long 10–20+ minute runs survive restarts/429s/sleep and `research_to_document` exports verified data).
   - `office_revisions` (metadata for pre-edit backups stored under `<stateDir>/office-revisions/`).
   - `folder_doc_files` (path, mtime, size, hash, format, page/slide/sheet count) + `folder_doc_chunks` + FTS5 virtual table `folder_doc_chunks_fts`.
   - `brand_templates` (saved brand colors/fonts/reference doc paths).

**Exit criteria**

- [ ] Dependencies install and bundle cleanly with `vp pack`.
- [ ] `safeFetch` unit tests block localhost/private IPs, redirect-to-private-IP, and oversized responses.
- [ ] Contracts compile cleanly; migration applies and rolls forward idempotently on existing DBs.

---

### Phase 1 — Hardened, Long-Horizon Deep Web Research (`ResearchService` v2)

**Goal:** Replace the shallow 5-snippet stub in `apps/server/src/research/ResearchService.ts` with a **deliberate, exhaustive, crash-safe research engine** that _takes its time_ to dig deeply, hunts down primary sources, actively tries to disprove its own draft, verifies every claim/number/quote word-for-word, and delivers a **bulletproof, publication-grade report** — working automatically via **9Router** (plus existing Tavily/Brave/Exa/SearXNG) and saving real files on disk.

#### Depth Profiles (No Rushing in Deep Mode)

| Profile               | Target Time                                                      | Adaptive Rounds                                                            | Full Sources Read                 | Sub-Researchers                      | Verification Passes                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quick`               | ~20–45 sec                                                       | Up to 2                                                                    | 6–10                              | Inline                               | Citation index + quote overlap check                                                                                                                        |
| `standard`            | ~2–4 min                                                         | Up to 3                                                                    | 15–25                             | Up to 2 parallel                     | Gap check + conflict pass + citation audit                                                                                                                  |
| **`deep` (flagship)** | **~8–25 min** (hard wall-clock cap configurable, default 30 min) | **5–8 adaptive rounds** (does **not** stop early while rubric items fail!) | **40–80+ unique full pages/PDFs** | **Up to 4 parallel sub-researchers** | **Mandatory** citation chasing + adversarial counter-evidence + numeric/date reconciliation + **independent claim-by-claim auditor** (up to 2 repair loops) |

_(Users can also pause, resume, or stop a long run at any point — or click "Finish with what you have so far" to trigger immediate synthesis + audit on already-gathered evidence.)_

#### 8-Stage Bulletproof Research Pipeline (`apps/server/src/research/deepResearchEngine.ts`)

1. **Stage 1 — Scope Decomposition & Evidence Rubric:**
   - Break the user's question into **6–12 concrete sub-questions** (for `deep`), explicit evaluation criteria, time horizon (e.g. "latest as of current year"), and required evidence types (`primary`, `quantitative`, `comparative`).
   - Build a strict `ResearchRubricItem[]` checklist — each sub-question requires a minimum number of **independent authoritative sources** (default `≥ 2`, or `≥ 3` for core quantitative/controversial claims in `deep`).
2. **Stage 2 — Multi-Angle Query Tree (`queryPlanner.ts`):**
   - For every open rubric item, generate **diverse query families**:
     - Canonical / definition & official documentation
     - Primary data (`.pdf`, filings, specs, papers, changelogs, government/standards docs)
     - Quantitative benchmarks, pricing, dates, version histories
     - Negative / skeptical angles (_"criticism of X"_, _"X limitations"_, _"X failure"_, _"retraction / deprecated / lawsuit"_)
     - Recent updates & corrections (year-scoped)
   - Track a normalized/semantic query ledger in SQLite so follow-up rounds never waste time repeating covered angles.
3. **Stage 3 — Broad Parallel Retrieval & Source Authority Scoring (`searchBackends.ts` + `sourceScorer.ts`):**
   - Unified backends: **`nine_router`** (`/v1/search` + `/v1/web/fetch`, zero extra API keys when `nativeAiLoopEnabled` is on), plus `tavily`, `brave`, `exa` (`maxCharacters: 4000–8000`, `maxResults: 10–15`), and `searxng`.
   - Deduplicate by canonical URL (strip tracking params, normalize anchors/trailing slashes) and enforce **domain diversity** (max 2–3 pages per domain per round unless the question explicitly targets one site).
   - Score every candidate before fetching:
     - **Tier 1 (`primary` / `official` / `academic`):** official docs, gov/standards bodies, peer-reviewed papers, SEC/regulatory filings, original GitHub repos/release notes, vendor pricing pages.
     - **Tier 2 (`reputable_press`):** established tech/business/scientific publications with named authors & dates.
     - **Tier 3 (`secondary`):** blogs, tutorials, newsletters (useful for discovery/leads — **triggers Stage 4 citation chasing** rather than blind reliance!).
     - **Rejected (`low_trust`):** SEO farms, obvious AI-scraped listicles, undated affiliate spam, duplicate syndications.
4. **Stage 4 — Full-Content Reading, PDF Parsing & Citation Chasing (`pageReader.ts`):**
   - Fetch full HTML (`linkedom` + `@mozilla/readability`, preserving tables, headings, lists, code blocks), **full PDFs** (`unpdf` page-by-page), plain text/Markdown, and SPA fallback via `playwright-core` when static HTML returns an empty JS shell.
   - Extract published/modified dates from JSON-LD, `<meta>` tags, `<time>`, and PDF metadata; flag undated pages explicitly.
   - **Citation chasing (mandatory in `deep`):** When reading a high-value secondary article that cites an original study, announcement, PDF, benchmark, or regulation, automatically queue those **primary outbound URLs** into the next fetch batch — never stop at a summary of a summary.
   - Split every fetched document into immutable passage-indexed chunks (`[S14#p7]`, storing heading path & PDF page number).
   - Run `inspectUntrustedWebContent` on **every** fetched page/PDF; isolate instruction-like text and strip boilerplate/hidden DOM elements before model ingestion.
   - Cache fetched pages in SQLite (`research_sources` + `research_passages`) with content hashes and TTL so re-runs/resumes never re-download the same source.
5. **Stage 5 — Adaptive Gap Analysis & Coverage Gate (5–8 Rounds in `deep`):**
   - After every round, run a structured **Coverage Audit** against the Stage 1 rubric:
     - Which rubric items still have `< minIndependentSources`?
     - Which claims rely **only** on Tier 3 secondary sources instead of primary docs?
     - Which numbers, dates, or definitions are vague, undated, or missing?
   - Spawn parallel sub-research tasks (reusing `@von/opencode-loop`'s bounded concurrency pattern when active, or an internal 4-worker queue with rate limiting) to close the highest-priority gaps first.
   - **No premature stopping:** in `deep` mode, synthesis is **blocked** until either (a) every rubric item reaches `satisfied`, OR (b) explicit budgets (max rounds / max pages / max wall-clock time / max tokens) are exhausted — in which case every remaining gap is logged as `unverified_gap` and **explicitly disclosed** in the final report.
6. **Stage 6 — Adversarial Counter-Evidence & Contradiction Reconciliation Pass:**
   - Dedicated round whose _only job_ is to **try to break the draft conclusions**: search for counter-arguments, failed replications, outages, hidden fees, security incidents, deprecated features, methodology flaws, and dissenting experts.
   - Reconcile numeric/date/pricing/ranking disagreements across sources: prefer newer primary sources when clearly superseded, and keep genuine unresolved disputes in a structured **Contradictions & Caveats** table (`Claim · Source A [n] · Source B [m] · Why they differ / Current best estimate`).
7. **Stage 7 — Long-Form Evidence-First Synthesis:**
   - Write a **comprehensive, zero-fluff, publication-grade report** (scaling length with findings — never padded, never truncated early):
     1. **Executive Summary** (direct answer, bottom-line recommendations, overall confidence rating: High / Medium / Low)
     2. **Methodology & Research Audit Log** (exact stats: rounds completed, total queries run, URLs scored/rejected, full pages & PDFs read, primary vs secondary ratio, elapsed duration, search backends used)
     3. **Key Findings at a Glance** (concise comparison/summary tables)
     4. **Deep Analysis by Sub-Question** (thorough prose, exact numbers/dates/versions, direct quotes, inline `[n]` citations)
     5. **Counter-Arguments, Risks & Contradictions** (explicit steel-manning of opposing evidence & unresolved discrepancies)
     6. **What Could Not Be Verified / Limitations** (honest list of `unverified_gap`, paywalled sources, stale-date warnings)
     7. **Annotated Sources & Verification Appendix** (every `[n]` with title, domain, source tier, published date, URL, and key verbatim passage)
   - Support multi-section streaming/chunked drafting so long reports never hit single-turn output token truncation!
8. **Stage 8 — Independent Bulletproof Auditor & Self-Repair Loop (`researchAuditor.ts`):**
   - Run a **separate, strict auditor pass** (fresh prompt/context — never trusts the drafter!) checking **every** factual sentence, number, date, and quotation against stored `research_passages`:
     - **Citation existence & entailment:** Does `[n]` actually exist _and_ directly support the claim (not just mention the topic)?
     - **Verbatim quote verification:** Normalized substring match of every `"quoted phrase"` inside its cited passage.
     - **Internal numeric consistency:** Do numbers in the Executive Summary, body sections, and tables agree with each other?
     - **Freshness check:** Flag facts older than threshold (default 18 months for fast-moving topics; configurable) lacking a newer confirmation.
     - **Single-source / secondary-only warnings:** Highlight claims backed by only 1 source or only Tier 3 blogs.
   - Output structured `ResearchAuditIssue[]`:
     - For `critical` issues (`unsupported`, `entailment_mismatch`, `quote_mismatch`, `numeric_inconsistency`), run a **repair pass** (edit/soften/remove claim OR fire 1 targeted micro-search for verification) and **re-audit** (max 2 repair loops).
     - Final report attaches a compact **Verification Scorecard** (`e.g., 74 claims audited · 68 multi-source verified · 4 single-source flagged · 2 unresolved gaps disclosed · 0 critical defects`).

#### Additional Phase 1 Work Items

1. **Fix `saveReport` first (immediate bug fix):**
   - Route `saveReport` through `DocumentStorage.DocumentStorage.build(...)` instead of raw SQL insert so saved `.md` (and optional `.docx`/`.pdf`/`.pptx`/`.xlsx`) reports actually exist on disk and pass notebook/project path guards.
2. **Crash-safe checkpointing, pause/resume & rate-limit resilience:**
   - Persist checkpoint state after every completed round/batch to SQLite (`research_runs`, `research_rounds`, `research_sources`, `research_passages`, `research_claims`, `research_audit_issues`).
   - Handle HTTP 429/503 with exponential backoff + jitter + `Retry-After` honoring (per host and per LLM request — never aborting a 12-minute run over one transient timeout!).
   - Provide `research.pause`, `research.resume`, `research.finishEarly`, and `research.cancel` controls.
   - Mark interrupted runs cleanly on server restart as `paused` with a one-click **Resume research** action inside `ResearchSourcesPanel.tsx`.
3. **Budget & runaway-loop safety rails:**
   - Explicit per-depth caps: `maxRounds`, `maxUniquePages`, `maxWallClockMs` (default 30 min for `deep`), `maxTokensPerRun`, `maxFailuresPerHost` (skip persistently failing domains after 2 retries).
   - Never get stuck in infinite retry loops; emit clear reason when a budget stops expansion.
4. **Rewire existing composer triggers (no new UI entry points!):**
   - `apps/web/src/components/chat/composer/ComposerAttachmentStrip.tsx:803-818`: rename the `+` menu item from `Research` → **`Deep research`** (keep the globe icon and `On` indicator).
   - `apps/web/src/components/chat/composer/useComposerMenuItems.ts:275-280`: rename `/research` → **`/deep research`** (no dash; update description to reflect exhaustive multi-round, audited reports).
   - `apps/web/src/components/chat/workspace/ChatComposer.tsx:1189-1199`: match `/^\/(?:deep\s+research|research)(?:\s+|$)/i` (so `/research` remains a working alias), insert `"/deep research "` on toggle, and dispatch straight into the hardened **`deep` mode** pipeline (`depth: "deep"` by default — no cluttered mode picker required!).
   - `packages/core/shared/src/composerTrigger.ts:118-133` (+ inline slash-chip tokenizer): handle the two-word `/deep research` prefix cleanly (since `detectComposerTrigger` currently stops at whitespace) so typing `/deep` still matches the menu item and inserting `/deep research ` renders as one clean slash chip without breaking path detection.
   - `apps/web/src/components/research/researchState.ts`: rewire `researchBuildPlan` / `researchExecute` calls to the new checkpointed `deepResearchEngine` RPCs with live progress, pause, resume, finish-early, and cancel support.
   - `apps/web/src/components/settings/projects/SearchProviderSettingsPanel`: automatically show `Built-in router (no API key needed)` as the default when `nativeAiLoopEnabled` is on, while preserving Tavily/Brave/Exa/SearXNG overrides.
5. **Expose as MCP tool (`apps/server/src/mcp/toolkits/research/`):**
   - Add `research_web` (depth: `quick` | `standard` | `deep`, defaulting to `deep` for user-triggered `/deep research` runs, scope: `web` | `local` | `both`, optional `folderPath`, optional `maxMinutes`), `read_url`, and `get_research_status` tools so **every** provider — including `@von/opencode-loop`, Claude, Codex, and free/local 9Router models — gets bulletproof Deep Research natively inside chat.
   - Keep existing `WS_METHODS.research*` RPCs working and add `research.getRun`, `research.pause`, `research.resume`, `research.finishEarly`, and live progress subscription.
6. **Minimal, calm UI upgrade (`ResearchSourcesPanel.tsx`):**
   - Stays compact and inline right inside the chat message — zero extra tabs:
     - While running: single sleek live status bar (`Deep Research · Round 4/6 · 38 full pages read · Auditing 62 claims · 6m 14s` + subtle **Pause / Finish now / Stop** controls).
     - Expandable live trace (collapsed by default): shows rubric checklist progress (`7/9 sub-questions verified`), active queries, rejected spam count, and newly read sources.
     - When done: clean **Verification Scorecard** pill (`68 verified · 2 conflicts · 0 critical issues`), expandable sources showing **tier badge**, **published date**, **full-page/PDF badge**, **untrusted warning** if triggered, and **exact quoted passage** on click.
     - Action menu right next to existing `Save report`: Save as `.md`, `.docx`, `.pdf`, `.pptx`, or `.xlsx` (flowing straight into Phase 4 + Phase 6's live BetterOffice chat canvas!).

**Exit criteria**

- [ ] `saveReport` writes a real file inside the notebook/project folder and opens in Von's viewer.
- [ ] `deep` mode executes all 8 stages against a deterministic mock web corpus (HTML + PDF + secondary blog linking to primary study + planted contradiction + outdated stat + SEO spam page + prompt-injection page), **runs multiple adaptive rounds without stopping early**, chases primary citation, rejects spam, flags contradiction & stale date, and passes independent claim-by-claim audit with `0 critical defects`.
- [ ] Quote verification catches a fabricated quote and triggers repair; numeric inconsistency check catches a mismatch between summary and table.
- [ ] Simulated process restart / transient 429 mid-run resumes cleanly from SQLite checkpoint without re-fetching already-stored pages.
- [ ] `Finish early` produces an audited report disclosing unverified rubric gaps honestly.
- [ ] Works through 9Router with zero external search API key, and falls back cleanly to configured Tavily/Brave/Exa/SearXNG.
- [ ] Prompt-injection test page triggers warning and cannot execute tools.

---

### Phase 2 — Live Spreadsheet Formulas, Verification & Cell Highlighting

**Goal:** Every `.xlsx` created or edited by Von is calculated, verified error-free, auto-repaired, and visually transparent.

**Work items**

1. **Spreadsheet verifier (`apps/server/src/documents/spreadsheetVerify.ts`):**
   - Load any `.xlsx` buffer using **`@betteroffice/xlsx` (Apache-2.0 Rust/WASM headless core)** to dynamically evaluate formulas and dependencies — **zero GPL-v3 license risk and zero LibreOffice install required**! (Verify Node WASM worker/session initialization in Phase 0; keep `exceljs` for clean mutation/style access.)
   - Recalculate all formula cells and collect:
     - Errors: `#REF!`, `#NAME?`, `#VALUE!`, `#DIV/0!`, `#N/A`, `#NUM!`, `#ERROR!`, `#CYCLE!`.
     - Warnings: hardcoded totals where neighbors use formulas, empty range refs, mismatched row lengths, dates formatted as numbers.
   - Write calculated cached values back to `exceljs` formula cells (`{ formula, result }`) (or save via `@betteroffice/xlsx` lossless repack) so viewers that don't recalculate on open (mobile preview, QuickLook) display exact numbers immediately.
   - Optional repair pass: return structured `SpreadsheetFormulaIssue[]` to the calling agent/tool loop so the model fixes broken formulas and re-verifies (max 2 auto-repair rounds) before presenting the file.
2. **Cell-level diff helper (`apps/server/src/documents/spreadsheetDiff.ts`):**
   - Compare before/after `exceljs` workbooks cell by cell (value + formula).
   - Return `SpreadsheetCellChange[]` (capped sensibly, e.g., top 200 changes + total count summary).
3. **Wire into `buildXlsx.ts` and `edit_document`:**
   - Run `verifySpreadsheet` automatically at the end of `buildXlsx` and after every `XlsxPatcher` edit.
   - Return `{ verification: { ok, errorCount, warningCount, issues }, changes }` from the MCP tool response so the agent sees and fixes errors before finishing.
4. **Minimal highlight & status in `Spreadsheet.tsx`:**
   - Accept optional `highlights?: ReadonlyArray<SpreadsheetCellChange>` and `formulaIssues?: ReadonlyArray<SpreadsheetFormulaIssue>`.
   - Render subtle tinted cell borders via `sheet-paint.ts` (green/blue tint for changed cells, amber/red dot for formula issues) with a tiny hover/status bar showing `Before → After` or error detail.
   - Add a one-click **"Clear highlights"** toggle in the existing sheet subheader bar only when highlights exist.

**Exit criteria**

- [ ] `@betteroffice/xlsx` WASM headless evaluation confirmed working inside Node & packaged Electron (MIT/Apache-2.0 clean).
- [ ] Creating a workbook with `SUM`, `IF`, `VLOOKUP`/`INDEX-MATCH` stores accurate cached results visible immediately in chat and preview.
- [ ] Deliberate `#DIV/0!` / `#REF!` / `#NAME?` / circular reference errors are caught, reported with exact cell addresses, and fixed by the repair loop.
- [ ] Edited workbooks return accurate cell diffs and highlight changed cells in preview.

---

### Phase 3 — Edit _Existing_ Office Files While Preserving Formatting

**Goal:** Drop in real `.docx`, `.xlsx`, and `.pptx` files and edit them safely in place without wrecking styles, fonts, charts, headers, footers, or slide layouts.

**Work items**

1. **Revision backup & Undo store (`apps/server/src/documents/OfficeRevisionStore.ts`):**
   - Before every mutation to an existing file, copy original bytes to `<stateDir>/office-revisions/<sha256-or-uuid>.bin` (capped per file, e.g. last 20 revisions, pruned on cleanup) and record in `office_revisions`.
   - Expose `listRevisions(filePath)` and `restoreRevision(revisionId)` (verifying path stays inside the project/notebook root).
   - Emit updated file event so open preview panes reload automatically.
2. **Excel patcher (`apps/server/src/documents/patchXlsx.ts`):**
   - Load existing file via `exceljs` `workbook.xlsx.load(bytes)` (preserves existing styles, column widths, number formats, frozen panes, conditional formatting, merges, charts when present).
   - Typed `XlsxEditOp`s:
     - `set_cell` / `set_range` (preserve existing cell style unless `style` explicitly provided)
     - `insert_rows` / `delete_rows` / `insert_columns` (update adjacent formula refs cleanly where supported)
     - `add_sheet` / `rename_sheet` / `delete_sheet`
     - `set_formula` / `auto_format_column_widths`
     - `add_chart_image` (reuse `charts.ts`) / `set_conditional_format`
     - `find_replace` (scoped to sheet or workbook)
   - Automatically run Phase 2 `verifySpreadsheet` + `diffWorkbooks` before saving.
3. **Word patcher + Redline Track Changes (`apps/server/src/documents/patchDocx.ts`):**
   - Open existing `.docx` via `jszip` and parse `word/document.xml` (plus headers/footers if targeted) with `saxes` — **never rebuild the entire document with `docx`** when editing existing files!
   - Preserve `styles.xml`, `theme1.xml`, `numbering.xml`, `media/*`, relationships, tables, headers, footers, and run-level formatting (`<w:rPr>`).
   - Typed `DocxEditOp`s:
     - `replace_text` (smart cross-run matching so text split across `<w:r>` runs still matches and inherits the first matched run's `<w:rPr>`)
     - `replace_paragraph` / `insert_paragraph_after` / `delete_paragraph`
     - `update_table_cell` / `append_table_row`
     - `add_comment` (OOXML `comments.xml` + `commentRangeStart`/`End`!)
   - **Track Changes / Redline mode (`trackChanges: true`):** Emit real Word-compatible `<w:ins w:id="..." w:author="Von" w:date="...">` and `<w:del w:id="..." w:author="Von" w:date="..."><w:r><w:delText>...</w:delText></w:r></w:del>` nodes — so both Microsoft Word AND Von's preview can accept/reject edits!
   - Add `listDocxRedlines(bytes)`, `acceptDocxRedline(bytes, id | "all")`, and `rejectDocxRedline(bytes, id | "all")`.
4. **PowerPoint patcher (`apps/server/src/documents/patchPptx.ts`):**
   - Open existing `.pptx` via `jszip` and inspect slide XML (`ppt/slides/slideN.xml`), layouts, masters, notes (`ppt/notesSlides/`), and themes.
   - Typed `PptxEditOp`s:
     - `replace_text` (preserve `<a:rPr>` font/size/color/bold across text runs)
     - `set_shape_text` (target shape by `spId` or name from `inspect_document`)
     - `set_speaker_notes`
     - `update_table_cell`
     - `duplicate_slide` (clone XML + rels cleanly to keep exact design!)
     - `reorder_slides` / `delete_slide`
     - `insert_image` (update `[Content_Types].xml` and slide `.rels`)
   - Validate ZIP XML well-formedness before saving.
5. **Inspect & Edit MCP tools (`apps/server/src/mcp/toolkits/document/`):**
   - Add `inspect_document` (returns structured outline: Word paragraphs with indices/headings/tables/redlines; Excel sheets/headers/sample rows/formulas/issues; PowerPoint slide indices/shape IDs/text/notes) so the model always reads exact targets before patching.
   - Add `edit_document` (applies typed ops, saves backup revision, verifies `.xlsx` formulas, returns diff summary + revisionId + any format warnings).
   - Add `restore_document_revision` for one-click Undo.

**Exit criteria**

- [ ] Round-trip fixtures (styled `.docx` with header/footer/table/logo, `.xlsx` with formulas/colors/merges, `.pptx` with custom theme/master/images) retain visual styling after edits and open cleanly in both Von's preview and real Office/LibreOffice validation checks.
- [ ] `.docx` `trackChanges: true` produces valid `<w:ins>`/`<w:del>` nodes; Accept produces final text; Reject restores exact original text.
- [ ] Cross-run text replacement inside `.docx` and `.pptx` works even when Word split one sentence across multiple XML runs.
- [ ] Restoring a revision restores byte-identical original contents.

---

### Phase 4 — Research → Finished Doc / Deck / Sheet Pipeline

**Goal:** Turn verified Deep Research output directly into a client-ready `.docx`, `.pptx`, `.xlsx`, or `.pdf` with saved brand styling and real citations — no copy-paste.

**Work items**

1. **Brand template extractor & store (`apps/server/src/documents/BrandTemplateService.ts`):**
   - Let users optionally extract a reusable `BrandTemplate` (primary color, accent color, font family, slide/header styling) from any existing `.pptx` or `.docx` (`ppt/theme/theme1.xml` / `word/theme/theme1.xml`), or save a simple color/font preset.
   - Update `buildDocx.ts`, `buildPptx.ts`, `buildXlsx.ts`, `buildPdf.ts`, and `templates.ts` to accept optional `BrandTemplate` overrides instead of hardcoded `#4472C4`.
2. **Citation-aware document blocks:**
   - Extend `DocumentContent` / `SpreadsheetSheet` / `DeckSlide` in `@von/contracts` with optional `sources?: ResearchSource[]` and `claims?: ResearchClaim[]`.
   - Render:
     - **`.docx` / `.pdf`:** Hyperlinked inline superscript `[n]` citations + formatted "Sources & Verification" appendix (title, domain, published date, URL, exact quoted passage, conflict flag).
     - **`.pptx`:** Subtle source footnote line on each slide (`Sources: [1] example.com, [3] ...`) + clean final References slide.
     - **`.xlsx`:** Dedicated `Sources` sheet (Index, Title, Domain, Published Date, URL, Key Quote, Verification Status) + source-ref column in comparison tables.
3. **`research_to_document` MCP tool + one-click export in `ResearchSourcesPanel`:**
   - Takes `researchRunId`, `format` (`docx` | `pptx` | `xlsx` | `pdf` | `md`), optional `template` (`brief` | `report` | `deck` | `budget`), optional `brandTemplateId`, and `fileName`.
   - Grounds output directly in the stored `research_runs` sources/claims so URLs and dates cannot be hallucinated during export.
   - Uses `DocumentStorage` + Phase 2 formula verification (for `.xlsx`) so comparison sheets get real formulas (`AVERAGE`, `MIN`, `MAX`, scores) automatically.
   - In `ResearchSourcesPanel.tsx`, turn the single existing `Save report` button into a compact split action (`Save report ▾` → Markdown, Word `.docx`, Slides `.pptx`, Excel `.xlsx`, PDF).

**Exit criteria**

- [ ] One research prompt can produce a verified `.pptx` deck, `.xlsx` comparison sheet, and `.docx` report with working inline links, dates, quotes, and conflict notes.
- [ ] Extracting a brand palette from a sample `.pptx` applies its colors/fonts cleanly to a newly generated deck and doc.
- [ ] Exported `.xlsx` passes Phase 2 formula verification with zero errors.

---

### Phase 5 — Multi-Document Local Folder Work

**Goal:** Point a chat at any local folder of PDFs, Word docs, spreadsheets, slide decks, CSVs, and Markdown files and get exact page/slide/sheet/row/clause citations across the entire folder — zero manual uploads.

**Work items**

1. **Structured extractors (`apps/server/src/documents/extractors/`):**
   - `extractPdf.ts`: page-by-page text + heading heuristics via `unpdf` (`page: 1..N`).
   - `extractDocx.ts`: paragraphs, headings, tables, existing comments/redlines via `jszip` + `saxes` (records heading path + paragraph index + table row).
   - `extractXlsx.ts`: per-sheet headers, rows (with cell refs/formulas), summary stats via `exceljs` (smart chunking for huge sheets so row/column context stays intact on every chunk!).
   - `extractPptx.ts`: per-slide title, text boxes, tables, speaker notes via `jszip` + `saxes` (`slide: 1..N`).
   - `extractText.ts`: `.csv`, `.md`, `.txt`, `.html` with line/heading locators.
   - Run `inspectUntrustedWebContent` (or shared untrusted-doc guard) on extracted content to flag embedded instruction-like text.
2. **Incremental folder index (`apps/server/src/documents/FolderDocumentIndex.ts`):**
   - Reuse ignore rules and extension map from `ArtifactIndexer.ts`.
   - Track `(rootPath, relativePath, mtimeMs, sizeBytes, contentHash)` in `folder_doc_files` — only re-extract changed/new files; prune deleted files.
   - Store chunked text + JSON locator in `folder_doc_chunks` indexed by SQLite **FTS5** (BM25 ranking, zero external vector DB needed; supports exact term/number/clause/vendor matching far better than naive embeddings for contracts & invoices!).
   - Cap default folder scan limits cleanly (e.g., max 500 docs / 50 MB per file, clear summary of any skipped files like scanned image-only PDFs with a note that OCR is unavailable).
3. **Cross-document query & comparison MCP tools (`apps/server/src/mcp/toolkits/document/`):**
   - `index_folder_documents` / `query_folder_documents` (FTS5 search + exact locator expansion + optional read-full-section/sheet/page helpers).
   - `read_document_locator` (fetch full text of a specific `file + page/slide/sheet/rowRange` so the model reads full clauses instead of snippets).
   - Wire into `DeepResearchEngine` when `scope: "local"` or `scope: "both"` so a single prompt seamlessly combines **local contracts/quotes/sheets + live web research**.
4. **Minimal UI integration:**
   - Reuse existing `@folder` / attachment context mentions in the chat composer — no new tab!
   - When a model cites a local document (`[doc.pdf p.4]`, `[quotes.xlsx Sheet1!B12]`, `[deck.pptx slide 3]`), make the citation clickable to open that exact file **and scroll to that page/slide/sheet/cell** using `OfficePages.tsx`'s existing `scrollRef` and `Spreadsheet.tsx`'s `target: CellAddr`!

**Exit criteria**

- [ ] Folder fixture (4 PDFs/quotes + 1 contract `.docx` + 1 budget `.xlsx` + 1 `.pptx`) indexes incrementally in < 2s on warm cache.
- [ ] Cross-document query accurately surfaces a hidden fee / clause conflict with exact file + page/row/slide citations.
- [ ] Clicking a citation opens the file inside Von's preview and jumps to the exact page/slide/cell.
- [ ] Path-traversal tests confirm folder indexing never escapes the project/selected folder root.

---

### Phase 6 — Real, Editable In-Chat Document Canvas (`@betteroffice/*-react` + Tiptap) & Click-to-Fix

**Goal:** Documents created by Von (or opened from disk) look **indistinguishable from real Word / Excel / PowerPoint files right inside the chat message** and can be **edited on the spot** — directly by typing, or by selecting a spot and asking the AI to rewrite just that piece — using open-source, Apache-2.0/MIT engines Von already ships (`@betteroffice/*` + `@tiptap/react`).

**Work items**

1. **Unified editable canvas wrapper (`apps/web/src/chat-side/conversation/InlineDocumentCanvas.tsx`):**
   - Keep the calm, clean chat card shell (`h-[clamp(20rem,55vh,38rem)]` inline; add a subtle **Expand** button to pop into the full side panel or maximized modal when editing large files).
   - Header stays slim: format icon, filename, **Save status dot** (`Saved` / `Saving…` / `Unsaved` / `Modified externally`), **Edit / Preview** toggle (default: live preview with click-to-edit so reading stays calm and clutter-free!), **Undo** pill (when `office_revisions` has entries), Export, Open native, Collapse/Close.
   - Auto-save debounced (~1.2s after last edit) + explicit `Cmd/Ctrl+S` save via a new `office.saveBytes` RPC that creates a pre-edit revision backup, writes atomically (temp file + rename), and guards against external Word/Excel modifications via mtime/hash check.
   - Sync live updates back: if the AI calls `edit_document` on the same file while the inline canvas is open, reload or apply the AI proposal smoothly without losing the user's cursor or unsaved edits (leveraging BetterOffice's built-in `proposeAsync` / `onProposalChange` / Yrs CRDT where applicable!).
2. **Real Word editor right in chat (`apps/web/src/components/files/office/DocxEditorSurface.tsx` using `@betteroffice/docx-react`):**
   - Replaces read-only `WordDocument.tsx` inside both `DocumentViewer.tsx` (in-chat) and `OfficeViewer.tsx` (file panel) behind a clean `editable` prop.
   - Renders genuine paginated Word pages using already-installed `@betteroffice/fonts` & `@betteroffice/fonts-cjk` (looks 100% real!).
   - Toolbar is **hidden in view mode** and smoothly reveals a compact single-row toolbar in edit mode (font, bold/italic/underline, headings, lists, alignment, table, comment, **Track Changes toggle**).
   - **Native Track Changes & AI Proposals:** surface BetterOffice's built-in proposal/redline mode so AI edits appear as Word-compatible `<w:ins>`/`<w:del>` revisions with inline **Accept / Reject / Accept all / Reject all** controls (also compatible with desktop Microsoft Word!).
   - Save exports lossless `.docx` bytes directly from the WASM session (`saveYrsDocx` / repack) so untouched styles, headers, footers, images, and XML parts stay intact.
3. **Real Excel editor right in chat (`apps/web/src/components/files/office/XlsxEditorSurface.tsx` using `@betteroffice/xlsx-react`):**
   - Replaces read-only `Spreadsheet.tsx` in editable mode.
   - Full live spreadsheet right in the message: formula bar, real-time WASM formula recalculation, sheet tabs, cell formatting, column resize, copy/paste, keyboard navigation (`Tab`/`Enter`/arrows), undo/redo.
   - Also powers **`.csv` inline editing** cleanly (load CSV into grid → save serialized CSV back on save).
   - Shows Phase 2 changed-cell highlights (`Before → After` tooltip) and a compact formula error indicator (`2 formula issues — Fix`).
4. **Real PowerPoint editor right in chat (`apps/web/src/components/files/office/PptxEditorSurface.tsx` using `@betteroffice/pptx-react`):**
   - Replaces read-only `Presentation.tsx` in editable mode.
   - Real slide canvas + collapsible slide thumbnail strip (auto-collapsed inside narrow chat bubbles to keep documents big and readable; visible when expanded or toggled!).
   - Click directly on any slide title, bullet, shape, or speaker note to edit in place while keeping master layouts, themes, fonts, and images intact.
   - Toolbar reveals cleanly in edit mode (text style, align, shape/image insert, duplicate/reorder/delete slide).
5. **Instant Markdown editing right in chat (`apps/web/src/chat-side/panel/DocumentViewer.tsx` using existing `@tiptap/react`):**
   - In `TextDocumentViewer`, keep `ChunkedMarkdown` for ultra-fast reading and swap to `@tiptap/react` (MIT, already installed!) when the user clicks **Edit** or double-clicks a paragraph.
   - Round-trips cleanly to Markdown on save with the same revision backup + Undo flow.
6. **Shared inline "Ask AI to edit selection" bar (`apps/web/src/components/files/office/OfficeInlineEditBar.tsx`):**
   - Floating micro-popover appearing over selected text (Word / MD), selected cell range (Excel / CSV), or active slide (PowerPoint).
   - Quick one-click chips (Word: _Shorten · Formal · Fix grammar · Redline_; Excel: _Add formula · Chart · Clean up_; Slides: _Tighten · Rewrite for client · Speaker notes_).
   - Dispatches `office.editSelection` to the active chat thread / fast edit call; AI response shows up directly as a live inline diff / proposal inside the document canvas (never forces copy-paste!).
7. **Server RPCs (`apps/server/src/ws.ts` + `packages/core/contracts/src/rpc.ts`):**
   - `office.saveBytes` (atomic write + pre-edit revision backup + expectedHash conflict check + `.xlsx` formula verification)
   - `office.editSelection` (targeted AI edit → returns proposal/diff + updated bytes + revisionId)
   - `office.listRevisions` / `office.restoreRevision`
   - `office.listRedlines` / `office.applyRedlineAction`
   - `office.refreshPreview` / file-change event so inline chat canvas and side panel stay in sync.
8. **Fallback safety:**
   - Keep existing lightweight read-only `WordDocument` / `Spreadsheet` / `Presentation` fallback for password-protected / oversized (>50 MB) / unsupported legacy (`.doc`, `.xls`, `.ppt`) files or if WASM fails to initialize.
   - Lazy-load `@betteroffice/*-react` chunks so app startup stays fast when no Office document is in view!

**Exit criteria**

- [ ] Creating a `.docx`, `.xlsx`, `.pptx`, `.csv`, or `.md` renders it **real and editable directly inside the chat message** via `InlineDocumentCanvas.tsx`.
- [ ] Editing text in `.docx`, cells/formulas in `.xlsx`, bullets/shapes on a slide in `.pptx`, or prose in `.md` saves atomically back to disk, preserves untouched formatting, creates a revision backup, and restores cleanly on **Undo**.
- [ ] Toolbar stays tucked away in view mode and opens smoothly on edit — chat timeline stays calm and uncluttered.
- [ ] Word AI edits appear as Track Changes / BetterOffice proposals; **Accept / Reject** updates the real `.docx` cleanly.
- [ ] Formula edits inside `.xlsx` recalculate live in the grid with zero `#REF!`/`#NAME?` regressions.
- [ ] External modification detection prevents overwriting a file edited simultaneously in desktop Word/Excel.
- [ ] `@betteroffice/*-react` bundles are lazy-loaded (zero startup regression) and work offline inside packaged Electron builds (including bundled fonts from `@betteroffice/fonts`).

---

### Phase 7 — Polish, Security Audit & Verification

**Goal:** Ensure every capability is fast, safe, cross-platform, and ready to ship alongside `v1.x`.

**Work items**

1. **Security audit:**
   - Verify SSRF protection (`safeFetch`) on redirects, IPv6 mapped IPv4 (`::ffff:127.0.0.1`), DNS rebinding safeguards.
   - Verify path confinement on `edit_document`, `restore_document_revision`, `query_folder_documents`, and `BrandTemplate` logo paths (cannot escape project/notebook/selected folder roots; reject symlinks escaping root).
   - Verify ZIP-bomb protection when reading `.docx`/`.xlsx`/`.pptx` via `jszip` (limit total uncompressed bytes and entry count).
   - Verify untrusted web/doc prompt-injection labeling stays intact across Deep Research and Folder Doc tools.
   - Verify XML escaping on all OOXML mutations (zero broken XML / XML entity expansion).
2. **Performance & reliability:**
   - Memory/CPU checks on large `.xlsx` (50k+ rows), large PDF (200+ pages), and multi-round research (20 pages).
   - Abort/cancellation cleanly stops in-flight fetches, Playwright fallback, and revision writes (atomic write via temp file + rename so crashes never corrupt user files!).
3. **Automated test suite:**
   - Unit tests: `safeFetch`, `pageReader`, `ResearchCitations` v2, `deepResearchEngine` (mock multi-round + contradiction + stale date), `spreadsheetVerify`, `spreadsheetDiff`, `patchDocx` (incl. cross-run + redlines), `patchXlsx`, `patchPptx`, `BrandTemplateService`, `FolderDocumentIndex`, `OfficeRevisionStore`.
   - Integration tests: `research_web` → `research_to_document` (all 4 formats), folder Q&A → clickable citation jump, click-to-fix round-trip + external edit conflict guard.
4. **Manual verification matrix:**
   - Run real Deep Research via **9Router + OpenCode Free** (zero extra API keys) and verify dates, passage quotes, conflict flags, and saved `.pptx`/`.xlsx`/`.docx`/`.pdf`.
   - Open edited `.docx` (with Track Changes), `.xlsx` (with live formulas), and `.pptx` (with preserved theme) in **Microsoft Office or LibreOffice** to confirm zero repair-dialog warnings.
   - Verify Windows paths (spaces, backslashes, open-file lock handling when Excel/Word currently holds the file open → friendly message!).
5. **Docs:**
   - Update release notes and add brief user-facing notes on supported formats, redlines, and folder size limits.

**Exit criteria**

- [ ] Typechecks pass across `packages/core/contracts`, `apps/server`, and `apps/web` with zero errors.
- [ ] All automated unit & integration tests green.
- [ ] Edited `.docx`, `.xlsx`, and `.pptx` open without repair warnings in real Office/LibreOffice.
- [ ] Windows file-lock, atomic-write, SSRF, ZIP-bomb, and path-traversal tests pass.

---

## 6. File & Module Map

| Area                        | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Contracts**               | `packages/core/contracts/src/research.ts` (extend), `packages/core/contracts/src/office.ts` (new), `packages/core/contracts/src/rpc.ts`                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Database**                | `apps/server/src/persistence/Migrations/` (new migration for research runs, office revisions, folder doc FTS5, brand templates)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Deep Research**           | `apps/server/src/research/safeFetch.ts`, `searchBackends.ts`, `sourceScorer.ts`, `queryPlanner.ts`, `pageReader.ts`, `researchAuditor.ts`, `deepResearchEngine.ts`, `ResearchService.ts` (upgrade), `ResearchCitations.ts` (extend)                                                                                                                                                                                                                                                                                                               |
| **Office Editing & Verify** | `apps/server/src/documents/OfficeRevisionStore.ts`, `spreadsheetVerify.ts`, `spreadsheetDiff.ts`, `patchXlsx.ts`, `patchDocx.ts`, `patchPptx.ts`, `BrandTemplateService.ts`, `buildDocx.ts`, `buildXlsx.ts`, `buildPptx.ts`, `buildPdf.ts`, `templates.ts`                                                                                                                                                                                                                                                                                        |
| **Folder Doc Index**        | `apps/server/src/documents/extractors/{extractPdf,extractDocx,extractXlsx,extractPptx,extractText}.ts`, `apps/server/src/documents/FolderDocumentIndex.ts`                                                                                                                                                                                                                                                                                                                                                                                        |
| **MCP Toolkits**            | `apps/server/src/mcp/toolkits/research/{tools,handlers}.ts` (new), `apps/server/src/mcp/toolkits/document/{tools,handlers}.ts` (extend with `inspect_document`, `edit_document`, `verify_spreadsheet`, `restore_document_revision`, `research_to_document`, `query_folder_documents`, `read_document_locator`)                                                                                                                                                                                                                                    |
| **Server RPC**              | `apps/server/src/ws.ts`, `apps/server/src/auth/RpcAuthorization.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **In-Chat & Web UI**        | `apps/web/src/components/chat/composer/{ComposerAttachmentStrip.tsx,useComposerMenuItems.ts}`, `apps/web/src/components/chat/workspace/ChatComposer.tsx`, `apps/web/src/components/research/{ResearchSourcesPanel.tsx,researchState.ts}`, `apps/web/src/chat-side/conversation/InlineDocumentCanvas.tsx`, `apps/web/src/chat-side/panel/DocumentViewer.tsx`, `apps/web/src/components/files/OfficeViewer.tsx`, `apps/web/src/components/files/office/{DocxEditorSurface.tsx,XlsxEditorSurface.tsx,PptxEditorSurface.tsx,OfficeInlineEditBar.tsx}` |

---

## 7. Key Risks & Mitigations

| Risk                                                                             | Mitigation                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OOXML corruption on real Word/PPTX edits**                                     | Never rebuild existing files from scratch; mutate targeted XML nodes via `jszip` + `saxes`, escape XML strictly, validate XML well-formedness, write atomically, keep pre-edit revision backup, and verify with real Word/PowerPoint/LibreOffice fixture tests. |
| **Windows file locks** (`EBUSY` / `EPERM` when user has file open in Excel/Word) | Detect lock error codes, never leave half-written temp files, show a friendly message ("Close this file in Excel to save changes") or offer "Save as copy".                                                                                                     |
| **Formula engine license & WASM packaging**                                      | Solved by reusing **`@betteroffice/xlsx` (Apache-2.0)** instead of GPL-v3 `hyperformula`. Verify WASM assets bundle cleanly in both Vite (`apps/web`) and Electron (`apps/desktop`) with offline font loading (`@betteroffice/fonts` / `fonts-cjk`).            |
| **Chat canvas feels cramped or heavy on mobile/small windows**                   | Default to clean live preview with toolbar hidden until **Edit** is clicked; auto-collapse PPTX slide strip in narrow chat bubbles; provide one-click **Expand** button; lazy-load `@betteroffice/*-react` chunks.                                              |
| **Font mismatch inside packaged desktop builds**                                 | Disable jsDelivr CDN dependency when offline; bundle/load `@betteroffice/fonts` and `@betteroffice/fonts-cjk` locally so Word/PPTX text measurement matches Microsoft Office offline.                                                                           |
| **Long research runs fail midway (sleep, 429, crash, restart)**                  | Checkpoint every round, fetched page, passage, rubric item, and audit issue in SQLite; exponential backoff on 429/503; automatic `paused` recovery with one-click **Resume** and **Finish early** controls.                                                     |
| **Long reports get truncated or hallucinate citations**                          | Multi-section chunked drafting (no single-turn output cap truncation) + independent Stage 8 auditor enforcing entailment, verbatim quote matching, and numeric consistency across summary/body/tables (up to 2 repair loops).                                   |
| **Runaway cost/time in `deep` mode**                                             | Explicit per-depth caps (`maxRounds`, `maxUniquePages`, `maxWallClockMs`, `maxTokensPerRun`, `maxFailuresPerHost`) + honest disclosure of any `unverified_gap` when a cap triggers.                                                                             |
| **9Router search/fetch endpoint variability**                                    | Probe capability dynamically; cleanly degrade to configured Tavily/Brave/Exa/SearXNG or clear inline setup notice if no search backend is connected.                                                                                                            |
| **Prompt injection from web pages / PDFs / docs**                                | Keep `inspectUntrustedWebContent` on every external and local document chunk; label untrusted data blocks; require approvals for destructive tool calls after untrusted reads.                                                                                  |
| **ZIP bombs / massive files exhausting RAM**                                     | Enforce uncompressed size & entry count limits in `jszip`, page/row caps during extraction, and streaming/incremental chunking for FTS5 indexing.                                                                                                               |
| **UI creep / noise**                                                             | Strict adherence to zero new top-level tabs; every new control stays hidden/contextual until a research run, citation, selection, redline, or highlight is active.                                                                                              |

---

## 8. Recommended Rollout Sequence

1. **Slice 1 (Highest immediate payoff):** Phase 0 + **Phase 1 (Deep Web Research + fix `saveReport`)** — ships right after 9Router lands.
2. **Slice 2 (Office reliability):** **Phase 2 (Live formulas + verification)** + **Phase 3 (Edit existing `.docx`/`.xlsx`/`.pptx` + Undo + Redlines)**.
3. **Slice 3 (Killer workflows):** **Phase 4 (Research → Deck/Doc/Sheet + brand templates)** + **Phase 5 (Multi-document folder work + clickable citations)**.
4. **Slice 4 (Seamless feel):** **Phase 6 (Click-to-fix inline editing & redline accept/reject in preview)** + **Phase 7 (Hardening & release)**.
