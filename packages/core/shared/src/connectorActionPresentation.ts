import { resolveConnectorDisplayName } from "./deckMcpToolPresentation.ts";

export type ConnectorActionStatus =
  | "inProgress"
  | "completed"
  | "failed"
  | "declined"
  | "stopped"
  | "other";

export interface ConnectorActionPresentation {
  readonly inProgress: string;
  readonly completed: string;
  readonly failed: string;
  readonly shortLabel: string;
  readonly appName: string;
  /** Used to collapse consecutive calls into natural summaries like "Created 4 labels in Gmail". */
  readonly groupKey?: string;
  readonly groupPast?: string;
  readonly groupActive?: string;
  readonly groupNounSingular?: string;
  readonly groupNounPlural?: string;
}

export interface ConnectorActionCallInput {
  readonly actionSlug?: string | null | undefined;
  readonly connectorId?: string | null | undefined;
  readonly toolkitSlug?: string | null | undefined;
  readonly arguments?: unknown;
  readonly status?: string | undefined;
}

function asRecord(value: unknown, depth = 0): Record<string, unknown> | undefined {
  if (depth > 3 || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("{")) return undefined;
    try {
      return asRecord(JSON.parse(trimmed), depth + 1);
    } catch {
      return undefined;
    }
  }
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.name === "string" && record.arguments !== undefined) {
    return asRecord(record.arguments, depth + 1) ?? record;
  }
  return record;
}

function unwrapExecuteInput(raw: unknown): {
  readonly actionSlug: string | null;
  readonly connectorId: string | null;
  readonly toolkitSlug: string | null;
  readonly args: Record<string, unknown> | undefined;
} {
  const record = asRecord(raw);
  if (!record) {
    return { actionSlug: null, connectorId: null, toolkitSlug: null, args: undefined };
  }
  const nestedArgs = asRecord(record.arguments) ?? asRecord(record.args) ?? asRecord(record.input);
  return {
    actionSlug: typeof record.actionSlug === "string" ? record.actionSlug : null,
    connectorId: typeof record.connectorId === "string" ? record.connectorId : null,
    toolkitSlug: typeof record.toolkitSlug === "string" ? record.toolkitSlug : null,
    args: nestedArgs,
  };
}

function readStringArg(
  args: Record<string, unknown> | undefined,
  keys: ReadonlyArray<string>,
): string | null {
  if (!args) return null;
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string") {
      const cleaned = value.replace(/\s+/g, " ").trim();
      if (cleaned.length > 0) {
        return cleaned.length > 52 ? `${cleaned.slice(0, 49)}...` : cleaned;
      }
    }
  }
  return null;
}

