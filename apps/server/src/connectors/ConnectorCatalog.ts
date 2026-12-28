import type { ConnectorCategory } from "@von/contracts";

export interface CuratedConnectorSeed {
  readonly id: string;
  readonly composioToolkitSlug: string;
  readonly name: string;
  readonly description: string;
  readonly category: ConnectorCategory;
  readonly logoUrl: string;
  readonly popularActions: ReadonlyArray<string>;
}

const logo = (slug: string) => `https://logos.composio.dev/api/${slug}`;

const entry = (
  id: string,
  composioToolkitSlug: string,
  name: string,
  description: string,
  category: ConnectorCategory,
  popularActions: ReadonlyArray<string>,
): CuratedConnectorSeed => ({
  id,
  composioToolkitSlug,
  name,
  description,
  category,
  logoUrl: logo(composioToolkitSlug),
  popularActions,
});

/**
 * Curated 72 connectors spanning all major professions.
 * Every entry is verified with an active free Composio managed OAuth config.
 */
export const CURATED_CONNECTORS: ReadonlyArray<CuratedConnectorSeed> = [
  // Email & Calendar (8)
  entry(
    "gmail",
    "gmail",
    "Gmail",
    "Read, search, draft, and send emails and manage labels.",
    "email_meetings",
    ["Fetch emails", "Send email", "Create draft", "Search threads"],
  ),
  entry(
    "outlook",
    "outlook",
    "Microsoft Outlook",
    "Manage Microsoft 365 emails, folders, and calendar invites.",
    "email_meetings",
    ["List messages", "Send email", "Reply to thread", "Search mail"],
  ),
  entry(
    "googlecalendar",
    "googlecalendar",
    "Google Calendar",
    "View schedules, create events, and check availability.",
    "email_meetings",
    ["List events", "Create event", "Find free slots", "Update event"],
  ),
  entry(
    "googlemeet",
    "googlemeet",
    "Google Meet",
    "Create Google Meet rooms and fetch meeting recordings/transcripts.",
    "email_meetings",
    ["Create meeting space", "Get meeting details", "List recordings"],
  ),
  entry(
    "zoom",
    "zoom",
    "Zoom",
    "Schedule Zoom meetings, manage registrants, and fetch recordings.",
    "email_meetings",
    ["Create meeting", "List meetings", "Get recording"],
  ),
  entry(
    "fathom",
    "fathom",
    "Fathom",
    "Access AI meeting recordings, summaries, and action items.",
    "email_meetings",
    ["List meetings", "Get summary", "Get transcript"],
  ),
  entry(
    "calendly",
    "calendly",
    "Calendly",
    "Check scheduling links, upcoming bookings, and invitee details.",
    "email_meetings",
    ["List event types", "List scheduled events", "Cancel event"],
  ),
  entry(
    "cal",
    "cal",
    "Cal.com",
    "Manage Cal.com availability, bookings, and event types.",
    "email_meetings",
    ["List bookings", "Create booking", "Check availability"],
  ),

  // Messaging (4)
  entry(
    "slack",
    "slack",
    "Slack",
    "Read channels, search messages, post updates, and reply in threads.",
    "chat",
    ["Send message", "List channels", "Search messages", "Reply in thread"],
  ),
  entry(
    "discord",
    "discord",
    "Discord",
    "Post messages, read channels, and manage Discord threads.",
    "chat",
    ["Send message", "List channels", "Read messages"],
  ),
  entry(
    "microsoft_teams",
    "microsoft_teams",
    "Microsoft Teams",
    "Send channel messages, read chats, and manage Teams meetings.",
    "chat",
    ["Send channel message", "List teams", "List chats"],
  ),
  entry(
    "whatsapp",
    "whatsapp",
    "WhatsApp",
    "Send WhatsApp messages and read incoming customer chats.",
    "chat",
    ["Send message", "Send template", "List conversations"],
  ),

  // Development, Data & AI (11)
  entry(
    "github",
    "github",
    "GitHub",
    "Manage repositories, issues, pull requests, and workflows.",
    "dev_infra",
    ["Create issue", "List pull requests", "Create PR comment", "Search code"],
  ),
  entry(
    "gitlab",
    "gitlab",
    "GitLab",
    "Manage GitLab projects, merge requests, issues, and pipelines.",
    "dev_infra",
    ["List merge requests", "Create issue", "Get pipeline status"],
  ),
  entry(
    "bitbucket",
    "bitbucket",
    "Bitbucket",
    "Inspect repositories, branches, and Bitbucket pull requests.",
    "dev_infra",
    ["List pull requests", "Create pull request", "Get commits"],
  ),
  entry(
    "linear",
    "linear",
    "Linear",
    "Create, update, and triage Linear issues, cycles, and projects.",
    "dev_infra",
    ["Create issue", "Search issues", "Update status", "Add comment"],
  ),
  entry(
    "jira",
    "jira",
    "Jira",
    "Create and transition Jira issues, sprints, and comments.",
    "dev_infra",
    ["Create issue", "Search JQL", "Transition issue", "Add comment"],
  ),
  entry(
    "sentry",
    "sentry",
    "Sentry",
    "Inspect error events, stack traces, and resolve Sentry issues.",
    "dev_infra",
    ["List issues", "Get issue events", "Resolve issue"],
  ),
  entry(
    "pagerduty",
    "pagerduty",
    "PagerDuty",
    "View on-call schedules, acknowledge, and resolve incidents.",
    "dev_infra",
    ["List incidents", "Acknowledge incident", "Get on-call"],
  ),
  entry(
    "supabase",
    "supabase",
    "Supabase",
    "Query databases, manage auth users, and inspect Edge Functions.",
    "dev_infra",
    ["Run SQL query", "List tables", "List projects"],
  ),
  entry(
    "prisma",
    "prisma",
    "Prisma",
    "Inspect Prisma databases, projects, and Postgres environments.",
    "dev_infra",
    ["List projects", "Inspect database"],
  ),
  entry(
    "googlebigquery",
    "googlebigquery",
    "Google BigQuery",
    "Run analytics SQL queries and explore warehouse datasets.",
    "dev_infra",
    ["Run SQL query", "List datasets", "List tables"],
  ),
  entry(
    "hugging_face",
    "hugging_face",
    "Hugging Face",
    "Search models, datasets, Spaces, and AI research repos.",
    "dev_infra",
    ["Search models", "Search datasets", "Get repo details"],
  ),

  // Docs, Office, Storage & Tasks (21)
  entry(
    "notion",
    "notion",
    "Notion",
    "Search pages, update databases, and create structured Notion docs.",
    "docs_pm",
    ["Search pages", "Create page", "Query database", "Append blocks"],
  ),
  entry(
    "googledrive",
    "googledrive",
    "Google Drive",
    "Search, organize, upload, and share Drive files and folders.",
    "docs_pm",
    ["Search files", "Get file", "Create folder", "Share file"],
  ),
  entry(
    "googledocs",
    "googledocs",
    "Google Docs",
    "Read, create, and edit Google Docs documents.",
    "docs_pm",
    ["Create document", "Get document", "Append text"],
  ),
  entry(
    "googlesheets",
    "googlesheets",
    "Google Sheets",
    "Read ranges, append rows, and update spreadsheets.",
    "docs_pm",
    ["Read range", "Append row", "Update cells"],
  ),
  entry(
    "googleslides",
    "googleslides",
    "Google Slides",
    "Create presentations and update slide content.",
    "docs_pm",
    ["Get presentation", "Create presentation", "Add slide"],
  ),
  entry(
    "googletasks",
    "googletasks",
    "Google Tasks",
    "View task lists, add reminders, and check off to-dos.",
    "docs_pm",
    ["List tasks", "Create task", "Complete task"],
  ),
  entry(
    "dropbox",
    "dropbox",
    "Dropbox",
    "Find, organize, read, and share files stored in Dropbox.",
    "docs_pm",
    ["Search files", "List folder", "Share link"],
  ),
  entry(
    "one_drive",
    "one_drive",
    "OneDrive",
    "Search, browse, and share files across Microsoft OneDrive.",
    "docs_pm",
    ["Search files", "List items", "Create share link"],
  ),
  entry(
    "box",
    "box",
    "Box",
    "Manage enterprise files, folders, collaborations, and links.",
    "docs_pm",
    ["Search files", "List folder", "Get file info"],
  ),
  entry(
    "microsoft_word",
    "microsoft_word",
    "Microsoft Word",
    "Read, organize, and work with Word documents in Microsoft 365.",
    "docs_pm",
    ["Get document", "List documents", "Create file"],
  ),
  entry(
    "excel",
    "excel",
    "Microsoft Excel",
    "Read workbooks, analyze sheets, and update Excel rows.",
    "docs_pm",
    ["Read range", "List sheets", "Update rows"],
  ),
  entry(
    "microsoft_powerpoint",
    "microsoft_powerpoint",
    "Microsoft PowerPoint",
    "Review and manage PowerPoint decks across Microsoft 365.",
    "docs_pm",
    ["List presentations", "Get slides"],
  ),
  entry(
    "confluence",
    "confluence",
    "Confluence",
    "Search wiki spaces, read pages, and publish documentation.",
    "docs_pm",
    ["Search content", "Create page", "Update page"],
  ),
  entry(
    "airtable",
    "airtable",
    "Airtable",
    "Query bases, create records, and update Airtable views.",
    "docs_pm",
    ["List records", "Create record", "Update record"],
  ),
  entry(
    "clickup",
    "clickup",
    "ClickUp",
    "Manage ClickUp spaces, lists, tasks, and comments.",
    "docs_pm",
    ["Create task", "List tasks", "Update task"],
  ),
  entry(
    "asana",
    "asana",
    "Asana",
    "Create and track Asana tasks, projects, and subtasks.",
    "docs_pm",
    ["Create task", "Search tasks", "Complete task"],
  ),
  entry(
    "monday",
    "monday",
    "Monday.com",
    "Read boards, create items, and update Monday.com columns.",
    "docs_pm",
    ["List boards", "Create item", "Update column"],
  ),
  entry(
    "trello",
    "trello",
    "Trello",
    "Manage Trello boards, lists, cards, and checklists.",
    "docs_pm",
    ["Create card", "Move card", "List boards"],
  ),
  entry(
    "todoist",
    "todoist",
    "Todoist",
    "Manage personal and team tasks, projects, and due dates.",
    "docs_pm",
    ["List tasks", "Create task", "Complete task"],
  ),
  entry(
    "basecamp",
    "basecamp",
    "Basecamp",
    "Track Basecamp projects, to-do lists, messages, and schedules.",
    "docs_pm",
    ["List projects", "List to-dos", "Post message"],
  ),
  entry(
    "productboard",
    "productboard",
    "Productboard",
    "Organize product feedback, features, and roadmaps.",
    "docs_pm",
    ["List features", "List notes", "Create note"],
  ),

  // Design, Content & Analytics (7)
  entry(
    "figma",
    "figma",
    "Figma",
    "Inspect Figma files, components, comments, and design tokens.",
    "design_media",
    ["Get file", "List comments", "Post comment"],
  ),
  entry(
    "canva",
    "canva",
    "Canva",
    "Browse Canva designs, folders, and export assets.",
    "design_media",
    ["List designs", "Export design", "Get design"],
  ),
  entry(
    "miro",
    "miro",
    "Miro",
    "Read Miro boards, sticky notes, and create diagram items.",
    "design_media",
    ["List boards", "Create sticky note", "Get items"],
  ),
  entry(
    "contentful",
    "contentful",
    "Contentful",
    "Manage CMS entries, assets, and publishing workflows.",
    "design_media",
    ["List entries", "Create entry", "Publish content"],
  ),
  entry(
    "youtube",
    "youtube",
    "YouTube",
    "Search videos, read comments, and inspect channel analytics.",
    "design_media",
    ["Search videos", "Get video details", "List comments"],
  ),
  entry(
    "google_analytics",
    "google_analytics",
    "Google Analytics",
    "Query website traffic, conversions, and audience reports.",
    "design_media",
    ["Run report", "List properties", "Check traffic"],
  ),
  entry(
    "google_search_console",
    "google_search_console",
    "Search Console",
    "Inspect SEO clicks, impressions, queries, and indexing status.",
    "design_media",
    ["Query search analytics", "List sites", "Inspect URL"],
  ),

  // Sales, CRM & Marketing (8)
  entry(
    "hubspot",
    "hubspot",
    "HubSpot",
    "Manage contacts, companies, deals, and HubSpot notes.",
    "crm_marketing",
    ["Search contacts", "Create deal", "Update contact"],
  ),
  entry(
    "salesforce",
    "salesforce",
    "Salesforce",
    "Query SOQL records, leads, opportunities, and accounts.",
    "crm_marketing",
    ["Run SOQL query", "Create lead", "Update opportunity"],
  ),
  entry(
    "pipedrive",
    "pipedrive",
    "Pipedrive",
    "Manage Pipedrive deals, persons, and pipeline stages.",
    "crm_marketing",
    ["List deals", "Create deal", "Add note"],
  ),
  entry(
    "attio",
    "attio",
    "Attio",
    "Query Attio objects, records, lists, and notes.",
    "crm_marketing",
    ["Search records", "Create record", "Add note"],
  ),
  entry(
    "linkedin",
    "linkedin",
    "LinkedIn",
    "Publish posts and inspect LinkedIn profile or company updates.",
    "crm_marketing",
    ["Create post", "Get profile"],
  ),
  entry(
    "mailchimp",
    "mailchimp",
    "Mailchimp",
    "Manage audiences, campaigns, and subscriber tags.",
    "crm_marketing",
    ["List campaigns", "Add subscriber", "Send campaign"],
  ),
  entry(
    "resend",
    "resend",
    "Resend",
    "Send transactional emails and inspect delivery status.",
    "crm_marketing",
    ["Send email", "Get email status"],
  ),
  entry(
    "typeform",
    "typeform",
    "Typeform",
    "Inspect forms, pull survey responses, and summarize feedback.",
    "crm_marketing",
    ["List forms", "Get responses"],
  ),

  // Support (2)
  entry(
    "intercom",
    "intercom",
    "Intercom",
    "Read conversations, reply to customers, and tag users.",
    "support",
    ["List conversations", "Reply to conversation", "Search contacts"],
  ),
  entry(
    "zendesk",
    "zendesk",
    "Zendesk",
    "Search tickets, add internal notes, and update ticket status.",
    "support",
    ["Search tickets", "Create ticket", "Add comment"],
  ),

  // Finance, Billing, Commerce & Legal (7)
  entry(
    "stripe",
    "stripe",
    "Stripe",
    "Inspect customers, invoices, subscriptions, and payment intents.",
    "finance_legal",
    ["List customers", "Create invoice", "List payments"],
  ),
  entry(
    "quickbooks",
    "quickbooks",
    "QuickBooks",
    "Query invoices, expenses, customers, and financial reports.",
    "finance_legal",
    ["List invoices", "Create invoice", "Query expenses"],
  ),
  entry(
    "freshbooks",
    "freshbooks",
    "FreshBooks",
    "Manage freelance invoices, expenses, clients, and payments.",
    "finance_legal",
    ["List invoices", "List expenses", "List clients"],
  ),
  entry(
    "harvest",
    "harvest",
    "Harvest",
    "Track billable hours, project budgets, and client invoices.",
    "finance_legal",
    ["List time entries", "List projects", "List invoices"],
  ),
  entry(
    "square",
    "square",
    "Square",
    "Check point-of-sale payments, orders, customers, and catalog items.",
    "finance_legal",
    ["List payments", "List orders", "List customers"],
  ),
  entry(
    "gumroad",
    "gumroad",
    "Gumroad",
    "Track digital product sales, subscribers, and customer receipts.",
    "finance_legal",
    ["List products", "List sales"],
  ),
  entry(
    "boldsign",
    "boldsign",
    "BoldSign",
    "Send contracts for e-signature and track signing status.",
    "finance_legal",
    ["List documents", "Send document", "Check status"],
  ),

  // HR & Recruiting (1)
  entry(
    "greenhouse",
    "greenhouse",
    "Greenhouse",
    "Inspect candidates, job openings, and interview scorecards.",
    "hr_recruiting",
    ["List candidates", "List jobs", "Add note"],
  ),

  // Education, Research & Community (3)
  entry(
    "google_classroom",
    "google_classroom",
    "Google Classroom",
    "Manage classes, assignments, rosters, and announcements.",
    "research_web",
    ["List courses", "List coursework", "Create announcement"],
  ),
  entry(
    "stack_exchange",
    "stack_exchange",
    "Stack Exchange",
    "Search technical Q&A threads, answers, and accepted solutions.",
    "research_web",
    ["Search questions", "Get answers"],
  ),
  entry(
    "reddit",
    "reddit",
    "Reddit",
    "Search subreddits, read threads, and post comments.",
    "research_web",
    ["Search posts", "Get thread", "Post comment"],
  ),
];

