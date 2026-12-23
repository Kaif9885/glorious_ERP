require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const { AsyncLocalStorage } = require("node:async_hooks");
const bcrypt = require("bcryptjs");
const { Pool, types } = require("pg");
const {
  decryptStudentPassword,
  encryptStudentPassword,
  validateStudentPasswordEncryptionKey
} = require("./student-passwords");

types.setTypeParser(20, (value) => Number.parseInt(value, 10));

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is missing. Copy .env.example to .env and paste your Neon connection string.");
}

const pool = new Pool({
  connectionString,
  max: Number(process.env.PGPOOL_MAX || 15),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000
});
pool.on("error", (err) => {
  console.error("PostgreSQL idle pool error:", err.message);
});
const transactionContext = new AsyncLocalStorage();
const schemaPath = path.join(__dirname, "schema.sql");

function toPostgresPlaceholders(sql) {
  let index = 0;
  let quote = null;
  let escaped = false;
  let result = "";
  for (const character of sql) {
    if (quote) {
      result += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      result += character;
    } else if (character === "?") {
      result += `$${++index}`;
    } else {
      result += character;
    }
  }
  return result;
}

function getExecutor() {
  return transactionContext.getStore() || pool;
}

function isTransientConnectionError(error) {
  const msg = String(error?.message || "");
  return (
    msg.includes("Connection terminated") ||
    msg.includes("timeout") ||
    error?.code === "ECONNRESET" ||
    error?.code === "ETIMEDOUT" ||
    error?.code === "57P01"
  );
}

async function runQuery(queryText, values) {
  const inTransaction = Boolean(transactionContext.getStore());
  try {
    return await getExecutor().query(queryText, values);
  } catch (error) {
    if (!inTransaction && isTransientConnectionError(error)) {
      return await pool.query(queryText, values);
    }
    throw error;
  }
}

function prepare(sql) {
  const statement = toPostgresPlaceholders(sql);
  return {
    async get(...values) {
      const result = await runQuery(statement, values);
      return result.rows[0];
    },
    async all(...values) {
      const result = await runQuery(statement, values);
      return result.rows;
    },
    async run(...values) {
      const insert = /^\s*INSERT\s+INTO\s+([a-z_]+)/i.exec(statement);
      let query = statement;
      if (insert && !/\bRETURNING\b/i.test(statement)) {
        const table = insert[1].toLowerCase();
        const pk = table === "mobile_tokens"
          ? "token"
          : ["student_security_answers", "driver_locations", "driver_routes"].includes(table)
            ? (table === "student_security_answers" ? "student_id" : "user_id")
            : "id";
        query += ` RETURNING ${pk}`;
      }
      const result = await runQuery(query, values);
      const returnedId = result.rows[0]?.id ?? result.rows[0]?.user_id;
      return {
        changes: result.rowCount,
        lastInsertRowid: returnedId === undefined ? undefined : Number(returnedId)
      };
    }
  };
}

const db = {
  prepare,
  async exec(sql) {
    return runQuery(sql, []);
  },
  transaction(callback) {
    return async (...args) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await transactionContext.run(client, () => callback(...args));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    };
  },
  async initialize() {
    validateStudentPasswordEncryptionKey();
    await db.exec(await fs.readFile(schemaPath, "utf8"));
    await db.exec(`
      ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS director_status TEXT;
      ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS director_by INTEGER REFERENCES users(id);
      ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS director_at TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS founder_access INTEGER NOT NULL DEFAULT 0 CHECK (founder_access IN (0, 1));
      UPDATE users SET founder_access = 0 WHERE role = 'teacher';
      ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_check;
      ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_check
        CHECK (status IN ('pending_md', 'pending_principal', 'pending_director', 'approved', 'rejected'));
      ALTER TABLE students ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
      ALTER TABLE students ADD COLUMN IF NOT EXISTS password_encrypted TEXT NOT NULL DEFAULT '';
      ALTER TABLE students ADD COLUMN IF NOT EXISTS area TEXT NOT NULL DEFAULT '';
      ALTER TABLE students ADD COLUMN IF NOT EXISTS admission_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS transport_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS tuition_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS exam_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
      ALTER TABLE referrals ADD COLUMN IF NOT EXISTS reward_amount INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE referrals ADD COLUMN IF NOT EXISTS student_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE referrals ADD COLUMN IF NOT EXISTS area TEXT NOT NULL DEFAULT '';
      ALTER TABLE notices DROP CONSTRAINT IF EXISTS notices_audience_check;
      ALTER TABLE notices ADD CONSTRAINT notices_audience_check CHECK (audience IN ('all', 'teachers', 'drivers'));
      ALTER TABLE students DROP CONSTRAINT IF EXISTS students_class_number_check;
      ALTER TABLE students ADD CONSTRAINT students_class_number_check CHECK (class_number BETWEEN -2 AND 10);
      ALTER TABLE teacher_mentors DROP CONSTRAINT IF EXISTS teacher_mentors_class_number_check;
      ALTER TABLE teacher_mentors ADD CONSTRAINT teacher_mentors_class_number_check CHECK (class_number BETWEEN -2 AND 10);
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
      ALTER TABLE coaching_people ADD COLUMN IF NOT EXISTS medium TEXT NOT NULL DEFAULT '';
      ALTER TABLE coaching_fee_payments DROP CONSTRAINT IF EXISTS coaching_fee_payments_class_group_check;
      ALTER TABLE coaching_fee_payments ADD CONSTRAINT coaching_fee_payments_class_group_check
        CHECK (class_group IN ('Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12', 'Class 7-10', 'Class 11-12'));
    `);
    await backfillStudentPasswordHashes();
    await seedDemoAccounts();
  },
  async close() {
    await pool.end();
  }
};

