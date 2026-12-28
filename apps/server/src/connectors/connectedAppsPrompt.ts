import type { CustomizeRpcError } from "@von/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import { resolveConnectorMention } from "@von/shared/deckMcpToolPresentation";

import type { ComposioToolItem } from "./ComposioClient.ts";

export interface ConnectedAppPromptRow {
  readonly connector_id: string;
  readonly composio_toolkit_slug: string;
  readonly name: string;
  readonly status?: string;
  readonly permission_mode: string;
  readonly account_label: string | null;
}

export interface ConnectorActionLookup {
  readonly searchActions: (input: {
    readonly toolkitSlug: string;
    readonly query: string;
    readonly limit?: number;
  }) => Effect.Effect<ReadonlyArray<ComposioToolItem>, CustomizeRpcError>;
}

const MAX_LISTED_APPS = 20;
const MAX_SELECTED_APPS = 3;
const MAX_LABEL_CHARS = 64;
const MAX_QUERY_CHARS = 120;
const MAX_DYNAMIC_ACTION_DESC_CHARS = 100;
const MAX_DYNAMIC_ACTIONS_BYTES = 4_500;
const DYNAMIC_ACTION_FETCH_TIMEOUT = Duration.millis(2_500);
const CONNECTOR_MENTION_RE = /(?:^|(?<=\s))Use ([^:\r\n]{1,64}):(?=\s|$)/g;

/**
 * Compact verified Composio v3 action cheat-sheet for the most common connectors.
 * Every slug and parameter name here was verified live against Composio's v3 tools endpoint
 * so the AI can call `connectors_execute` directly on step 1 without searching first.
 */