export const CURATED_CONNECTORS_BY_ID: ReadonlyMap<string, CuratedConnectorSeed> = new Map(
  CURATED_CONNECTORS.map((item) => [item.id, item]),
);

const CATEGORY_RULES: ReadonlyArray<readonly [RegExp, ConnectorCategory]> = [
  [/email|mail|calendar|scheduling|booking|meeting|conferencing/i, "email_meetings"],
  [/chat|messaging|sms|communication|team-chat/i, "chat"],
  [
    /developer|devops|code|git|database|monitoring|cloud|infra|ci|cd|api|security|testing/i,
    "dev_infra",
  ],
  [
    /note|document|project-management|spreadsheet|task-management|file-management|storage|wiki|productivity|collaboration/i,
    "docs_pm",
  ],
  [/design|image|video|audio|media|analytics|product|creative/i, "design_media"],
  [/crm|sales|marketing|social-media|advertising|seo|lead/i, "crm_marketing"],
  [/support|help-desk|ticket|customer-service/i, "support"],
  [
    /finance|accounting|payment|billing|commerce|invoice|tax|legal|signature|contract/i,
    "finance_legal",
  ],
  [/hr|recruit|hiring|payroll|talent|employee/i, "hr_recruiting"],
  [/search|research|scraping|browser|news|web/i, "research_web"],
];

export function mapComposioCategories(
  categories?: ReadonlyArray<{ readonly id?: string; readonly name?: string }>,
): ConnectorCategory {
  if (!categories || categories.length === 0) return "other";
  for (const cat of categories) {
    const token = `${cat.id ?? ""} ${cat.name ?? ""}`;
    for (const [pattern, mapped] of CATEGORY_RULES) {
      if (pattern.test(token)) return mapped;
    }
  }
  return "other";
}
