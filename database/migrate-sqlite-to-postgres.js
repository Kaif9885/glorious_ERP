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
const userForeignKeys = {
  attendance: ["user_id"],
  notices: ["created_by"],
  login_sessions: ["user_id"],
  leave_requests: ["user_id", "md_by", "principal_by"],
  resignation_requests: ["user_id", "md_by", "principal_by"],
  referrals: ["created_by"],
  teacher_mentors: ["teacher_user_id"],
  students: ["user_id"],
  student_attendance: ["student_user_id", "marked_by"]
};

async function importUsers(client, rows) {
  const userIds = new Map();
  let importedRows = 0;

  for (const row of rows) {
    const existing = await client.query(
      "SELECT id FROM users WHERE username = $1 AND school_code = $2",
      [row.username, row.school_code]
    );
    let targetId = existing.rows[0]?.id;

    if (targetId === undefined) {
      const columns = Object.keys(row);
      const columnSql = columns.map((column) => `"${column}"`).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      let inserted = await client.query(
        `INSERT INTO users (${columnSql}) VALUES (${placeholders})
         ON CONFLICT DO NOTHING RETURNING id`,
        columns.map((column) => row[column])
      );
      targetId = inserted.rows[0]?.id;

      if (targetId === undefined) {
        const generatedColumns = columns.filter((column) => column !== "id");
        const generatedColumnSql = generatedColumns.map((column) => `"${column}"`).join(", ");
        const generatedPlaceholders = generatedColumns.map((_, index) => `$${index + 1}`).join(", ");
        inserted = await client.query(
          `INSERT INTO users (${generatedColumnSql}) VALUES (${generatedPlaceholders})
           ON CONFLICT DO NOTHING RETURNING id`,
          generatedColumns.map((column) => row[column])
        );
        targetId = inserted.rows[0]?.id;
      }

      if (targetId === undefined) {
        const matched = await client.query(
          "SELECT id FROM users WHERE username = $1 AND school_code = $2",
          [row.username, row.school_code]
        );
        targetId = matched.rows[0]?.id;
      }
      importedRows += 1;
    }

    if (targetId === undefined) {
      throw new Error(`Could not match imported user ${row.username} (${row.school_code}).`);
    }
    userIds.set(Number(row.id), Number(targetId));
  }

  return { userIds, importedRows };
}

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

    const sqliteUsers = sqlite.prepare("SELECT * FROM users").all();
    const { userIds, importedRows: importedUsers } = await importUsers(client, sqliteUsers);
    let importedRows = importedUsers;

    for (const table of tables.filter((name) => name !== "users")) {
      const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      const columnSql = columns.map((column) => `"${column}"`).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      const statement = `INSERT INTO ${table} (${columnSql}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
      for (const row of rows) {
        const mapped = { ...row };
        for (const foreignKey of userForeignKeys[table] || []) {
          if (mapped[foreignKey] === null || mapped[foreignKey] === undefined) continue;
          const targetId = userIds.get(Number(mapped[foreignKey]));
          if (targetId === undefined) {
            throw new Error(`Could not map ${table}.${foreignKey} for source ID ${mapped[foreignKey]}.`);
          }
          mapped[foreignKey] = targetId;
        }
        await client.query(statement, columns.map((column) => mapped[column]));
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