const CONNECTED_APP_QUICK_ACTIONS: Readonly<Record<string, string>> = {
  gmail:
    'GMAIL_FETCH_EMAILS {query?, max_results?, label_ids?, include_spam_trash?}; GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID {message_id, format?}; GMAIL_LIST_THREADS {query?, max_results?}; GMAIL_SEND_EMAIL {recipient_email, body, subject?, cc?, bcc?, is_html?}; GMAIL_REPLY_TO_THREAD {thread_id, message_body, recipient_email, cc?, bcc?}; GMAIL_CREATE_EMAIL_DRAFT {recipient_email, subject, body, thread_id?}; GMAIL_LIST_LABELS {}; GMAIL_CREATE_LABEL {label_name, label_list_visibility?, message_list_visibility?, background_color?, text_color?}; GMAIL_PATCH_LABEL {id, label_name?, label_list_visibility?, message_list_visibility?, background_color?, text_color?}; GMAIL_UPDATE_LABEL {id, label_name, label_list_visibility?, message_list_visibility?, background_color?, text_color?}; GMAIL_DELETE_LABEL {id}; GMAIL_ADD_LABEL_TO_EMAIL {message_id, add_label_ids?, remove_label_ids?}; GMAIL_MODIFY_THREAD_LABELS {thread_id, add_label_ids?, remove_label_ids?}; GMAIL_BATCH_MODIFY_MESSAGES {message_ids, add_label_ids?, remove_label_ids?}; GMAIL_MOVE_TO_TRASH {message_id} (note: archive by removing "INBOX" via remove_label_ids)',
  outlook:
    "OUTLOOK_OUTLOOK_LIST_MESSAGES {top?, skip?, folder?, is_read?, orderby?}; OUTLOOK_OUTLOOK_SEND_EMAIL {to_email, subject, body, cc_emails?, bcc_emails?, is_html?}; OUTLOOK_OUTLOOK_REPLY_EMAIL {message_id, comment, cc_emails?, bcc_emails?}",
  googlecalendar:
    'GOOGLECALENDAR_EVENTS_LIST {calendarId ("primary"), timeMin?, timeMax?, q?, maxResults?, singleEvents?}; GOOGLECALENDAR_CREATE_EVENT {start_datetime, summary?, description?, location?, timezone?, attendees?, event_duration_hour?, event_duration_minutes?, calendar_id?}; GOOGLECALENDAR_UPDATE_EVENT {event_id, start_datetime, summary?, description?, location?, timezone?, attendees?}; GOOGLECALENDAR_DELETE_EVENT {event_id, calendar_id?}; GOOGLECALENDAR_FIND_FREE_SLOTS {time_min?, time_max?, timezone?, items?}',
  googledrive:
    "GOOGLEDRIVE_FIND_FILE {q?, pageSize?, orderBy?, fields?}; GOOGLEDRIVE_LIST_FILES {q?, pageSize?, orderBy?, fields?}; GOOGLEDRIVE_GET_FILE_METADATA {fileId}; GOOGLEDRIVE_CREATE_FOLDER {folder_name, parent_id?}; GOOGLEDRIVE_DELETE_FILE {file_id}",
  googledocs: "GOOGLEDOCS_GET_DOCUMENT_BY_ID {id}; GOOGLEDOCS_CREATE_DOCUMENT {title, text}",
  googlesheets:
    "GOOGLESHEETS_BATCH_GET {spreadsheet_id, ranges?}; GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND {spreadsheetId, range, valueInputOption, values}; GOOGLESHEETS_BATCH_UPDATE {spreadsheet_id, sheet_name, values, first_cell_location?, valueInputOption?}; GOOGLESHEETS_CLEAR_SHEET_VALUES {spreadsheet_id, range}",
  slack:
    "SLACK_LIST_ALL_CHANNELS {types?, limit?, exclude_archived?, channel_name?}; SLACK_FETCH_CONVERSATION_HISTORY {channel, limit?, latest?, oldest?}; SLACK_SEND_MESSAGE {channel, text?, thread_ts?, markdown_text?}; SLACK_SEARCH_MESSAGES {query, count?, sort?, sort_dir?}; SLACK_ARCHIVE_CONVERSATION {channel}; SLACK_DELETE_MESSAGE {channel, ts}",
  notion:
    "NOTION_SEARCH_NOTION_PAGE {query?, page_size?, filter_value?}; NOTION_FETCH_ROW {page_id}; NOTION_CREATE_NOTION_PAGE {parent_id, title}; NOTION_QUERY_DATABASE {database_id, page_size?, sorts?}; NOTION_APPEND_BLOCK_CHILDREN {block_id, children}; NOTION_UPDATE_PAGE {page_id, properties?, archived?}; NOTION_ARCHIVE_NOTION_PAGE {page_id}",
  linear:
    "LINEAR_LIST_LINEAR_ISSUES {first?, project_id?, assignee_id?}; LINEAR_LIST_LINEAR_TEAMS {project_id}; LINEAR_CREATE_LINEAR_ISSUE {team_id, title, priority?, state_id?, due_date?}; LINEAR_UPDATE_ISSUE {issue_id, title?, state_id?, priority?, due_date?}; LINEAR_CREATE_LINEAR_COMMENT {issue_id, body}",
  github:
    "GITHUB_ISSUES_LIST_FOR_REPO {owner, repo, state?, labels?, page?}; GITHUB_LIST_ASSIGNED_ISSUES {state?, filter?, labels?, page?}; GITHUB_CREATE_AN_ISSUE {owner, repo, title, body?, labels?, assignees?}; GITHUB_CREATE_AN_ISSUE_COMMENT {owner, repo, issue_number, body}; GITHUB_LIST_PULL_REQUESTS {owner, repo, state?, page?, per_page?}; GITHUB_SEARCH_CODE {q, page?, per_page?}",
  hubspot:
    "HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA {query?, limit?, properties?, filterGroups?}; HUBSPOT_HUBSPOT_LIST_CONTACTS {limit?, properties?}; HUBSPOT_CREATE_CONTACT {email?, firstname?, lastname?, phone?, company?, jobtitle?}; HUBSPOT_CREATE_DEAL {dealname?, amount?}",
  jira: "JIRA_SEARCH_FOR_ISSUES_USING_JQL_GET {jql, max_results?, fields?}; JIRA_CREATE_ISSUE {project_key, summary, priority?, labels?}; JIRA_ADD_COMMENT {issue_id_or_key, comment}",
  asana:
    "ASANA_GET_TASKS_FROM_A_PROJECT {project_gid, limit?, completed_since?}; ASANA_CREATE_A_TASK {data}",
  todoist:
    "TODOIST_GET_ALL_TASKS {filter?, ids?}; TODOIST_CREATE_TASK {content, due_date?, priority?, labels?}; TODOIST_CLOSE_TASK {task_id}",
  airtable:
    "AIRTABLE_LIST_BASES {}; AIRTABLE_LIST_RECORDS {baseId, tableIdOrName, pageSize?, view?, fields?}; AIRTABLE_CREATE_RECORD {baseId, tableIdOrName, fields}",
  zoom: "ZOOM_LIST_MEETINGS {userId, type?, from?, to?, page_size?, timezone?}; ZOOM_CREATE_A_MEETING {userId, topic?, agenda?, duration?, timezone?, type?}; ZOOM_GET_MEETING_RECORDINGS {meetingId, include_fields?}",
  discord: "DISCORD_LIST_MY_GUILDS {limit?, after?, before?, with_counts?}",
  calendly:
    "CALENDLY_LIST_USER_S_EVENT_TYPES {user?, organization?, active?, count?}; CALENDLY_LIST_EVENTS {user?, status?, count?, sort?}; CALENDLY_CANCEL_EVENT {uuid, reason?}",
  googlemeet:
    "GOOGLEMEET_CREATE_MEET {access_type?, entry_point_access?}; GOOGLEMEET_LIST_CONFERENCE_RECORDS {filter?, page_size?}; GOOGLEMEET_GET_CONFERENCE_RECORD_FOR_MEET {meeting_code?, space_name?, start_time?, end_time?}",
  cal: "CAL_FETCH_ALL_BOOKINGS {status?, take?, skip?, teamId?}",
  microsoft_teams:
    "MICROSOFT_TEAMS_TEAMS_LIST {top?, filter?, select?}; MICROSOFT_TEAMS_TEAMS_LIST_CHANNELS {team_id, filter?}; MICROSOFT_TEAMS_TEAMS_LIST_CHAT_MESSAGES {chat_id, top?}; MICROSOFT_TEAMS_TEAMS_POST_CHAT_MESSAGE {chat_id, content, content_type?}",
  whatsapp:
    "WHATSAPP_SEND_MESSAGE {phone_number_id, to_number, text, preview_url?}; WHATSAPP_SEND_INTERACTIVE_LIST {phone_number_id, to_number, body_text, button_text, sections}",
  dropbox:
    "DROPBOX_SEARCH_FILE_OR_FOLDER {query, options?}; DROPBOX_LIST_FILES_IN_FOLDER {path?, limit?, recursive?}",
  one_drive:
    "ONE_DRIVE_SEARCH_ITEMS {q, top?, drive_id?, orderby?}; ONE_DRIVE_LIST_DRIVES {top?, site_id?}; ONE_DRIVE_GET_SHARED_ITEMS {allow_external?}",
  box: "BOX_SEARCH_FOR_CONTENT {query?, type?, limit?, scope?}; BOX_GET_FILE_INFORMATION {file_id, fields?}; BOX_LIST_FOLDER_COLLABORATIONS {folder_id, limit?}",
  confluence:
    "CONFLUENCE_SEARCH_CONTENT {query, spaceKey?, limit?, start?}; CONFLUENCE_GET_SPACES {limit?, status?, type?}; CONFLUENCE_CREATE_PAGE {title, spaceId, body, parentId?}; CONFLUENCE_UPDATE_PAGE {id, title, spaceId, body, version}",
  clickup:
    "CLICKUP_AUTHORIZATION_GET_WORK_SPACE_LIST {}; CLICKUP_GET_TASKS {list_id, statuses?, page?, archived?}; CLICKUP_CREATE_TASK {list_id, name, status?, due_date?, tags?}; CLICKUP_UPDATE_TASK {task_id, name?, status?, due_date?}",
  monday:
    "MONDAY_LIST_BOARDS {limit?, page?, state?}; MONDAY_CREATE_ITEM {board_id, item_name, group_id?, column_values?}; MONDAY_DUPLICATE_ITEM {board_id, item_id, with_updates?}",
  trello:
    "TRELLO_BOARD_GET_CARDS_BY_ID_BOARD {idBoard, filter?, limit?}; TRELLO_CARD_CREATE_AND_UPDATE {idList?, name?, desc?, due?, closed?}; TRELLO_ADD_BOARDS_LISTS_BY_ID_BOARD {idBoard, name, pos?}",
  googletasks:
    "GOOGLETASKS_LIST_TASK_LISTS {maxResults?, pageToken?}; GOOGLETASKS_LIST_TASKS {tasklist_id, maxResults?, dueMin?, dueMax?}; GOOGLETASKS_CREATE_TASK_LIST {tasklist_title}",
  googleslides:
    "GOOGLESLIDES_PRESENTATIONS_GET {presentationId, fields?}; GOOGLESLIDES_PRESENTATIONS_CREATE {title?, duplicatePresentationId?}",
  figma:
    "FIGMA_GET_FILE_COMPONENTS {file_key}; FIGMA_ADD_A_COMMENT_TO_A_FILE {file_key, message, comment_id?}",
  canva:
    "CANVA_LIST_USER_DESIGNS {query?, sort_by?, ownership?}; CANVA_INITIATES_CANVA_DESIGN_EXPORT_JOB {design_id}; CANVA_GET_DESIGN_EXPORT_JOB_RESULT {exportId}",
  miro: "MIRO_GET_BOARDS {query?, limit?, sort?, team_id?}",
  intercom:
    "INTERCOM_LIST_CONVERSATIONS {state?, per_page?, assignee_id?}; INTERCOM_REPLY_TO_CONVERSATION {conversation_id, message_body, admin_id?, message_type?}",
  zendesk:
    "ZENDESK_CREATE_ZENDESK_TICKET {subject, description, priority?, requester_name?, requester_email?}",
  stripe:
    "STRIPE_LIST_CUSTOMERS {email?, limit?, created?}; STRIPE_LIST_INVOICES {customer?, status?, limit?}; STRIPE_CREATE_INVOICE {customer, currency?, due_date?, metadata?}; STRIPE_LIST_CHARGES {customer?, limit?, payment_intent?}",
  salesforce:
    "SALESFORCE_EXECUTE_SOQL_QUERY {soql_query}; SALESFORCE_CREATE_LEAD {last_name, company, email?, phone?, title?}; SALESFORCE_CREATE_CONTACT {last_name, email?, phone?, title?, account_id?}; SALESFORCE_UPDATE_ACCOUNT {account_id, name?, industry?, website?, phone?}",
  pipedrive:
    "PIPEDRIVE_SEARCH_DEALS {term, status?, limit?, person_id?}; PIPEDRIVE_ADD_A_NOTE {content, deal_id?, person_id?, org_id?, lead_id?}",
  attio:
    "ATTIO_LIST_OBJECTS {}; ATTIO_FIND_RECORD {object_id, record_id?, limit?, offset?}; ATTIO_CREATE_RECORD {object_type, values}",
  mailchimp:
    "MAILCHIMP_LIST_CAMPAIGNS {status?, type?, count?, list_id?}; MAILCHIMP_LIST_MERGE_FIELDS {list_id, count?}; MAILCHIMP_ADD_MEMBER_NOTE {list_id, subscriber_hash, note?}",
  resend: "RESEND_SEND_EMAIL {from, to, subject, text?, html?, cc?, bcc?}",
  typeform:
    "TYPEFORM_LIST_FORMS {search?, page?, page_size?, workspace_id?}; TYPEFORM_GET_FORM_RESPONSES {form_id, query?, since?, until?}",
  sentry:
    "SENTRY_RETRIEVE_PROJECT_ISSUES_LIST {organization_id_or_slug, project_id_or_slug, query?, statsPeriod?}; SENTRY_GET_ORGANIZATION_ISSUE_DETAILS {organization_id_or_slug, issue_id}; SENTRY_RETRIEVE_EVENT_ID_FOR_ORGANIZATION {organization_id_or_slug, event_id}",
  gitlab:
    "GITLAB_GET_PROJECTS {search?, owned?, simple?, page?}; GITLAB_CREATE_PROJECT_ISSUE {id, title, labels?, due_date?}",
  bitbucket:
    "BITBUCKET_LIST_REPOSITORIES_IN_WORKSPACE {workspace, q?, sort?}; BITBUCKET_LIST_PULL_REQUESTS {workspace, repo_slug, state?, page?}; BITBUCKET_CREATE_PULL_REQUEST {workspace, repo_slug, title, source_branch, description?, destination_branch?}",
  pagerduty:
    "PAGERDUTY_FETCH_INCIDENT_LIST {since?, until?, limit?, offset?}; PAGERDUTY_UPDATE_INCIDENT_DETAILS {incidents}; PAGERDUTY_RETRIEVE_ONCALL_LIST {since?, until?, limit?}",
  supabase: "SUPABASE_BETA_RUN_SQL_QUERY {ref, query}; SUPABASE_LIST_ALL_FUNCTIONS {ref}",
  youtube:
    "YOUTUBE_SEARCH_YOU_TUBE {q, type?, maxResults?, part?}; YOUTUBE_GET_CHANNEL_ACTIVITIES {channelId, maxResults?, publishedAfter?}",
  reddit: "REDDIT_SEARCH_ACROSS_SUBREDDITS {search_query, sort?, limit?, restrict_sr?}",
  quickbooks: "QUICKBOOKS_QUERY_ACCOUNT {query}",
};

