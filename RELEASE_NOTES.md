## What's New in v1.0.7

### Deep Research & Office Suite

- **Deep Research v2:** Added checkpointed deep research with audit loops, `/deep` research triggers, and SSRF-safe fetching using Tavily, Brave, Exa, or SearXNG (removed the 9Router search backend).
- **Editable Office Canvas & Document Engine:** Added in-chat BetterOffice & Tiptap editing with MCP tools and RPC wiring, `@betteroffice/xlsx` WASM formula verification with cell diff highlights, lossless `.docx`/`.xlsx`/`.pptx` patching with Track Changes redlines and revision backups, brand template extraction and grounded research-to-document export, and an incremental SQLite FTS5 local folder document index.

### Tiny `von.exe` Web Installer & Clean Release Names

- **35.5 KB Windows web bootstrapper (`von.exe`):** Ships a Spotify-style Windows installer that downloads and verifies the full Von desktop app (`von-full-<version>-x64.exe`, SHA-512), required **OpenCode CLI** (`SHA256SUMS`), and required **Parakeet Unified English 0.6B** (`parakeet-unified-en-0.6b-Q8_0.gguf`, 697.5 MiB, resumable with exact size + SHA-256 verification) before launching Von.
- **Slimmer base installer & clean names:** Stopped bundling the dead 45.9 MB `whisper-tiny.en-Q8_0.gguf` model by default (now opt-in via `DECKCODE_BUNDLE_SPEECH_MODEL=1`), enabled `compression: "maximum"`, and simplified release artifact names to `von.exe`, `von.dmg`, `von.AppImage`, and `von.deb`.

### Voice Dictation Upgrade

- **Parakeet Unified English 0.6B as default:** Switched the default speech model from `whisper-tiny.en-gguf` (10.72% WER, non-streaming) to `parakeet-unified-en-0.6b-gguf` (3.99% WER, native live streaming, fast on CPU-only machines) and replaced the hardcoded 46 MB setup toast with the selected model's actual size.
- **Wispr Flow–style floating voice pill & smoother live preview:** Added a minimal animated circle-to-wave pill above the composer (below on the fresh new-chat screen), matched live preview typography to the composer editor to eliminate size jumping, switched new words to pure opacity fade-in keyed by token position, and raised non-streaming Whisper's preview minimum tail to cut hallucinations.

### Smoother Chat, Sidebar & Composer

- **4-square Working icon & smooth Terminal icon:** Replaced the dashed spinning circle and visible `"Working"` text in sidebar rows with a compact 2×2 grid of rounded squares smoothly cycling white ↔ grey (keeping an `sr-only` accessible label, plus `"Setting up"` and `"Goal"` labels intact). Replaced the choppy `steps(6)` `>_` terminal icon with a rounded mini terminal frame whose cursor gently breathes.
- **Streamlined send & work-log polish:** Refined fresh user message arrival, smooth stream scrolling, composer top-tray layout, and removed the redundant in-chat secret-scan/redact warning banner (Settings → Secrets and credential vault storage remain unchanged).
