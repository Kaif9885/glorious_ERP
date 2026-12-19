require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const { Pool } = require("pg");

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const schemaPath = path.join(__dirname, "schema.sql");
const migrationVersion = "20261219_separate_students_from_users";
const apply = process.argv.includes("--apply");
const dryRun = process.argv.includes("--dry-run");
const backupConfirmed = process.argv.includes("--backup-confirmed");
const removeDemoOrphan = process.argv.includes("--remove-demo-orphan=student");

const lockedTables = [
  "users", "students", "attendance", "notices", "login_sessions", "leave_requests",
  "resignation_requests", "referrals", "teacher_mentors", "coaching_people",
  "coaching_attendance", "coaching_assignments", "coaching_pyqs", "student_attendance",
  "fee_payments", "daily_expenses", "driver_locations", "driver_routes",
  "driver_route_warnings", "mobile_tokens", "student_security_answers"
];

const studentRoleReferences = [
  ["attendance", "user_id"],
  ["notices", "created_by"],
  ["leave_requests", "user_id"],
  ["leave_requests", "md_by"],
  ["leave_requests", "principal_by"],
  ["resignation_requests", "user_id"],
  ["resignation_requests", "md_by"],
  ["resignation_requests", "principal_by"],
  ["referrals", "created_by"],
  ["referrals", "rewarded_by"],
  ["teacher_mentors", "teacher_user_id"],
  ["coaching_people", "created_by"],
  ["coaching_attendance", "created_by"],
  ["coaching_assignments", "created_by"],
  ["coaching_pyqs", "created_by"],
  ["student_attendance", "marked_by"],
  ["fee_payments", "received_by"],
  ["daily_expenses", "created_by"],
  ["driver_locations", "user_id"],
  ["driver_routes", "user_id"],
  ["driver_route_warnings", "user_id"]
];

function assertRunMode() {
  if (!connectionString) {
    throw new Error("Set DATABASE_URL or DATABASE_URL_UNPOOLED in .env.");
  }
  if (apply === dryRun) {
    throw new Error("Choose exactly one mode: --dry-run or --apply.");
  }
  if (!backupConfirmed) {
    throw new Error("Create and verify a live database backup first, then pass --backup-confirmed.");
  }
  if (apply && !removeDemoOrphan) {
    throw new Error("The confirmed test account needs explicit handling: pass --remove-demo-orphan=student.");
  }
}

