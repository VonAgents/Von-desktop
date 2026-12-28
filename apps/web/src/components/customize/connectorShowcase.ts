import type { ConnectorCatalogItem, ConnectorCategory } from "@von/contracts";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";

export interface ConnectorShowcaseContent {
  readonly tagline: string;
  readonly summary: string;
  readonly prompts: readonly [string, string, string];
  readonly developer?: string;
  readonly websiteUrl?: string;
}

interface ConnectorMeta {
  readonly developer: string;
  readonly websiteUrl: string;
}

const META_BY_ID: Readonly<Record<string, ConnectorMeta>> = {
  gmail: { developer: "Google", websiteUrl: "https://mail.google.com" },
  outlook: { developer: "Microsoft", websiteUrl: "https://outlook.office.com" },
  googlecalendar: { developer: "Google", websiteUrl: "https://calendar.google.com" },
  googlemeet: { developer: "Google", websiteUrl: "https://meet.google.com" },
  zoom: { developer: "Zoom", websiteUrl: "https://zoom.us" },
  fathom: { developer: "Fathom", websiteUrl: "https://fathom.video" },
  calendly: { developer: "Calendly", websiteUrl: "https://calendly.com" },
  cal: { developer: "Cal.com", websiteUrl: "https://cal.com" },
  slack: { developer: "Slack", websiteUrl: "https://slack.com" },
  discord: { developer: "Discord", websiteUrl: "https://discord.com" },
  microsoft_teams: { developer: "Microsoft", websiteUrl: "https://teams.microsoft.com" },
  whatsapp: { developer: "Meta", websiteUrl: "https://www.whatsapp.com" },
  github: { developer: "GitHub", websiteUrl: "https://github.com" },
  gitlab: { developer: "GitLab", websiteUrl: "https://gitlab.com" },
  bitbucket: { developer: "Atlassian", websiteUrl: "https://bitbucket.org" },
  linear: { developer: "Linear", websiteUrl: "https://linear.app" },
  jira: { developer: "Atlassian", websiteUrl: "https://www.atlassian.com/software/jira" },
  sentry: { developer: "Sentry", websiteUrl: "https://sentry.io" },
  pagerduty: { developer: "PagerDuty", websiteUrl: "https://www.pagerduty.com" },
  supabase: { developer: "Supabase", websiteUrl: "https://supabase.com" },
  prisma: { developer: "Prisma", websiteUrl: "https://www.prisma.io" },
  googlebigquery: { developer: "Google", websiteUrl: "https://cloud.google.com/bigquery" },
  hugging_face: { developer: "Hugging Face", websiteUrl: "https://huggingface.co" },
  notion: { developer: "Notion", websiteUrl: "https://www.notion.so" },
  googledrive: { developer: "Google", websiteUrl: "https://drive.google.com" },
  googledocs: { developer: "Google", websiteUrl: "https://docs.google.com" },
  googlesheets: { developer: "Google", websiteUrl: "https://sheets.google.com" },
  googleslides: { developer: "Google", websiteUrl: "https://slides.google.com" },
  googletasks: { developer: "Google", websiteUrl: "https://tasks.google.com" },
  dropbox: { developer: "Dropbox", websiteUrl: "https://www.dropbox.com" },
  one_drive: { developer: "Microsoft", websiteUrl: "https://onedrive.live.com" },
  box: { developer: "Box", websiteUrl: "https://www.box.com" },
  microsoft_word: { developer: "Microsoft", websiteUrl: "https://www.microsoft.com/word" },
  excel: { developer: "Microsoft", websiteUrl: "https://www.microsoft.com/excel" },
  microsoft_powerpoint: {
    developer: "Microsoft",
    websiteUrl: "https://www.microsoft.com/powerpoint",
  },
  confluence: {
    developer: "Atlassian",
    websiteUrl: "https://www.atlassian.com/software/confluence",
  },
  airtable: { developer: "Airtable", websiteUrl: "https://www.airtable.com" },
  clickup: { developer: "ClickUp", websiteUrl: "https://clickup.com" },
  asana: { developer: "Asana", websiteUrl: "https://asana.com" },
  monday: { developer: "monday.com", websiteUrl: "https://monday.com" },
  trello: { developer: "Atlassian", websiteUrl: "https://trello.com" },
  todoist: { developer: "Doist", websiteUrl: "https://www.todoist.com" },
  basecamp: { developer: "37signals", websiteUrl: "https://basecamp.com" },
  productboard: { developer: "Productboard", websiteUrl: "https://www.productboard.com" },
  figma: { developer: "Figma", websiteUrl: "https://www.figma.com" },
  canva: { developer: "Canva", websiteUrl: "https://www.canva.com" },
  miro: { developer: "Miro", websiteUrl: "https://miro.com" },
  contentful: { developer: "Contentful", websiteUrl: "https://www.contentful.com" },
  youtube: { developer: "Google", websiteUrl: "https://www.youtube.com" },
  google_analytics: { developer: "Google", websiteUrl: "https://analytics.google.com" },
  google_search_console: {
    developer: "Google",
    websiteUrl: "https://search.google.com/search-console",
  },
  hubspot: { developer: "HubSpot", websiteUrl: "https://www.hubspot.com" },
  salesforce: { developer: "Salesforce", websiteUrl: "https://www.salesforce.com" },
  pipedrive: { developer: "Pipedrive", websiteUrl: "https://www.pipedrive.com" },
  attio: { developer: "Attio", websiteUrl: "https://attio.com" },
  linkedin: { developer: "LinkedIn", websiteUrl: "https://www.linkedin.com" },
  mailchimp: { developer: "Intuit", websiteUrl: "https://mailchimp.com" },
  resend: { developer: "Resend", websiteUrl: "https://resend.com" },
  typeform: { developer: "Typeform", websiteUrl: "https://www.typeform.com" },
  intercom: { developer: "Intercom", websiteUrl: "https://www.intercom.com" },
  zendesk: { developer: "Zendesk", websiteUrl: "https://www.zendesk.com" },
  stripe: { developer: "Stripe", websiteUrl: "https://stripe.com" },
  quickbooks: { developer: "Intuit", websiteUrl: "https://quickbooks.intuit.com" },
  freshbooks: { developer: "FreshBooks", websiteUrl: "https://www.freshbooks.com" },
  harvest: { developer: "Harvest", websiteUrl: "https://www.getharvest.com" },
  square: { developer: "Block", websiteUrl: "https://squareup.com" },
  gumroad: { developer: "Gumroad", websiteUrl: "https://gumroad.com" },
  boldsign: { developer: "Syncfusion", websiteUrl: "https://boldsign.com" },
  greenhouse: { developer: "Greenhouse", websiteUrl: "https://www.greenhouse.com" },
  google_classroom: { developer: "Google", websiteUrl: "https://classroom.google.com" },
  stack_exchange: { developer: "Stack Exchange", websiteUrl: "https://stackexchange.com" },
  reddit: { developer: "Reddit", websiteUrl: "https://www.reddit.com" },
};