function sanitizeInline(value: string, maxChars = MAX_LABEL_CHARS): string {
  const clean = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 3)}...`;
}

function normalizePermission(raw: string): string {
  if (raw === "read_only" || raw === "ask_write" || raw === "full_auto") return raw;
  return "ask_write";
}

export function extractMentionedAppNames(promptText: string): ReadonlyArray<string> {
  const names: Array<string> = [];
  for (const match of promptText.matchAll(CONNECTOR_MENTION_RE)) {
    const raw = match[1]?.trim() ?? "";
    if (raw) names.push(raw);
  }
  return names;
}

function stripConnectorPrefixes(promptText: string): string {
  return sanitizeInline(promptText.replaceAll(CONNECTOR_MENTION_RE, " "), MAX_QUERY_CHARS);
}

function compactDynamicActionLine(item: ComposioToolItem): string {
  const schema = item.input_parameters as
    | {
        readonly required?: ReadonlyArray<unknown>;
        readonly properties?: Readonly<Record<string, { readonly type?: unknown }>>;
      }
    | undefined;
  const requiredSet = new Set(
    Array.isArray(schema?.required)
      ? schema.required.filter((entry): entry is string => typeof entry === "string")
      : [],
  );
  const props =
    schema?.properties && typeof schema.properties === "object"
      ? Object.entries(schema.properties)
      : [];
  props.sort(([a], [b]) => Number(requiredSet.has(b)) - Number(requiredSet.has(a)));
  const paramSummary = props
    .slice(0, 10)
    .map(([key, def]) => {
      const type = typeof def?.type === "string" ? `:${def.type}` : "";
      return `${key}${requiredSet.has(key) ? "" : "?"}${type}`;
    })
    .join(", ");
  const desc = item.description
    ? ` - ${sanitizeInline(item.description, MAX_DYNAMIC_ACTION_DESC_CHARS)}`
    : "";
  return `  - ${item.slug} {${paramSummary}}${desc}`;
}

function formatDynamicActions(items: ReadonlyArray<ComposioToolItem>): ReadonlyArray<string> {
  const lines: Array<string> = [];
  let totalBytes = 0;
  for (const item of items) {
    const line = compactDynamicActionLine(item);
    const bytes = Buffer.byteLength(line, "utf8") + 1;
    if (lines.length > 0 && totalBytes + bytes > MAX_DYNAMIC_ACTIONS_BYTES) break;
    lines.push(line);
    totalBytes += bytes;
  }
  return lines;
}

/**
 * Formats currently connected apps into a compact, cache-friendly turn context block
 * so agents invoke `connectors_execute` immediately without redundant list/search calls.
 */
export function formatConnectedAppsContext(rows: ReadonlyArray<ConnectedAppPromptRow>): string {
  if (rows.length === 0) return "";
  const visible = rows.slice(0, MAX_LISTED_APPS);
  const lines: Array<string> = [
    "Connected apps (already authenticated; call `connectors_execute` directly):",
  ];
  for (const row of visible) {
    const id = sanitizeInline(row.connector_id);
    const slug = sanitizeInline(row.composio_toolkit_slug);
    const name = sanitizeInline(row.name || id);
    const permission = normalizePermission(row.permission_mode);
    const account = row.account_label ? `, account: "${sanitizeInline(row.account_label)}"` : "";
    const slugNote = slug.toLowerCase() !== id.toLowerCase() ? `, toolkitSlug: "${slug}"` : "";
    lines.push(`- ${name} (connectorId: "${id}"${slugNote}, permission: ${permission}${account})`);
    const quick =
      CONNECTED_APP_QUICK_ACTIONS[slug.toLowerCase()] ??
      CONNECTED_APP_QUICK_ACTIONS[id.toLowerCase()];
    if (quick !== undefined) {
      lines.push(`  Actions: ${quick}`);
    }
  }
  if (rows.length > MAX_LISTED_APPS) {
    lines.push(
      `- ...and ${rows.length - MAX_LISTED_APPS} more (call \`connectors_list\` to see all).`,
    );
  }
  lines.push(
    "Fast path: for any app listed above, call `connectors_execute({ connectorId, actionSlug, arguments })` on the first step. Do NOT call `connectors_list` to verify it, and do NOT call `connectors_search_actions` when a listed action fits. Only call `connectors_search_actions` if no listed action fits (or an action fails), and only call `connectors_list` for unlisted apps or when asked what is connected.",
  );
  lines.push(
    "App memory: if the user mentions a lasting app default or contact (such as a main Slack channel, default calendar, email sign-off, tone, or VIP sender), save it with `memory_save` so future requests reuse it automatically.",
  );
  return lines.join("\n");
}

