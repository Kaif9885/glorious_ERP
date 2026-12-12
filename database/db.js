const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const databasePath =
  process.env.DATABASE_PATH || path.join(__dirname, "school-attendance.sqlite");
const schemaPath = path.join(__dirname, "schema.sql");
const db = new Database(databasePath);

db.pragma("foreign_keys = ON");
db.exec(fs.readFileSync(schemaPath, "utf8"));

function hasColumn(tableName, columnName) {
  return db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all()
    .some((column) => column.name === columnName);
}

function migrateUsersTable() {
  const table = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  const needsRoleMigration =
    !table.sql.includes("'founder'") ||
    !table.sql.includes("'principal'") ||
    !table.sql.includes("'student'") ||
    !table.sql.includes("'driver'");
  const needsSchoolColumn = !hasColumn("users", "school_code");

  if (!needsRoleMigration && !needsSchoolColumn) {
    return;
  }

  const schoolCodeValue = hasColumn("users", "school_code") ? "school_code" : "'GHSC'";
  const subjectValue = hasColumn("users", "subject") ? "subject" : "''";
  const classTeacherValue = hasColumn("users", "class_teacher") ? "class_teacher" : "''";
  const phoneValue = hasColumn("users", "phone") ? "phone" : "''";
  const salaryValue = hasColumn("users", "salary") ? "salary" : "0";
  const activeValue = hasColumn("users", "is_active") ? "is_active" : "1";

  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'founder', 'principal', 'student', 'driver')),
        school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC')),
        subject TEXT NOT NULL DEFAULT '',
        class_teacher TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        salary INTEGER NOT NULL DEFAULT 0 CHECK (salary >= 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        UNIQUE (username, school_code)
      )
    `);
    db.exec(`
      INSERT INTO users_new
        (id, username, password_hash, full_name, role, school_code,
         subject, class_teacher, phone, salary, is_active)
      SELECT id, username, password_hash, full_name, role, ${schoolCodeValue},
             ${subjectValue}, ${classTeacherValue}, ${phoneValue},
             ${salaryValue}, ${activeValue}
      FROM users
    `);
    db.exec("DROP TABLE users");
    db.exec("ALTER TABLE users_new RENAME TO users");
  })();
  db.pragma("foreign_keys = ON");
}

migrateUsersTable();

for (const [columnName, definition] of [
  ["subject", "TEXT NOT NULL DEFAULT ''"],
  ["class_teacher", "TEXT NOT NULL DEFAULT ''"],
  ["phone", "TEXT NOT NULL DEFAULT ''"],
  ["salary", "INTEGER NOT NULL DEFAULT 0 CHECK (salary >= 0)"],
  ["is_active", "INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))"]
]) {
  if (!hasColumn("users", columnName)) {
    db.exec(`ALTER TABLE users ADD COLUMN ${columnName} ${definition}`);
  }
}

function migrateLoginSessionsRoleCheck() {
  const table = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'login_sessions'")
    .get();
  if (
    !table ||
    (
      table.sql.includes("'principal'") &&
      table.sql.includes("'student'") &&
      table.sql.includes("'driver'")
    )
  ) {
    return;
  }

  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    db.exec(`
      CREATE TABLE login_sessions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        school_code TEXT NOT NULL CHECK (school_code IN ('GCC', 'GHSC')),
        role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'founder', 'principal', 'student', 'driver')),
        logged_in_at TEXT NOT NULL,
        logged_out_at TEXT
      )
    `);
    db.exec(`
      INSERT INTO login_sessions_new (id, user_id, school_code, role, logged_in_at, logged_out_at)
      SELECT id, user_id, school_code, role, logged_in_at, logged_out_at
      FROM login_sessions
    `);
    db.exec("DROP TABLE login_sessions");
    db.exec("ALTER TABLE login_sessions_new RENAME TO login_sessions");
  })();
  db.pragma("foreign_keys = ON");
}

migrateLoginSessionsRoleCheck();

if (!hasColumn("attendance", "check_out")) {
  db.exec("ALTER TABLE attendance ADD COLUMN check_out TEXT");
}

if (!hasColumn("notices", "school_code")) {
  db.exec(
    "ALTER TABLE notices ADD COLUMN school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC'))"
  );
}

db.exec(`
  CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (attendance_date);
  CREATE INDEX IF NOT EXISTS login_sessions_user_time_idx ON login_sessions (user_id, logged_in_at);
  CREATE INDEX IF NOT EXISTS active_teacher_idx ON users (role, school_code, is_active);
  CREATE INDEX IF NOT EXISTS mentor_teacher_idx ON teacher_mentors (teacher_user_id, school_code);
  CREATE INDEX IF NOT EXISTS students_class_idx ON students (school_code, class_number);
  CREATE INDEX IF NOT EXISTS student_attendance_date_idx ON student_attendance (student_user_id, attendance_date);
