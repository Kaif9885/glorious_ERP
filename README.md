# Glorious High-Tech School Management App

A school attendance app backed by PostgreSQL. Neon connection settings are read from `.env`; the dark green and gold screens are based on the screenshots supplied for the project.

## What the app does

- One login screen has an Owner/Teacher/Student/Driver selector that opens the matching Owner ID, Teacher ID, Student ID, or Driver ID field. The Password field takes that account's registered 10-digit mobile number; the Security Code question and answer are side-by-side.
- The Owner can change the login mobile/password from My Profile after confirming the current mobile password.
- A successful Owner login opens the dashboard with teacher, present, and absent counts.
- Teachers page lists each teacher's School ID, name, subject, class, phone, and salary.
- Admin can add a teacher or remove a teacher from the active list.
- Teacher Attendance expands in the sidebar to show the Teacher Login and My Attendance sections underneath it.
- In the Owner's Teacher Mentors section, selecting a Teacher ID and Class assigns that teacher immediately. If a class already has a different mentor, the Owner must confirm before changing the assignment. The class roster then appears with a form to add students; new permanent Student IDs are generated as `GSI` plus five digits, the class roll number is generated automatically, and the student's mobile number is the initial password. Existing Student IDs remain unchanged.
- Teacher sign-in at `/mentor` opens a left-side navigation on laptop. Teacher Attendance expands to Teacher Login, My Attendance, My Leave Balance, Leave Request, Referral, and Resign App; Mentor is a separate section. Teachers can check in/out, review their monthly attendance record, submit and track leave/referral/resignation requests, manage students in assigned classes, and mark student attendance.
- Students sign in at `/student` through the unified login by entering their registered mobile number in the Password field. They can view only their own monthly attendance. Mentors can add or update a student's mobile number for existing student records.
- The Owner can create, list, and deactivate driver accounts from the Drivers page. Drivers sign in with their Driver ID and registered mobile-number password, and can read school-wide notices in `/driver`.
- On mobile, the navigation is available from the top-left hamburger menu; choosing a page closes the menu and uses the full screen width.
- The top-right profile icon opens a menu with only My Profile and Log Out. My Profile lets admins choose a JPG, PNG, or WebP photo (up to 1 MB); it is saved in that browser for that admin ID, or a default icon is shown.
- Teacher Login accepts a teacher's School ID and password in the Owner dashboard, records login time, and lets the admin record logout time.
- My Attendance is scoped to the last teacher signed in on this admin session. It shows the teacher's name and ID before each date, status, login/logout times, and completed hours, filtered by month.
- Teacher Attendance also contains My Leave Balance, Leave Request, Referral, and Resign App pages. These pages use the teacher most recently signed in through Teacher Login.
- Leave and resignation requests are saved with their Managing Director/Principal status fields; resignation requires at least 30 days' notice.
- Teachers can submit referrals and view their own referral history.
- Attendance reports can be filtered by month and teacher.
- Reports show teacher-wise present, absent, and attendance percentage, plus a daily report with login/logout times.
- Sundays are not counted as absences. A teacher who logs in on Sunday is still counted as present.
- Admin can create and delete school notices.
- Owner-only Fee Collection records student payments with receipt numbers, totals, and payment history. After saving, it opens a prefilled WhatsApp receipt for the student's registered mobile number.
- Owner-only Daily Expenses records date-wise school expenses and shows today's and this month's totals.
- PostgreSQL stores accounts, mentor assignments, student records, student attendance, staff attendance, notices, fee payments, and daily expenses.

## Run it

1. Install Node.js 20 or newer.
2. Open a terminal in this project folder.
3. Run `npm install` once.
4. Copy `.env.example` to `.env` and replace `DATABASE_URL` with the pooled connection string from Neon. Keep the connection string private.
5. If you have an existing local SQLite database to import, set `DATABASE_URL_UNPOOLED` to Neon’s direct connection string and run `npm run migrate:neon` once.
6. Set `STUDENT_PASSWORD_ENCRYPTION_KEY` to a persistent base64-encoded 32-byte key. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` and keep it outside source control.
7. Run `npm run dev`.
8. Open `http://localhost:3000`.

PostgreSQL tables and demo accounts are created automatically the first time the server starts. The SQLite import script preserves existing IDs and skips rows that already exist in Neon.

Student passwords are bcrypt-hashed for login and AES-256-GCM encrypted separately for authorized password recovery. Developer users can view all student passwords; admins and teachers can view passwords only for students in their school or assigned classes. Password views are audited. Keep the encryption key secret, persistent, and backed up; existing bcrypt-only passwords cannot be recovered and must be reset before they can be viewed.

## Demo accounts

| Account | Role | ID | Mobile number / password |
| --- | --- | --- | --- |
| Admin | Owner | `admin` | `9876543210` |
| Teacher: Mrs. Kavita Joshi | Teacher | `T001` | `9811111111` |
| Teacher: Mr. Imran Khan | Teacher | `T002` | `9822222222` |
| Demo student | Student | `STU001` | `9876543211` |
| Demo driver | Driver | `D001` | `9876543212` |

Enter the listed ID and number in the matching fields. After login, each role opens its own dashboard. Use the Owner account to open management pages. On the Teacher Attendance page, enter a teacher's ID and mobile-number password to record attendance. A teacher needs a class assignment to manage student attendance; the Teacher dashboard itself is available without one. More student and driver accounts can be added from their management pages.

## Folder guide

- `frontend/` contains the HTML pages, styles, browser JavaScript, and school logo.
- `backend/` contains the Express server and API routes.
- `database/schema.sql` describes the database tables.
- `database/db.js` connects to Neon, creates the PostgreSQL schema, and adds demo accounts.
- `database/migrate-sqlite-to-postgres.js` imports an existing local SQLite database into Neon.

Use the pooled Neon URL for the running app. The direct URL is optional and is used for the one-time import when supplied.

## Before using real staff data

This is a local starter app, not production hosting. A user's mobile number is also their password, so anyone who knows the number can sign in. Do not expose this version to the internet; add a separate private password or verified OTP first. Also configure HTTPS, a persistent session store, secure session secrets, backups, and account recovery.