export interface SelectedConnectorTarget {
  readonly connectorId: string;
  readonly toolkitSlug: string;
  readonly name: string;
  readonly status: string;
  readonly permissionMode: string;
  readonly accountLabel: string | null;
  readonly dynamicActions?: ReadonlyArray<ComposioToolItem>;
}

/**
 * Formats explicitly chosen `/<app>` connector mentions with full connection info,
 * action signatures, and the exact `connectors_execute` call contract.
 */
export function formatSelectedConnectorsContext(
  targets: ReadonlyArray<SelectedConnectorTarget>,
): string {
  if (targets.length === 0) return "";
  const lines: Array<string> = ["Explicitly selected apps for this request (via /app command):"];
  for (const target of targets) {
    const id = sanitizeInline(target.connectorId);
    const slug = sanitizeInline(target.toolkitSlug);
    const name = sanitizeInline(target.name || id);
    const permission = normalizePermission(target.permissionMode);
    const account = target.accountLabel
      ? `, account: "${sanitizeInline(target.accountLabel)}"`
      : "";
    const slugNote = slug.toLowerCase() !== id.toLowerCase() ? `, toolkitSlug: "${slug}"` : "";
    lines.push(
      `- ${name} (connectorId: "${id}"${slugNote}, status: ${target.status}, permission: ${permission}${account})`,
    );
    const quick =
      CONNECTED_APP_QUICK_ACTIONS[slug.toLowerCase()] ??
      CONNECTED_APP_QUICK_ACTIONS[id.toLowerCase()];
    if (target.status === "connected") {
      if (quick !== undefined) {
        lines.push(`  Actions: ${quick}`);
      }
      if (target.dynamicActions && target.dynamicActions.length > 0) {
        lines.push("  Available actions:");
        lines.push(...formatDynamicActions(target.dynamicActions));
      }
    } else if (quick !== undefined) {
      lines.push(`  Actions (after user signs in): ${quick}`);
    }
  }
  lines.push(
    'Tool contract: `connectors_execute({ connectorId: string, actionSlug: string, arguments?: Record<string, unknown>, confirmed?: boolean })` returns `{ kind: "executed", data } | { kind: "needs_auth", connectorId, name, redirectUrl } | { kind: "needs_confirmation", message } | { kind: "blocked_read_only", message }`.',
  );
  lines.push(
    "Direct execution: use `connectors_execute` immediately for the selected app above. Do NOT call `connectors_list` or `connectors_search_actions` when a listed action fits (and do NOT read `connectors_list.json` or `connectors_search_actions.json`). If status is not `connected`, call `connectors_execute` once with a matching action slug so the inline Connect button appears.",
  );
  return lines.join("\n");
}