`);

function addDemoAccount(username, password, fullName, role, schoolCode = "GHSC", phone = "") {
  const accountExists = db
    .prepare("SELECT id FROM users WHERE username = ? AND school_code = ?")
    .get(username, schoolCode);

  if (!accountExists) {
    const passwordHash = bcrypt.hashSync(password, 10);
    db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(username, passwordHash, fullName, role, schoolCode, phone);
  }
}

function addDemoTeacher(username, fullName, subject, classTeacher, phone, salary) {
  const accountExists = db
    .prepare("SELECT id, role, phone, password_hash FROM users WHERE username = ? AND school_code = ?")
    .get(username, "GHSC");

  if (!accountExists) {
    const passwordHash = bcrypt.hashSync(phone, 10);
    db.prepare(
      `INSERT INTO users
       (username, password_hash, full_name, role, school_code,
        subject, class_teacher, phone, salary)
       VALUES (?, ?, ?, 'teacher', 'GHSC', ?, ?, ?, ?)`
    ).run(username, passwordHash, fullName, subject, classTeacher, phone, salary);
  } else if (
    accountExists.role === "teacher" &&
    accountExists.phone &&
    bcrypt.compareSync("teacher123", accountExists.password_hash)
  ) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(bcrypt.hashSync(accountExists.phone, 10), accountExists.id);
  }
}

addDemoAccount("admin", "9876543210", "School Administrator", "admin", "GHSC", "9876543210");
const demoOwner = db.prepare(
  "SELECT id, phone, password_hash FROM users WHERE username = 'admin' AND role = 'admin' AND school_code = 'GHSC'"
).get();
if (
  demoOwner &&
  !demoOwner.phone &&
  bcrypt.compareSync("admin123", demoOwner.password_hash)
) {
  db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ?")
    .run("9876543210", bcrypt.hashSync("9876543210", 10), demoOwner.id);
}
addDemoTeacher("T001", "Mrs. Kavita Joshi", "Maths", "10-A", "9811111111", 42000);
addDemoTeacher("T002", "Mr. Imran Khan", "Science", "9-A", "9822222222", 40000);

function addDemoStudent() {
  const accountExists = db.prepare(
    `SELECT users.id FROM users
     LEFT JOIN students ON students.user_id = users.id
     WHERE users.school_code = 'GHSC'
       AND (users.username = 'STU001' OR students.student_id = 'STU001')`
  ).get();
  if (accountExists) return;

  const phone = "9876543211";
  const passwordHash = bcrypt.hashSync(phone, 10);
  const addStudent = db.transaction(() => {
    const user = db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
       VALUES ('STU001', ?, 'Demo Student', 'student', 'GHSC', ?)`
    ).run(passwordHash, phone);
    db.prepare(
      `INSERT INTO students (user_id, student_id, roll_number, class_number, school_code)
       VALUES (?, 'STU001', 'DEMO-1', 1, 'GHSC')`
    ).run(Number(user.lastInsertRowid));
  });
  addStudent();
}

addDemoAccount("D001", "9876543212", "Demo Driver", "driver", "GHSC", "9876543212");
addDemoStudent();

db.prepare(
  `UPDATE users SET is_active = 0
   WHERE role = 'teacher' AND username = 'teacher'
     AND full_name IN ('Demo Teacher', 'GCC Demo Teacher')`
).run();

module.exports = db;