function readStringArrayArg(
  args: Record<string, unknown> | undefined,
  key: string,
): ReadonlyArray<string> {
  const value = args?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function quoted(value: string | null): string {
  return value ? ` "${value}"` : "";
}

function hasInboxRemoval(args: Record<string, unknown> | undefined): boolean {
  return readStringArrayArg(args, "remove_label_ids").some((id) => id.toUpperCase() === "INBOX");
}

function inferAppName(input: {
  readonly actionSlug: string | null;
  readonly connectorId?: string | null | undefined;
  readonly toolkitSlug?: string | null | undefined;
}): string {
  const explicit =
    resolveConnectorDisplayName(input.connectorId, { knownOnly: true }) ??
    resolveConnectorDisplayName(input.toolkitSlug, { knownOnly: true });
  if (explicit) return explicit;
  if (input.actionSlug) {
    const upper = input.actionSlug.trim().toUpperCase();
    const prefix = upper.split("_")[0]?.toLowerCase() ?? "";
    const inferred = resolveConnectorDisplayName(prefix, { knownOnly: true });
    if (inferred) return inferred;
  }
  return (
    resolveConnectorDisplayName(input.connectorId) ??
    resolveConnectorDisplayName(input.toolkitSlug) ??
    "connected app"
  );
}

interface TemplateContext {
  readonly app: string;
  readonly args: Record<string, unknown> | undefined;
}

type ActionTemplate = (ctx: TemplateContext) => ConnectorActionPresentation;

function makeTemplate(
  inProgress: string,
  completed: string,
  failed: string,
  shortLabel: string,
  appName: string,
  group?: {
    readonly key: string;
    readonly past: string;
    readonly active: string;
    readonly singular: string;
    readonly plural: string;
  },
): ConnectorActionPresentation {
  return {
    inProgress,
    completed,
    failed,
    shortLabel,
    appName,
    ...(group
      ? {
          groupKey: group.key,
          groupPast: group.past,
          groupActive: group.active,
          groupNounSingular: group.singular,
          groupNounPlural: group.plural,
        }
      : {}),
  };
}

const CURATED_TEMPLATES: Readonly<Record<string, ActionTemplate>> = {
  GMAIL_CREATE_LABEL: ({ app, args }) => {
    const name = readStringArg(args, ["label_name", "name"]);
    return makeTemplate(
      `Creating ${app} label${quoted(name)}`,
      `Created ${app} label${quoted(name)}`,
      `Failed to create ${app} label${quoted(name)}`,
      name ? `Create label "${name}"` : "Create label",
      app,
      {
        key: "gmail-create-label",
        past: "Created",
        active: "Creating",
        singular: "label",
        plural: "labels",
      },
    );
  },
  GMAIL_LIST_LABELS: ({ app }) =>
    makeTemplate(
      `Checking ${app} labels`,
      `Checked ${app} labels`,
      `Failed to check ${app} labels`,
      "Check labels",
      app,
    ),
  GMAIL_PATCH_LABEL: ({ app, args }) => {
    const name = readStringArg(args, ["label_name", "name", "id"]);
    return makeTemplate(
      `Updating ${app} label${quoted(name)}`,
      `Updated ${app} label${quoted(name)}`,
      `Failed to update ${app} label${quoted(name)}`,
      name ? `Update label "${name}"` : "Update label",
      app,
      {
        key: "gmail-update-label",
        past: "Updated",
        active: "Updating",
        singular: "label",
        plural: "labels",
      },
    );
  },
  GMAIL_UPDATE_LABEL: ({ app, args }) => {
    const name = readStringArg(args, ["label_name", "name", "id"]);
    return makeTemplate(
      `Updating ${app} label${quoted(name)}`,
      `Updated ${app} label${quoted(name)}`,
      `Failed to update ${app} label${quoted(name)}`,
      name ? `Update label "${name}"` : "Update label",
      app,
      {
        key: "gmail-update-label",
        past: "Updated",
        active: "Updating",
        singular: "label",
        plural: "labels",
      },
    );
  },
  GMAIL_DELETE_LABEL: ({ app, args }) => {
    const name = readStringArg(args, ["label_name", "name", "id"]);
    return makeTemplate(
      `Deleting ${app} label${quoted(name)}`,
      `Deleted ${app} label${quoted(name)}`,
      `Failed to delete ${app} label${quoted(name)}`,
      name ? `Delete label "${name}"` : "Delete label",
      app,
      {
        key: "gmail-delete-label",
        past: "Deleted",
        active: "Deleting",
        singular: "label",
        plural: "labels",
      },
    );
  },
  GMAIL_ADD_LABEL_TO_EMAIL: ({ app, args }) => {
    const addLabels = readStringArrayArg(args, "add_label_ids");
    const archiving = addLabels.length === 0 && hasInboxRemoval(args);
    if (archiving) {
      return makeTemplate(
        `Archiving ${app} message`,
        `Archived ${app} message`,
        `Failed to archive ${app} message`,
        "Archive message",
        app,
        {
          key: "gmail-archive",
          past: "Archived",
          active: "Archiving",
          singular: "message",
          plural: "messages",
        },
      );
    }
    return makeTemplate(
      `Updating labels on ${app} message`,
      `Updated labels on ${app} message`,
      `Failed to update labels on ${app} message`,
      "Update message labels",
      app,
      {
        key: "gmail-label-message",
        past: "Updated",
        active: "Updating",
        singular: "message",
        plural: "messages",
      },
    );
  },
  GMAIL_MODIFY_THREAD_LABELS: ({ app, args }) => {
    const addLabels = readStringArrayArg(args, "add_label_ids");
    const archiving = addLabels.length === 0 && hasInboxRemoval(args);
    if (archiving) {
      return makeTemplate(
        `Archiving ${app} thread`,
        `Archived ${app} thread`,
        `Failed to archive ${app} thread`,
        "Archive thread",
        app,
        {
          key: "gmail-archive-thread",
          past: "Archived",
          active: "Archiving",
          singular: "thread",
          plural: "threads",
        },
      );
    }
    return makeTemplate(
      `Updating labels on ${app} thread`,
      `Updated labels on ${app} thread`,
      `Failed to update labels on ${app} thread`,
      "Update thread labels",
      app,
      {
        key: "gmail-label-thread",
        past: "Updated",
        active: "Updating",
        singular: "thread",
        plural: "threads",
      },
    );
  },
  GMAIL_BATCH_MODIFY_MESSAGES: ({ app, args }) => {
    const count = readStringArrayArg(args, "message_ids").length;
    const archiving =
      hasInboxRemoval(args) && readStringArrayArg(args, "add_label_ids").length === 0;
    const target = count > 0 ? `${count} ${count === 1 ? "message" : "messages"}` : "messages";
    if (archiving) {
      return makeTemplate(
        `Archiving ${target} in ${app}`,
        `Archived ${target} in ${app}`,
        `Failed to archive ${target} in ${app}`,
        `Archive ${target}`,
        app,
      );
    }
    return makeTemplate(
      `Updating labels on ${target} in ${app}`,
      `Updated labels on ${target} in ${app}`,
      `Failed to update labels on ${target} in ${app}`,
      `Update ${target}`,
      app,
    );
  },
  GMAIL_REMOVE_LABEL: ({ app }) =>
    makeTemplate(
      `Removing label in ${app}`,
      `Removed label in ${app}`,
      `Failed to remove label in ${app}`,
      "Remove label",
      app,
    ),
  GMAIL_FETCH_EMAILS: ({ app, args }) => {
    const query = readStringArg(args, ["query", "q"]);
    return makeTemplate(
      query ? `Searching ${app} for "${query}"` : `Checking recent ${app} messages`,
      query ? `Searched ${app} for "${query}"` : `Checked recent ${app} messages`,
      query ? `Failed to search ${app} for "${query}"` : `Failed to check ${app} messages`,
      query ? `Search "${query}"` : "Check messages",
      app,
    );
  },
  GMAIL_LIST_THREADS: ({ app, args }) => {
    const query = readStringArg(args, ["query", "q"]);
    return makeTemplate(
      query ? `Searching ${app} threads for "${query}"` : `Listing ${app} threads`,
      query ? `Searched ${app} threads for "${query}"` : `Listed ${app} threads`,
      query ? `Failed to search ${app} threads for "${query}"` : `Failed to list ${app} threads`,
      query ? `Search threads "${query}"` : "List threads",
      app,
    );
  },
  GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: ({ app }) =>
    makeTemplate(
      `Reading ${app} message`,
      `Read ${app} message`,
      `Failed to read ${app} message`,
      "Read message",
      app,
    ),
  GMAIL_SEND_EMAIL: ({ app, args }) => {
    const subject = readStringArg(args, ["subject"]);
    const to = readStringArg(args, ["recipient_email", "to"]);
    const detail = subject ? ` "${subject}"` : to ? ` to ${to}` : "";
    return makeTemplate(
      `Sending ${app} email${detail}`,
      `Sent ${app} email${detail}`,
      `Failed to send ${app} email${detail}`,
      subject ? `Send "${subject}"` : "Send email",
      app,
      { key: "gmail-send", past: "Sent", active: "Sending", singular: "email", plural: "emails" },
    );
  },
  GMAIL_REPLY_TO_THREAD: ({ app }) =>
    makeTemplate(
      `Replying in ${app}`,
      `Replied in ${app}`,
      `Failed to reply in ${app}`,
      "Reply to thread",
      app,
    ),
  GMAIL_CREATE_EMAIL_DRAFT: ({ app, args }) => {
    const subject = readStringArg(args, ["subject"]);
    return makeTemplate(
      `Creating ${app} draft${quoted(subject)}`,
      `Created ${app} draft${quoted(subject)}`,
      `Failed to create ${app} draft${quoted(subject)}`,
      subject ? `Draft "${subject}"` : "Create draft",
      app,
      {
        key: "gmail-draft",
        past: "Created",
        active: "Creating",
        singular: "draft",
        plural: "drafts",
      },
    );
  },
  GMAIL_MOVE_TO_TRASH: ({ app }) =>
    makeTemplate(
      `Moving ${app} message to Trash`,
      `Moved ${app} message to Trash`,
      `Failed to move ${app} message to Trash`,
      "Move message to Trash",
      app,
      {
        key: "gmail-trash",
        past: "Trashed",
        active: "Trashing",
        singular: "message",
        plural: "messages",
      },
    ),
  GMAIL_TRASH_MESSAGE: ({ app }) =>
    makeTemplate(
      `Moving ${app} message to Trash`,
      `Moved ${app} message to Trash`,
      `Failed to move ${app} message to Trash`,
      "Move message to Trash",
      app,
      {
        key: "gmail-trash",
        past: "Trashed",
        active: "Trashing",
        singular: "message",
        plural: "messages",
      },
    ),

  // Google Calendar
  GOOGLECALENDAR_EVENTS_LIST: ({ app, args }) => {
    const q = readStringArg(args, ["q", "query"]);
    return makeTemplate(
      q ? `Searching ${app} events for "${q}"` : `Checking ${app} events`,
      q ? `Searched ${app} events for "${q}"` : `Checked ${app} events`,
      q ? `Failed to search ${app} events for "${q}"` : `Failed to check ${app} events`,
      q ? `Search events "${q}"` : "Check events",
      app,
    );
  },
  GOOGLECALENDAR_LIST_EVENTS: ({ app, args }) => {
    const q = readStringArg(args, ["q", "query"]);
    return makeTemplate(
      q ? `Searching ${app} events for "${q}"` : `Checking ${app} events`,
      q ? `Searched ${app} events for "${q}"` : `Checked ${app} events`,
      q ? `Failed to search ${app} events for "${q}"` : `Failed to check ${app} events`,
      q ? `Search events "${q}"` : "Check events",
      app,
    );
  },
  GOOGLECALENDAR_CREATE_EVENT: ({ app, args }) => {
    const title = readStringArg(args, ["summary", "title"]);
    return makeTemplate(
      `Creating ${app} event${quoted(title)}`,
      `Created ${app} event${quoted(title)}`,
      `Failed to create ${app} event${quoted(title)}`,
      title ? `Create event "${title}"` : "Create event",
      app,
      {
        key: "gcal-create",
        past: "Created",
        active: "Creating",
        singular: "event",
        plural: "events",
      },
    );
  },
  GOOGLECALENDAR_UPDATE_EVENT: ({ app, args }) => {
    const title = readStringArg(args, ["summary", "title"]);
    return makeTemplate(
      `Updating ${app} event${quoted(title)}`,
      `Updated ${app} event${quoted(title)}`,
      `Failed to update ${app} event${quoted(title)}`,
      title ? `Update event "${title}"` : "Update event",
      app,
      {
        key: "gcal-update",
        past: "Updated",
        active: "Updating",
        singular: "event",
        plural: "events",
      },
    );
  },
  GOOGLECALENDAR_DELETE_EVENT: ({ app }) =>
    makeTemplate(
      `Deleting ${app} event`,
      `Deleted ${app} event`,
      `Failed to delete ${app} event`,
      "Delete event",
      app,
      {
        key: "gcal-delete",
        past: "Deleted",
        active: "Deleting",
        singular: "event",
        plural: "events",
      },
    ),
  GOOGLECALENDAR_FIND_FREE_SLOTS: ({ app }) =>
    makeTemplate(
      `Finding open times in ${app}`,
      `Found open times in ${app}`,
      `Failed to find open times in ${app}`,
      "Find open times",
      app,
    ),

  // Google Drive
  GOOGLEDRIVE_FIND_FILE: ({ app, args }) => {
    const q = readStringArg(args, ["q", "query"]);
    return makeTemplate(
      q ? `Searching ${app} for "${q}"` : `Searching ${app} files`,
      q ? `Searched ${app} for "${q}"` : `Searched ${app} files`,
      q ? `Failed to search ${app} for "${q}"` : `Failed to search ${app} files`,
      q ? `Find "${q}"` : "Search files",
      app,
    );
  },
  GOOGLEDRIVE_LIST_FILES: ({ app }) =>
    makeTemplate(
      `Listing ${app} files`,
      `Listed ${app} files`,
      `Failed to list ${app} files`,
      "List files",
      app,
    ),
  GOOGLEDRIVE_GET_FILE_METADATA: ({ app }) =>
    makeTemplate(
      `Checking ${app} file details`,
      `Checked ${app} file details`,
      `Failed to check ${app} file details`,
      "Check file details",
      app,
    ),
  GOOGLEDRIVE_CREATE_FOLDER: ({ app, args }) => {
    const name = readStringArg(args, ["folder_name", "name"]);
    return makeTemplate(
      `Creating ${app} folder${quoted(name)}`,
      `Created ${app} folder${quoted(name)}`,
      `Failed to create ${app} folder${quoted(name)}`,
      name ? `Create folder "${name}"` : "Create folder",
      app,
      {
        key: "gdrive-folder",
        past: "Created",
        active: "Creating",
        singular: "folder",
        plural: "folders",
      },
    );
  },
  GOOGLEDRIVE_DELETE_FILE: ({ app }) =>
    makeTemplate(
      `Deleting ${app} file`,
      `Deleted ${app} file`,
      `Failed to delete ${app} file`,
      "Delete file",
      app,
    ),
  GOOGLEDRIVE_UPDATE_FILE: ({ app, args }) => {
    const name = readStringArg(args, ["name"]);
    return makeTemplate(
      `Updating ${app} file${quoted(name)}`,
      `Updated ${app} file${quoted(name)}`,
      `Failed to update ${app} file${quoted(name)}`,
      name ? `Update "${name}"` : "Update file",
      app,
    );
  },

  // Google Docs
  GOOGLEDOCS_GET_DOCUMENT_BY_ID: ({ app }) =>
    makeTemplate(
      `Reading ${app} document`,
      `Read ${app} document`,
      `Failed to read ${app} document`,
      "Read document",
      app,
    ),
  GOOGLEDOCS_CREATE_DOCUMENT: ({ app, args }) => {
    const title = readStringArg(args, ["title"]);
    return makeTemplate(
      `Creating ${app} document${quoted(title)}`,
      `Created ${app} document${quoted(title)}`,
      `Failed to create ${app} document${quoted(title)}`,
      title ? `Create "${title}"` : "Create document",
      app,
      {
        key: "gdocs-create",
        past: "Created",
        active: "Creating",
        singular: "document",
        plural: "documents",
      },
    );
  },

  // Google Sheets
  GOOGLESHEETS_BATCH_GET: ({ app }) =>
    makeTemplate(
      `Reading ${app} values`,
      `Read ${app} values`,
      `Failed to read ${app} values`,
      "Read spreadsheet",
      app,
    ),
  GOOGLESHEETS_GET_SPREADSHEET_VALUES: ({ app }) =>
    makeTemplate(
      `Reading ${app} values`,
      `Read ${app} values`,
      `Failed to read ${app} values`,
      "Read spreadsheet",
      app,
    ),
  GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND: ({ app, args }) => {
    const range = readStringArg(args, ["range"]);
    return makeTemplate(
      range ? `Adding rows to ${app} (${range})` : `Adding rows to ${app}`,
      range ? `Added rows to ${app} (${range})` : `Added rows to ${app}`,
      `Failed to add rows to ${app}`,
      "Add spreadsheet rows",
      app,
    );
  },
  GOOGLESHEETS_BATCH_UPDATE: ({ app, args }) => {
    const sheet = readStringArg(args, ["sheet_name"]);
    return makeTemplate(
      sheet ? `Updating ${app} sheet "${sheet}"` : `Updating ${app} spreadsheet`,
      sheet ? `Updated ${app} sheet "${sheet}"` : `Updated ${app} spreadsheet`,
      `Failed to update ${app} spreadsheet`,
      sheet ? `Update "${sheet}"` : "Update spreadsheet",
      app,
    );
  },
  GOOGLESHEETS_CLEAR_SHEET_VALUES: ({ app }) =>
    makeTemplate(
      `Clearing ${app} values`,
      `Cleared ${app} values`,
      `Failed to clear ${app} values`,
      "Clear sheet values",
      app,
    ),

  SLACK_LIST_ALL_CHANNELS: ({ app }) =>
    makeTemplate(
      `Listing ${app} channels`,
      `Listed ${app} channels`,
      `Failed to list ${app} channels`,
      "List channels",
      app,
    ),
  SLACK_LIST_CONVERSATIONS: ({ app }) =>
    makeTemplate(
      `Listing ${app} channels`,
      `Listed ${app} channels`,
      `Failed to list ${app} channels`,
      "List channels",
      app,
    ),
  SLACK_FETCH_CONVERSATION_HISTORY: ({ app, args }) => {
    const channel = readStringArg(args, ["channel"]);
    return makeTemplate(
      channel ? `Reading ${app} history in ${channel}` : `Reading ${app} history`,
      channel ? `Read ${app} history in ${channel}` : `Read ${app} history`,
      `Failed to read ${app} history`,
      "Read channel history",
      app,
    );
  },
  SLACK_SEND_MESSAGE: ({ app, args }) => {
    const channel = readStringArg(args, ["channel"]);
    return makeTemplate(
      channel ? `Sending ${app} message to ${channel}` : `Sending ${app} message`,
      channel ? `Sent ${app} message to ${channel}` : `Sent ${app} message`,
      `Failed to send ${app} message`,
      "Send message",
      app,
      {
        key: "slack-send",
        past: "Sent",
        active: "Sending",
        singular: "message",
        plural: "messages",
      },
    );
  },
  SLACK_SEARCH_MESSAGES: ({ app, args }) => {
    const q = readStringArg(args, ["query"]);
    return makeTemplate(
      q ? `Searching ${app} for "${q}"` : `Searching ${app} messages`,
      q ? `Searched ${app} for "${q}"` : `Searched ${app} messages`,
      `Failed to search ${app} messages`,
      q ? `Search "${q}"` : "Search messages",
      app,
    );
  },
  SLACK_ARCHIVE_CONVERSATION: ({ app, args }) => {
    const channel = readStringArg(args, ["channel"]);
    return makeTemplate(
      channel ? `Archiving ${app} channel ${channel}` : `Archiving ${app} channel`,
      channel ? `Archived ${app} channel ${channel}` : `Archived ${app} channel`,
      `Failed to archive ${app} channel`,
      "Archive channel",
      app,
    );
  },
  SLACK_DELETE_MESSAGE: ({ app }) =>
    makeTemplate(
      `Deleting ${app} message`,
      `Deleted ${app} message`,
      `Failed to delete ${app} message`,
      "Delete message",
      app,
    ),

  NOTION_SEARCH_NOTION_PAGE: ({ app, args }) => {
    const q = readStringArg(args, ["query"]);
    return makeTemplate(
      q ? `Searching ${app} for "${q}"` : `Searching ${app} pages`,
      q ? `Searched ${app} for "${q}"` : `Searched ${app} pages`,
      `Failed to search ${app} pages`,
      q ? `Search "${q}"` : "Search pages",
      app,
    );
  },
  NOTION_FETCH_ROW: ({ app }) =>
    makeTemplate(
      `Reading ${app} page`,
      `Read ${app} page`,
      `Failed to read ${app} page`,
      "Read page",
      app,
    ),
  NOTION_CREATE_NOTION_PAGE: ({ app, args }) => {
    const title = readStringArg(args, ["title"]);
    return makeTemplate(
      `Creating ${app} page${quoted(title)}`,
      `Created ${app} page${quoted(title)}`,
      `Failed to create ${app} page${quoted(title)}`,
      title ? `Create "${title}"` : "Create page",
      app,
      {
        key: "notion-create",
        past: "Created",
        active: "Creating",
        singular: "page",
        plural: "pages",
      },
    );
  },
  NOTION_QUERY_DATABASE: ({ app }) =>
    makeTemplate(
      `Querying ${app} database`,
      `Queried ${app} database`,
      `Failed to query ${app} database`,
      "Query database",
      app,
    ),
  NOTION_APPEND_BLOCK_CHILDREN: ({ app }) =>
    makeTemplate(
      `Adding content to ${app} page`,
      `Added content to ${app} page`,
      `Failed to update ${app} page`,
      "Add page content",
      app,
    ),
  NOTION_UPDATE_PAGE: ({ app, args }) => {
    const archiving = args?.archived === true || args?.in_trash === true;
    if (archiving) {
      return makeTemplate(
        `Archiving ${app} page`,
        `Archived ${app} page`,
        `Failed to archive ${app} page`,
        "Archive page",
        app,
      );
    }
    return makeTemplate(
      `Updating ${app} page`,
      `Updated ${app} page`,
      `Failed to update ${app} page`,
      "Update page",
      app,
    );
  },
  NOTION_DELETE_A_PAGE: ({ app }) =>
    makeTemplate(
      `Deleting ${app} page`,
      `Deleted ${app} page`,
      `Failed to delete ${app} page`,
      "Delete page",
      app,
    ),
  NOTION_ARCHIVE_NOTION_PAGE: ({ app }) =>
    makeTemplate(
      `Archiving ${app} page`,
      `Archived ${app} page`,
      `Failed to archive ${app} page`,
      "Archive page",
      app,
      {
        key: "notion-archive",
        past: "Archived",
        active: "Archiving",
        singular: "page",
        plural: "pages",
      },
    ),

  LINEAR_LIST_LINEAR_ISSUES: ({ app }) =>
    makeTemplate(
      `Listing ${app} issues`,
      `Listed ${app} issues`,
      `Failed to list ${app} issues`,
      "List issues",
      app,
    ),
  LINEAR_LIST_LINEAR_TEAMS: ({ app }) =>
    makeTemplate(
      `Checking ${app} teams`,
      `Checked ${app} teams`,
      `Failed to check ${app} teams`,
      "Check teams",
      app,
    ),
  LINEAR_CREATE_LINEAR_ISSUE: ({ app, args }) => {
    const title = readStringArg(args, ["title"]);
    return makeTemplate(
      `Creating ${app} issue${quoted(title)}`,
      `Created ${app} issue${quoted(title)}`,
      `Failed to create ${app} issue${quoted(title)}`,
      title ? `Create issue "${title}"` : "Create issue",
      app,
      {
        key: "linear-create",
        past: "Created",
        active: "Creating",
        singular: "issue",
        plural: "issues",
      },
    );
  },
  LINEAR_UPDATE_ISSUE: ({ app, args }) => {
    const title = readStringArg(args, ["title"]);
    return makeTemplate(
      `Updating ${app} issue${quoted(title)}`,
      `Updated ${app} issue${quoted(title)}`,
      `Failed to update ${app} issue${quoted(title)}`,
      title ? `Update "${title}"` : "Update issue",
      app,
    );
  },
  LINEAR_CREATE_LINEAR_COMMENT: ({ app }) =>
    makeTemplate(
      `Adding comment in ${app}`,
      `Added comment in ${app}`,
      `Failed to add comment in ${app}`,
      "Add comment",
      app,
    ),

  GITHUB_ISSUES_LIST_FOR_REPO: ({ app, args }) => {
    const repo = readStringArg(args, ["repo"]);
    return makeTemplate(
      repo ? `Listing ${app} issues in ${repo}` : `Listing ${app} issues`,
      repo ? `Listed ${app} issues in ${repo}` : `Listed ${app} issues`,
      `Failed to list ${app} issues`,
      "List issues",
      app,
    );
  },
  GITHUB_LIST_ASSIGNED_ISSUES: ({ app }) =>
    makeTemplate(
      `Checking assigned ${app} issues`,
      `Checked assigned ${app} issues`,
      `Failed to check assigned ${app} issues`,
      "Check assigned issues",
      app,
    ),
  GITHUB_CREATE_AN_ISSUE: ({ app, args }) => {
    const title = readStringArg(args, ["title"]);
    return makeTemplate(
      `Creating ${app} issue${quoted(title)}`,
      `Created ${app} issue${quoted(title)}`,
      `Failed to create ${app} issue${quoted(title)}`,
      title ? `Create issue "${title}"` : "Create issue",
      app,
      {
        key: "github-issue",
        past: "Created",
        active: "Creating",
        singular: "issue",
        plural: "issues",
      },
    );
  },
  GITHUB_CREATE_AN_ISSUE_COMMENT: ({ app }) =>
    makeTemplate(
      `Commenting on ${app} issue`,
      `Commented on ${app} issue`,
      `Failed to comment on ${app} issue`,
      "Comment on issue",
      app,
    ),
  GITHUB_LIST_PULL_REQUESTS: ({ app, args }) => {
    const repo = readStringArg(args, ["repo"]);
    return makeTemplate(
      repo ? `Listing pull requests in ${repo}` : `Listing ${app} pull requests`,
      repo ? `Listed pull requests in ${repo}` : `Listed ${app} pull requests`,
      `Failed to list ${app} pull requests`,
      "List pull requests",
      app,
    );
  },
  GITHUB_SEARCH_CODE: ({ app, args }) => {
    const q = readStringArg(args, ["q", "query"]);
    return makeTemplate(
      q ? `Searching ${app} for "${q}"` : `Searching ${app}`,
      q ? `Searched ${app} for "${q}"` : `Searched ${app}`,
      `Failed to search ${app}`,
      q ? `Search "${q}"` : "Search code",
      app,
    );
  },
};

const VERB_MAP: Readonly<
  Record<
    string,
    {
      readonly active: string;
      readonly past: string;
      readonly base: string;
      readonly short: string;
    }
  >
> = {
  CREATE: { active: "Creating", past: "Created", base: "create", short: "Create" },
  ADD: { active: "Adding", past: "Added", base: "add", short: "Add" },
  APPEND: { active: "Adding", past: "Added", base: "add", short: "Add" },
  LIST: { active: "Listing", past: "Listed", base: "list", short: "List" },
  FETCH: { active: "Checking", past: "Checked", base: "check", short: "Check" },
  GET: { active: "Reading", past: "Read", base: "read", short: "Read" },
  READ: { active: "Reading", past: "Read", base: "read", short: "Read" },
  UPDATE: { active: "Updating", past: "Updated", base: "update", short: "Update" },
  PATCH: { active: "Updating", past: "Updated", base: "update", short: "Update" },
  MODIFY: { active: "Updating", past: "Updated", base: "update", short: "Update" },
  EDIT: { active: "Updating", past: "Updated", base: "update", short: "Update" },
  DELETE: { active: "Deleting", past: "Deleted", base: "delete", short: "Delete" },
  REMOVE: { active: "Removing", past: "Removed", base: "remove", short: "Remove" },
  TRASH: { active: "Moving to Trash", past: "Moved to Trash", base: "trash", short: "Trash" },
  ARCHIVE: { active: "Archiving", past: "Archived", base: "archive", short: "Archive" },
  SEND: { active: "Sending", past: "Sent", base: "send", short: "Send" },
  POST: { active: "Posting", past: "Posted", base: "post", short: "Post" },
  REPLY: { active: "Replying to", past: "Replied to", base: "reply to", short: "Reply" },
  SEARCH: { active: "Searching", past: "Searched", base: "search", short: "Search" },
  FIND: { active: "Finding", past: "Found", base: "find", short: "Find" },
  QUERY: { active: "Querying", past: "Queried", base: "query", short: "Query" },
  MOVE: { active: "Moving", past: "Moved", base: "move", short: "Move" },
  CLOSE: { active: "Closing", past: "Closed", base: "close", short: "Close" },
  CLEAR: { active: "Clearing", past: "Cleared", base: "clear", short: "Clear" },
  DUPLICATE: { active: "Duplicating", past: "Duplicated", base: "duplicate", short: "Duplicate" },
};

function stripAppPrefix(
  slug: string,
  connectorId: string | null | undefined,
  toolkitSlug: string | null | undefined,
): string {
  const candidates = [toolkitSlug, connectorId]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) =>
      value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_"),
    )
    .sort((a, b) => b.length - a.length);
  let rest = slug.toUpperCase();
  for (const prefix of candidates) {
    if (rest.startsWith(`${prefix}_`)) {
      rest = rest.slice(prefix.length + 1);
      // Handle doubled Composio prefixes like OUTLOOK_OUTLOOK_LIST_MESSAGES.
      if (rest.startsWith(`${prefix}_`)) {
        rest = rest.slice(prefix.length + 1);
      }
      return rest;
    }
  }
  const idx = rest.indexOf("_");
  if (idx > 0) {
    const first = rest.slice(0, idx);
    if (resolveConnectorDisplayName(first.toLowerCase(), { knownOnly: true }) !== null) {
      rest = rest.slice(idx + 1);
      if (rest.startsWith(`${first}_`)) rest = rest.slice(first.length + 1);
    }
  }
  return rest;
}