function matchRowForMention(
  rows: ReadonlyArray<ConnectedAppPromptRow>,
  rawName: string,
): ConnectedAppPromptRow | undefined {
  const lower = rawName.trim().toLowerCase();
  const compact = lower.replace(/[\s_.-]+/g, "");
  return rows.find((row) => {
    const idLower = row.connector_id.toLowerCase();
    const slugLower = row.composio_toolkit_slug.toLowerCase();
    const nameLower = row.name.toLowerCase();
    return (
      nameLower === lower ||
      idLower === lower ||
      slugLower === lower ||
      nameLower.replace(/[\s_.-]+/g, "") === compact ||
      idLower.replace(/[\s_.-]+/g, "") === compact ||
      slugLower.replace(/[\s_.-]+/g, "") === compact
    );
  });
}

/**
 * Prioritize notebook-selected default connectors at the front of the prompt list while keeping
 * other connected apps available below them.
 */
export function prioritizeConnectedAppsForNotebook(
  rows: ReadonlyArray<ConnectedAppPromptRow>,
  defaultConnectorIds?: ReadonlyArray<string>,
): ReadonlyArray<ConnectedAppPromptRow> {
  if (!defaultConnectorIds || defaultConnectorIds.length === 0) return rows;
  const preferred = new Set(defaultConnectorIds.map((id) => id.trim().toLowerCase()));
  const matched: Array<ConnectedAppPromptRow> = [];
  const rest: Array<ConnectedAppPromptRow> = [];
  for (const row of rows) {
    const isPreferred =
      preferred.has(row.connector_id.toLowerCase()) ||
      preferred.has(row.composio_toolkit_slug.toLowerCase()) ||
      preferred.has(row.name.toLowerCase());
    if (isPreferred) matched.push(row);
    else rest.push(row);
  }
  return [...matched, ...rest];
}

