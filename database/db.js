require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const { AsyncLocalStorage } = require("node:async_hooks");
const bcrypt = require("bcryptjs");
const { Pool, types } = require("pg");

types.setTypeParser(20, (value) => Number.parseInt(value, 10));

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is missing. Copy .env.example to .env and paste your Neon connection string.");
}

const pool = new Pool({
  connectionString,
  max: Number(process.env.PGPOOL_MAX || 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000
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

function prepare(sql) {
  const statement = toPostgresPlaceholders(sql);
  return {
    async get(...values) {
      const result = await getExecutor().query(statement, values);
      return result.rows[0];
    },
    async all(...values) {
      const result = await getExecutor().query(statement, values);
      return result.rows;
    },
    async run(...values) {
      const insert = /^\s*INSERT\s+INTO\s+([a-z_]+)/i.exec(statement);
      let query = statement;
      if (insert && !/\bRETURNING\b/i.test(statement)) {
        const table = insert[1].toLowerCase();
        const pk = table === "mobile_tokens"
          ? "token"
          : ["students", "driver_locations", "driver_routes", "student_security_answers"].includes(table) ? "user_id" : "id";
        query += ` RETURNING ${pk}`;
      }
      const result = await getExecutor().query(query, values);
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
    return getExecutor().query(sql);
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
    await db.exec(await fs.readFile(schemaPath, "utf8"));
    await db.exec(`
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
    await seedDemoAccounts();
  },
  async close() {
    await pool.end();
  }
};

async function addDemoAccount(username, password, fullName, role, schoolCode = "GHSC", phone = "") {
  const exists = await db.prepare(
    "SELECT id FROM users WHERE username = ? AND school_code = ?"
  ).get(username, schoolCode);
  if (!exists) {
    await db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(username, bcrypt.hashSync(password, 10), fullName, role, schoolCode, phone);
  }
}

async function addDemoTeacher(username, fullName, subject, classTeacher, phone, salary) {
  const existing = await db.prepare(
    "SELECT id, role, phone, password_hash FROM users WHERE username = ? AND school_code = ?"
  ).get(username, "GHSC");
  if (!existing) {
    await db.prepare(
      `INSERT INTO users
       (username, password_hash, full_name, role, school_code,
        subject, class_teacher, phone, salary)
       VALUES (?, ?, ?, 'teacher', 'GHSC', ?, ?, ?, ?)`
    ).run(username, bcrypt.hashSync(phone, 10), fullName, subject, classTeacher, phone, salary);
  } else if (
    existing.role === "teacher" && existing.phone &&
    bcrypt.compareSync("teacher123", existing.password_hash)
  ) {
    await db.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(bcrypt.hashSync(existing.phone, 10), existing.id);
  }
}

async function addDemoStudent() {
  const exists = await db.prepare(
    `SELECT users.id FROM users
     LEFT JOIN students ON students.user_id = users.id
     WHERE users.school_code = 'GHSC'
       AND (users.username = 'STU001' OR students.student_id = 'STU001')`
  ).get();
  if (exists) return;

  const phone = "9876543211";
  const passwordHash = bcrypt.hashSync(phone, 10);
  await db.transaction(async () => {
    const user = await db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
       VALUES ('STU001', ?, 'Demo Student', 'student', 'GHSC', ?)`
    ).run(passwordHash, phone);
    await db.prepare(
      `INSERT INTO students (user_id, student_id, roll_number, class_number, school_code)
       VALUES (?, 'STU001', 'DEMO-1', 1, 'GHSC')`
    ).run(user.lastInsertRowid);
  })();
}

async function seedDemoAccounts() {
  await addDemoAccount("admin", "9876543210", "School Administrator", "admin", "GHSC", "9876543210");
  const owner = await db.prepare(
    "SELECT id, phone, password_hash FROM users WHERE username = 'admin' AND role = 'admin' AND school_code = 'GHSC'"
  ).get();
  if (owner && !owner.phone && bcrypt.compareSync("admin123", owner.password_hash)) {
    await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ?")
      .run("9876543210", bcrypt.hashSync("9876543210", 10), owner.id);
  }
  await addDemoTeacher("T001", "Mrs. Kavita Joshi", "Maths", "10-A", "9811111111", 42000);
  await addDemoTeacher("T002", "Mr. Imran Khan", "Science", "9-A", "9822222222", 40000);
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
     WHERE role = 'teacher' AND username = 'teacher'
       AND full_name IN ('Demo Teacher', 'GCC Demo Teacher')`
  ).run();
}

module.exports = db;
