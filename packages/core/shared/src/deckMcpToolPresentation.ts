export type DeckMcpToolLogo = "deck-code";

export interface DeckMcpToolPresentation {
  readonly displayName: string;
  readonly logo: DeckMcpToolLogo;
}

export type DeckMcpToolSummaryAction =
  | "capabilities"
  | "delegate"
  | "task-status"
  | "task-cancel"
  | "schedule-run"
  | "schedule-create"
  | "schedule-list"
  | "schedule-update"
  | "schedule-delete"
  | "thread-create"
  | "thread-list"
  | "thread-read"
  | "thread-send"
  | "thread-wait"
  | "thread-interrupt"
  | "workflow-stop"
  | "background-wait"
  | "thread-configuration"
  | "thread-configure"
  | "thread-fork"
  | "thread-merge"
  | "thread-search"
  | "thread-transfers"
  | "thread-organize"
  | "thread-update"
  | "queue-list"
  | "queue-read"
  | "queue-edit"
  | "queue-cancel"
  | "queue-reorder"
  | "queue-steer"
  | "question-list"
  | "question-read"
  | "question-respond"
  | "secret-request"
  | "worktree-handoff"
  | "worktree-list"
  | "worktree-status"
  | "project-list"
  | "project-read"
  | "project-create"
  | "project-update"
  | "project-delete"
  | "project-clone"
  | "environment-read"
  | "environment-links"
  | "environment-link"
  | "environment-unlink"
  | "environment-update"
  | "theme-read"
  | "theme-set"
  | "attachment-prepare"
  | "attachment-discard"
  | "attachment-send"
  | "link-pr"
  | "unlink-pr"
  | "list-prs"
  | "watch-pr"
  | "unwatch-pr"
  | "write-pr-guides"
  | "read-pr-guide"
  | "list-issues"
  | "read-issue"
  | "create-issue"
  | "comment-issue"
  | "set-issue-state"
  | "link-issue"
  | "unlink-issue"
  | "list-thread-issues"
  | "read-pr"
  | "list-repo-prs"
  | "create-pr"
  | "update-pr"
  | "respond-pr"
  | "merge-pr"
  | "review-pr"
  | "ci-logs"
  | "ci-rerun"
  | "browser"
  | "device"
  | "html-preview"
  | "html-render"
  | "send-to-user"
  | "connectors-list"
  | "connectors-search"
  | "connectors-execute";

export interface DeckMcpToolDefinition {
  readonly displayName: string;
  readonly labels: readonly [action: string, running: string, completed: string, detail: string];
  readonly icon: "deck-code" | "browser" | "device" | "pull-request";
  readonly summaryAction: DeckMcpToolSummaryAction;
}

function tool(
  labels: DeckMcpToolDefinition["labels"],
  summaryAction: DeckMcpToolSummaryAction,
  icon: DeckMcpToolDefinition["icon"] = "deck-code",
  displayName = `${labels[0]} ${labels[3]}`,
): DeckMcpToolDefinition {
  return { displayName, labels, icon, summaryAction };
}

// Codex registers "deck-code-direct" for Deck tools kept out of Code Mode.
const DECK_MCP_SERVER_ALIASES = new Set([
  "deck-code",
  "deck_code",
  "deckcode",
  "deck-code-direct",
  "deck_code_direct",
]);

