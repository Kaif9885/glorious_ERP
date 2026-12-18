require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const Database = require("better-sqlite3");
const { Pool } = require("pg");

const sourcePath = process.env.DATABASE_PATH || path.join(__dirname, "school-attendance.sqlite");
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const schemaPath = path.join(__dirname, "schema.sql");

async function main() {
  if (!connectionString) {
    throw new Error("Set DATABASE_URL or DATABASE_URL_UNPOOLED in .env before migrating.");
  }

  const sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15_000 });
  const client = await pool.connect();
  let importedRows = 0;

  try {
    await client.query("BEGIN");
    await client.query(await fs.readFile(schemaPath, "utf8"));

    const oldUsers = sqlite.prepare("SELECT * FROM users").all();
    const oldStudents = sqlite.prepare("SELECT * FROM students").all();

    for (const row of oldUsers) {
      if (row.role === "student") continue;
      await client.query(
        `INSERT INTO users
         (id, userid, name, password_hash, role, school_code, subject, class_teacher, phone, salary, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET
           userid=EXCLUDED.userid, name=EXCLUDED.name, password_hash=EXCLUDED.password_hash,
           role=EXCLUDED.role, school_code=EXCLUDED.school_code, subject=EXCLUDED.subject,
           class_teacher=EXCLUDED.class_teacher, phone=EXCLUDED.phone,
           salary=EXCLUDED.salary, is_active=EXCLUDED.is_active`,
        [row.id, row.username, row.full_name, row.password_hash, row.role, row.school_code,
         row.subject || "", row.class_teacher || "", row.phone || "", row.salary || 0, row.is_active]
      );
      importedRows += 1;
    }

    for (const row of oldStudents) {
      const oldUser = oldUsers.find((user) => user.id === row.user_id);
      await client.query(
        `INSERT INTO students
         (id, student_id, name, class_number, roll_number, mobile_no, password_hash, school_code, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           student_id=EXCLUDED.student_id, name=EXCLUDED.name,
           class_number=EXCLUDED.class_number, roll_number=EXCLUDED.roll_number,
           mobile_no=EXCLUDED.mobile_no, password_hash=EXCLUDED.password_hash,
           school_code=EXCLUDED.school_code, is_active=EXCLUDED.is_active`,
        [row.user_id, row.student_id, oldUser?.full_name || "", row.class_number,
         row.roll_number, oldUser?.phone || "", oldUser?.password_hash || "",
         row.school_code, oldUser?.is_active ?? 1]
      );
      importedRows += 1;
    }

    await client.query("COMMIT");
    console.log(`Migration complete. Imported ${importedRows} account/student rows.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    sqlite.close();
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
