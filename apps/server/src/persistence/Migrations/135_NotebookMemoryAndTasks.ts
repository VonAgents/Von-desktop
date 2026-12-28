import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Adds notebook memory scope, standing instructions/tasks, and preferred connector IDs to
 * `projection_projects` so Chat notebooks can isolate memory and guide turns automatically.
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = yield* sql<{ readonly name: string }>`
    SELECT name FROM pragma_table_info('projection_projects')
  `;
  const names = new Set(columns.map((column) => column.name));

  if (!names.has("memory_mode")) {
    yield* sql`
      ALTER TABLE projection_projects
      ADD COLUMN memory_mode TEXT NOT NULL DEFAULT 'both'
    `;
  }
  if (!names.has("instructions")) {
    yield* sql`
      ALTER TABLE projection_projects
      ADD COLUMN instructions TEXT
    `;
  }
  if (!names.has("default_connector_ids")) {
    yield* sql`
      ALTER TABLE projection_projects
      ADD COLUMN default_connector_ids TEXT NOT NULL DEFAULT '[]'
    `;
  }
});