const DECK_MCP_TOOLS: Readonly<Record<string, DeckMcpToolDefinition>> = {
  link_pull_request: tool(
    ["Link", "Linking", "Linked", "a pull request"],
    "link-pr",
    "pull-request",
  ),
  link_pull_requests: tool(
    ["Link", "Linking", "Linked", "pull requests"],
    "link-pr",
    "pull-request",
  ),
  unlink_pull_request: tool(
    ["Unlink", "Unlinking", "Unlinked", "a pull request"],
    "unlink-pr",
    "pull-request",
  ),
  unlink_pull_requests: tool(
    ["Unlink", "Unlinking", "Unlinked", "pull requests by state"],
    "unlink-pr",
    "pull-request",
  ),
  list_thread_pull_requests: tool(
    ["Check", "Checking", "Checked", "linked pull requests"],
    "list-prs",
    "pull-request",
  ),
  watch_pull_request: tool(
    ["Watch", "Watching", "Watching", "a pull request"],
    "watch-pr",
    "pull-request",
  ),
  unwatch_pull_request: tool(
    ["Stop watching", "Unwatching", "Stopped watching", "a pull request"],
    "unwatch-pr",
    "pull-request",
  ),
  write_pull_request_guides: tool(
    ["Write", "Writing", "Started writing", "review guides"],
    "write-pr-guides",
    "pull-request",
  ),
  read_pull_request_guide: tool(
    ["Read", "Reading", "Read", "a review guide"],
    "read-pr-guide",
    "pull-request",
  ),
  list_issues: tool(["List", "Listing", "Listed", "issues"], "list-issues"),
  read_issue: tool(["Read", "Reading", "Read", "an issue"], "read-issue"),
  create_issue: tool(["File", "Filing", "Filed", "an issue"], "create-issue"),
  comment_on_issue: tool(
    ["Comment on", "Commenting on", "Commented on", "an issue"],
    "comment-issue",
  ),
  set_issue_state: tool(["Change", "Changing", "Changed", "an issue's state"], "set-issue-state"),
  link_issue: tool(["Link", "Linking", "Linked", "an issue"], "link-issue"),
  unlink_issue: tool(["Unlink", "Unlinking", "Unlinked", "an issue"], "unlink-issue"),
  list_thread_issues: tool(["Check", "Checking", "Checked", "linked issues"], "list-thread-issues"),
  pull_request_read: tool(["Read", "Reading", "Read", "a pull request"], "read-pr", "pull-request"),
  pull_request_list: tool(
    ["List", "Listing", "Listed", "pull requests"],
    "list-repo-prs",
    "pull-request",
  ),
  pull_request_create: tool(
    ["Open", "Opening", "Opened", "a pull request"],
    "create-pr",
    "pull-request",
  ),
  pull_request_update: tool(
    ["Update", "Updating", "Updated", "a pull request"],
    "update-pr",
    "pull-request",
  ),
  pull_request_respond: tool(
    ["Respond", "Responding", "Responded", "on a pull request"],
    "respond-pr",
    "pull-request",
  ),
  pull_request_review: tool(
    ["Review", "Reviewing", "Reviewed", "a pull request"],
    "review-pr",
    "pull-request",
  ),
  ci_logs: tool(["Read", "Reading", "Read", "CI logs"], "ci-logs", "pull-request"),
  ci_rerun: tool(["Re-run", "Re-running", "Re-ran", "CI"], "ci-rerun", "pull-request"),
  pull_request_merge: tool(
    ["Merge", "Merging", "Merged", "a pull request"],
    "merge-pr",
    "pull-request",
  ),
  orchestrator_capabilities: tool(
    ["Get", "Getting", "Got", "orchestration capabilities"],
    "capabilities",
  ),
  delegate_task: tool(["Delegate", "Delegating", "Delegated", "a child task"], "delegate"),
  task_status: tool(["Get", "Getting", "Got", "delegated task status"], "task-status"),
  task_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a delegated task"],
    "task-cancel",
  ),
  schedule_task: tool(["Schedule", "Scheduling", "Scheduled", "a task"], "schedule-create"),
  list_scheduled_tasks: tool(["List", "Listing", "Listed", "scheduled tasks"], "schedule-list"),
  update_scheduled_task: tool(
    ["Update", "Updating", "Updated", "a scheduled task"],
    "schedule-update",
  ),
  delete_scheduled_task: tool(
    ["Delete", "Deleting", "Requested deletion of", "a scheduled task"],
    "schedule-delete",
  ),
  request_secret: tool(["Ask for", "Asking for", "Asked for", "a secret"], "secret-request"),
  create_threads: tool(["Create", "Creating", "Created", "Deck threads"], "thread-create"),
  deck_thread_start: tool(["Start", "Starting", "Started", "a Deck thread"], "thread-create"),
  deck_thread_list: tool(["List", "Listing", "Listed", "Deck threads"], "thread-list"),
  deck_thread_read: tool(["Read", "Reading", "Read", "a Deck thread"], "thread-read"),
  deck_thread_send: tool(["Send", "Sending", "Sent", "to a Deck thread"], "thread-send"),
  deck_thread_wait: tool(["Wait", "Waiting", "Waited", "for a Deck thread"], "thread-wait"),
  deck_workflow_stop: tool(
    ["Stop", "Stopping", "Requested a stop for", "a workflow"],
    "workflow-stop",
  ),
  deck_background_wait: tool(
    ["Update", "Updating", "Updated", "background waits"],
    "background-wait",
  ),
  deck_thread_interrupt: tool(
    ["Interrupt", "Interrupting", "Requested an interrupt of", "a Deck thread"],
    "thread-interrupt",
  ),
  deck_worktree_handoff: tool(
    ["Hand off", "Handing off", "Handed off", "thread to a git worktree"],
    "worktree-handoff",
  ),
  deck_worktree_status: tool(
    ["Get", "Getting", "Got", "thread worktree status"],
    "worktree-status",
  ),
  preview_status: tool(["Get", "Getting", "Got", "preview browser status"], "browser", "browser"),
  preview_open: tool(
    ["Open", "Opening", "Opened", "a page in the preview browser"],
    "browser",
    "browser",
  ),
  preview_navigate: tool(
    ["Navigate", "Navigating", "Navigated", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_dialog: tool(
    ["Respond", "Responding", "Responded", "to a preview browser dialog"],
    "browser",
    "browser",
  ),
  preview_snapshot: tool(
    ["Take a snapshot of", "Taking a snapshot of", "Took a snapshot of", "the preview page"],
    "browser",
    "browser",
    "Snapshot the preview page",
  ),
  preview_act: tool(["Use", "Using", "Used", "the preview browser"], "browser", "browser"),
  preview_click: tool(
    ["Click", "Clicking", "Clicked", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_press: tool(
    ["Press", "Pressing", "Pressed", "a key in the preview browser"],
    "browser",
    "browser",
  ),
  preview_type: tool(["Type", "Typing", "Typed", "in the preview browser"], "browser", "browser"),
  preview_hover: tool(
    ["Hover", "Hovering", "Hovered", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_select: tool(
    ["Choose", "Choosing", "Chose", "an option in the preview browser"],
    "browser",
    "browser",
  ),
  preview_drag: tool(
    ["Drag", "Dragging", "Dragged", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_upload: tool(
    ["Upload", "Uploading", "Uploaded", "files to the preview browser"],
    "browser",
    "browser",
  ),
  preview_scroll: tool(
    ["Scroll", "Scrolling", "Scrolled", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_resize: tool(
    ["Resize", "Resizing", "Resized", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_evaluate: tool(
    ["Evaluate", "Evaluating", "Evaluated", "script in the preview browser"],
    "browser",
    "browser",
  ),
  preview_wait_for: tool(
    ["Wait", "Waiting", "Waited", "for the preview page"],
    "browser",
    "browser",
  ),
  preview_set_appearance: tool(
    ["Set", "Setting", "Set", "preview browser appearance"],
    "browser",
    "browser",
  ),
  preview_recording_start: tool(
    ["Start", "Starting", "Started", "recording the preview browser"],
    "browser",
    "browser",
  ),
  preview_recording_stop: tool(
    ["Stop", "Stopping", "Stopped", "recording the preview browser"],
    "browser",
    "browser",
  ),
  device_list: tool(["List", "Listing", "Listed", "simulators and emulators"], "device", "device"),
  device_open: tool(
    ["Open", "Opening", "Opened", "a device in the Device panel"],
    "device",
    "device",
  ),
  device_screenshot: tool(
    ["Take a screenshot of", "Taking a screenshot of", "Took a screenshot of", "the device"],
    "device",
    "device",
  ),
  device_close: tool(["Close", "Closing", "Closed", "a device"], "device", "device"),
  run_scheduled_task_now: tool(
    ["Run", "Running", "Requested a run of", "a scheduled task"],
    "schedule-run",
  ),
  deck_queue: tool(["Manage", "Managing", "Managed", "queued messages"], "queue-edit"),
  deck_pending_request: tool(
    ["Handle", "Handling", "Handled", "pending questions"],
    "question-respond",
  ),
  deck_workflow: tool(["Use", "Using", "Used", "workflow runs"], "thread-send"),
  deck_submit_output: tool(["Submit", "Submitting", "Submitted", "the result"], "thread-send"),
  deck_queue_list: tool(["List", "Listing", "Listed", "queued messages"], "queue-list"),
  deck_queue_read: tool(["Read", "Reading", "Read", "a queued message"], "queue-read"),
  deck_queue_edit: tool(["Edit", "Editing", "Edited", "a queued message"], "queue-edit"),
  deck_queue_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a queued run"],
    "queue-cancel",
  ),
  deck_queue_reorder: tool(["Reorder", "Reordering", "Reordered", "a queued run"], "queue-reorder"),
  deck_queue_promote_to_steer: tool(
    ["Steer with", "Steering with", "Requested steering with", "a queued message"],
    "queue-steer",
  ),
  deck_pending_request_list: tool(
    ["List", "Listing", "Listed", "pending questions"],
    "question-list",
  ),
  deck_pending_request_read: tool(
    ["Read", "Reading", "Read", "pending questions"],
    "question-read",
  ),
  deck_pending_request_respond: tool(
    ["Answer", "Answering", "Answered", "pending questions"],
    "question-respond",
  ),
  deck_thread_configuration: tool(
    ["Read", "Reading", "Read", "thread configuration"],
    "thread-configuration",
  ),
  deck_thread_configure: tool(
    ["Use", "Using", "Used", "thread model settings"],
    "thread-configure",
  ),
  deck_thread_transfer: tool(["Use", "Using", "Used", "thread transfers"], "thread-fork"),
  deck_thread_fork: tool(["Fork", "Forking", "Requested a fork of", "this thread"], "thread-fork"),
  deck_thread_merge_back: tool(
    ["Merge", "Merging", "Requested a merge of", "thread context"],
    "thread-merge",
  ),
  deck_thread_search: tool(["Search", "Searching", "Searched", "thread content"], "thread-search"),
  deck_thread_transfers: tool(["Read", "Reading", "Read", "thread transfers"], "thread-transfers"),
  deck_thread_organize: tool(
    ["Organize", "Organizing", "Organized", "a thread"],
    "thread-organize",
  ),
  deck_thread_update: tool(
    ["Update", "Updating", "Updated", "Deck thread metadata"],
    "thread-update",
  ),
  deck_worktree_list: tool(["List", "Listing", "Listed", "workspace branches"], "worktree-list"),
  deck_preview_list: tool(["List", "Listing", "Listed", "preview tabs"], "browser", "browser"),
  deck_preview_close: tool(["Close", "Closing", "Closed", "a preview tab"], "browser", "browser"),
  deck_environment_read: tool(
    ["Read", "Reading", "Read", "environment preferences"],
    "environment-read",
  ),
  deck_environment_links: tool(
    ["List", "Listing", "Listed", "linked environments"],
    "environment-links",
  ),
  deck_environment_link: tool(
    ["Ask to link", "Asking to link", "Asked to link", "an environment"],
    "environment-link",
  ),
  deck_environment_unlink: tool(
    ["Forget", "Forgetting", "Forgot", "a linked environment"],
    "environment-unlink",
  ),
  deck_environment_preferences_update: tool(
    ["Update", "Updating", "Updated", "environment preferences"],
    "environment-update",
  ),
  deck_theme_read: tool(["Read", "Reading", "Read", "themes"], "theme-read"),
  deck_theme_set: tool(["Set", "Setting", "Set", "the theme"], "theme-set"),
  deck_thread_launch: tool(
    ["Launch", "Launching", "Launched", "a project thread"],
    "thread-create",
  ),
  deck_project_list: tool(["List", "Listing", "Listed", "projects"], "project-list"),
  deck_project_read: tool(["Read", "Reading", "Read", "a project"], "project-read"),
  deck_project_create: tool(
    ["Register", "Registering", "Registered", "a project"],
    "project-create",
  ),
  deck_project_update: tool(["Update", "Updating", "Updated", "a project"], "project-update"),
  deck_project_delete: tool(["Delete", "Deleting", "Deleted", "a project"], "project-delete"),
  deck_project_clone: tool(["Clone", "Cloning", "Cloned", "a repository"], "project-clone"),
  deck_attachment_prepare_upload: tool(
    ["Prepare", "Preparing", "Prepared", "an attachment upload"],
    "attachment-prepare",
  ),
  deck_attachment_discard: tool(
    ["Discard", "Discarding", "Discarded", "a pending attachment"],
    "attachment-discard",
  ),
  deck_thread_send_attachments: tool(["Send", "Sending", "Sent", "attachments"], "attachment-send"),
  html_preview: tool(["Preview", "Previewing", "Previewed", "an HTML page"], "html-preview"),
  html_render: tool(["Render", "Rendering", "Rendered", "an HTML page"], "html-render"),
  send_to_user: tool(["Send", "Sending", "Sent", "a message"], "send-to-user"),
  connectors_list: tool(["Check", "Checking", "Checked", "connected apps"], "connectors-list"),
  connectors_search_actions: tool(
    ["Search", "Searching", "Searched", "app actions"],
    "connectors-search",
  ),
  connectors_execute: tool(["Use", "Using", "Used", "a connected app"], "connectors-execute"),
};

export const DECK_MCP_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(DECK_MCP_TOOLS));

const CONNECTOR_TOOL_NAMES: ReadonlySet<string> = new Set([
  "connectors_list",
  "connectors_search_actions",
  "connectors_execute",
]);

const CONNECTOR_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  gmail: "Gmail",
  outlook: "Microsoft Outlook",
  googlecalendar: "Google Calendar",
  googlemeet: "Google Meet",
  zoom: "Zoom",
  fathom: "Fathom",
  calendly: "Calendly",
  cal: "Cal.com",
  slack: "Slack",
  discord: "Discord",
  microsoft_teams: "Microsoft Teams",
  whatsapp: "WhatsApp",
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  linear: "Linear",
  jira: "Jira",
  sentry: "Sentry",
  pagerduty: "PagerDuty",
  supabase: "Supabase",
  prisma: "Prisma",
  googlebigquery: "Google BigQuery",
  hugging_face: "Hugging Face",
  notion: "Notion",
  googledrive: "Google Drive",
  googledocs: "Google Docs",
  googlesheets: "Google Sheets",
  googleslides: "Google Slides",
  googletasks: "Google Tasks",
  dropbox: "Dropbox",
  one_drive: "OneDrive",
  onedrive: "OneDrive",
  box: "Box",
  microsoft_word: "Microsoft Word",
  excel: "Microsoft Excel",
  microsoft_powerpoint: "Microsoft PowerPoint",
  confluence: "Confluence",
  airtable: "Airtable",
  clickup: "ClickUp",
  asana: "Asana",
  monday: "Monday.com",
  trello: "Trello",
  todoist: "Todoist",
  basecamp: "Basecamp",
  productboard: "Productboard",
  figma: "Figma",
  canva: "Canva",
  miro: "Miro",
  contentful: "Contentful",
  youtube: "YouTube",
  google_analytics: "Google Analytics",
  google_search_console: "Search Console",
  hubspot: "HubSpot",
  salesforce: "Salesforce",
  pipedrive: "Pipedrive",
  attio: "Attio",
  linkedin: "LinkedIn",
  mailchimp: "Mailchimp",
  resend: "Resend",
  typeform: "Typeform",
  intercom: "Intercom",
  zendesk: "Zendesk",
  stripe: "Stripe",
  quickbooks: "QuickBooks",
  freshbooks: "FreshBooks",
  harvest: "Harvest",
  square: "Square",
  gumroad: "Gumroad",
  boldsign: "BoldSign",
  greenhouse: "Greenhouse",
  google_classroom: "Google Classroom",
  stack_exchange: "Stack Exchange",
  reddit: "Reddit",
};

const CONNECTOR_PREFIX_TO_SLUG: ReadonlyArray<readonly [prefix: string, slug: string]> =
  Object.keys(CONNECTOR_DISPLAY_NAMES)
    .sort((a, b) => b.length - a.length)
    .map((id) => [`${id.toLowerCase()}_`, id === "onedrive" ? "one_drive" : id.toLowerCase()]);

const DARK_MONOCHROME_CONNECTOR_SLUGS: ReadonlySet<string> = new Set([
  "tavily",
  "attio",
  "zendesk",
  "github",
  "vercel",
  "twitter",
  "x",
  "notion",
  "openai",
  "anthropic",
  "resend",
  "cal",
  "clerk",
  "cursor",
  "apple",
  "nextjs",
  "prisma",
  "render",
  "deno",
  "bun",
  "upstash",
  "planetscale",
  "framer",
]);

const COMPOSIO_LOGO_URL_PREFIX = "https://logos.composio.dev/api/";
const SAFE_TOOLKIT_SLUG_RE = /^[a-z0-9_-]+$/i;

const CONNECTOR_COMPACT_TO_SLUG: ReadonlyMap<string, string> = new Map(
  Object.entries(CONNECTOR_DISPLAY_NAMES).flatMap(([id, name]) => {
    const slug = id === "onedrive" ? "one_drive" : id.toLowerCase();
    return [
      [id.toLowerCase().replace(/[\s_.-]+/g, ""), slug],
      [name.toLowerCase().replace(/[\s_.-]+/g, ""), slug],
    ];
  }),
);

function parseObjectInput(value: unknown, depth = 0): SummaryInput | undefined {
  if (depth > 3 || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("{")) return undefined;
    try {
      return parseObjectInput(JSON.parse(trimmed), depth + 1);
    } catch {
      return undefined;
    }
  }
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as SummaryInput;
  // Unwrap Cursor MCP args envelopes.
  if (typeof record.toolName === "string" && record.args !== undefined) {
    return parseObjectInput(record.args, depth + 1) ?? record;
  }
  return record;
}

function isProxyToolCallLabel(toolName: string | null | undefined): boolean {
  if (!toolName) return false;
  const label = normalizeT3McpToolLabel(toolName);
  return /(?:^|__|[-_.:/ ])tool_call$/i.test(label);
}

function unwrapConnectorProxyCall(
  toolName: string | null | undefined,
  input: unknown,
): {
  readonly toolName: "connectors_list" | "connectors_search_actions" | "connectors_execute";
  readonly input: SummaryInput | undefined;
} | null {
  if (!isProxyToolCallLabel(toolName)) return null;
  const record = parseObjectInput(input);
  const target = typeof record?.name === "string" ? record.name.trim() : "";
  if (!CONNECTOR_TOOL_NAMES.has(target)) return null;
  return {
    toolName: target as "connectors_list" | "connectors_search_actions" | "connectors_execute",
    input: parseObjectInput(record?.arguments ?? record?.args ?? record?.input),
  };
}

function resolveKnownConnectorSlug(identifier: string | null | undefined): string | null {
  const raw = identifier?.trim() ?? "";
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (Object.hasOwn(CONNECTOR_DISPLAY_NAMES, lower)) {
    return lower === "onedrive" ? "one_drive" : lower;
  }
  const compact = lower.replace(/[\s_.-]+/g, "");
  return CONNECTOR_COMPACT_TO_SLUG.get(compact) ?? null;
}

/** Resolve a connector ID, toolkit slug, or display name into a clean UI app name. */
export function resolveConnectorDisplayName(
  identifier: string | null | undefined,
  options?: { readonly knownOnly?: boolean },
): string | null {
  const raw = identifier?.trim() ?? "";
  if (!raw) return null;
  const knownSlug = resolveKnownConnectorSlug(raw);
  if (knownSlug !== null) {
    return CONNECTOR_DISPLAY_NAMES[knownSlug] ?? null;
  }
  if (options?.knownOnly === true) return null;
  const words = raw.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return null;
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function inferConnectorSlugFromActionSlug(actionSlug: string): string | null {
  const lower = actionSlug.trim().toLowerCase();
  if (!lower) return null;
  for (const [prefix, slug] of CONNECTOR_PREFIX_TO_SLUG) {
    if (lower.startsWith(prefix)) return slug;
  }
  const underscore = lower.indexOf("_");
  if (underscore > 0) {
    return resolveKnownConnectorSlug(lower.slice(0, underscore));
  }
  return null;
}

function resolveConnectorSlugForAction(
  action: "connectors-list" | "connectors-search" | "connectors-execute",
  input: unknown,
): string | null {
  const raw = parseObjectInput(input);
  if (!raw) return null;
  const record =
    typeof raw.name === "string" && CONNECTOR_TOOL_NAMES.has(raw.name.trim())
      ? (parseObjectInput(raw.arguments ?? raw.args ?? raw.input) ?? raw)
      : raw;
  if (action === "connectors-execute") {
    const connectorId =
      typeof record.connectorId === "string"
        ? record.connectorId
        : typeof record.toolkitSlug === "string"
          ? record.toolkitSlug
          : undefined;
    const rawSlug = connectorId?.trim().toLowerCase() ?? "";
    const known = resolveKnownConnectorSlug(rawSlug);
    if (known !== null) return known;
    if (rawSlug && SAFE_TOOLKIT_SLUG_RE.test(rawSlug)) return rawSlug;
    return typeof record.actionSlug === "string"
      ? inferConnectorSlugFromActionSlug(record.actionSlug)
      : null;
  }
  if (action === "connectors-search") {
    const toolkitSlug =
      typeof record.toolkitSlug === "string"
        ? record.toolkitSlug
        : typeof record.connectorId === "string"
          ? record.connectorId
          : undefined;
    const rawSlug = toolkitSlug?.trim().toLowerCase() ?? "";
    const known = resolveKnownConnectorSlug(rawSlug);
    if (known !== null) return known;
    return rawSlug && SAFE_TOOLKIT_SLUG_RE.test(rawSlug) ? rawSlug : null;
  }
  return typeof record.query === "string" ? resolveKnownConnectorSlug(record.query) : null;
}

/** Resolve the friendly app name (e.g. "Gmail") for a connector MCP tool call from its input. */
export function resolveConnectorToolAppNameForAction(
  action: "connectors-list" | "connectors-search" | "connectors-execute",
  input: unknown,
): string | null {
  const slug = resolveConnectorSlugForAction(action, input);
  return slug === null ? null : resolveConnectorDisplayName(slug);
}

/** Resolve the Composio toolkit slug for a connector MCP tool call (direct or proxied). */
export function resolveConnectorToolToolkitSlug(
  toolName: string | null | undefined,
  input: unknown,
): string | null {
  const directId = toolName == null ? null : resolveT3McpToolName(toolName);
  const proxied = directId === null ? unwrapConnectorProxyCall(toolName, input) : null;
  const resolvedId = directId ?? proxied?.toolName ?? null;
  const resolvedInput = proxied ? proxied.input : input;
  if (resolvedId === "connectors_execute") {
    return resolveConnectorSlugForAction("connectors-execute", resolvedInput);
  }
  if (resolvedId === "connectors_search_actions") {
    return resolveConnectorSlugForAction("connectors-search", resolvedInput);
  }
  if (resolvedId === "connectors_list") {
    return resolveConnectorSlugForAction("connectors-list", resolvedInput);
  }
  return null;
}

/** Resolve the Composio app logo URL for a connector MCP tool call. */
export function resolveConnectorToolLogoUrl(
  toolName: string | null | undefined,
  input: unknown,
): string | null {
  const slug = resolveConnectorToolToolkitSlug(toolName, input);
  return slug !== null && SAFE_TOOLKIT_SLUG_RE.test(slug)
    ? `${COMPOSIO_LOGO_URL_PREFIX}${encodeURIComponent(slug)}`
    : null;
}

export function isComposioConnectorLogoUrl(url: string): boolean {
  return url.startsWith(COMPOSIO_LOGO_URL_PREFIX);
}

export function isDarkMonochromeConnectorLogoUrl(url: string): boolean {
  if (!url.startsWith(COMPOSIO_LOGO_URL_PREFIX)) return false;
  const slug = decodeURIComponent(url.slice(COMPOSIO_LOGO_URL_PREFIX.length)).toLowerCase();
  return DARK_MONOCHROME_CONNECTOR_SLUGS.has(slug);
}

/** Resolve a curated connector display name, slug, and logo URL from an app name or slug. */
export function resolveConnectorMention(identifier: string | null | undefined): {
  readonly appName: string;
  readonly slug: string;
  readonly logoUrl: string;
} | null {
  const slug = resolveKnownConnectorSlug(identifier);
  if (slug === null) return null;
  return {
    appName: CONNECTOR_DISPLAY_NAMES[slug] ?? identifier!.trim(),
    slug,
    logoUrl: `${COMPOSIO_LOGO_URL_PREFIX}${encodeURIComponent(slug)}`,
  };
}

export function resolveConnectorToolAppName(
  toolName: string | null | undefined,
  input: unknown,
): string | null {
  const slug = resolveConnectorToolToolkitSlug(toolName, input);
  return slug === null ? null : resolveConnectorDisplayName(slug);
}

export {
  formatConnectorActionPresentation,
  formatConnectorActionSummary,
  summarizeConnectorActionGroup,
  type ConnectorActionCallInput,
  type ConnectorActionPresentation,
  type ConnectorActionStatus,
} from "./connectorActionPresentation.ts";

function normalizeT3McpToolLabel(value: string): string {
  return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
}

// Timelines resolve every work row's tool name on each update; names repeat across updates.
// ACP titles can carry whole commands, so long labels are parsed but not kept.
const toolNameCache = new Map<string, string | null>();
const TOOL_NAME_CACHE_LIMIT = 10_000;
const TOOL_NAME_CACHE_MAX_KEY_LENGTH = 256;

function resolveT3McpToolName(value: string): string | null {
  if (value.length > TOOL_NAME_CACHE_MAX_KEY_LENGTH) return parseT3McpToolName(value);
  const cached = toolNameCache.get(value);
  if (cached !== undefined) return cached;
  const name = parseT3McpToolName(value);
  if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
  toolNameCache.set(value, name);
  return name;
}

// ACP tool prefixes vary; match loosely but require a known display-name entry.
function parseT3McpToolName(value: string): string | null {
  const label = normalizeT3McpToolLabel(value);
  const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
  if (mcpMatch?.groups) {
    const { server, tool } = mcpMatch.groups;
    return server !== undefined &&
      tool !== undefined &&
      DECK_MCP_SERVER_ALIASES.has(server.toLowerCase())
      ? tool
      : null;
  }

  const namespaceMatch =
    /^(?<server>deck[-_]code[-_]direct|deck-code|deck_code|deckcode)(?:[.:/]|\s*·\s*)(?<tool>.+)$/i.exec(
      label,
    );
  if (namespaceMatch?.groups) {
    return namespaceMatch.groups.tool ?? null;
  }

  const prefixed = /^(?:mcp[-_]{1,2})?deck[-_ ]?code(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(label);
  const candidate = prefixed?.groups?.tool ?? label;
  if (Object.hasOwn(DECK_MCP_TOOLS, candidate)) return candidate;
  // OpenCode 2 thread prefixes can contain underscores; choose the longest known tool-name suffix.
  if (!/^deck-code-/i.test(label)) return null;
  let longest: string | null = null;
  for (const tool of Object.keys(DECK_MCP_TOOLS)) {
    if (label.endsWith(`_${tool}`) && tool.length > (longest?.length ?? 0)) longest = tool;
  }
  return longest;
}

export function resolveT3McpToolId(toolName: string | null | undefined): string | null {
  const name = toolName == null ? null : resolveT3McpToolName(toolName);
  return name !== null && Object.hasOwn(DECK_MCP_TOOLS, name) ? name : null;
}

type SummaryInput = Readonly<Record<string, unknown>>;

const asSummaryInput = (input: unknown): SummaryInput | undefined =>
  typeof input === "object" && input !== null ? (input as SummaryInput) : undefined;

/** Action tools present each call as the single-purpose tool its action replaced. */
const ACTION_TOOLS: Readonly<Record<string, (action: string) => string | undefined>> = {
  preview_act: (action) => `preview_${action}`,
  deck_queue: (action) => `deck_queue_${action}`,
  deck_pending_request: (action) => `deck_pending_request_${action}`,
  deck_thread_transfer: (action) =>
    ({
      fork: "deck_thread_fork",
      merge_back: "deck_thread_merge_back",
      status: "deck_thread_transfers",
    })[action],
};

/** Pass the call's input so an action tool resolves to the labels and summary of its action. */
export function resolveT3McpToolDefinition(
  toolName: string | null | undefined,
  input?: unknown,
): DeckMcpToolDefinition | null {
  const name = toolName == null ? null : resolveT3McpToolName(toolName);
  if (name === null) {
    const proxied = unwrapConnectorProxyCall(toolName, input);
    return proxied === null ? null : DECK_MCP_TOOLS[proxied.toolName]!;
  }
  if (!Object.hasOwn(DECK_MCP_TOOLS, name)) return null;
  const action = asSummaryInput(input)?.action;
  const actionTool = typeof action === "string" ? ACTION_TOOLS[name]?.(action) : undefined;
  return actionTool !== undefined && Object.hasOwn(DECK_MCP_TOOLS, actionTool)
    ? DECK_MCP_TOOLS[actionTool]!
    : DECK_MCP_TOOLS[name]!;
}

/** Tools whose summary depends on which fields a call sets. */
const ACTION_SUMMARIES: Readonly<
  Record<string, (input: SummaryInput) => DeckMcpToolSummaryAction | undefined>
> = {
  deck_thread_configure: ({ modelSelection }) =>
    modelSelection === undefined ? "thread-configuration" : "thread-configure",
  schedule_task: ({ scheduledTaskId }) =>
    scheduledTaskId === undefined ? "schedule-create" : "schedule-update",
};

export function resolveT3McpSummaryAction(
  toolName: string | null | undefined,
  input: unknown,
): DeckMcpToolSummaryAction | null {
  const definition = resolveT3McpToolDefinition(toolName, input);
  if (definition === null) return null;
  const summarize = ACTION_SUMMARIES[resolveT3McpToolName(toolName!) ?? ""];
  const fields = asSummaryInput(input);
  return (fields && summarize?.(fields)) ?? definition.summaryAction;
}

export function resolveT3McpToolPresentation(
  toolName: string | null | undefined,
  input?: unknown,
): DeckMcpToolPresentation | null {
  const definition = resolveT3McpToolDefinition(toolName, input);
  return definition === null ? null : { displayName: definition.displayName, logo: "deck-code" };
}