/** Reads connected apps directly from SQLite with zero network calls. */
export const loadConnectedAppsContext = (
  sql: SqlClient.SqlClient,
  options?: { readonly defaultConnectorIds?: ReadonlyArray<string> | undefined },
) =>
  sql<ConnectedAppPromptRow>`
    SELECT
      connector_id,
      composio_toolkit_slug,
      name,
      permission_mode,
      account_label
    FROM connector_connections
    WHERE status = 'connected'
    ORDER BY LOWER(name) ASC
  `.pipe(
    Effect.map((rows) => {
      const ordered = prioritizeConnectedAppsForNotebook(rows, options?.defaultConnectorIds);
      const base = formatConnectedAppsContext(ordered);
      if (!base || !options?.defaultConnectorIds || options.defaultConnectorIds.length === 0) {
        return base;
      }
      const preferredNames = ordered
        .filter((row) =>
          options.defaultConnectorIds!.some(
            (id) =>
              id.toLowerCase() === row.connector_id.toLowerCase() ||
              id.toLowerCase() === row.composio_toolkit_slug.toLowerCase() ||
              id.toLowerCase() === row.name.toLowerCase(),
          ),
        )
        .map((row) => sanitizeInline(row.name || row.connector_id));
      if (preferredNames.length === 0) return base;
      return `Preferred notebook apps: ${preferredNames.join(", ")}\n${base}`;
    }),
  );