interface RawShowcaseEntry {
  readonly tagline: string;
  readonly summary: string;
  readonly prompts: readonly [string, string, string];
}

const SHOWCASE_BY_ID: Readonly<Record<string, RawShowcaseEntry>> = {
  gmail: {
    tagline: msg("Read, search, draft, and send mail"),
    summary: msg("Search threads, summarize inboxes, and draft replies"),
    prompts: [
      msg(
        "Summarize my unread emails from the last 24 hours and flag anything that needs a reply today",
      ),
      msg(
        "Find the latest email thread with [person or company] and draft a concise, friendly follow-up",
      ),
      msg("List every receipt, invoice, and renewal notice from the past 30 days in a clean table"),
    ],
  },
  outlook: {
    tagline: msg("Microsoft 365 mail and calendar"),
    summary: msg("Search Outlook messages and manage invites"),
    prompts: [
      msg("Summarize my unread Outlook emails and group them by urgency"),
      msg("Draft a clear reply to the latest thread from [name] confirming next steps"),
      msg("List my meetings for tomorrow with times, attendees, and prep notes"),
    ],
  },
  googlecalendar: {
    tagline: msg("Schedules, events, and free time"),
    summary: msg("Check availability and manage calendar events"),
    prompts: [
      msg(
        "Walk through my schedule for the rest of the week and call out any conflicts or back-to-back stretches",
      ),
      msg("Find three 30-minute slots next week where I am free in the morning for a quick sync"),
      msg(
        "Prepare a short briefing for my next meeting with attendees, context, and talking points",
      ),
    ],
  },
  googlemeet: {
    tagline: msg("Meeting rooms and transcripts"),
    summary: msg("Create Google Meet links and recap calls"),
    prompts: [
      msg("Create a Google Meet link for a 30-minute design review tomorrow"),
      msg("Summarize the transcript from my latest meeting with decisions and action items"),
      msg("Pull open questions and owners from last week's team call recording"),
    ],
  },
  zoom: {
    tagline: msg("Meetings, links, and recordings"),
    summary: msg("Schedule Zoom calls and review past meetings"),
    prompts: [
      msg("Show my upcoming Zoom meetings for this week with join links"),
      msg("Schedule a 45-minute project kickoff call for Thursday morning"),
      msg("Pull the recording summary and follow-ups from my last client call"),
    ],
  },
  fathom: {
    tagline: msg("AI meeting notes and transcripts"),
    summary: msg("Search Fathom recordings and pull action items"),
    prompts: [
      msg("Summarize my most recent recorded call with key decisions and next steps"),
      msg("Pull every action item assigned to me from meetings this week"),
      msg("Find where [topic] came up across my recent Fathom transcripts"),
    ],
  },
  calendly: {
    tagline: msg("Scheduling links and bookings"),
    summary: msg("Check upcoming Calendly events and invitees"),
    prompts: [
      msg("List all Calendly meetings booked for the next 7 days with invitee details"),
      msg("Check which event types are currently active and share my booking links"),
      msg("Summarize cancellations or rescheduled calls from this week"),
    ],
  },
  cal: {
    tagline: msg("Availability, bookings, and event types"),
    summary: msg("Review Cal.com schedules and manage bookings"),
    prompts: [
      msg("Show my upcoming Cal.com bookings for today and tomorrow"),
      msg("Check open slots on my calendar for a 30-minute intro call this week"),
      msg("Draft a reminder note for everyone booked into tomorrow's sessions"),
    ],
  },
  slack: {
    tagline: msg("Channels, threads, and updates"),
    summary: msg("Search Slack conversations and post updates"),
    prompts: [
      msg("Summarize what happened in #[channel] over the last 24 hours with key decisions"),
      msg("Find recent messages mentioning [project] and list open action items"),
      msg("Draft a short weekly progress update ready to post in #[channel]"),
    ],
  },
  discord: {
    tagline: msg("Servers, channels, and threads"),
    summary: msg("Read Discord channels and share updates"),
    prompts: [
      msg("Catch me up on the most active threads in #[channel] from today"),
      msg("Summarize bug reports or feature ideas shared in Discord this week"),
      msg("Draft a concise announcement for #[channel] covering our latest release"),
    ],
  },
  microsoft_teams: {
    tagline: msg("Team chats, channels, and calls"),
    summary: msg("Search Teams threads and share updates"),
    prompts: [
      msg("Recap unread messages across my main Teams channels and highlight blockers"),
      msg("Find every decision mentioned in the [project] channel this week"),
      msg("Draft a crisp status note to share in my team channel before standup"),
    ],
  },
  whatsapp: {
    tagline: msg("Messages and customer chats"),
    summary: msg("Review WhatsApp conversations and draft replies"),
    prompts: [
      msg("List recent WhatsApp conversations waiting on a response"),
      msg("Summarize key requests from customers on WhatsApp today"),
      msg("Draft a polite, concise reply for the latest message from [contact]"),
    ],
  },
  github: {
    tagline: msg("Repositories, issues, and PRs"),
    summary: msg("Review pull requests, issues, and workflows"),
    prompts: [
      msg("Summarize the open pull requests in [repo] and note which ones need review"),
      msg("List the highest-priority bugs opened this week with links and context"),
      msg("Draft a clean changelog from pull requests merged since the last release"),
    ],
  },
  gitlab: {
    tagline: msg("Projects, merge requests, pipelines"),
    summary: msg("Track GitLab MRs, issues, and CI status"),
    prompts: [
      msg("Show open merge requests in [project] that are waiting on review or failing CI"),
      msg("Summarize recent issues labeled bug and suggest a triage order"),
      msg("Recap the latest pipeline status and highlight what broke"),
    ],
  },
  bitbucket: {
    tagline: msg("Repositories, branches, and PRs"),
    summary: msg("Inspect Bitbucket commits and pull requests"),
    prompts: [
      msg("List open pull requests in [repo] and highlight anything awaiting review"),
      msg("Summarize commits merged into main over the last 7 days"),
      msg("Draft clear release notes from the latest merged pull requests"),
    ],
  },
  linear: {
    tagline: msg("Issues, cycles, and roadmaps"),
    summary: msg("Triage Linear issues and track sprint progress"),
    prompts: [
      msg("Summarize everything in the current cycle that is blocked or at risk"),
      msg("Search Linear for issues related to [feature] and group them by status"),
      msg("Turn these notes into crisp Linear issues with clear acceptance criteria"),
    ],
  },
  jira: {
    tagline: msg("Issues, sprints, and transitions"),
    summary: msg("Search Jira boards and keep tickets current"),
    prompts: [
      msg("Show high-priority tickets in the active sprint that have not moved in 3 days"),
      msg("Summarize recent comments and blockers across [project] issues"),
      msg("Draft a sprint update from completed and in-progress Jira tickets"),
    ],
  },
  sentry: {
    tagline: msg("Errors, traces, and issues"),
    summary: msg("Investigate Sentry errors and regressions"),
    prompts: [
      msg("List the top unresolved Sentry errors from the last 24 hours by user impact"),
      msg("Inspect the stack trace for [issue] and suggest the most likely root cause"),
      msg("Summarize newly introduced errors since our last release"),
    ],
  },
  pagerduty: {
    tagline: msg("On-call schedules and incidents"),
    summary: msg("Review PagerDuty alerts and active incidents"),
    prompts: [
      msg("List active or acknowledged PagerDuty incidents sorted by severity"),
      msg("Show who is currently on call across our primary escalation policies"),
      msg("Summarize incidents from the last 7 days with patterns to investigate"),
    ],
  },
  supabase: {
    tagline: msg("Databases, auth, and functions"),
    summary: msg("Inspect Supabase tables and query data"),
    prompts: [
      msg("List tables in my Supabase project and summarize row counts and schema highlights"),
      msg("Write and run a read-only query to inspect sign-ups over the last 30 days"),
      msg("Check which records look incomplete or stale in [table name]"),
    ],
  },
  prisma: {
    tagline: msg("Databases and Prisma projects"),
    summary: msg("Inspect Prisma Postgres workspaces and databases"),
    prompts: [
      msg("List my Prisma projects and summarize each active database"),
      msg("Check the status of my development and production environments"),
      msg("Help me review the schema structure for [project]"),
    ],
  },
  googlebigquery: {
    tagline: msg("SQL analytics and datasets"),
    summary: msg("Query BigQuery tables and summarize metrics"),
    prompts: [
      msg("List the datasets and largest tables in my BigQuery project"),
      msg("Run a read-only query for monthly totals in [table name]"),
      msg("Spot anomalies or missing values in last week's events table"),
    ],
  },
  hugging_face: {
    tagline: msg("Models, datasets, and Spaces"),
    summary: msg("Explore Hugging Face models and datasets"),
    prompts: [
      msg("Find the top open-weight models for [task] and compare licenses and size"),
      msg("Search Hugging Face datasets related to [domain] and summarize options"),
      msg("Check details and model cards for [model name]"),
    ],
  },
  notion: {
    tagline: msg("Pages, wikis, and databases"),
    summary: msg("Search your workspace and create structured docs"),
    prompts: [
      msg("Search my Notion workspace for [topic] and synthesize the key takeaways"),
      msg("Turn this rough brief into a clean Notion doc with goals, scope, and milestones"),
      msg("Review our project tracker database and list items due in the next 7 days"),
    ],
  },
  googledrive: {
    tagline: msg("Drive, Docs, Sheets or Slides"),
    summary: msg("Work with Google Docs, Sheets, and Slides"),
    prompts: [
      msg(
        "Search my Drive for the latest Q4 board deck and write a 10-bullet executive recap with the 3 biggest risks and 3 next actions",
      ),
      msg(
        "Rewrite this product one-pager using our brand guidelines doc: match the voice and format while keeping facts intact",
      ),
      msg(
        "From [folder], pull key deliverables, timeline, and open questions, then draft a client-ready status update",
      ),
    ],
  },
  googledocs: {
    tagline: msg("Read, create, and edit docs"),
    summary: msg("Draft, revise, and organize Google Docs"),
    prompts: [
      msg("Summarize [document title] into key decisions, open questions, and owners"),
      msg("Rewrite this rough outline into a crisp, well-structured Google Doc ready to share"),
      msg("Compare two recent docs and highlight what changed and anything left unresolved"),
    ],
  },
  googlesheets: {
    tagline: msg("Read ranges, rows, and tables"),
    summary: msg("Analyze and update Google Sheets directly"),
    prompts: [
      msg("Analyze [sheet name] and summarize the top trends, outliers, and monthly totals"),
      msg("Clean up missing labels and flag duplicate rows in my tracker spreadsheet"),
      msg("Turn the numbers in this sheet into a clear executive summary with next steps"),
    ],
  },
  googleslides: {
    tagline: msg("Decks, outlines, and slide updates"),
    summary: msg("Review and build Google Slides presentations"),
    prompts: [
      msg("Read my latest pitch deck and suggest tighter headlines for every slide"),
      msg("Turn these meeting notes into a 6-slide executive update presentation"),
      msg("Pull the key metrics and takeaways from [deck name] into a one-page recap"),
    ],
  },
  googletasks: {
    tagline: msg("Personal lists and reminders"),
    summary: msg("Check and update Google Tasks directly"),
    prompts: [
      msg("Show every open task across my Google Tasks lists sorted by due date"),
      msg("Turn these meeting notes into simple Google Tasks with due dates"),
      msg("Clean up overdue tasks and help me reprioritize today"),
    ],
  },
  dropbox: {
    tagline: msg("Cloud files, folders, and sharing"),
    summary: msg("Search and organize files in Dropbox"),
    prompts: [
      msg("Find the latest files in [folder] and summarize what each document covers"),
      msg("List recently modified PDFs and decks from the past 14 days"),
      msg("Help me organize scattered files in [folder] into a cleaner structure"),
    ],
  },
  one_drive: {
    tagline: msg("Microsoft cloud files and sharing"),
    summary: msg("Browse, search, and share OneDrive files"),
    prompts: [
      msg("Search my OneDrive for [project] files and summarize what is most recent"),
      msg("List documents shared with me this week and highlight anything urgent"),
      msg("Draft a tidy folder plan for our upcoming client handoff"),
    ],
  },
  box: {
    tagline: msg("Enterprise files and folders"),
    summary: msg("Find and review documents stored in Box"),
    prompts: [
      msg("Find all contracts or briefs inside [Box folder] and list their dates"),
      msg("Summarize the latest updates to [file name]"),
      msg("Check which shared files need follow-up before Friday"),
    ],
  },
  microsoft_word: {
    tagline: msg("Word documents and drafts"),
    summary: msg("Read, review, and organize Word files"),
    prompts: [
      msg("Summarize [document name] into key takeaways and open questions"),
      msg("Tighten the wording and formatting of this draft Word document"),
      msg("Extract action items, dates, and responsibilities from [file name]"),
    ],
  },
  excel: {
    tagline: msg("Workbooks, formulas, and tables"),
    summary: msg("Analyze and update Microsoft Excel sheets"),
    prompts: [
      msg("Analyze [workbook] and highlight the biggest trends and outliers"),
      msg("Clean up blank labels and check for duplicate entries in [sheet]"),
      msg("Summarize monthly revenue and expense totals in a clear table"),
    ],
  },
  microsoft_powerpoint: {
    tagline: msg("Presentations and slide decks"),
    summary: msg("Review and tighten PowerPoint presentations"),
    prompts: [
      msg("Summarize the key points from each slide of [deck name]"),
      msg("Suggest sharper slide titles and cleaner bullets for this presentation"),
      msg("Turn this report into an executive slide-by-slide outline"),
    ],
  },
  confluence: {
    tagline: msg("Wiki spaces, specs, and docs"),
    summary: msg("Search Confluence pages and publish updates"),
    prompts: [
      msg("Search Confluence for [topic] and summarize the current guidance"),
      msg("Turn these notes into a clean Confluence page with clear sections"),
      msg("List recently updated pages in [space] and highlight key changes"),
    ],
  },
  airtable: {
    tagline: msg("Bases, records, and views"),
    summary: msg("Query Airtable tables and update records"),
    prompts: [
      msg("Summarize overdue records in my [base name] table by owner"),
      msg("Find duplicate entries or missing fields in [table] and list them cleanly"),
      msg("Create a weekly snapshot table from the latest status rows"),
    ],
  },
  clickup: {
    tagline: msg("Spaces, lists, and tasks"),
    summary: msg("Review ClickUp backlogs and ship updates"),
    prompts: [
      msg("Show high-priority ClickUp tasks due in the next 5 days with their status"),
      msg("Summarize comments and blockers on [list name]"),
      msg("Draft a short weekly recap based on tasks completed this week"),
    ],
  },
  asana: {
    tagline: msg("Tasks, projects, and milestones"),
    summary: msg("Track Asana projects and clear blockers"),
    prompts: [
      msg("List tasks due this week across [project] and flag anything unassigned"),
      msg("Summarize progress and upcoming milestones for my team's active project"),
      msg("Turn this meeting recap into actionable Asana tasks with suggested due dates"),
    ],
  },
  monday: {
    tagline: msg("Boards, items, and workflows"),
    summary: msg("Inspect Monday.com boards and update status"),
    prompts: [
      msg("Summarize items stuck or overdue across my [board name] board"),
      msg("Group active items by owner and highlight upcoming deadlines"),
      msg("Turn these bullet notes into clean board items with suggested statuses"),
    ],
  },
  trello: {
    tagline: msg("Boards, lists, and cards"),
    summary: msg("Check Trello boards and organize cards"),
    prompts: [
      msg("Summarize every card currently in Progress and Review on [board]"),
      msg("Flag Trello cards that have been sitting in the same column for over a week"),
      msg("Turn these rough bullets into organized cards with checklists"),
    ],
  },
  todoist: {
    tagline: msg("Tasks, projects, and due dates"),
    summary: msg("Organize daily tasks and clear your inbox"),
    prompts: [
      msg("Show everything due today and overdue in Todoist, grouped by priority"),
      msg("Turn these rough notes into clean Todoist tasks with realistic due dates"),
      msg("Summarize what I completed this week across my active projects"),
    ],
  },
  basecamp: {
    tagline: msg("Projects, to-dos, and messages"),
    summary: msg("Catch up on Basecamp teams and milestones"),
    prompts: [
      msg("Summarize overdue to-dos and recent updates in [Basecamp project]"),
      msg("Recap the latest message board discussions from this week"),
      msg("Draft a crisp Friday check-in update for my team"),
    ],
  },
  productboard: {
    tagline: msg("Feedback, features, and roadmaps"),
    summary: msg("Synthesize user insights and roadmap items"),
    prompts: [
      msg("Group recent customer feedback notes by top requested feature"),
      msg("Summarize features planned for the next release with status"),
      msg("Turn this support thread into a clean Productboard insight note"),
    ],
  },
  figma: {
    tagline: msg("Design files, specs, and comments"),
    summary: msg("Inspect Figma files and review feedback"),
    prompts: [
      msg("Read unresolved comments on [Figma file] and group them by screen"),
      msg("Summarize key layout, spacing, and typography tokens from this design file"),
      msg("Turn the latest design review feedback into a short checklist for handoff"),
    ],
  },
  canva: {
    tagline: msg("Designs, folders, and exports"),
    summary: msg("Find Canva assets and organize campaigns"),
    prompts: [
      msg("List my recent Canva designs for [campaign] and check what sizes are missing"),
      msg("Pull details for our latest social templates and suggest copy improvements"),
      msg("Help me pick the right Canva asset to export for our upcoming launch"),
    ],
  },
  miro: {
    tagline: msg("Boards, stickies, and workshops"),
    summary: msg("Summarize Miro boards and structure ideas"),
    prompts: [
      msg("Group sticky notes from [board name] into themes and action items"),
      msg("Turn the ideas on my latest Miro board into a crisp project outline"),
      msg("List open questions captured during our last brainstorming session"),
    ],
  },
  contentful: {
    tagline: msg("CMS entries, assets, and publishing"),
    summary: msg("Review and manage Contentful content"),
    prompts: [
      msg("List draft entries waiting for review or publish in [space]"),
      msg("Check recent blog or landing-page updates and suggest copy edits"),
      msg("Draft a structured new CMS entry from these rough notes"),
    ],
  },
  youtube: {
    tagline: msg("Videos, comments, and channels"),
    summary: msg("Search YouTube videos and review feedback"),
    prompts: [
      msg("Summarize the top comments and viewer questions on [video title]"),
      msg("Search YouTube for recent deep-dives on [topic] and compare key points"),
      msg("Draft concise titles and descriptions for an upcoming upload about [subject]"),
    ],
  },
  google_analytics: {
    tagline: msg("Traffic, funnels, and conversions"),
    summary: msg("Query Google Analytics performance reports"),
    prompts: [
      msg("Summarize sessions, top pages, and conversions over the last 30 days"),
      msg("Compare this month's traffic sources against last month"),
      msg("Highlight pages with high traffic but weak conversion rates"),
    ],
  },
  google_search_console: {
    tagline: msg("SEO clicks, queries, and indexing"),
    summary: msg("Review Search Console rankings and issues"),
    prompts: [
      msg("Show my top search queries by clicks and impressions over the past 28 days"),
      msg("Find keywords ranking positions 8 to 20 that could move onto page one"),
      msg("Check which pages lost clicks compared to last month"),
    ],
  },
  hubspot: {
    tagline: msg("Contacts, companies, and deals"),
    summary: msg("Inspect pipelines and update CRM records"),
    prompts: [
      msg("List open HubSpot deals closing this month sorted by value and risk"),
      msg("Pull recent notes and context for [company] ahead of our call"),
      msg("Find contacts with no follow-up in 14 days and draft outreach notes"),
    ],
  },
  salesforce: {
    tagline: msg("Leads, accounts, and opportunities"),
    summary: msg("Query Salesforce records and forecast pipelines"),
    prompts: [
      msg("Summarize my top open opportunities this quarter and their next steps"),
      msg("Pull recent activity on [account] into a clean pre-call brief"),
      msg("Flag deals whose close date passed or need updated stage notes"),
    ],
  },
  pipedrive: {
    tagline: msg("Deals, contacts, and stages"),
    summary: msg("Review Pipedrive pipelines and track follow-ups"),
    prompts: [
      msg("List open deals closing in the next 30 days sorted by stage and value"),
      msg("Summarize recent notes and next steps for [deal or organization]"),
      msg("Flag stale deals that need a check-in this week"),
    ],
  },
  attio: {
    tagline: msg("Objects, records, and lists"),
    summary: msg("Search Attio workspaces and keep notes fresh"),
    prompts: [
      msg("Pull context and recent notes for [company] before my meeting"),
      msg("List records in [list name] missing an owner or next action"),
      msg("Summarize pipeline movement across active prospects this week"),
    ],
  },
  linkedin: {
    tagline: msg("Posts, profile, and updates"),
    summary: msg("Draft and manage LinkedIn updates"),
    prompts: [
      msg("Draft a crisp LinkedIn post sharing our latest launch or milestone"),
      msg("Review my recent posts and suggest stronger opening hooks"),
      msg("Turn this blog draft into three short, natural LinkedIn posts"),
    ],
  },
  mailchimp: {
    tagline: msg("Audiences, tags, and campaigns"),
    summary: msg("Manage Mailchimp newsletters and subscribers"),
    prompts: [
      msg("Summarize performance across my last 5 Mailchimp campaigns"),
      msg("Draft a clear subject line and email outline for our next newsletter"),
      msg("Check audience growth and list tags that need cleanup"),
    ],
  },
  resend: {
    tagline: msg("Transactional email and delivery"),
    summary: msg("Send emails and check delivery status"),
    prompts: [
      msg("Check the delivery status of recent emails sent through Resend"),
      msg("Draft a clean transactional welcome email for new sign-ups"),
      msg("Flag any bounced or failed deliveries from the last 24 hours"),
    ],
  },
  typeform: {
    tagline: msg("Forms, surveys, and responses"),
    summary: msg("Summarize Typeform submissions and trends"),
    prompts: [
      msg("Summarize the latest responses to [form name] into key themes"),
      msg("Pull recurring complaints or suggestions from this week's survey answers"),
      msg("Turn the top answers from [form name] into a clean executive summary"),
    ],
  },
  intercom: {
    tagline: msg("Conversations, users, and tags"),
    summary: msg("Catch up on Intercom chats and reply cleanly"),
    prompts: [
      msg("Group open Intercom conversations by topic and flag waiting customers"),
      msg("Summarize top customer questions from the past week for the product team"),
      msg("Draft a concise reply resolving the latest conversation from [user]"),
    ],
  },
  zendesk: {
    tagline: msg("Tickets, notes, and resolutions"),
    summary: msg("Triage Zendesk support queues faster"),
    prompts: [
      msg("Summarize the most urgent open Zendesk tickets and what each customer needs"),
      msg("Spot common themes across tickets submitted in the last 7 days"),
      msg("Draft a clear, empathetic reply for ticket #[number]"),
    ],
  },
  stripe: {
    tagline: msg("Customers, invoices, and payments"),
    summary: msg("Inspect revenue, subscriptions, and billing"),
    prompts: [
      msg("Summarize recent payments, failed charges, and refunds from the past 7 days"),
      msg("Look up [customer] and recap their subscription status and latest invoices"),
      msg("List open or overdue invoices in a simple table with amounts and dates"),
    ],
  },
  quickbooks: {
    tagline: msg("Invoices, expenses, and reports"),
    summary: msg("Track QuickBooks bookkeeping and balances"),
    prompts: [
      msg("List unpaid or overdue QuickBooks invoices in a clean summary table"),
      msg("Summarize our largest expenses from the past 30 days by category"),
      msg("Pull a quick snapshot of revenue versus expenses this month"),
    ],
  },
  freshbooks: {
    tagline: msg("Freelance invoices and expenses"),
    summary: msg("Track FreshBooks billing, clients, and cash flow"),
    prompts: [
      msg("List unpaid FreshBooks invoices and note which ones are overdue"),
      msg("Summarize my expenses by category from the past 30 days"),
      msg("Recap total billed amounts per client this quarter"),
    ],
  },
  harvest: {
    tagline: msg("Time tracking and billable hours"),
    summary: msg("Review Harvest hours, budgets, and invoices"),
    prompts: [
      msg("Summarize billable hours logged by project this week"),
      msg("Flag any client project approaching its budgeted hours"),
      msg("Draft an invoice summary from last month's unbilled time entries"),
    ],
  },
  square: {
    tagline: msg("Payments, orders, and customers"),
    summary: msg("Review Square POS sales and transactions"),
    prompts: [
      msg("Summarize today's Square sales, refunds, and top-selling items"),
      msg("Compare this week's order volume against last week"),
      msg("Pull recent transaction history for [customer]"),
    ],
  },
  gumroad: {
    tagline: msg("Digital products and sales"),
    summary: msg("Monitor Gumroad revenue and customer orders"),
    prompts: [
      msg("Summarize recent Gumroad sales and revenue across all products"),
      msg("Show which digital products drove the most revenue this month"),
      msg("Draft a crisp thank-you or update email for buyers of [product]"),
    ],
  },
  boldsign: {
    tagline: msg("E-signatures and contracts"),
    summary: msg("Send agreements and track signature status"),
    prompts: [
      msg("List contracts still waiting on signatures and who needs a reminder"),
      msg("Check the current signing status for our agreement with [company]"),
      msg("Summarize recently completed documents from the past 30 days"),
    ],
  },
  greenhouse: {
    tagline: msg("Candidates, jobs, and scorecards"),
    summary: msg("Review hiring pipelines and interview feedback"),
    prompts: [
      msg("Summarize active candidates by stage for [role title]"),
      msg("Pull interview scorecard highlights for [candidate name]"),
      msg("List roles waiting on hiring-team feedback this week"),
    ],
  },
  google_classroom: {
    tagline: msg("Classes, assignments, and grades"),
    summary: msg("Organize coursework and class announcements"),
    prompts: [
      msg("List upcoming assignments and due dates across my Classroom courses"),
      msg("Draft a clear announcement for [class name] about next week's project"),
      msg("Summarize student coursework submissions that still need review"),
    ],
  },
  stack_exchange: {
    tagline: msg("Q&A threads and expert answers"),
    summary: msg("Search Stack Exchange discussions and solutions"),
    prompts: [
      msg("Search Stack Exchange for accepted solutions to [error or problem]"),
      msg("Compare the highest-voted approaches for [question]"),
      msg("Summarize the tradeoffs discussed in [topic] threads"),
    ],
  },
  reddit: {
    tagline: msg("Subreddits, threads, and comments"),
    summary: msg("Search Reddit discussions and synthesize feedback"),
    prompts: [
      msg("Search Reddit for recent discussions about [topic] and summarize common opinions"),
      msg("Analyze pain points people mention in [subreddit] this week"),
      msg("Pull the top insights and links from [thread URL]"),
    ],
  },
};

