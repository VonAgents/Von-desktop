## What's New in v1.0.8

### Reliable Task List Completion

- **Automatic task settlement when runs end:** Closing a run now settles its `todo_list` plan, execution node, and turn item atomically across normal completion, runtime loss, manual interrupt, and restart/shutdown recovery—completing active `running` steps (with durations) on completed runs and superseding/demoting unfinished steps on failed, interrupted, or cancelled runs so task drawers never stay stuck spinning after the AI finishes.
- **Provider & UI fixes:** Mapped Antigravity `skipped` steps to `cancelled`, fixed Codex and Cursor plan completion statuses, guarded `ChatView` against stale settled-run task lists (clearing already-persisted stuck lists on reload), switched task row keys to stable step IDs, and added breathing room above the composer seam.

### Connected Apps, Skills & Customize Redesign

- **App & skill detail pages:** Added dedicated `ConnectorDetailPage`, `SkillDetailPage`, built-in skills catalog, and connector showcase views with URL-backed deep links (`/customize?app=...` and `/customize?skill=...`).
- **Dynamic connected-app prompts:** Added `connectedAppsPrompt` with `Use <App>:` mention detection, bounded dynamic Composio action discovery, refreshed connector/skill MCP tools, and clearer work-log summaries for connector calls.

### Smarter Auto-Memory & Recall

- **Auto-memory extraction & ranking:** Added `AutoMemoryService` to capture durable user and project facts automatically while filtering secrets and Luhn-valid payment card numbers, paired with stemmed/concept-group relevance scoring and active-app context signals in `MemoryStore`.

### Charts, Composer & Settings Polish

- **In-chat charts & stricter `deck-ui` parsing:** Added Recharts-backed `chart.tsx` UI components and broadened `deck-ui` spec parsing for numeric/boolean cells and `danger` tones.
- **New project dialog & UI polish:** Added `CreateProjectDialog`, spring-animated `ComposerTopTray` height transitions, refined work-log rows/icons, queued-runs/directive chip polish, improved connected-apps display in account panels, moved Text generation settings to `/settings/chat`, and included the `fix(ci)` typecheck fixes across scripts, web, and server.