async function getColumns(client, table) {
  const result = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function assertLegacySchema(client) {
  const usersColumns = await getColumns(client, "users");
  const studentsColumns = await getColumns(client, "students");
  const loginColumns = await getColumns(client, "login_sessions");
  const tokenColumns = await getColumns(client, "mobile_tokens");
  const required = [
    [usersColumns.has("username") && usersColumns.has("full_name") && !usersColumns.has("userid"), "users.username/full_name"],
    [studentsColumns.has("user_id") && !studentsColumns.has("id") && !studentsColumns.has("mobile_no"), "students.user_id"],
    [loginColumns.has("user_id") && !loginColumns.has("student_id"), "login_sessions.user_id"],
    [tokenColumns.has("user_id") && !tokenColumns.has("student_id"), "mobile_tokens.user_id"]
  ];
  const missing = required.filter(([valid]) => !valid).map(([, description]) => description);
  if (missing.length) {
    throw new Error(`The live database does not match the expected old schema (${missing.join(", ")}). No migration was applied.`);
  }
}

async function assertNoUnexpectedStudentReferences(client) {
  for (const [table, column] of studentRoleReferences) {
    const result = await client.query(
      `SELECT count(*) AS count
       FROM "${table}" ref
       JOIN users account ON account.id = ref."${column}"
       WHERE account.role = 'student'`
    );
    if (Number(result.rows[0].count) > 0) {
      throw new Error(`Cannot migrate: ${table}.${column} contains a reference to a student-role user.`);
    }
  }
}

async function assertPreflight(client) {
  await assertLegacySchema(client);

  const orphans = await client.query(
    `SELECT username
     FROM users account
     WHERE role = 'student'
       AND NOT EXISTS (SELECT 1 FROM students profile WHERE profile.user_id = account.id)
     ORDER BY username`
  );
  if (orphans.rows.length !== 1 || orphans.rows[0].username !== "student") {
    throw new Error("Cannot migrate: student accounts without profiles changed since preflight; review them before retrying.");
  }

  const orphanHasStudentData = await client.query(
    `SELECT
       (SELECT count(*) FROM student_attendance a WHERE a.student_user_id = (
          SELECT id FROM users WHERE role = 'student' AND username = 'student'
        )) AS attendance,
       (SELECT count(*) FROM fee_payments f WHERE f.student_user_id = (
          SELECT id FROM users WHERE role = 'student' AND username = 'student'
        )) AS fees`
  );
  if (Number(orphanHasStudentData.rows[0].attendance) || Number(orphanHasStudentData.rows[0].fees)) {
    throw new Error("Cannot remove the test student account: attendance or fee records refer to it.");
  }

  const invalidProfiles = await client.query(
    `SELECT count(*) AS count
     FROM students profile
     JOIN users account ON account.id = profile.user_id
     WHERE account.role <> 'student' OR btrim(account.phone) = '' OR btrim(account.password_hash) = ''`
  );
  if (Number(invalidProfiles.rows[0].count)) {
    throw new Error("Cannot migrate: a student profile has no matching student account, phone, or password hash.");
  }

  const duplicateMobiles = await client.query(
    `SELECT count(*) AS count FROM (
       SELECT profile.school_code, account.phone
       FROM students profile
       JOIN users account ON account.id = profile.user_id
       GROUP BY profile.school_code, account.phone
       HAVING count(*) > 1
     ) duplicates`
  );
  if (Number(duplicateMobiles.rows[0].count)) {
    throw new Error("Cannot migrate: student mobile numbers are duplicated within a school.");
  }

  const unsupportedRoles = await client.query(
    `SELECT DISTINCT role FROM users
     WHERE role NOT IN ('director', 'principal', 'managing_director', 'admin', 'teacher', 'driver', 'founder', 'student')`
  );
  if (unsupportedRoles.rows.length) {
    throw new Error("Cannot migrate: users contains a role not supported by the new schema.");
  }

  const mismatchedSessions = await client.query(
    `SELECT
       (SELECT count(*) FROM login_sessions s JOIN users u ON u.id=s.user_id WHERE (s.role='student') <> (u.role='student')) +
       (SELECT count(*) FROM mobile_tokens t JOIN users u ON u.id=t.user_id WHERE (t.role='student') <> (u.role='student')) AS count`
  );
  if (Number(mismatchedSessions.rows[0].count)) {
    throw new Error("Cannot migrate: a student login session or mobile token does not match its account role.");
  }

  await assertNoUnexpectedStudentReferences(client);
}

async function migrate(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
    )
  `);
  const alreadyApplied = await client.query(
    "SELECT version FROM schema_migrations WHERE version = $1",
    [migrationVersion]
  );
  if (alreadyApplied.rowCount) return { alreadyApplied: true };

  await client.query(`LOCK TABLE ${lockedTables.map((table) => `"${table}"`).join(", ")} IN ACCESS EXCLUSIVE MODE`);
  await assertPreflight(client);

  const orphan = await client.query(
    `SELECT id FROM users WHERE role = 'student' AND username = 'student'`
  );
  const orphanId = orphan.rows[0].id;

  await client.query("DELETE FROM mobile_tokens WHERE user_id = $1", [orphanId]);
  await client.query("DELETE FROM login_sessions WHERE user_id = $1", [orphanId]);
  await client.query("DELETE FROM student_security_answers WHERE user_id = $1", [orphanId]);
  await client.query("DELETE FROM users WHERE id = $1 AND role = 'student'", [orphanId]);

  await client.query(`
    ALTER TABLE students DROP CONSTRAINT students_user_id_fkey;
    ALTER TABLE students RENAME COLUMN user_id TO id;
    ALTER TABLE students ADD COLUMN name TEXT;
    ALTER TABLE students ADD COLUMN mobile_no TEXT;
    ALTER TABLE students ADD COLUMN password_hash TEXT;
    ALTER TABLE students ADD COLUMN password_encrypted TEXT NOT NULL DEFAULT '';
    ALTER TABLE students ADD COLUMN is_active INTEGER;
    UPDATE students profile
    SET name = account.full_name,
        mobile_no = account.phone,
        password_hash = account.password_hash,
        is_active = account.is_active
    FROM users account
    WHERE account.id = profile.id;
    ALTER TABLE students ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
    ALTER TABLE students ALTER COLUMN name SET NOT NULL;
    ALTER TABLE students ALTER COLUMN mobile_no SET NOT NULL;
    ALTER TABLE students ALTER COLUMN password_hash SET NOT NULL;
    ALTER TABLE students ALTER COLUMN is_active SET DEFAULT 1;
    ALTER TABLE students ALTER COLUMN is_active SET NOT NULL;
    ALTER TABLE students ADD CONSTRAINT students_is_active_check CHECK (is_active IN (0, 1));
    ALTER TABLE students ADD CONSTRAINT students_school_code_mobile_no_key UNIQUE (school_code, mobile_no);
    ALTER TABLE students ALTER COLUMN created_at SET DEFAULT (CURRENT_TIMESTAMP::text);
  `);

  await client.query(`
    ALTER TABLE student_attendance RENAME COLUMN student_user_id TO student_id;
    ALTER TABLE fee_payments RENAME COLUMN student_user_id TO student_id;
    ALTER TABLE student_security_answers DROP CONSTRAINT student_security_answers_user_id_fkey;
    ALTER TABLE student_security_answers RENAME COLUMN user_id TO student_id;
    ALTER TABLE student_security_answers
      ADD CONSTRAINT student_security_answers_student_id_fkey
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
  `);

  await client.query(`
    ALTER TABLE login_sessions ADD COLUMN student_id INTEGER;
    ALTER TABLE mobile_tokens ADD COLUMN student_id INTEGER;
    ALTER TABLE login_sessions ALTER COLUMN user_id DROP NOT NULL;
    ALTER TABLE mobile_tokens ALTER COLUMN user_id DROP NOT NULL;
    UPDATE login_sessions
    SET student_id = user_id, user_id = NULL
    WHERE role = 'student';
    UPDATE mobile_tokens
    SET student_id = user_id, user_id = NULL
    WHERE role = 'student';
    DELETE FROM users WHERE role = 'student';
    ALTER TABLE login_sessions DROP CONSTRAINT login_sessions_role_check;
    ALTER TABLE login_sessions
      ADD CONSTRAINT login_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id);
    ALTER TABLE login_sessions
      ADD CONSTRAINT login_sessions_account_check
      CHECK ((user_id IS NOT NULL AND student_id IS NULL) OR (user_id IS NULL AND student_id IS NOT NULL));
    ALTER TABLE mobile_tokens
      ADD CONSTRAINT mobile_tokens_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id);
    ALTER TABLE mobile_tokens
      ADD CONSTRAINT mobile_tokens_account_check
      CHECK ((user_id IS NOT NULL AND student_id IS NULL) OR (user_id IS NULL AND student_id IS NOT NULL));
  `);

  await client.query(`
    ALTER TABLE users RENAME COLUMN username TO userid;
    ALTER TABLE users RENAME COLUMN full_name TO name;
    ALTER TABLE users ADD COLUMN created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text);
    ALTER TABLE users DROP CONSTRAINT users_role_check;
    ALTER TABLE users
      ADD CONSTRAINT users_role_check
      CHECK (role IN ('director', 'principal', 'managing_director', 'admin', 'teacher', 'driver', 'founder'));
  `);

  await client.query(await fs.readFile(schemaPath, "utf8"));
  await client.query(`
    ALTER TABLE referrals ADD COLUMN IF NOT EXISTS reward_amount INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE referrals ADD COLUMN IF NOT EXISTS reward_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE referrals ADD COLUMN IF NOT EXISTS reward_notes TEXT NOT NULL DEFAULT '';
    ALTER TABLE referrals ADD COLUMN IF NOT EXISTS rewarded_by INTEGER REFERENCES users(id);
    ALTER TABLE referrals ADD COLUMN IF NOT EXISTS rewarded_at TEXT;
    ALTER TABLE driver_locations ADD COLUMN IF NOT EXISTS route_status TEXT NOT NULL DEFAULT 'unassigned';
    ALTER TABLE driver_locations ADD COLUMN IF NOT EXISTS deviation_meters INTEGER;
    ALTER TABLE fee_payments DROP CONSTRAINT IF EXISTS fee_payments_fee_type_check;
    ALTER TABLE fee_payments ADD COLUMN IF NOT EXISTS fee_month_end TEXT NOT NULL DEFAULT '';
    ALTER TABLE daily_expenses ADD COLUMN IF NOT EXISTS expense_date_end TEXT NOT NULL DEFAULT '';
    ALTER TABLE coaching_people ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
  `);
  await client.query(
    `SELECT setval(
       pg_get_serial_sequence('students', 'id'),
       COALESCE((SELECT max(id) FROM students), 1),
       EXISTS (SELECT 1 FROM students)
     )`
  );

  const counts = await client.query(
    `SELECT
       (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM users WHERE role = 'teacher') AS teachers,
       (SELECT count(*) FROM students) AS students,
       (SELECT count(*) FROM login_sessions WHERE role = 'student' AND student_id IS NOT NULL) AS student_sessions`
  );
  await client.query(
    "INSERT INTO schema_migrations (version) VALUES ($1)",
    [migrationVersion]
  );
  return { alreadyApplied: false, counts: counts.rows[0] };
}

async function main() {
  assertRunMode();
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15_000 });
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const result = await migrate(client);
    if (dryRun) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      console.log(result.alreadyApplied ? "Migration already applied; dry run made no changes." : "Dry run passed. No live database changes were committed.");
      return;
    }
    await client.query("COMMIT");
    transactionOpen = false;
    console.log(result.alreadyApplied ? "Migration already applied; no changes made." : `Live schema migration completed: ${JSON.stringify(result.counts)}`);
  } catch (error) {
    if (transactionOpen) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