function fallbackPresentation(input: {
  readonly actionSlug: string;
  readonly app: string;
  readonly connectorId: string | null | undefined;
  readonly toolkitSlug: string | null | undefined;
  readonly args: Record<string, unknown> | undefined;
}): ConnectorActionPresentation {
  const remainder = stripAppPrefix(input.actionSlug, input.connectorId, input.toolkitSlug);
  const parts = remainder
    .split("_")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const first = parts[0]?.toUpperCase() ?? "";
  const verb = VERB_MAP[first];
  const nounWords = (verb ? parts.slice(1) : parts)
    .map((word) => word.toLowerCase())
    .filter((word) => word !== "a" && word !== "an" && word !== "the");
  const noun = nounWords.join(" ").trim();
  const named = readStringArg(input.args, ["label_name", "name", "title", "subject", "query", "q"]);
  if (verb && noun) {
    const detail = named ? ` "${named}"` : "";
    return makeTemplate(
      `${verb.active} ${input.app} ${noun}${detail}`,
      `${verb.past} ${input.app} ${noun}${detail}`,
      `Failed to ${verb.base} ${input.app} ${noun}${detail}`,
      `${verb.short} ${noun}${detail}`,
      input.app,
    );
  }
  if (noun) {
    return makeTemplate(
      `Running ${noun} in ${input.app}`,
      `Ran ${noun} in ${input.app}`,
      `Failed to run ${noun} in ${input.app}`,
      noun.charAt(0).toUpperCase() + noun.slice(1),
      input.app,
    );
  }
  return makeTemplate(
    `Working with ${input.app}`,
    `Updated ${input.app}`,
    `Failed to update ${input.app}`,
    `Update ${input.app}`,
    input.app,
  );
}