/**
 * Resolves explicit `/<app>` mentions (`Use <App>:`) in the current user prompt into
 * rich per-turn context, fetching live compact action schemas only for connected apps
 * without static quick actions (cached 5 min in `ConnectorService`, 2.5s timeout).
 */
export const loadSelectedConnectorsContext = Effect.fn(
  "connectedAppsPrompt.loadSelectedConnectorsContext",
)(function* (input: {
  readonly sql: SqlClient.SqlClient;
  readonly promptText: string;
  readonly connectorService?: ConnectorActionLookup | undefined;
}) {
  const mentionedNames = extractMentionedAppNames(input.promptText);
  if (mentionedNames.length === 0) return "";
  const rows = yield* input.sql<ConnectedAppPromptRow>`
    SELECT
      connector_id,
      composio_toolkit_slug,
      name,
      status,
      permission_mode,
      account_label
    FROM connector_connections
  `.pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<ConnectedAppPromptRow>));

  const targets: Array<SelectedConnectorTarget> = [];
  const seenIds = new Set<string>();
  const actionQuery = stripConnectorPrefixes(input.promptText);

  for (const rawName of mentionedNames) {
    if (targets.length >= MAX_SELECTED_APPS) break;
    const row = matchRowForMention(rows, rawName);
    const curated = resolveConnectorMention(rawName);
    if (!row && !curated) continue;
    const connectorId = row?.connector_id ?? curated!.slug;
    const dedupeKey = connectorId.toLowerCase();
    if (seenIds.has(dedupeKey)) continue;
    seenIds.add(dedupeKey);

    const toolkitSlug = row?.composio_toolkit_slug ?? curated!.slug;
    const name = row?.name ?? curated!.appName;
    const status = row?.status ?? "disconnected";
    const hasQuick =
      CONNECTED_APP_QUICK_ACTIONS[toolkitSlug.toLowerCase()] !== undefined ||
      CONNECTED_APP_QUICK_ACTIONS[connectorId.toLowerCase()] !== undefined;

    let dynamicActions: ReadonlyArray<ComposioToolItem> | undefined;
    if (status === "connected" && !hasQuick && input.connectorService !== undefined) {
      dynamicActions = yield* input.connectorService
        .searchActions({
          toolkitSlug,
          query: actionQuery,
          limit: 8,
        })
        .pipe(
          Effect.timeoutOption(DYNAMIC_ACTION_FETCH_TIMEOUT),
          Effect.map((opt) => (opt._tag === "Some" ? opt.value : [])),
          Effect.orElseSucceed(() => [] as ReadonlyArray<ComposioToolItem>),
        );
    }

    targets.push({
      connectorId,
      toolkitSlug,
      name,
      status,
      permissionMode: row?.permission_mode ?? "ask_write",
      accountLabel: row?.account_label ?? null,
      ...(dynamicActions && dynamicActions.length > 0 ? { dynamicActions } : {}),
    });
  }

  return formatSelectedConnectorsContext(targets);
});
