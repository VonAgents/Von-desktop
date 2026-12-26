import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Schema for Deep Web Research v2 checkpointing, Office file revisions,
 * local folder document FTS5 indexing, and saved brand templates.
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_runs (
      run_id TEXT PRIMARY KEY,
      project_id TEXT,
      thread_id TEXT NOT NULL,
      query TEXT NOT NULL,
      depth TEXT NOT NULL DEFAULT 'deep',
      scope TEXT NOT NULL DEFAULT 'web',
      status TEXT NOT NULL DEFAULT 'running',
      budget_json TEXT NOT NULL,
      rubric_json TEXT NOT NULL DEFAULT '[]',
      scorecard_json TEXT,
      answer_markdown TEXT NOT NULL DEFAULT '',
      suspicious_warning TEXT,
      stop_reason TEXT,
      checkpoint_cursor TEXT,
      error_detail TEXT,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS research_runs_thread_updated
    ON research_runs (thread_id, updated_at DESC)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS research_runs_status
    ON research_runs (status, updated_at DESC)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_rounds (
      run_id TEXT NOT NULL,
      round_number INTEGER NOT NULL,
      stage TEXT NOT NULL,
      queries_json TEXT NOT NULL DEFAULT '[]',
      urls_evaluated INTEGER NOT NULL DEFAULT 0,
      urls_rejected_spam INTEGER NOT NULL DEFAULT 0,
      pages_fetched INTEGER NOT NULL DEFAULT 0,
      citations_chased INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      completed_at TEXT,
      PRIMARY KEY (run_id, round_number),
      FOREIGN KEY (run_id) REFERENCES research_runs(run_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_sources (
      run_id TEXT NOT NULL,
      source_index INTEGER NOT NULL,
      canonical_url TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      domain TEXT NOT NULL,
      snippet TEXT NOT NULL,
      untrusted INTEGER NOT NULL DEFAULT 1,
      warning TEXT,
      fetched_full_text INTEGER NOT NULL DEFAULT 0,
      published_date TEXT,
      retrieved_at TEXT NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      authority_score REAL NOT NULL DEFAULT 0,
      source_tier TEXT NOT NULL DEFAULT 'secondary',
      discovered_via TEXT NOT NULL DEFAULT 'search',
      parent_source_index INTEGER,
      content_type TEXT NOT NULL DEFAULT 'html',
      content_hash TEXT,
      local_locator_json TEXT,
      PRIMARY KEY (run_id, source_index),
      FOREIGN KEY (run_id) REFERENCES research_runs(run_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS research_sources_canonical
    ON research_sources (run_id, canonical_url)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_passages (
      run_id TEXT NOT NULL,
      source_index INTEGER NOT NULL,
      passage_id TEXT NOT NULL,
      heading TEXT,
      page INTEGER,
      text TEXT NOT NULL,
      PRIMARY KEY (run_id, source_index, passage_id),
      FOREIGN KEY (run_id) REFERENCES research_runs(run_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_claims (
      run_id TEXT NOT NULL,
      claim_id TEXT NOT NULL,
      section TEXT NOT NULL,
      text TEXT NOT NULL,
      claim_type TEXT NOT NULL,
      source_indices_json TEXT NOT NULL DEFAULT '[]',
      passages_json TEXT NOT NULL DEFAULT '[]',
      confidence TEXT NOT NULL DEFAULT 'medium',
      stale_flag INTEGER NOT NULL DEFAULT 0,
      conflict_note TEXT,
      PRIMARY KEY (run_id, claim_id),
      FOREIGN KEY (run_id) REFERENCES research_runs(run_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS research_audit_issues (
      run_id TEXT NOT NULL,
      issue_id TEXT NOT NULL,
      severity TEXT NOT NULL,
      kind TEXT NOT NULL,
      claim_id TEXT,
      detail TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (run_id, issue_id),
      FOREIGN KEY (run_id) REFERENCES research_runs(run_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS office_revisions (
      revision_id TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      file_path_key TEXT NOT NULL,
      backup_path TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS office_revisions_file_created
    ON office_revisions (file_path_key, created_at DESC)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS folder_doc_files (
      file_id TEXT PRIMARY KEY,
      root_path TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      absolute_path TEXT NOT NULL,
      format TEXT NOT NULL,
      mtime_ms REAL NOT NULL,
      size_bytes INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      unit_count INTEGER NOT NULL DEFAULT 0,
      skipped_reason TEXT,
      indexed_at TEXT NOT NULL,
      UNIQUE (root_path, relative_path)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS folder_doc_files_root
    ON folder_doc_files (root_path)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS folder_doc_chunks (
      chunk_rowid INTEGER PRIMARY KEY AUTOINCREMENT,
      chunk_id TEXT NOT NULL UNIQUE,
      file_id TEXT NOT NULL,
      root_path TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      absolute_path TEXT NOT NULL,
      format TEXT NOT NULL,
      locator_json TEXT NOT NULL,
      text TEXT NOT NULL,
      untrusted INTEGER NOT NULL DEFAULT 0,
      warning TEXT,
      FOREIGN KEY (file_id) REFERENCES folder_doc_files(file_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS folder_doc_chunks_file
    ON folder_doc_chunks (file_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS folder_doc_chunks_root
    ON folder_doc_chunks (root_path)
  `;

  yield* sql`
    CREATE VIRTUAL TABLE IF NOT EXISTS folder_doc_chunks_fts USING fts5(
      text,
      relative_path,
      content='folder_doc_chunks',
      content_rowid='chunk_rowid'
    )
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS folder_doc_chunks_ai AFTER INSERT ON folder_doc_chunks BEGIN
      INSERT INTO folder_doc_chunks_fts(rowid, text, relative_path)
      VALUES (new.chunk_rowid, new.text, new.relative_path);
    END
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS folder_doc_chunks_ad AFTER DELETE ON folder_doc_chunks BEGIN
      INSERT INTO folder_doc_chunks_fts(folder_doc_chunks_fts, rowid, text, relative_path)
      VALUES ('delete', old.chunk_rowid, old.text, old.relative_path);
    END
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS brand_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      primary_color TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      font_family TEXT NOT NULL,
      logo_path TEXT,
      reference_file_path TEXT,
      created_at TEXT NOT NULL
    )
  `;
});