/**
 * Returns plain-English labels for a connected-app action slug so raw
 * `UPPER_SNAKE_CASE` identifiers never leak into Chat UI.
 */
export function formatConnectorActionPresentation(
  input: ConnectorActionCallInput | unknown,
): ConnectorActionPresentation | null {
  const normalized =
    input !== null &&
    typeof input === "object" &&
    ("actionSlug" in input || "connectorId" in input || "toolkitSlug" in input)
      ? (() => {
          const direct = input as ConnectorActionCallInput;
          const unwrapped = direct.arguments !== undefined ? asRecord(direct.arguments) : undefined;
          return {
            actionSlug: direct.actionSlug ?? null,
            connectorId: direct.connectorId ?? null,
            toolkitSlug: direct.toolkitSlug ?? null,
            args: unwrapped,
          };
        })()
      : unwrapExecuteInput(input);

  const actionSlug = normalized.actionSlug?.trim() ?? "";
  const app = inferAppName({
    actionSlug: actionSlug || null,
    connectorId: normalized.connectorId,
    toolkitSlug: normalized.toolkitSlug,
  });
  if (!actionSlug) return null;

  const upper = actionSlug.toUpperCase();
  const template = CURATED_TEMPLATES[upper];
  if (template) {
    return template({ app, args: normalized.args });
  }
  return fallbackPresentation({
    actionSlug: upper,
    app,
    connectorId: normalized.connectorId,
    toolkitSlug: normalized.toolkitSlug,
    args: normalized.args,
  });
}