function buildCategoryPrompts(
  name: string,
  category: ConnectorCategory,
  popularActions: ReadonlyArray<string>,
): readonly [string, string, string] {
  const firstAction = popularActions[0];
  switch (category) {
    case "email_meetings":
      return [
        m(
          msg("Summarize my most important recent items in {name} and flag what needs a reply", {
            name,
          }),
        ),
        m(
          msg("Find the latest thread or booking with [person] in {name} and draft a follow-up", {
            name,
          }),
        ),
        m(
          msg("Build a simple checklist of upcoming deadlines and action items from {name}", {
            name,
          }),
        ),
      ];
    case "chat":
      return [
        m(
          msg("Catch me up on the most important {name} messages from the last 24 hours", {
            name,
          }),
        ),
        m(
          msg("Search {name} for discussions about [topic] and summarize the decisions made", {
            name,
          }),
        ),
        m(msg("Draft a concise status update ready to share in {name}", { name })),
      ];
    case "dev_infra":
      return [
        m(
          msg("Check the latest status and open items in {name} and call out anything urgent", {
            name,
          }),
        ),
        m(msg("Investigate recent issues or activity related to [project] in {name}", { name })),
        m(msg("Turn the latest updates from {name} into a short engineering recap", { name })),
      ];
    case "docs_pm":
      return [
        m(
          msg("Search {name} for [project] and summarize goals, progress, and open questions", {
            name,
          }),
        ),
        m(
          msg("Organize these rough notes into a clean, shareable structure inside {name}", {
            name,
          }),
        ),
        m(msg("List items due soon or blocked in {name} with owners and next steps", { name })),
      ];
    case "design_media":
      return [
        m(
          msg("Review my latest files or metrics in {name} and pull out the main takeaways", {
            name,
          }),
        ),
        m(msg("Summarize recent comments, trends, or changes for [project] in {name}", { name })),
        m(msg("Create a concise brief based on the latest insights inside {name}", { name })),
      ];
    case "crm_marketing":
      return [
        m(msg("Summarize my top active records and recent updates in {name}", { name })),
        m(
          msg("Pull recent context for [company or contact] in {name} ahead of my follow-up", {
            name,
          }),
        ),
        m(msg("Find leads or campaigns in {name} that need attention this week", { name })),
      ];
    case "support":
      return [
        m(msg("Summarize the most urgent open customer requests in {name}", { name })),
        m(msg("Highlight recurring issues from the past 7 days in {name}", { name })),
        m(msg("Draft a clear, helpful response for the latest ticket in {name}", { name })),
      ];
    case "finance_legal":
      return [
        m(
          msg("Summarize recent invoices, orders, or agreements in {name} in a clean table", {
            name,
          }),
        ),
        m(msg("Look up [customer or document] in {name} and report its current status", { name })),
        m(msg("Flag anything overdue or waiting for action in {name}", { name })),
      ];
    case "hr_recruiting":
      return [
        m(msg("Summarize active candidates or requests currently open in {name}", { name })),
        m(msg("Prepare a concise brief for [role or team] using records from {name}", { name })),
        m(msg("List follow-ups and pending decisions in {name} for this week", { name })),
      ];
    case "research_web":
      return [
        m(
          msg("Use {name} to research [topic] and give me a clean summary with sources", {
            name,
          }),
        ),
        m(msg("Compare the top options for [question] using fresh data from {name}", { name })),
        m(msg("Extract the key facts and dates about [subject] via {name}", { name })),
      ];
    case "other":
      return [
        firstAction
          ? m(
              msg("Use {name} to {action} and summarize the results clearly", {
                name,
                action: firstAction.toLowerCase(),
              }),
            )
          : m(msg("Check my recent activity in {name} and summarize what matters most", { name })),
        m(msg("Search {name} for [topic] and organize the findings into bullet points", { name })),
        m(msg("Turn the latest updates from {name} into clear next actions", { name })),
      ];
  }
}

export function getConnectorShowcase(connector: ConnectorCatalogItem): ConnectorShowcaseContent {
  const key = connector.id.toLowerCase();
  const custom = SHOWCASE_BY_ID[key];
  const meta = META_BY_ID[key];
  const websiteUrl = connector.appUrl || meta?.websiteUrl;
  if (custom) {
    return {
      tagline: m(custom.tagline),
      summary: m(custom.summary),
      prompts: [m(custom.prompts[0]), m(custom.prompts[1]), m(custom.prompts[2])],
      ...(meta?.developer ? { developer: meta.developer } : {}),
      ...(websiteUrl ? { websiteUrl } : {}),
    };
  }
  const fallbackDescription = connector.description.trim().replace(/\.$/, "");
  return {
    tagline: fallbackDescription || m(msg("Connect {name}", { name: connector.name })),
    summary:
      fallbackDescription || m(msg("Work with {name} directly in chat", { name: connector.name })),
    prompts: buildCategoryPrompts(connector.name, connector.category, connector.popularActions),
    ...(meta?.developer ? { developer: meta.developer } : {}),
    ...(websiteUrl ? { websiteUrl } : {}),
  };
}