async function backfillStudentPasswordHashes() {
  const students = await db.prepare(
    `SELECT id, password_encrypted AS "passwordEncrypted"
     FROM students
     WHERE password_hash = '' AND password_encrypted <> ''`
  ).all();

  for (const student of students) {
    const password = decryptStudentPassword(student.passwordEncrypted);
    await db.prepare(
      "UPDATE students SET password_hash = ? WHERE id = ? AND password_hash = ''"
    ).run(bcrypt.hashSync(password, 10), student.id);
  }
}

async function addDemoAccount(userid, password, name, role, schoolCode = "GHSC", phone = "") {
  const exists = await db.prepare(
    "SELECT id FROM users WHERE userid = ? AND school_code = ?"
  ).get(userid, schoolCode);
  if (!exists) {
    await db.prepare(
      `INSERT INTO users (userid, password_hash, name, role, school_code, phone)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(userid, bcrypt.hashSync(password, 10), name, role, schoolCode, phone);
  }
}

async function addDemoTeacher(userid, name, subject, classTeacher, phone, salary) {
  const existing = await db.prepare(
    "SELECT id, phone, password_hash FROM users WHERE userid = ? AND school_code = ?"
  ).get(userid, "GHSC");
  if (!existing) {
    await db.prepare(
      `INSERT INTO users
       (userid, password_hash, name, role, school_code, subject, class_teacher, phone, salary)
       VALUES (?, ?, ?, 'teacher', 'GHSC', ?, ?, ?, ?)`
    ).run(userid, bcrypt.hashSync(phone, 10), name, subject, classTeacher, phone, salary);
  } else if (existing.phone && bcrypt.compareSync("teacher123", existing.password_hash)) {
    await db.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(bcrypt.hashSync(existing.phone, 10), existing.id);
  }
}

async function addDemoStudent() {
  const demoStudents = [
    ["STU001", "Demo Student", 1, "DEMO-1", "9876543211"],
    ["STU002", "Aarav Sharma", 2, "01", "9876543222"],
    ["STU003", "Ananya Singh", 5, "12", "9876543233"]
  ];

  for (const [studentId, name, classNumber, rollNumber, mobile] of demoStudents) {
    const exists = await db.prepare(
      `SELECT id, password_hash, password_encrypted
       FROM students WHERE student_id = ? AND school_code = 'GHSC'`
    ).get(studentId);
    if (exists) {
      if (!exists.password_encrypted && bcrypt.compareSync(mobile, exists.password_hash)) {
        await db.prepare(
          "UPDATE students SET password_encrypted = ? WHERE id = ? AND password_encrypted = ''"
        ).run(encryptStudentPassword(mobile), exists.id);
      }
      continue;
    }

    await db.prepare(
      `INSERT INTO students
       (student_id, name, class_number, roll_number, mobile_no, password_hash, password_encrypted, school_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'GHSC')`
    ).run(
      studentId,
      name,
      classNumber,
      rollNumber,
      mobile,
      bcrypt.hashSync(mobile, 10),
      encryptStudentPassword(mobile)
    );
  }
}

async function seedDemoAccounts() {
  await addDemoAccount("admin", "9876543210", "School Administrator", "admin", "GHSC", "9876543210");
  const owner = await db.prepare(
    "SELECT id, phone, password_hash FROM users WHERE userid = 'admin' AND role = 'admin' AND school_code = 'GHSC'"
  ).get();
  if (owner && !owner.phone && bcrypt.compareSync("admin123", owner.password_hash)) {
    await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ?")
      .run("9876543210", bcrypt.hashSync("9876543210", 10), owner.id);
  }
  await addDemoTeacher("T001", "Mrs. Kavita Joshi", "Maths", "10-A", "9811111111", 42000);
  await addDemoTeacher("T002", "Mr. Imran Khan", "Science", "9-A", "9822222222", 40000);
  await addDemoAccount("director", "9876543220", "School Director", "director", "GHSC", "9876543220");
  await addDemoAccount("principal", "9876543221", "School Principal", "principal", "GHSC", "9876543221");
  await addDemoAccount(
    "managingdirector",
    "9876543223",
    "Managing Director",
    "managing_director",
    "GHSC",
    "9876543223"
  );
  const founderId = process.env.FOUNDER_ID || "founder";
  const founderMobile = process.env.FOUNDER_MOBILE || "9876543214";
  await addDemoAccount(founderId, founderMobile, "School Founder", "founder", "GHSC", founderMobile);
  await addDemoAccount("D001", "9876543212", "Demo Driver", "driver", "GHSC", "9876543212");
  const coachingAdminId = process.env.COACHING_ADMIN_ID || "coachadmin";
  const coachingAdminMobile = process.env.COACHING_ADMIN_MOBILE || "9876543213";
  await addDemoAccount(
    coachingAdminId,
    coachingAdminMobile,
    "Coaching Administrator",
    "admin",
    "GCC",
    coachingAdminMobile
  );
  await addDemoStudent();
  await db.prepare(
    `UPDATE users SET is_active = 0
     WHERE role = 'teacher' AND userid = 'teacher'
       AND name IN ('Demo Teacher', 'GCC Demo Teacher')`
  ).run();
}

module.exports = db;