export function formatConnectorActionSummary(
  input: ConnectorActionCallInput & { readonly status?: string | undefined },
): string | null {
  const presentation = formatConnectorActionPresentation(input);
  if (!presentation) return null;
  switch (input.status) {
    case "completed":
      return presentation.completed;
    case "failed":
    case "declined":
    case "stopped":
      return presentation.failed;
    case "inProgress":
    default:
      return presentation.inProgress;
  }
}

/** Summarize a batch of connector execute calls into one calm plain-English heading. */
export function summarizeConnectorActionGroup(
  calls: ReadonlyArray<ConnectorActionCallInput>,
  done: boolean,
): string | null {
  if (calls.length === 0) return null;
  const presentations = calls
    .map((call) => ({
      presentation: formatConnectorActionPresentation(call),
      status: call.status,
    }))
    .filter(
      (
        entry,
      ): entry is {
        readonly presentation: ConnectorActionPresentation;
        readonly status: string | undefined;
      } => entry.presentation !== null,
    );
  if (presentations.length === 0) return null;
  if (presentations.length === 1) {
    const first = presentations[0]!;
    if (!done) return first.presentation.inProgress;
    return first.status === "failed" || first.status === "declined" || first.status === "stopped"
      ? first.presentation.failed
      : first.presentation.completed;
  }
  const apps = [...new Set(presentations.map((entry) => entry.presentation.appName))];
  const firstGroup = presentations[0]!.presentation.groupKey;
  if (
    apps.length === 1 &&
    firstGroup !== undefined &&
    presentations.every((entry) => entry.presentation.groupKey === firstGroup)
  ) {
    const sample = presentations[0]!.presentation;
    const count = presentations.length;
    const noun = count === 1 ? sample.groupNounSingular : sample.groupNounPlural;
    const verb = done ? sample.groupPast : sample.groupActive;
    if (verb && noun) {
      return `${verb} ${count} ${noun} in ${apps[0]!}`;
    }
  }
  if (apps.length === 1) {
    return done
      ? `Completed ${presentations.length} actions in ${apps[0]!}`
      : `Running ${presentations.length} actions in ${apps[0]!}`;
  }
  const appList =
    apps.length === 2
      ? `${apps[0]!} and ${apps[1]!}`
      : `${apps.slice(0, -1).join(", ")}, and ${apps.at(-1)!}`;
  return done
    ? `Completed ${presentations.length} actions in ${appList}`
    : `Running ${presentations.length} actions in ${appList}`;
}
