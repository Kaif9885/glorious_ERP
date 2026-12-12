require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const Database = require("better-sqlite3");
const { Pool } = require("pg");

const sourcePath = process.env.DATABASE_PATH || path.join(__dirname, "school-attendance.sqlite");
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const schemaPath = path.join(__dirname, "schema.sql");
const tables = [
  "users",
  "attendance",
  "notices",
  "login_sessions",
  "leave_requests",
  "resignation_requests",
  "referrals",
  "teacher_mentors",
  "students",
  "student_attendance"
];
const sequenceTables = tables.filter((table) => table !== "students");

async function main() {
  if (!connectionString) {
    throw new Error("Set DATABASE_URL or DATABASE_URL_UNPOOLED in .env before migrating.");
  }

  const sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15_000 });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(await fs.readFile(schemaPath, "utf8"));

    let importedRows = 0;
    for (const table of tables) {
      const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      const columnSql = columns.map((column) => `"${column}"`).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      const statement = `INSERT INTO ${table} (${columnSql}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
      for (const row of rows) {
        await client.query(statement, columns.map((column) => row[column]));
        importedRows += 1;
      }
    }

    for (const table of sequenceTables) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'),
          COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`
      );
    }

    await client.query("COMMIT");
    console.log(`SQLite import complete: ${importedRows} rows processed across ${tables.length} tables.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
    sqlite.close();
  }
}

main().catch((error) => {
  console.error("Neon migration failed:", error.message);
  process.exitCode = 1;
});
