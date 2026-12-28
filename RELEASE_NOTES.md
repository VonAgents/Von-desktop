## What's New in v1.0.9

### Chat Mode AI Overhaul & Tool Lockdown

- **Conversation-and-web-only Chat mode:** Rewrote `CHAT_MODE_SYSTEM_PROMPT` to keep Chat responses natural, direct, and free of coding/harness jargon, and locked down Claude, Antigravity, Codex, and OpenCode Chat sessions to block local filesystem reading and shell/terminal tools while preserving web search, page fetching, and connected apps.
- **Inline attachment text extraction:** Added `chatAttachmentText` so attached PDF, Office, and plain-text/Markdown/CSV/JSON files are sanitized, bounded, and injected directly into Chat prompt context without needing file-read or shell tools.
- **Approval-safe client sends:** Updated `useComposerSend` to send `"approval-required"` in Chat mode across both thread creation and turn dispatch.

### Deep Thinking & Calm Chat Working Indicator

- **Deep Thinking mode in Chat:** Added the Deep Thinking composer toggle and wired `deepThinking` end to end through thread launch, `thread.create`, `message.dispatch`, `Orchestrator`, `ProviderSessionManager`, and MCP capabilities for multi-pass autonomous research and document self-checking.
- **Quiet crescent indicator & curated word list:** Replaced noisy tool/brain icon boxes in Chat mode with the morphing crescent logo beside `OcChatPixelWord` (3,000+ curated calm phrases), kept raw reasoning prose hidden from the Chat timeline, and automatically hid the top live row once the assistant starts replying.

### Connected Apps & Human-Readable Action Summaries

- **Plain-English connector templates:** Added `connectorActionPresentation` with curated labels and grouped summaries for Gmail, Calendar, Drive, Docs, Sheets, Slack, Notion (including archive), Linear, and GitHub, wired through `deckMcpToolPresentation`, work-log presentation, and `deckToolSummary`.
- **Expanded quick actions:** Updated `connectedAppsPrompt` with label management, archive, trash, and common app actions plus notebook-preferred connector ordering.

### Notebook Memory Scope & Creation Options

- **Per-notebook memory and instructions:** Added SQLite migration `135_NotebookMemoryAndTasks` with `memory_mode` (`notebook`, `global`, or `both`), optional standing `instructions`, and `default_connector_ids`. Enforced memory scope across `MemoryStore`, `AutoMemoryService`, and `memory_save`, and updated `NewNotebookDialog` with memory selector, starter task chips, instructions textarea, and preferred connected-app checkboxes.
