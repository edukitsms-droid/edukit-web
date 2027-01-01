-- EduKIT Web  |  00_extensions.sql
-- Run files 00 -> 08 in order in the Supabase SQL editor (Dashboard > SQL Editor > New query).
create extension if not exists pgcrypto with schema extensions;
-- EduKIT Web  |  01_tables.sql
-- Core tables. Every school-owned table has school_id. Nothing is hard-deleted by the app:
-- core records use deleted_at (soft delete) and money records are voided, never removed.

-- ============ schools, users, structure ============
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  short_name text,
  school_type text not null default 'both' check (school_type in ('primary','secondary','both')),
  address text, phone text, email text, motto text, logo_path text,
  currency text not null default 'NGN',
  ca1_max numeric(5,2) not null default 20 check (ca1_max >= 0),
  ca2_max numeric(5,2) not null default 20 check (ca2_max >= 0),
  exam_max numeric(5,2) not null default 60 check (exam_max >= 0),
  require_mfa boolean not null default false,        -- when true, admin/bursar/teacher need 2-step login (aal2)
  expense_approval_limit numeric(14,2) not null default 0,  -- expenses above this need admin approval (0 = all non-admin expenses)
  settings jsonb not null default '{}'::jsonb,       -- misc: report card text, admission no. format ...
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ca1_max + ca2_max + exam_max = 100)
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete restrict,
  role text not null check (role in ('owner','admin','bursar','teacher','parent','student')),
  rights text[] not null default '{}',   -- extra staff rights: registrar, stock, medical, cbt, finance_view
  full_name text not null check (length(trim(full_name)) >= 2),
  email text not null,
  phone text,
  active boolean not null default true,
  last_seen timestamptz,
  created_at timestamptz not null default now(),
  check ((role = 'owner' and school_id is null) or (role <> 'owner' and school_id is not null))
);
create unique index if not exists profiles_email_school on public.profiles (lower(email), coalesce(school_id, '00000000-0000-0000-0000-000000000000'));
create index if not exists profiles_school on public.profiles (school_id, role);

create table if not exists public.academic_terms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  session text not null check (session ~ '^[0-9]{4}/[0-9]{4}$'),
  term smallint not null check (term between 1 and 3),
  starts_on date, ends_on date, next_term_begins date,
  days_open smallint check (days_open between 0 and 366),
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique (school_id, session, term),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index if not exists one_current_term on public.academic_terms (school_id) where is_current;

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(trim(name)) >= 1),
  arm text not null default '',
  section text not null default 'primary' check (section in ('primary','secondary')),
  level smallint not null default 1,          -- ordering / promotion
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists classes_unique on public.classes (school_id, lower(name), lower(arm)) where deleted_at is null;

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null check (length(trim(name)) >= 1),
  code text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists subjects_unique on public.subjects (school_id, lower(name)) where deleted_at is null;

create table if not exists public.class_subjects (          -- subjects a class offers
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  primary key (class_id, subject_id)
);
create table if not exists public.class_teachers (          -- more than one class teacher per class is allowed
  class_id uuid not null references public.classes(id) on delete restrict,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  primary key (class_id, teacher_id)
);
create table if not exists public.teaching_assignments (    -- which teacher teaches which subject in which class
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  unique (teacher_id, class_id, subject_id)
);

create table if not exists public.grade_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  min_score numeric(5,2) not null check (min_score between 0 and 100),
  grade text not null, remark text not null default '',
  unique (school_id, min_score)
);
create table if not exists public.school_traits (           -- affective / psychomotor items on the report card
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  kind text not null check (kind in ('affective','psychomotor')),
  name text not null, sort smallint not null default 0,
  unique (school_id, kind, name)
);

-- ============ people ============
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  code text not null,
  family_name text not null,
  father_name text, father_phone text, father_email text,
  mother_name text, mother_phone text, mother_email text,
  guardian_name text, guardian_phone text, guardian_email text,
  address text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, code)
);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  admission_no text not null check (length(trim(admission_no)) >= 1),
  first_name text not null, last_name text not null, other_names text,
  gender text check (gender in ('Male','Female')),
  date_of_birth date,
  class_id uuid references public.classes(id) on delete restrict,
  family_id uuid references public.families(id) on delete restrict,
  status text not null default 'active' check (status in ('active','graduated','withdrawn','transferred')),
  student_type text not null default 'new' check (student_type in ('new','returning')),
  admitted_on date default current_date,
  address text, state_of_origin text, nationality text, religion text, blood_group text, genotype text,
  photo_path text,
  user_id uuid references public.profiles(id) on delete set null,   -- optional student login
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, admission_no)
);
create index if not exists students_class on public.students (school_id, class_id) where deleted_at is null;
create index if not exists students_family on public.students (family_id);

create table if not exists public.student_subjects (        -- subjects this student offers
  student_id uuid not null references public.students(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  primary key (student_id, subject_id)
);
create table if not exists public.parent_students (         -- which parent account may see which child
  parent_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  primary key (parent_id, student_id)
);
create table if not exists public.enrollments (             -- the class a student belonged to in each term (report cards use THIS class)
  student_id uuid not null references public.students(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  primary key (student_id, term_id)
);

-- ============ academics ============
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  att_date date not null,
  status text not null check (status in ('present','absent','late','excused')),
  marked_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (student_id, att_date)
);

create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  ca1 numeric(5,2) check (ca1 >= 0), ca2 numeric(5,2) check (ca2 >= 0), exam numeric(5,2) check (exam >= 0),
  total numeric(6,2) generated always as (coalesce(ca1,0) + coalesce(ca2,0) + coalesce(exam,0)) stored,
  status text not null default 'draft' check (status in ('draft','submitted','approved','returned')),
  return_reason text,
  entered_by uuid references public.profiles(id),
  submitted_at timestamptz, approved_by uuid references public.profiles(id), approved_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (term_id, student_id, subject_id)
);
create index if not exists scores_lookup on public.scores (school_id, term_id, class_id, subject_id);

create table if not exists public.score_recalls (           -- teacher asks admin to reopen submitted/approved scores
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid references public.subjects(id) on delete restrict,   -- null = all subjects of the class
  student_id uuid references public.students(id) on delete restrict,   -- null = whole class
  kind text not null default 'scores' check (kind in ('scores','behaviour','attendance')),
  reason text not null check (length(trim(reason)) >= 5),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_by uuid not null references public.profiles(id),
  decided_by uuid references public.profiles(id), decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.term_reports (            -- attendance totals, comments, behaviour state per student per term
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  days_present smallint check (days_present >= 0), days_open smallint check (days_open >= 0),
  teacher_comment text, head_comment text,
  status text not null default 'draft' check (status in ('draft','submitted','approved','returned')),
  updated_by uuid references public.profiles(id), updated_at timestamptz not null default now(),
  unique (term_id, student_id),
  check (days_present is null or days_open is null or days_present <= days_open)
);
create table if not exists public.trait_ratings (
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  trait_id uuid not null references public.school_traits(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  primary key (term_id, student_id, trait_id)
);
create table if not exists public.report_publications (     -- parents see results only after the school publishes them
  school_id uuid not null references public.schools(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  published_by uuid references public.profiles(id), published_at timestamptz not null default now(),
  primary key (term_id, class_id)
);
create table if not exists public.timetable_slots (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  teacher_id uuid references public.profiles(id) on delete set null,
  weekday smallint not null check (weekday between 1 and 7),
  period smallint not null check (period between 1 and 20),
  starts_at time, ends_at time, label text,
  unique (class_id, weekday, period)
);

-- ============ finance ============
create table if not exists public.fee_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null,
  compulsory boolean not null default true,
  applies_to text not null default 'all' check (applies_to in ('all','new','returning')),
  frequency text not null default 'termly' check (frequency in ('termly','term1','term2','term3')),
  active boolean not null default true,
  unique (school_id, name)
);
create table if not exists public.fee_amounts (
  fee_item_id uuid not null references public.fee_items(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  amount numeric(12,2) not null check (amount >= 0),
  primary key (fee_item_id, class_id)
);
create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  term_id uuid not null references public.academic_terms(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  bill_no text not null,
  student_type text not null default 'returning' check (student_type in ('new','returning')),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  discount_reason text,
  notes text,
  status text not null default 'open' check (status in ('open','void')),
  void_reason text, voided_by uuid references public.profiles(id), voided_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (school_id, bill_no)
);
create unique index if not exists one_open_bill on public.bills (student_id, term_id) where status = 'open';
create table if not exists public.bill_items (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  item_name text not null,
  amount numeric(12,2) not null check (amount >= 0)
);
create index if not exists bill_items_bill on public.bill_items (bill_id);
create table if not exists public.opening_balances (        -- previous debt from before the system / with no history
  student_id uuid primary key references public.students(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  amount numeric(12,2) not null check (amount >= 0),
  note text, updated_by uuid references public.profiles(id), updated_at timestamptz not null default now()
);
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  bill_id uuid references public.bills(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','transfer','pos','cheque','online')),
  reference text,
  paid_on date not null default current_date,
  receipt_no text not null,
  group_ref uuid,                                  -- family payments share one group_ref
  status text not null default 'posted' check (status in ('posted','void')),
  void_reason text, voided_by uuid references public.profiles(id), voided_at timestamptz,
  received_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (school_id, receipt_no)
);
create unique index if not exists payments_ref_unique on public.payments (school_id, lower(reference)) where reference is not null and status = 'posted' and method <> 'cash';
create index if not exists payments_student on public.payments (student_id);
create table if not exists public.write_offs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  reason text not null check (length(trim(reason)) >= 5),
  approved_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null, phone text, email text, address text, terms text, active boolean not null default true,
  unique (school_id, name)
);
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  expense_date date not null default current_date,
  category text not null, description text not null,
  amount numeric(12,2) not null check (amount > 0),
  vendor_id uuid references public.vendors(id) on delete set null,
  method text not null default 'cash' check (method in ('cash','transfer','pos','cheque','online')),
  reference text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','void')),
  requested_by uuid references public.profiles(id), decided_by uuid references public.profiles(id), decided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now()
);
create table if not exists public.staff_pay (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  profile_id uuid references public.profiles(id) on delete set null,
  full_name text not null, job_title text, base_salary numeric(12,2) not null default 0 check (base_salary >= 0),
  bank_name text, account_no text, phone text, email text,
  active boolean not null default true
);
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'draft' check (status in ('draft','approved','paid')),
  created_by uuid references public.profiles(id), approved_by uuid references public.profiles(id), approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, period)
);
create table if not exists public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete restrict,
  staff_pay_id uuid not null references public.staff_pay(id) on delete restrict,
  gross numeric(12,2) not null check (gross >= 0), deductions numeric(12,2) not null default 0 check (deductions >= 0),
  net numeric(12,2) generated always as (gross - deductions) stored, note text,
  unique (run_id, staff_pay_id), check (deductions <= gross)
);
create table if not exists public.stock_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  name text not null, category text, unit text not null default 'pcs',
  selling_price numeric(12,2) not null default 0 check (selling_price >= 0),
  reorder_level numeric(12,2) not null default 0, active boolean not null default true,
  unique (school_id, name)
);
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  item_id uuid not null references public.stock_items(id) on delete restrict,
  kind text not null check (kind in ('in','out','sale','return_in','return_out','adjust_up','adjust_down')),
  qty numeric(12,2) not null check (qty > 0),
  unit_cost numeric(12,2) check (unit_cost >= 0), unit_price numeric(12,2) check (unit_price >= 0),
  student_id uuid references public.students(id) on delete set null,
  vendor_id uuid references public.vendors(id) on delete set null,
  reference text, note text, moved_on date not null default current_date,
  created_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create index if not exists stock_mv_item on public.stock_movements (item_id);

-- ============ CBT ============
create table if not exists public.cbt_exams (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null, instructions text,
  class_id uuid not null references public.classes(id) on delete restrict,
  subject_id uuid references public.subjects(id) on delete restrict,
  term_id uuid references public.academic_terms(id) on delete restrict,
  duration_min smallint not null default 30 check (duration_min between 1 and 360),
  opens_at timestamptz, closes_at timestamptz,
  shuffle_questions boolean not null default true, shuffle_options boolean not null default true,
  show_result boolean not null default true,
  max_attempts smallint not null default 1 check (max_attempts between 1 and 10),
  status text not null default 'draft' check (status in ('draft','published','closed')),
  created_by uuid references public.profiles(id), created_at timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create table if not exists public.cbt_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.cbt_exams(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  qtype text not null default 'mcq' check (qtype in ('mcq','truefalse','short')),
  body text not null, options jsonb not null default '[]'::jsonb,   -- ["A text","B text",...] for mcq
  marks numeric(5,2) not null default 1 check (marks > 0), sort smallint not null default 0
);
create table if not exists public.cbt_answer_keys (               -- separate table: students can never read it
  question_id uuid primary key references public.cbt_questions(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  answer jsonb not null                                           -- mcq: option index; truefalse: true/false; short: ["accepted","answers"]
);
create table if not exists public.cbt_attempts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  exam_id uuid not null references public.cbt_exams(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  score numeric(7,2), total_marks numeric(7,2),
  status text not null default 'in_progress' check (status in ('in_progress','submitted','expired')),
  question_order jsonb not null default '[]'::jsonb
);
create index if not exists cbt_attempts_exam on public.cbt_attempts (exam_id, student_id);
create table if not exists public.cbt_responses (
  attempt_id uuid not null references public.cbt_attempts(id) on delete cascade,
  question_id uuid not null references public.cbt_questions(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete restrict,
  answer jsonb, is_correct boolean, marks_awarded numeric(5,2),
  primary key (attempt_id, question_id)
);

-- ============ school life ============
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null, body text not null,
  audience text not null default 'all' check (audience in ('all','staff','parents','students')),
  class_id uuid references public.classes(id) on delete set null,
  publish_at timestamptz not null default now(), expires_at timestamptz,
  created_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null, description text, starts_on date not null, ends_on date,
  audience text not null default 'all' check (audience in ('all','staff','parents','students')),
  created_by uuid references public.profiles(id),
  check (ends_on is null or ends_on >= starts_on)
);
create table if not exists public.medical_visits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  visit_date date not null default current_date, complaint text not null, treatment text, referred boolean not null default false,
  parent_informed boolean not null default false, recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create table if not exists public.discipline_records (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  incident_date date not null default current_date, category text not null, description text not null, action_taken text,
  recorded_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  from_user uuid not null references public.profiles(id) on delete cascade,
  student_id uuid references public.students(id) on delete set null,
  subject text not null, message text not null check (length(message) <= 4000),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  response text, responded_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.admission_applications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  child_first_name text not null, child_last_name text not null, gender text, date_of_birth date,
  class_applied text, parent_name text not null, parent_phone text, parent_email text, address text,
  previous_school text, notes text,
  status text not null default 'new' check (status in ('new','reviewing','admitted','declined')),
  student_id uuid references public.students(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.library_books (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  title text not null, author text, isbn text, copies smallint not null default 1 check (copies >= 0)
);
create table if not exists public.library_loans (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  book_id uuid not null references public.library_books(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  borrowed_on date not null default current_date, due_on date not null, returned_on date
);

-- ============ security / operations (no client access except through RPC/Functions) ============
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  school_id uuid, actor uuid, actor_role text,
  table_name text not null, op text not null, row_id text,
  old_data jsonb, new_data jsonb
);
create index if not exists audit_school_at on public.audit_log (school_id, at desc);
create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), email text not null, ip text, success boolean not null
);
create index if not exists login_attempts_email on public.login_attempts (lower(email), at desc);
create index if not exists login_attempts_ip on public.login_attempts (ip, at desc);
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), school_id uuid, actor uuid, kind text not null, detail jsonb not null default '{}'::jsonb
);
create table if not exists public.rate_limits (
  key text primary key, window_start timestamptz not null default now(), hits integer not null default 0
);
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), school_id uuid, sent_by uuid, to_email text not null, template text not null,
  subject text, status text not null, error text
);
create table if not exists public.doc_counters (               -- race-free numbering for bills and receipts
  school_id uuid not null references public.schools(id) on delete cascade,
  kind text not null, year smallint not null, last_no integer not null default 0,
  primary key (school_id, kind, year)
);
-- EduKIT Web  |  02_functions.sql
-- Helper functions used by the security (RLS) policies, plus validation / audit triggers.
-- SECURITY DEFINER helpers read the caller's own profile; they all pin search_path.

create or replace function public.cur_school() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select school_id from public.profiles where id = auth.uid() and active
$$;
create or replace function public.cur_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.profiles where id = auth.uid() and active
$$;
-- true when the user does not need (or has completed) 2-step login for their school
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p.role in ('parent','student') then true
      when p.role = 'owner' then coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      else (not coalesce(s.require_mfa, false)) or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    end
    from public.profiles p left join public.schools s on s.id = p.school_id
    where p.id = auth.uid() and p.active), false)
$$;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() = 'owner', false) and public.mfa_ok() $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() = 'admin', false) and public.mfa_ok() $$;
create or replace function public.is_finance() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() in ('admin','bursar'), false) and public.mfa_ok() $$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() in ('admin','bursar','teacher'), false) and public.mfa_ok() $$;
create or replace function public.has_right(r text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and coalesce((select p.role = 'admin' or r = any (p.rights)
    from public.profiles p where p.id = auth.uid() and p.active and p.role in ('admin','bursar','teacher')), false) $$;
create or replace function public.leads_class(c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and exists (select 1 from public.class_teachers ct where ct.class_id = c and ct.teacher_id = auth.uid()) $$;
create or replace function public.teaches(c uuid, s uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and exists (select 1 from public.teaching_assignments t where t.class_id = c and t.subject_id = s and t.teacher_id = auth.uid()) $$;
create or replace function public.teaches_class(c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and (exists (select 1 from public.teaching_assignments t where t.class_id = c and t.teacher_id = auth.uid())
    or exists (select 1 from public.class_teachers ct where ct.class_id = c and ct.teacher_id = auth.uid())) $$;
-- the students a parent (or a student) is allowed to see
create or replace function public.my_children() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select student_id from public.parent_students where parent_id = auth.uid()
  union select id from public.students where user_id = auth.uid() $$;
create or replace function public.is_published(t uuid, c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.report_publications rp where rp.term_id = t and rp.class_id = c) $$;
-- true if the caller may see data of this student (staff of that school, or the parent/student themself)
create or replace function public.can_see_student(sid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.students s where s.id = sid and (
      (s.school_id = public.cur_school() and public.is_staff())
      or s.id in (select public.my_children()))) $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ===================== audit =====================
create or replace function public.audit_trg() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb; n jsonb; k text; d_old jsonb := '{}'; d_new jsonb := '{}'; sid uuid; rid text;
begin
  if tg_op = 'DELETE' then o := to_jsonb(old); n := null; rid := o ->> 'id';
  elsif tg_op = 'INSERT' then o := null; n := to_jsonb(new); rid := n ->> 'id';
  else
    o := to_jsonb(old); n := to_jsonb(new); rid := n ->> 'id';
    for k in select jsonb_object_keys(n) loop
      if (o -> k) is distinct from (n -> k) then d_old := d_old || jsonb_build_object(k, o -> k); d_new := d_new || jsonb_build_object(k, n -> k); end if;
    end loop;
    if d_new = '{}'::jsonb then return new; end if;
    o := d_old; n := d_new;
  end if;
  sid := coalesce((coalesce(n, o) ->> 'school_id')::uuid, null);
  insert into public.audit_log (school_id, actor, actor_role, table_name, op, row_id, old_data, new_data)
  values (sid, auth.uid(), public.cur_role(), tg_table_name, tg_op, coalesce(rid, ''),
          case when tg_table_name = 'profiles' then o - 'email' else o end, n);
  return coalesce(new, old);
end $$;

create or replace function public.audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'The audit log cannot be changed or deleted' using errcode = '42501'; end $$;
drop trigger if exists audit_lock on public.audit_log;
create trigger audit_lock before update or delete on public.audit_log for each row execute function public.audit_immutable();

do $$ declare t text; begin
  foreach t in array array['schools','profiles','academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits',
    'families','students','student_subjects','parent_students','enrollments','scores','score_recalls','term_reports','report_publications',
    'fee_items','fee_amounts','bills','bill_items','opening_balances','payments','write_offs','vendors','expenses','staff_pay','payroll_runs','payroll_lines',
    'stock_items','stock_movements','cbt_exams','cbt_questions','announcements','events','medical_visits','discipline_records','complaints','admission_applications','attendance']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_trg()', t);
  end loop;
end $$;

-- ===================== profile protection =====================
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare me_role text := public.cur_role(); me_school uuid := public.cur_school();
begin
  if auth.uid() is null then return new; end if;                   -- internal / service-role calls
  if tg_op = 'INSERT' then raise exception 'Accounts are created only through the invite function' using errcode = '42501'; end if;
  if new.id <> old.id or new.email <> old.email or new.created_at <> old.created_at then raise exception 'Protected field' using errcode = '42501'; end if;
  if new.school_id is distinct from old.school_id then raise exception 'A user cannot move to another school' using errcode = '42501'; end if;
  if new.role = 'owner' and old.role <> 'owner' then raise exception 'Owner role cannot be granted here' using errcode = '42501'; end if;
  if old.id = auth.uid() then
    if new.role <> old.role or new.rights <> old.rights or new.active <> old.active then
      raise exception 'You cannot change your own role, rights or status' using errcode = '42501'; end if;
  elsif me_role = 'admin' and old.school_id = me_school then
    if old.role = 'owner' then raise exception 'Protected' using errcode = '42501'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before insert or update on public.profiles for each row execute function public.profiles_guard();

-- ===================== soft-delete guards (no data can vanish because something depends on it) =====================
create or replace function public.soft_delete_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if tg_table_name = 'classes' then
      if exists (select 1 from public.students where class_id = old.id and deleted_at is null and status = 'active') then
        raise exception 'This class still has students. Move them to another class first.' using errcode = '23503'; end if;
      if exists (select 1 from public.teaching_assignments where class_id = old.id) or exists (select 1 from public.class_teachers where class_id = old.id) then
        raise exception 'This class still has teachers assigned. Remove the assignments first.' using errcode = '23503'; end if;
    elsif tg_table_name = 'subjects' then
      if exists (select 1 from public.scores where subject_id = old.id) then
        raise exception 'This subject has scores and cannot be deleted. Rename it instead.' using errcode = '23503'; end if;
      if exists (select 1 from public.student_subjects where subject_id = old.id) or exists (select 1 from public.class_subjects where subject_id = old.id)
         or exists (select 1 from public.teaching_assignments where subject_id = old.id) then
        raise exception 'This subject is still used by classes, students or teachers.' using errcode = '23503'; end if;
    elsif tg_table_name = 'families' then
      if exists (select 1 from public.students where family_id = old.id and deleted_at is null) then
        raise exception 'This family still has children.' using errcode = '23503'; end if;
    end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['classes','subjects','families'] loop
    execute format('drop trigger if exists softdel_%1$s on public.%1$s', t);
    execute format('create trigger softdel_%1$s before update on public.%1$s for each row execute function public.soft_delete_guard()', t);
  end loop;
end $$;

-- hard deletes are never allowed on core records, even for service code
create or replace function public.no_hard_delete() returns trigger language plpgsql as $$
begin raise exception 'Records are never deleted. Use the delete (archive) action instead.' using errcode = '42501'; end $$;
do $$ declare t text; begin
  foreach t in array array['schools','students','families','classes','subjects','scores','bills','payments','term_reports','academic_terms','write_offs','expenses'] loop
    execute format('drop trigger if exists nodel_%1$s on public.%1$s', t);
    execute format('create trigger nodel_%1$s before delete on public.%1$s for each row execute function public.no_hard_delete()', t);
  end loop;
end $$;

-- ===================== enrollment snapshot =====================
create or replace function public.enrollment_sync() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid;
begin
  if new.class_id is null then return new; end if;
  select id into t from public.academic_terms where school_id = new.school_id and is_current;
  if t is not null then
    insert into public.enrollments (student_id, term_id, class_id, school_id) values (new.id, t, new.class_id, new.school_id)
    on conflict (student_id, term_id) do update set class_id = excluded.class_id
    where not exists (select 1 from public.scores s where s.student_id = new.id and s.term_id = t and s.class_id <> excluded.class_id);
  end if;
  return new;
end $$;
drop trigger if exists students_enroll on public.students;
create trigger students_enroll after insert or update of class_id on public.students for each row execute function public.enrollment_sync();

-- ===================== scores: validation + approval workflow =====================
create or replace function public.scores_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare sc public.schools%rowtype; r text := public.cur_role(); uid uuid := auth.uid(); en uuid;
begin
  select * into sc from public.schools where id = new.school_id;
  if new.ca1 > sc.ca1_max or new.ca2 > sc.ca2_max or new.exam > sc.exam_max then
    raise exception 'Score is above the allowed maximum (CA1 %, CA2 %, Exam %)', sc.ca1_max, sc.ca2_max, sc.exam_max using errcode = '22003'; end if;
  select class_id into en from public.enrollments where student_id = new.student_id and term_id = new.term_id;
  if en is not null and en <> new.class_id then raise exception 'This student was in another class in that term' using errcode = '23514'; end if;
  if not exists (select 1 from public.student_subjects ss where ss.student_id = new.student_id and ss.subject_id = new.subject_id) then
    raise exception 'The student does not offer this subject' using errcode = '23514'; end if;
  if uid is null then new.updated_at := now(); return new; end if;      -- service role (import)
  if r = 'teacher' then
    if tg_op = 'UPDATE' and old.status in ('submitted','approved') then
      raise exception 'Submitted scores are locked. Ask the admin to send them back.' using errcode = '42501'; end if;
    if new.status not in ('draft','submitted') then raise exception 'Teachers can only save drafts or submit' using errcode = '42501'; end if;
    new.entered_by := uid;
    if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then new.submitted_at := now(); end if;
    new.approved_by := null; new.approved_at := null;
  elsif r = 'admin' then
    if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then new.approved_by := uid; new.approved_at := now(); end if;
    if new.status <> 'approved' then new.approved_by := null; new.approved_at := null; end if;
    if new.status = 'returned' and coalesce(new.return_reason, '') = '' then raise exception 'Give a reason when sending scores back' using errcode = '23514'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists scores_guard_trg on public.scores;
create trigger scores_guard_trg before insert or update on public.scores for each row execute function public.scores_guard();

create or replace function public.term_reports_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.cur_role(); uid uuid := auth.uid();
begin
  if uid is null then return new; end if;
  if r = 'teacher' then
    if tg_op = 'UPDATE' and old.status in ('submitted','approved') then raise exception 'Submitted records are locked.' using errcode = '42501'; end if;
    if new.status not in ('draft','submitted') then raise exception 'Teachers can only save drafts or submit' using errcode = '42501'; end if;
    new.head_comment := case when tg_op = 'UPDATE' then old.head_comment else null end;   -- head comment belongs to the admin
  elsif r <> 'admin' then raise exception 'Not allowed' using errcode = '42501'; end if;
  new.updated_by := uid; new.updated_at := now();
  return new;
end $$;
drop trigger if exists term_reports_guard_trg on public.term_reports;
create trigger term_reports_guard_trg before insert or update on public.term_reports for each row execute function public.term_reports_guard();

-- ===================== finance guards =====================
create or replace function public.bills_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare gross numeric;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'void' then raise exception 'A void bill cannot be changed' using errcode = '42501'; end if;
    if new.student_id <> old.student_id or new.term_id <> old.term_id or new.class_id <> old.class_id or new.bill_no <> old.bill_no then
      raise exception 'Protected bill field' using errcode = '42501'; end if;
    select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = old.id;
    if new.discount > gross then raise exception 'Discount (%) is more than the fees billed (%)', new.discount, gross using errcode = '23514'; end if;
    if new.status = 'void' and exists (select 1 from public.payments p where p.bill_id = old.id and p.status = 'posted') then
      raise exception 'A bill with payments cannot be voided. Void the payments first.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists bills_guard_trg on public.bills;
create trigger bills_guard_trg before update on public.bills for each row execute function public.bills_guard();

create or replace function public.bill_items_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bill_edit', true), '') <> '1' then
    raise exception 'Bill lines are changed only by the billing functions' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists bill_items_guard_trg on public.bill_items;
create trigger bill_items_guard_trg before insert or update or delete on public.bill_items for each row execute function public.bill_items_guard();

create or replace function public.payments_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payments are never deleted. Void them with a reason.' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'void' then raise exception 'A void payment cannot be changed' using errcode = '42501'; end if;
    if new.amount <> old.amount or new.student_id <> old.student_id or new.receipt_no <> old.receipt_no or new.paid_on <> old.paid_on
       or new.bill_id is distinct from old.bill_id or new.method <> old.method then
      raise exception 'A posted payment cannot be edited. Void it and record it again.' using errcode = '42501'; end if;
    if new.status = 'void' then
      if coalesce(trim(new.void_reason), '') = '' then raise exception 'Give a reason for voiding the payment' using errcode = '23514'; end if;
      new.voided_by := auth.uid(); new.voided_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_guard_trg on public.payments;
create trigger payments_guard_trg before update or delete on public.payments for each row execute function public.payments_guard();

create or replace function public.expenses_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.cur_role(); lim numeric;
begin
  if auth.uid() is null then return new; end if;
  select expense_approval_limit into lim from public.schools where id = new.school_id;
  if tg_op = 'INSERT' then
    new.requested_by := auth.uid();
    if r = 'admin' then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
    elsif new.amount <= coalesce(lim, 0) and coalesce(lim, 0) > 0 then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
    else new.status := 'pending'; end if;
  else
    if old.status in ('void','rejected') then raise exception 'This expense is closed' using errcode = '42501'; end if;
    if new.amount <> old.amount or new.expense_date <> old.expense_date then raise exception 'An expense cannot be edited. Void it and record it again.' using errcode = '42501'; end if;
    if new.status in ('approved','rejected') and old.status = 'pending' then
      if r <> 'admin' then raise exception 'Only the admin can approve or reject expenses' using errcode = '42501'; end if;
      if old.requested_by = auth.uid() and (select count(*) from public.profiles where school_id = old.school_id and role = 'admin' and active) > 1 then
        raise exception 'You cannot approve your own request' using errcode = '42501'; end if;
      new.decided_by := auth.uid(); new.decided_at := now();
    elsif new.status = 'void' then
      if r <> 'admin' or coalesce(trim(new.void_reason), '') = '' then raise exception 'Only the admin can void an expense, with a reason' using errcode = '42501'; end if;
    elsif new.status <> old.status then raise exception 'Invalid status change' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists expenses_guard_trg on public.expenses;
create trigger expenses_guard_trg before insert or update on public.expenses for each row execute function public.expenses_guard();

create or replace function public.payroll_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'paid' then raise exception 'A paid payroll is closed' using errcode = '42501'; end if;
    if new.status in ('approved','paid') and old.status <> new.status then
      if public.cur_role() <> 'admin' then raise exception 'Only the admin approves payroll' using errcode = '42501'; end if;
      if old.created_by = auth.uid() and (select count(*) from public.profiles where school_id = old.school_id and role in ('admin','bursar') and active) > 1 and new.status = 'approved' and public.cur_role() <> 'admin' then
        raise exception 'You cannot approve your own payroll' using errcode = '42501'; end if;
      new.approved_by := auth.uid(); new.approved_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payroll_guard_trg on public.payroll_runs;
create trigger payroll_guard_trg before update on public.payroll_runs for each row execute function public.payroll_guard();
create or replace function public.payroll_lines_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.payroll_runs r where r.id = coalesce(new.run_id, old.run_id) and r.status <> 'draft') then
    raise exception 'Approved payroll cannot be changed' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists payroll_lines_guard_trg on public.payroll_lines;
create trigger payroll_lines_guard_trg before insert or update or delete on public.payroll_lines for each row execute function public.payroll_lines_guard();

create or replace function public.stock_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare lvl numeric;
begin
  if new.kind in ('out','sale','return_out','adjust_down') then
    select coalesce(sum(case when kind in ('in','return_in','adjust_up') then qty else -qty end), 0) into lvl from public.stock_movements where item_id = new.item_id;
    if new.qty > lvl then raise exception 'Only % in stock', lvl using errcode = '23514'; end if;
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end $$;
drop trigger if exists stock_guard_trg on public.stock_movements;
create trigger stock_guard_trg before insert on public.stock_movements for each row execute function public.stock_guard();
create or replace function public.stock_immutable() returns trigger language plpgsql as $$
begin raise exception 'Stock movements cannot be edited or deleted. Post a correcting movement.' using errcode = '42501'; end $$;
drop trigger if exists stock_immutable_trg on public.stock_movements;
create trigger stock_immutable_trg before update or delete on public.stock_movements for each row execute function public.stock_immutable();

-- numbering that cannot clash, even when two people save at the same moment
create or replace function public.next_doc_no(p_school uuid, p_kind text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare y smallint := extract(year from now())::smallint; n integer;
begin
  insert into public.doc_counters (school_id, kind, year, last_no) values (p_school, p_kind, y, 1)
  on conflict (school_id, kind, year) do update set last_no = public.doc_counters.last_no + 1 returning last_no into n;
  return p_kind || '/' || y || '/' || lpad(n::text, 5, '0');
end $$;
revoke all on function public.next_doc_no(uuid, text) from public, anon, authenticated;
-- EduKIT Web  |  03_rls.sql
-- Row Level Security: the database itself decides who can see or change each row.
-- Even if someone steals the public (anon) key or edits the web pages, these rules still apply.
-- Rule of thumb: a user only ever reaches rows of THEIR OWN school; parents only reach THEIR OWN children;
-- money, scores and audit records can only be changed through checked functions (04_rpc.sql).

-- extra helper: children of a PARENT account only (students must not see fees)
create or replace function public.my_wards() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select student_id from public.parent_students where parent_id = auth.uid() and public.cur_role() = 'parent' $$;
create or replace function public.my_class_of_student() returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select class_id from public.students where user_id = auth.uid() and deleted_at is null limit 1 $$;

-- schools: admins may edit their school but never switch it on/off
create or replace function public.schools_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and public.cur_role() <> 'owner' then
    if new.active <> old.active or new.id <> old.id then raise exception 'Only the platform owner can change this' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists schools_guard_trg on public.schools;
create trigger schools_guard_trg before update on public.schools for each row execute function public.schools_guard();

-- tiny policy builder (dropped at the end of the file)
create or replace function public._pol(t text, n text, c text, u text, w text default null) returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on public.%I', n, t);
  if c = 'insert' then execute format('create policy %I on public.%I for insert to authenticated with check (%s)', n, t, coalesce(w, u));
  elsif c = 'select' or c = 'delete' then execute format('create policy %I on public.%I for %s to authenticated using (%s)', n, t, c, u);
  else execute format('create policy %I on public.%I for %s to authenticated using (%s) with check (%s)', n, t, c, u, coalesce(w, u)); end if;
end $$;

-- 1) turn RLS on everywhere, remove all default privileges
do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('alter table public.%I force row level security', r.tablename);
    execute format('revoke all on public.%I from anon, authenticated', r.tablename);
  end loop;
end $$;

-- 2) privileges (what the logged-in role may attempt at all; RLS then filters rows)
do $$ declare t text; begin
  foreach t in array array['schools','profiles','academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits','timetable_slots',
     'families','students','student_subjects','parent_students','attendance','scores','score_recalls','term_reports','trait_ratings','report_publications',
     'fee_items','fee_amounts','vendors','expenses','staff_pay','payroll_runs','payroll_lines','stock_items','stock_movements',
     'cbt_exams','cbt_questions','cbt_answer_keys','announcements','events','medical_visits','discipline_records','complaints','library_books','library_loans']
  loop execute format('grant select, insert, update on public.%I to authenticated', t); end loop;
  foreach t in array array['class_subjects','class_teachers','teaching_assignments','student_subjects','parent_students','trait_ratings','fee_amounts','payroll_lines','cbt_questions','cbt_answer_keys','timetable_slots','grade_scales','school_traits','announcements','events','library_loans','library_books']
  loop execute format('grant delete on public.%I to authenticated', t); end loop;
  -- read-only for clients (changed only by checked functions)
  foreach t in array array['enrollments','bills','bill_items','opening_balances','payments','write_offs','cbt_attempts','cbt_responses','audit_log','security_events','email_log','admission_applications']
  loop execute format('grant select on public.%I to authenticated', t); end loop;
  grant update on public.admission_applications to authenticated;
  grant update (status, student_id) on public.admission_applications to authenticated;
  revoke update on public.admission_applications from authenticated;
  grant update (status, student_id) on public.admission_applications to authenticated;
end $$;

-- 3) policies
-- schools & people
select public._pol('schools','schools_select','select','id = (select public.cur_school()) or (select public.is_owner())');
select public._pol('schools','schools_update','update','(id = (select public.cur_school()) and (select public.is_admin())) or (select public.is_owner())');
select public._pol('profiles','profiles_select','select','id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_staff())) or ((select public.is_owner()) and role in (''admin'',''owner''))');
select public._pol('profiles','profiles_update','update','id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin())) or (select public.is_owner())');

-- structure: any member of the school can read, only the admin can change
do $$ declare t text; begin
  foreach t in array array['academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits','timetable_slots','report_publications'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.mfa_ok())');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;
select public._pol('academic_terms','academic_terms_delete','delete','false');

-- families & students
select public._pol('families','families_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_finance()) or (select public.has_right(''registrar''))))
   or id in (select s.family_id from public.students s where s.id in (select public.my_children()))');
select public._pol('families','families_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('families','families_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');

select public._pol('students','students_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_finance()) or (select public.has_right(''registrar'')) or (select public.teaches_class(class_id))))
   or id in (select public.my_children())');
select public._pol('students','students_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('students','students_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_select','select','(school_id = (select public.cur_school()) and (select public.is_staff())) or student_id in (select public.my_children())');
select public._pol('student_subjects','student_subjects_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_delete','delete','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('parent_students','parent_students_select','select','parent_id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin()))');
select public._pol('parent_students','parent_students_insert','insert','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('parent_students','parent_students_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('parent_students','parent_students_delete','delete','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('enrollments','enrollments_select','select','(school_id = (select public.cur_school()) and (select public.is_staff())) or student_id in (select public.my_children())');

-- attendance
select public._pol('attendance','attendance_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches_class(class_id)))) or student_id in (select public.my_children())');
select public._pol('attendance','attendance_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('attendance','attendance_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');

-- scores & report data
select public._pol('scores','scores_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)) or (select public.leads_class(class_id))))
   or (student_id in (select public.my_children()) and status = ''approved'' and (select public.is_published(term_id, class_id)))');
select public._pol('scores','scores_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)))');
select public._pol('scores','scores_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)))');
select public._pol('score_recalls','recalls_select','select','school_id = (select public.cur_school()) and ((select public.is_admin()) or requested_by = auth.uid())');
select public._pol('score_recalls','recalls_insert','insert','school_id = (select public.cur_school()) and requested_by = auth.uid() and (select public.is_staff())');
select public._pol('score_recalls','recalls_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('term_reports','term_reports_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id))))
   or (student_id in (select public.my_children()) and status = ''approved'' and (select public.is_published(term_id, class_id)))');
select public._pol('term_reports','term_reports_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('term_reports','term_reports_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('trait_ratings','traits_select','select',
  '(school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id)))))
   or (student_id in (select public.my_children()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and (select public.is_published(e.term_id, e.class_id))))');
select public._pol('trait_ratings','traits_insert','insert','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');
select public._pol('trait_ratings','traits_update','update','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');
select public._pol('trait_ratings','traits_delete','delete','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');

-- finance: admin and bursar only; parents may read their own children's bills, receipts and balance
do $$ declare t text; begin
  foreach t in array array['fee_items','vendors','expenses','payroll_runs','payroll_lines','write_offs'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_finance())');
  end loop;
  foreach t in array array['fee_items','vendors','expenses','payroll_runs','payroll_lines'] loop
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_finance())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_finance())');
  end loop;
end $$;
select public._pol('fee_amounts','fee_amounts_select','select','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_insert','insert','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_update','update','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_delete','delete','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('payroll_lines','payroll_lines_delete','delete','school_id = (select public.cur_school()) and (select public.is_finance())');
grant delete on public.payroll_lines to authenticated;
select public._pol('staff_pay','staff_pay_select','select','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('staff_pay','staff_pay_insert','insert','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('staff_pay','staff_pay_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
do $$ declare t text; begin
  foreach t in array array['bills','bill_items','opening_balances','payments'] loop
    perform public._pol(t, t || '_select', 'select',
      '(school_id = (select public.cur_school()) and (select public.is_finance())) or ' ||
      case t when 'bill_items' then 'bill_id in (select b.id from public.bills b where b.student_id in (select public.my_wards()))'
            else 'student_id in (select public.my_wards())' end);
  end loop;
end $$;

-- stock
do $$ declare t text; begin
  foreach t in array array['stock_items','stock_movements'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');
  end loop;
end $$;
select public._pol('stock_items','stock_items_update','update','school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');

-- CBT
select public._pol('cbt_exams','cbt_exams_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or created_by = auth.uid() or (select public.has_right(''cbt'')) or (select public.teaches_class(class_id))))
   or (school_id = (select public.cur_school()) and status = ''published'' and class_id = (select public.my_class_of_student()))');
select public._pol('cbt_exams','cbt_exams_insert','insert','school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or (select public.has_right(''cbt'')) or (select public.teaches_class(class_id)))');
select public._pol('cbt_exams','cbt_exams_update','update','school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or created_by = auth.uid())');
do $$ declare t text; begin
  foreach t in array array['cbt_questions','cbt_answer_keys'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
  end loop;
end $$;
select public._pol('cbt_attempts','cbt_attempts_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = exam_id and ((select public.is_admin()) or e.created_by = auth.uid() or (select public.teaches_class(e.class_id)))))
   or student_id in (select public.my_children())');
select public._pol('cbt_responses','cbt_responses_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_attempts a join public.cbt_exams e on e.id = a.exam_id where a.id = attempt_id and ((select public.is_admin()) or e.created_by = auth.uid())))');

-- school life
do $$ declare t text; begin
  foreach t in array array['announcements','events'] loop
    perform public._pol(t, t || '_select', 'select',
      'school_id = (select public.cur_school()) and (select public.mfa_ok()) and ((select public.cur_role()) = ''admin'' or ' ||
      case t when 'announcements' then '(publish_at <= now() and (expires_at is null or expires_at > now())) and ' else '' end ||
      '(audience = ''all'' or (audience = ''staff'' and (select public.cur_role()) in (''admin'',''bursar'',''teacher'')) or (audience = ''parents'' and (select public.cur_role()) = ''parent'') or (audience = ''students'' and (select public.cur_role()) = ''student'')))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;
select public._pol('medical_visits','medical_select','select','(school_id = (select public.cur_school()) and (select public.has_right(''medical''))) or student_id in (select public.my_wards())');
select public._pol('medical_visits','medical_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''medical''))');
select public._pol('medical_visits','medical_update','update','school_id = (select public.cur_school()) and (select public.has_right(''medical''))');
select public._pol('discipline_records','discipline_select','select','school_id = (select public.cur_school()) and (select public.is_staff())');
select public._pol('discipline_records','discipline_insert','insert','school_id = (select public.cur_school()) and (select public.is_staff())');
select public._pol('discipline_records','discipline_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('complaints','complaints_select','select','from_user = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin()))');
select public._pol('complaints','complaints_insert','insert','from_user = auth.uid() and school_id = (select public.cur_school()) and (select public.cur_role()) in (''parent'',''student'')');
select public._pol('complaints','complaints_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('admission_applications','applications_select','select','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.has_right(''registrar'')))');
select public._pol('admission_applications','applications_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.has_right(''registrar'')))');
do $$ declare t text; begin
  foreach t in array array['library_books','library_loans'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_staff())');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.has_right(''library''))');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.has_right(''library''))');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;

-- security records
select public._pol('audit_log','audit_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('security_events','secevents_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('email_log','email_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
-- login_attempts, rate_limits, doc_counters: RLS on, no policy => reachable only by the service role / definer functions

drop function public._pol(text, text, text, text, text);

-- functions are not callable by the public (anon) role unless granted explicitly in 04_rpc.sql
revoke execute on all functions in schema public from public, anon;
grant execute on function public.cur_school(), public.cur_role(), public.mfa_ok(), public.is_owner(), public.is_admin(), public.is_finance(), public.is_staff(),
  public.has_right(text), public.leads_class(uuid), public.teaches(uuid, uuid), public.teaches_class(uuid), public.my_children(), public.my_wards(), public.is_published(uuid, uuid),
  public.can_see_student(uuid), public.my_class_of_student() to authenticated;
-- EduKIT Web  |  04_rpc.sql
-- Checked server functions ("RPC"). Money, scores, results and CBT are changed ONLY here.
-- Every function: SECURITY DEFINER + pinned search_path + explicit role/school checks + validation.

-- ---------- small internal helpers ----------
create or replace function public._need(roles text[]) returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.cur_role() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if not public.mfa_ok() then raise exception '2-step login is required for this school' using errcode = '42501'; end if;
  if not (public.cur_role() = any (roles)) then raise exception 'You are not allowed to do this' using errcode = '42501'; end if;
  return public.cur_school();
end $$;

create or replace function public._term_ok(p_term uuid, p_school uuid) returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.academic_terms where id = p_term and school_id = p_school) then raise exception 'Unknown term' using errcode = '23503'; end if;
end $$;

create or replace function public.grade_for(p_school uuid, p_total numeric) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select grade from public.grade_scales where school_id = p_school and min_score <= p_total order by min_score desc limit 1 $$;
create or replace function public.remark_for(p_school uuid, p_total numeric) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select remark from public.grade_scales where school_id = p_school and min_score <= p_total order by min_score desc limit 1 $$;

-- ---------- who am I (one call at page load) ----------
create or replace function public.whoami() returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.profiles%rowtype; s public.schools%rowtype; t public.academic_terms%rowtype;
begin
  select * into p from public.profiles where id = auth.uid() and active;
  if not found then return null; end if;
  select * into s from public.schools where id = p.school_id;
  if s.id is not null and not s.active then return jsonb_build_object('blocked', 'This school account is switched off'); end if;
  select * into t from public.academic_terms where school_id = p.school_id and is_current;
  return jsonb_build_object(
    'id', p.id, 'role', p.role, 'rights', p.rights, 'full_name', p.full_name, 'email', p.email, 'school_id', p.school_id,
    'mfa_ok', public.mfa_ok(), 'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'school', case when s.id is null then null else jsonb_build_object('id', s.id, 'name', s.name, 'short_name', s.short_name, 'address', s.address, 'phone', s.phone,
      'email', s.email, 'motto', s.motto, 'logo_path', s.logo_path, 'currency', s.currency, 'ca1_max', s.ca1_max, 'ca2_max', s.ca2_max, 'exam_max', s.exam_max,
      'require_mfa', s.require_mfa, 'settings', s.settings) end,
    'term', case when t.id is null then null else to_jsonb(t) end);
end $$;

-- ---------- rate limit (used by Netlify Functions with the service role, and by the browser for heavy actions) ----------
create or replace function public.hit_rate_limit(p_key text, p_max int, p_window_sec int) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare h int;
begin
  insert into public.rate_limits (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when public.rate_limits.window_start < now() - make_interval(secs => p_window_sec) then 1 else public.rate_limits.hits + 1 end,
    window_start = case when public.rate_limits.window_start < now() - make_interval(secs => p_window_sec) then now() else public.rate_limits.window_start end
  returning hits into h;
  return h <= p_max;
end $$;
create or replace function public.rate_limit_me(p_action text, p_max int default 30, p_window_sec int default 60) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if not public.hit_rate_limit('u:' || auth.uid() || ':' || left(p_action, 40), least(p_max, 200), least(p_window_sec, 3600)) then
    insert into public.security_events (school_id, actor, kind, detail) values (public.cur_school(), auth.uid(), 'rate_limited', jsonb_build_object('action', p_action));
    raise exception 'Too many requests. Please wait a moment.' using errcode = '54000';
  end if;
end $$;

-- login lockout helpers (service role only)
create or replace function public.login_locked(p_email text, p_ip text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.login_attempts where lower(email) = lower(p_email) and not success and at > now() - interval '15 minutes'
           and at > coalesce((select max(at) from public.login_attempts where lower(email) = lower(p_email) and success), '-infinity')) >= 5
      or (select count(*) from public.login_attempts where ip = p_ip and not success and at > now() - interval '15 minutes') >= 30 $$;
create or replace function public.login_record(p_email text, p_ip text, p_ok boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.login_attempts (email, ip, success) values (left(lower(p_email), 200), left(p_ip, 80), p_ok);
  if not p_ok and (select count(*) from public.login_attempts where lower(email) = lower(p_email) and not success and at > now() - interval '15 minutes') = 5 then
    insert into public.security_events (school_id, kind, detail)
    values ((select school_id from public.profiles where lower(email) = lower(p_email) limit 1), 'login_lockout', jsonb_build_object('email', left(lower(p_email), 200), 'ip', left(p_ip, 80)));
  end if;
  delete from public.login_attempts where at < now() - interval '30 days';
  delete from public.rate_limits where window_start < now() - interval '1 day';
end $$;

create or replace function public.log_security_event(p_kind text, p_detail jsonb default '{}'::jsonb) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return; end if;
  perform public.rate_limit_me('secevent', 20, 300);
  if p_kind not in ('mfa_enabled','mfa_disabled','password_changed','page_denied','login_ok') then raise exception 'Unknown event' using errcode = '22023'; end if;
  insert into public.security_events (school_id, actor, kind, detail) values (public.cur_school(), auth.uid(), p_kind, coalesce(p_detail, '{}'::jsonb));
end $$;

-- ---------- platform owner ----------
create or replace function public.owner_create_school(p_name text, p_type text default 'both') returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare id uuid;
begin
  if not public.is_owner() then raise exception 'Platform owner only' using errcode = '42501'; end if;
  insert into public.schools (name, school_type) values (trim(p_name), p_type) returning schools.id into id;
  perform public.bootstrap_school(id);
  return id;
end $$;
create or replace function public.owner_set_school_active(p_school uuid, p_active boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_owner() then raise exception 'Platform owner only' using errcode = '42501'; end if;
  update public.schools set active = p_active where id = p_school;
end $$;

-- ---------- terms ----------
create or replace function public.open_term(p_session text, p_term int, p_starts date, p_ends date, p_next date, p_days int) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); tid uuid;
begin
  update public.academic_terms set is_current = false where school_id = sc and is_current;
  insert into public.academic_terms (school_id, session, term, starts_on, ends_on, next_term_begins, days_open, is_current)
  values (sc, p_session, p_term, p_starts, p_ends, p_next, p_days, true)
  on conflict (school_id, session, term) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on, next_term_begins = excluded.next_term_begins, days_open = excluded.days_open, is_current = true
  returning id into tid;
  insert into public.enrollments (student_id, term_id, class_id, school_id)
  select s.id, tid, s.class_id, sc from public.students s where s.school_id = sc and s.deleted_at is null and s.status = 'active' and s.class_id is not null
  on conflict (student_id, term_id) do nothing;
  return tid;
end $$;
create or replace function public.set_current_term(p_term uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  perform public._term_ok(p_term, sc);
  update public.academic_terms set is_current = false where school_id = sc and is_current and id <> p_term;
  update public.academic_terms set is_current = true where id = p_term;
end $$;

-- ---------- billing ----------
create or replace function public._term_no(p_term uuid) returns int language sql stable security definer set search_path = public, pg_temp as $$
  select term from public.academic_terms where id = p_term $$;

create or replace function public.create_bill(p_student uuid, p_term uuid, p_discount numeric default 0, p_reason text default null, p_extra_items uuid[] default '{}') returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); st public.students%rowtype; cl uuid; bid uuid; gross numeric; tno int; stype text; en uuid;
begin
  perform public.rate_limit_me('create_bill', 300, 60);
  perform public._term_ok(p_term, sc);
  select * into st from public.students where id = p_student and school_id = sc and deleted_at is null;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  if exists (select 1 from public.bills where student_id = p_student and term_id = p_term and status = 'open') then
    raise exception 'This student already has an open bill for that term' using errcode = '23505'; end if;
  select class_id into en from public.enrollments where student_id = p_student and term_id = p_term;
  cl := coalesce(en, st.class_id);
  if cl is null then raise exception 'The student has no class' using errcode = '23514'; end if;
  tno := public._term_no(p_term); stype := st.student_type;
  perform set_config('app.bill_edit', '1', true);
  insert into public.bills (school_id, student_id, term_id, class_id, bill_no, student_type, discount, discount_reason, created_by)
  values (sc, p_student, p_term, cl, public.next_doc_no(sc, 'BILL'), stype, 0, null, auth.uid()) returning id into bid;
  insert into public.bill_items (bill_id, school_id, item_name, amount)
  select bid, sc, fi.name, fa.amount
  from public.fee_items fi join public.fee_amounts fa on fa.fee_item_id = fi.id and fa.class_id = cl
  where fi.school_id = sc and fi.active
    and (fi.compulsory or fi.id = any (p_extra_items))
    and (fi.applies_to = 'all' or fi.applies_to = stype)
    and (fi.frequency = 'termly' or fi.frequency = 'term' || tno);
  perform set_config('app.bill_edit', '', true);
  select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = bid;
  if coalesce(p_discount, 0) > 0 then
    update public.bills set discount = p_discount, discount_reason = p_reason where id = bid;   -- guard rejects discount > fees
  end if;
  return bid;
end $$;

create or replace function public.bulk_create_bills(p_term uuid, p_class uuid default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); r record; n int := 0;
begin
  perform public.rate_limit_me('bulk_bills', 10, 300);
  perform public._term_ok(p_term, sc);
  for r in select s.id from public.students s
           left join public.enrollments e on e.student_id = s.id and e.term_id = p_term
           where s.school_id = sc and s.deleted_at is null and s.status = 'active' and coalesce(e.class_id, s.class_id) is not null
             and (p_class is null or coalesce(e.class_id, s.class_id) = p_class)
             and not exists (select 1 from public.bills b where b.student_id = s.id and b.term_id = p_term and b.status = 'open')
  loop
    begin perform public.create_bill(r.id, p_term); n := n + 1; exception when others then null; end;
  end loop;
  return n;
end $$;

create or replace function public.set_bill_discount(p_bill uuid, p_discount numeric, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_discount is null or p_discount < 0 then raise exception 'Discount must be zero or more' using errcode = '22003'; end if;
  if p_discount > 0 and coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the discount' using errcode = '23514'; end if;
  update public.bills set discount = p_discount, discount_reason = p_reason where id = p_bill and school_id = sc and status = 'open';
  if not found then raise exception 'Bill not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.bill_add_item(p_bill uuid, p_name text, p_amount numeric) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_amount is null or p_amount < 0 or coalesce(trim(p_name), '') = '' then raise exception 'Enter an item name and amount' using errcode = '22003'; end if;
  if not exists (select 1 from public.bills where id = p_bill and school_id = sc and status = 'open') then raise exception 'Bill not found or void' using errcode = '23503'; end if;
  perform set_config('app.bill_edit', '1', true);
  insert into public.bill_items (bill_id, school_id, item_name, amount) values (p_bill, sc, trim(p_name), p_amount);
  perform set_config('app.bill_edit', '', true);
end $$;
create or replace function public.bill_remove_item(p_item uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); b uuid; d numeric; g numeric;
begin
  select bi.bill_id into b from public.bill_items bi join public.bills x on x.id = bi.bill_id where bi.id = p_item and bi.school_id = sc and x.status = 'open';
  if b is null then raise exception 'Item not found or bill is void' using errcode = '23503'; end if;
  perform set_config('app.bill_edit', '1', true);
  delete from public.bill_items where id = p_item;
  perform set_config('app.bill_edit', '', true);
  select discount into d from public.bills where id = b;
  select coalesce(sum(amount), 0) into g from public.bill_items where bill_id = b;
  if d > g then update public.bills set discount = g where id = b; end if;   -- keep discount within the new total
end $$;

create or replace function public.void_bill(p_bill uuid, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.bills set status = 'void', void_reason = p_reason, voided_by = auth.uid(), voided_at = now() where id = p_bill and school_id = sc and status = 'open';
  if not found then raise exception 'Bill not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.set_opening_balance(p_student uuid, p_amount numeric, p_note text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_amount is null or p_amount < 0 then raise exception 'Amount must be zero or more' using errcode = '22003'; end if;
  if not exists (select 1 from public.students where id = p_student and school_id = sc) then raise exception 'Student not found' using errcode = '23503'; end if;
  insert into public.opening_balances (student_id, school_id, amount, note, updated_by) values (p_student, sc, p_amount, p_note, auth.uid())
  on conflict (student_id) do update set amount = excluded.amount, note = excluded.note, updated_by = auth.uid(), updated_at = now();
end $$;

-- ---------- payments ----------
create or replace function public.student_balance(p_student uuid) returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select amount from public.opening_balances where student_id = p_student), 0)
       + coalesce((select sum(greatest(0, bi.gross - b.discount)) from public.bills b
                   join lateral (select coalesce(sum(amount), 0) gross from public.bill_items where bill_id = b.id) bi on true
                   where b.student_id = p_student and b.status = 'open'), 0)
       - coalesce((select sum(amount) from public.payments where student_id = p_student and status = 'posted'), 0)
       - coalesce((select sum(amount) from public.write_offs where student_id = p_student), 0) $$;
revoke execute on function public.student_balance(uuid) from public, anon, authenticated;

create or replace function public.record_payment(p_student uuid, p_amount numeric, p_method text default 'cash', p_reference text default null, p_paid_on date default current_date, p_bill uuid default null) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); bal numeric; rn text;
begin
  perform public.rate_limit_me('payment', 120, 60);
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if p_method not in ('cash','transfer','pos','cheque','online') then raise exception 'Unknown payment method' using errcode = '22023'; end if;
  if p_paid_on > current_date + 1 then raise exception 'The payment date is in the future' using errcode = '22008'; end if;
  if p_method <> 'cash' and coalesce(trim(p_reference), '') = '' then raise exception 'Enter the transfer / POS reference' using errcode = '23514'; end if;
  perform 1 from public.students where id = p_student and school_id = sc for update;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  if p_bill is not null and not exists (select 1 from public.bills where id = p_bill and student_id = p_student and school_id = sc and status = 'open') then
    raise exception 'That bill does not belong to this student' using errcode = '23503'; end if;
  bal := public.student_balance(p_student);
  if p_amount > bal then raise exception 'The amount (%) is more than the balance owed (%)', p_amount, greatest(bal, 0) using errcode = '23514'; end if;
  rn := public.next_doc_no(sc, 'RCP');
  insert into public.payments (school_id, student_id, bill_id, amount, method, reference, paid_on, receipt_no, received_by)
  values (sc, p_student, p_bill, p_amount, p_method, nullif(trim(p_reference), ''), p_paid_on, rn, auth.uid());
  return rn;
end $$;

-- one payment shared across the children of a family, oldest debt first
create or replace function public.record_family_payment(p_family uuid, p_amount numeric, p_method text default 'cash', p_reference text default null, p_paid_on date default current_date) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); left_amt numeric := p_amount; r record; bal numeric; part numeric; rn text; grp uuid := gen_random_uuid(); out jsonb := '[]'::jsonb; total numeric := 0;
begin
  perform public.rate_limit_me('payment', 120, 60);
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if p_method not in ('cash','transfer','pos','cheque','online') then raise exception 'Unknown payment method' using errcode = '22023'; end if;
  if p_method <> 'cash' and coalesce(trim(p_reference), '') = '' then raise exception 'Enter the transfer / POS reference' using errcode = '23514'; end if;
  if not exists (select 1 from public.families where id = p_family and school_id = sc) then raise exception 'Family not found' using errcode = '23503'; end if;
  perform 1 from public.students where family_id = p_family and school_id = sc order by id for update;
  for r in select s.id, s.first_name || ' ' || s.last_name as nm from public.students s where s.family_id = p_family and s.school_id = sc and s.deleted_at is null order by s.admitted_on nulls last, s.id loop
    total := total + greatest(public.student_balance(r.id), 0);
  end loop;
  if p_amount > total then raise exception 'The amount (%) is more than the family owes (%)', p_amount, total using errcode = '23514'; end if;
  for r in select s.id, s.first_name || ' ' || s.last_name as nm from public.students s where s.family_id = p_family and s.school_id = sc and s.deleted_at is null order by s.admitted_on nulls last, s.id loop
    exit when left_amt <= 0;
    bal := greatest(public.student_balance(r.id), 0);
    continue when bal <= 0;
    part := least(bal, left_amt);
    rn := public.next_doc_no(sc, 'RCP');
    insert into public.payments (school_id, student_id, amount, method, reference, paid_on, receipt_no, group_ref, received_by)
    values (sc, r.id, part, p_method, case when p_method = 'cash' then null else nullif(trim(p_reference), '') || '#' || (jsonb_array_length(out) + 1) end, p_paid_on, rn, grp, auth.uid());
    out := out || jsonb_build_object('student_id', r.id, 'name', r.nm, 'amount', part, 'receipt_no', rn);
    left_amt := left_amt - part;
  end loop;
  return jsonb_build_object('group_ref', grp, 'lines', out);
end $$;

create or replace function public.void_payment(p_payment uuid, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for voiding the payment' using errcode = '23514'; end if;
  update public.payments set status = 'void', void_reason = p_reason where id = p_payment and school_id = sc and status = 'posted';
  if not found then raise exception 'Payment not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.write_off_debt(p_student uuid, p_amount numeric, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); bal numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if coalesce(trim(p_reason), '') = '' or length(trim(p_reason)) < 5 then raise exception 'Give a clear reason' using errcode = '23514'; end if;
  perform 1 from public.students where id = p_student and school_id = sc for update;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  bal := public.student_balance(p_student);
  if p_amount > bal then raise exception 'The write-off is more than the balance owed' using errcode = '23514'; end if;
  insert into public.write_offs (school_id, student_id, amount, reason, approved_by) values (sc, p_student, p_amount, trim(p_reason), auth.uid());
end $$;

-- ---------- scores workflow ----------
create or replace function public._can_mark(p_class uuid, p_subject uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.cur_role() = 'admin' or public.teaches(p_class, p_subject) $$;

create or replace function public.submit_scores(p_term uuid, p_class uuid, p_subject uuid) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); n int;
begin
  perform public._term_ok(p_term, sc);
  if not public._can_mark(p_class, p_subject) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  update public.scores set status = 'submitted', return_reason = null
  where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status in ('draft','returned');
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.approve_scores(p_term uuid, p_class uuid, p_subject uuid) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  update public.scores set status = 'approved' where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status = 'submitted';
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.return_scores(p_term uuid, p_class uuid, p_subject uuid, p_reason text) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.scores set status = 'returned', return_reason = p_reason where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status in ('submitted','approved');
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.request_recall(p_term uuid, p_class uuid, p_subject uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['teacher','admin']); id uuid;
begin
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a clear reason' using errcode = '23514'; end if;
  if not public._can_mark(p_class, p_subject) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  insert into public.score_recalls (school_id, term_id, class_id, subject_id, kind, reason, requested_by) values (sc, p_term, p_class, p_subject, 'scores', trim(p_reason), auth.uid()) returning score_recalls.id into id;
  return id;
end $$;
create or replace function public.decide_recall(p_recall uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r public.score_recalls%rowtype;
begin
  select * into r from public.score_recalls where id = p_recall and school_id = sc and status = 'pending';
  if not found then raise exception 'Request not found or already decided' using errcode = '23503'; end if;
  update public.score_recalls set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_recall;
  if p_approve and r.kind = 'scores' then
    update public.scores set status = 'returned', return_reason = 'Reopened on request: ' || r.reason
    where school_id = sc and term_id = r.term_id and class_id = r.class_id and (r.subject_id is null or subject_id = r.subject_id) and status in ('submitted','approved');
  end if;
end $$;

-- ---------- results ----------
-- per-student totals for a class in a term; average = total / number of subjects the student offers (approved scores only)
create or replace function public.class_results(p_term uuid, p_class uuid) returns table (student_id uuid, admission_no text, full_name text, subjects_offered int, subjects_scored int, total numeric, average numeric, rank_pos int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare sc uuid := public.cur_school();
begin
  if not (public.is_admin() or (public.is_staff() and public.teaches_class(p_class))) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
  with base as (
    select s.id sid, s.admission_no adm, s.first_name || ' ' || s.last_name nm,
      (select count(*)::int from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = p_class where ss.student_id = s.id) offered,
      (select count(*)::int from public.scores x where x.student_id = s.id and x.term_id = p_term and x.class_id = p_class and x.status = 'approved') scored,
      (select coalesce(sum(x.total), 0) from public.scores x where x.student_id = s.id and x.term_id = p_term and x.class_id = p_class and x.status = 'approved') tot
    from public.enrollments e join public.students s on s.id = e.student_id
    where e.term_id = p_term and e.class_id = p_class and e.school_id = sc)
  select sid, adm, nm, offered, scored, tot, case when offered > 0 then round(tot / offered, 2) else 0 end avg,
    (rank() over (order by case when offered > 0 then tot / offered else 0 end desc))::int
  from base order by 8, nm;
end $$;

create or replace function public.publish_results(p_term uuid, p_class uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); pending int;
begin
  perform public._term_ok(p_term, sc);
  select count(*) into pending from public.scores where school_id = sc and term_id = p_term and class_id = p_class and status <> 'approved';
  if pending > 0 then raise exception '% score(s) are not approved yet', pending using errcode = '23514'; end if;
  if not exists (select 1 from public.scores where school_id = sc and term_id = p_term and class_id = p_class) then raise exception 'There are no scores to publish' using errcode = '23514'; end if;
  insert into public.report_publications (school_id, term_id, class_id, published_by) values (sc, p_term, p_class, auth.uid()) on conflict do nothing;
  update public.term_reports set status = 'approved' where school_id = sc and term_id = p_term and class_id = p_class and status in ('draft','submitted','returned');
end $$;
create or replace function public.unpublish_results(p_term uuid, p_class uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin delete from public.report_publications where school_id = sc and term_id = p_term and class_id = p_class; end $$;
grant delete on public.report_publications to authenticated;

-- the full report card of one student for one term, as JSON (explicit authorisation inside)
create or replace function public.student_report(p_student uuid, p_term uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare st public.students%rowtype; sc public.schools%rowtype; tm public.academic_terms%rowtype; cl uuid; role text := public.cur_role(); res jsonb; subs jsonb; pos int; ofc int; tr public.term_reports%rowtype; traits jsonb; offered int; tot numeric;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'Please sign in' using errcode = '42501'; end if;
  select * into st from public.students where id = p_student and deleted_at is null;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  select * into tm from public.academic_terms where id = p_term and school_id = st.school_id;
  if not found then raise exception 'Unknown term' using errcode = '23503'; end if;
  select class_id into cl from public.enrollments where student_id = p_student and term_id = p_term;
  cl := coalesce(cl, st.class_id);
  if role in ('parent','student') then
    if p_student not in (select public.my_children()) or not public.is_published(p_term, cl) then raise exception 'Results are not published yet' using errcode = '42501'; end if;
  elsif role = 'admin' then if st.school_id <> public.cur_school() then raise exception 'Not allowed' using errcode = '42501'; end if;
  elsif role = 'teacher' then if st.school_id <> public.cur_school() or not public.leads_class(cl) then raise exception 'Only the class teacher can open report cards' using errcode = '42501'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into sc from public.schools where id = st.school_id;
  select coalesce(jsonb_agg(jsonb_build_object('subject', sub.name, 'ca1', x.ca1, 'ca2', x.ca2, 'exam', x.exam, 'total', x.total, 'grade', public.grade_for(sc.id, x.total), 'remark', public.remark_for(sc.id, x.total),
      'class_avg', (select round(avg(y.total), 1) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'highest', (select max(y.total) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'lowest', (select min(y.total) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'position', (select count(*) + 1 from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved' and y.total > x.total)) order by sub.name), '[]'::jsonb)
    into subs from public.scores x join public.subjects sub on sub.id = x.subject_id
    where x.student_id = p_student and x.term_id = p_term and x.class_id = cl and x.status = 'approved';
  select coalesce(sum(x.total), 0) into tot from public.scores x where x.student_id = p_student and x.term_id = p_term and x.class_id = cl and x.status = 'approved';
  select count(*)::int into offered from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = cl where ss.student_id = p_student;
  select r.rank_pos, (select count(*) from public.enrollments where term_id = p_term and class_id = cl)::int into pos, ofc
  from (select q.student_id, (rank() over (order by case when q.offered > 0 then q.total / q.offered else 0 end desc))::int as rank_pos
        from (select e.student_id,
                (select count(*) from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = cl where ss.student_id = e.student_id) offered,
                (select coalesce(sum(x.total), 0) from public.scores x where x.student_id = e.student_id and x.term_id = p_term and x.class_id = cl and x.status = 'approved') total
              from public.enrollments e where e.term_id = p_term and e.class_id = cl) q) r where r.student_id = p_student;
  select * into tr from public.term_reports where student_id = p_student and term_id = p_term;
  select coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'name', t.name, 'rating', r.rating) order by t.kind, t.sort, t.name), '[]'::jsonb) into traits
    from public.trait_ratings r join public.school_traits t on t.id = r.trait_id where r.student_id = p_student and r.term_id = p_term;
  return jsonb_build_object(
    'school', jsonb_build_object('name', sc.name, 'address', sc.address, 'phone', sc.phone, 'email', sc.email, 'motto', sc.motto, 'logo_path', sc.logo_path, 'ca1_max', sc.ca1_max, 'ca2_max', sc.ca2_max, 'exam_max', sc.exam_max, 'settings', sc.settings),
    'student', jsonb_build_object('id', st.id, 'name', st.first_name || ' ' || st.last_name || coalesce(' ' || st.other_names, ''), 'admission_no', st.admission_no, 'gender', st.gender, 'photo_path', st.photo_path),
    'class', (select name || case when arm <> '' then ' ' || arm else '' end from public.classes where id = cl),
    'term', jsonb_build_object('session', tm.session, 'term', tm.term, 'next_term_begins', tm.next_term_begins, 'days_open', tm.days_open, 'ends_on', tm.ends_on),
    'subjects', subs, 'total', tot, 'subjects_offered', offered, 'average', case when offered > 0 then round(tot / offered, 2) else 0 end,
    'position', pos, 'class_size', ofc, 'grade', public.grade_for(sc.id, case when offered > 0 then tot / offered else 0 end),
    'attendance', jsonb_build_object('present', tr.days_present, 'open', coalesce(tr.days_open, tm.days_open)),
    'comments', jsonb_build_object('teacher', tr.teacher_comment, 'head', tr.head_comment),
    'traits', traits,
    'grade_scale', (select coalesce(jsonb_agg(jsonb_build_object('min', min_score, 'grade', grade, 'remark', remark) order by min_score desc), '[]'::jsonb) from public.grade_scales where school_id = sc.id));
end $$;

-- ---------- promotion ----------
create or replace function public.promote_students(p_students uuid[], p_to_class uuid, p_graduate boolean default false) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  if p_graduate then
    update public.students set status = 'graduated' where school_id = sc and id = any (p_students) and deleted_at is null;
  else
    if not exists (select 1 from public.classes where id = p_to_class and school_id = sc and deleted_at is null) then raise exception 'Choose the new class' using errcode = '23503'; end if;
    update public.students set class_id = p_to_class, student_type = 'returning' where school_id = sc and id = any (p_students) and deleted_at is null and status = 'active';
  end if;
  get diagnostics n = row_count; return n;
end $$;

-- ---------- codes ----------
create or replace function public.next_code(p_kind text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar','teacher']);
begin
  if p_kind not in ('ADM','FAM','VEN') then raise exception 'Unknown code type' using errcode = '22023'; end if;
  if not public.has_right('registrar') then raise exception 'Not allowed' using errcode = '42501'; end if;
  return public.next_doc_no(sc, p_kind);
end $$;

-- ---------- trash / restore ----------
create or replace function public.trash_item(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  if p_kind not in ('students','classes','subjects','families') then raise exception 'Unknown item' using errcode = '22023'; end if;
  if p_kind = 'students' and (exists (select 1 from public.payments where student_id = p_id) or exists (select 1 from public.scores where student_id = p_id)) then
    raise exception 'This student has payments or scores, so it cannot be removed. Mark the student as withdrawn instead.' using errcode = '23514'; end if;
  if p_kind = 'classes' and exists (select 1 from public.students where class_id = p_id and deleted_at is null) then raise exception 'Move the students out of this class first' using errcode = '23514'; end if;
  if p_kind = 'families' and exists (select 1 from public.students where family_id = p_id and deleted_at is null) then raise exception 'This family still has students' using errcode = '23514'; end if;
  execute format('update public.%I set deleted_at = now() where id = $1 and school_id = $2 and deleted_at is null', p_kind) using p_id, sc;
  if not found then raise exception 'Item not found' using errcode = '23503'; end if;
end $$;
create or replace function public.restore_item(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  if p_kind not in ('students','classes','subjects','families') then raise exception 'Unknown item' using errcode = '22023'; end if;
  execute format('update public.%I set deleted_at = null where id = $1 and school_id = $2 and deleted_at is not null', p_kind) using p_id, sc;
  if not found then raise exception 'Item not found' using errcode = '23503'; end if;
end $$;

-- ---------- admissions ----------
create or replace function public.accept_application(p_app uuid, p_class uuid) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher','bursar']); a public.admission_applications%rowtype; fam uuid; sid uuid;
begin
  if not public.has_right('registrar') then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into a from public.admission_applications where id = p_app and school_id = sc and status in ('new','reviewing') for update;
  if not found then raise exception 'Application not found or already decided' using errcode = '23503'; end if;
  if not exists (select 1 from public.classes where id = p_class and school_id = sc and deleted_at is null) then raise exception 'Choose a class' using errcode = '23503'; end if;
  insert into public.families (school_id, code, family_name, guardian_name, guardian_phone, guardian_email, address)
  values (sc, public.next_doc_no(sc, 'FAM'), a.child_last_name, a.parent_name, a.parent_phone, a.parent_email, a.address) returning id into fam;
  insert into public.students (school_id, admission_no, first_name, last_name, gender, date_of_birth, class_id, family_id, student_type, address)
  values (sc, public.next_doc_no(sc, 'ADM'), a.child_first_name, a.child_last_name, case when a.gender in ('Male','Female') then a.gender end, a.date_of_birth, p_class, fam, 'new', a.address) returning id into sid;
  update public.admission_applications set status = 'admitted', student_id = sid where id = p_app;
  return sid;
end $$;

-- ---------- dashboard numbers ----------
create or replace function public.dashboard_stats() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar','teacher']); r text := public.cur_role(); o jsonb; t uuid;
begin
  select id into t from public.academic_terms where school_id = sc and is_current;
  o := jsonb_build_object('students', (select count(*) from public.students where school_id = sc and deleted_at is null and status = 'active'),
        'classes', (select count(*) from public.classes where school_id = sc and deleted_at is null),
        'staff', (select count(*) from public.profiles where school_id = sc and role in ('admin','bursar','teacher') and active));
  if r in ('admin','bursar') then
    o := o || jsonb_build_object(
      'billed', (select coalesce(sum(greatest(0, g.gross - b.discount)), 0) from public.bills b join lateral (select coalesce(sum(amount),0) gross from public.bill_items where bill_id = b.id) g on true where b.school_id = sc and b.status = 'open' and b.term_id = t),
      'collected', (select coalesce(sum(amount), 0) from public.payments where school_id = sc and status = 'posted' and created_at >= (select coalesce(starts_on, date '1970-01-01') from public.academic_terms where id = t)),
      'collected_today', (select coalesce(sum(amount), 0) from public.payments where school_id = sc and status = 'posted' and paid_on = current_date),
      'owed', (select coalesce(sum(greatest(public.student_balance(s.id), 0)), 0) from public.students s where s.school_id = sc and s.deleted_at is null),
      'pending_expenses', (select count(*) from public.expenses where school_id = sc and status = 'pending'));
  end if;
  if r = 'admin' then
    o := o || jsonb_build_object('scores_waiting', (select count(distinct (class_id, subject_id)) from public.scores where school_id = sc and term_id = t and status = 'submitted'),
      'recalls_waiting', (select count(*) from public.score_recalls where school_id = sc and status = 'pending'),
      'applications_new', (select count(*) from public.admission_applications where school_id = sc and status = 'new'),
      'complaints_open', (select count(*) from public.complaints where school_id = sc and status = 'open'),
      'absent_today', (select count(*) from public.attendance where school_id = sc and att_date = current_date and status = 'absent'));
  end if;
  return o;
end $$;

-- ---------- CBT ----------
create or replace function public._cbt_grade(p_attempt uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.cbt_attempts%rowtype; q record; ans jsonb; ok boolean; m numeric; v_score numeric := 0; v_tot numeric := 0; acc jsonb;
begin
  select * into a from public.cbt_attempts where id = p_attempt for update;
  if a.status <> 'in_progress' then return; end if;
  for q in select cq.id, cq.qtype, cq.marks, k.answer key from public.cbt_questions cq join public.cbt_answer_keys k on k.question_id = cq.id where cq.exam_id = a.exam_id loop
    v_tot := v_tot + q.marks;
    select answer into ans from public.cbt_responses where attempt_id = p_attempt and question_id = q.id;
    ok := false;
    if ans is not null and ans <> 'null'::jsonb then
      if q.qtype = 'short' then
        ok := exists (select 1 from jsonb_array_elements_text(q.key) k where lower(trim(k)) = lower(trim(ans #>> '{}')));
      else ok := (ans = q.key); end if;
    end if;
    m := case when ok then q.marks else 0 end; v_score := v_score + m;
    insert into public.cbt_responses (attempt_id, question_id, school_id, answer, is_correct, marks_awarded) values (p_attempt, q.id, a.school_id, ans, ok, m)
    on conflict (attempt_id, question_id) do update set is_correct = ok, marks_awarded = m;
  end loop;
  update public.cbt_attempts set score = v_score, total_marks = v_tot, submitted_at = least(now(), a.deadline), status = case when now() > a.deadline + interval '15 seconds' then 'expired' else 'submitted' end where id = p_attempt;
end $$;
revoke execute on function public._cbt_grade(uuid) from public, anon, authenticated;

create or replace function public._cbt_student() returns public.students language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.students%rowtype;
begin
  if public.cur_role() <> 'student' then raise exception 'Only students take CBT exams' using errcode = '42501'; end if;
  select * into s from public.students where user_id = auth.uid() and deleted_at is null and status = 'active';
  if not found then raise exception 'No student record is linked to your login' using errcode = '23503'; end if;
  return s;
end $$;
revoke execute on function public._cbt_student() from public, anon, authenticated;

create or replace function public._cbt_payload(p_attempt uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.cbt_attempts%rowtype; ex public.cbt_exams%rowtype; qs jsonb;
begin
  select * into a from public.cbt_attempts where id = p_attempt;
  select * into ex from public.cbt_exams where id = a.exam_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'qtype', q.qtype, 'body', q.body, 'options', q.options, 'marks', q.marks,
      'answer', (select r.answer from public.cbt_responses r where r.attempt_id = p_attempt and r.question_id = q.id)) order by o.ord), '[]'::jsonb) into qs
    from jsonb_array_elements_text(a.question_order) with ordinality o(qid, ord) join public.cbt_questions q on q.id = o.qid::uuid;
  return jsonb_build_object('attempt_id', a.id, 'deadline', a.deadline, 'server_now', now(), 'title', ex.title, 'instructions', ex.instructions, 'shuffle_options', ex.shuffle_options, 'questions', qs);
end $$;
revoke execute on function public._cbt_payload(uuid) from public, anon, authenticated;

create or replace function public.cbt_start(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); ex public.cbt_exams%rowtype; a public.cbt_attempts%rowtype; used int; ord jsonb;
begin
  perform public.rate_limit_me('cbt_start', 20, 60);
  select * into ex from public.cbt_exams where id = p_exam and school_id = s.school_id and status = 'published' and class_id = s.class_id;
  if not found then raise exception 'This exam is not available to you' using errcode = '42501'; end if;
  if ex.opens_at is not null and now() < ex.opens_at then raise exception 'This exam has not opened yet' using errcode = '23514'; end if;
  if ex.closes_at is not null and now() > ex.closes_at then raise exception 'This exam is closed' using errcode = '23514'; end if;
  -- resume an unfinished attempt
  select * into a from public.cbt_attempts where exam_id = p_exam and student_id = s.id and status = 'in_progress' order by started_at desc limit 1;
  if found then
    if now() > a.deadline then perform public._cbt_grade(a.id); raise exception 'Your time for this exam has ended' using errcode = '23514'; end if;
    return public._cbt_payload(a.id);
  end if;
  select count(*) into used from public.cbt_attempts where exam_id = p_exam and student_id = s.id;
  if used >= ex.max_attempts then raise exception 'You have used all your attempts for this exam' using errcode = '23514'; end if;
  select coalesce(jsonb_agg(id order by case when ex.shuffle_questions then random() else sort end, sort), '[]'::jsonb) into ord from public.cbt_questions where exam_id = p_exam;
  if jsonb_array_length(ord) = 0 then raise exception 'This exam has no questions' using errcode = '23514'; end if;
  insert into public.cbt_attempts (school_id, exam_id, student_id, deadline, question_order)
  values (s.school_id, p_exam, s.id, least(now() + make_interval(mins => ex.duration_min), coalesce(ex.closes_at + interval '1 minute', 'infinity'::timestamptz)), ord) returning * into a;
  return public._cbt_payload(a.id);
end $$;

create or replace function public.cbt_save_answer(p_attempt uuid, p_question uuid, p_answer jsonb) returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); a public.cbt_attempts%rowtype;
begin
  perform public.rate_limit_me('cbt_save', 240, 60);
  select * into a from public.cbt_attempts where id = p_attempt and student_id = s.id;
  if not found then raise exception 'Attempt not found' using errcode = '23503'; end if;
  if a.status <> 'in_progress' or now() > a.deadline + interval '5 seconds' then raise exception 'Time is up' using errcode = '23514'; end if;
  if not exists (select 1 from public.cbt_questions where id = p_question and exam_id = a.exam_id) then raise exception 'Unknown question' using errcode = '23503'; end if;
  if p_answer is not null and length(p_answer::text) > 2000 then raise exception 'Answer too long' using errcode = '22001'; end if;
  insert into public.cbt_responses (attempt_id, question_id, school_id, answer) values (p_attempt, p_question, a.school_id, p_answer)
  on conflict (attempt_id, question_id) do update set answer = excluded.answer;
  return a.deadline;
end $$;

create or replace function public.cbt_submit(p_attempt uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); a public.cbt_attempts%rowtype; ex public.cbt_exams%rowtype;
begin
  select * into a from public.cbt_attempts where id = p_attempt and student_id = s.id;
  if not found then raise exception 'Attempt not found' using errcode = '23503'; end if;
  perform public._cbt_grade(p_attempt);
  select * into a from public.cbt_attempts where id = p_attempt;
  select * into ex from public.cbt_exams where id = a.exam_id;
  return jsonb_build_object('status', a.status, 'show_result', ex.show_result, 'score', case when ex.show_result then a.score end, 'total', case when ex.show_result then a.total_marks end);
end $$;

-- the student's own list of exams (published, for their class) with attempt state; no answers, no keys
create or replace function public.cbt_my_exams() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'subject', (select name from public.subjects where id = e.subject_id), 'duration_min', e.duration_min,
      'opens_at', e.opens_at, 'closes_at', e.closes_at, 'max_attempts', e.max_attempts,
      'attempts', (select count(*) from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id),
      'in_progress', exists (select 1 from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id and a.status = 'in_progress' and a.deadline > now()),
      'best', case when e.show_result then (select max(a.score) from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id and a.status <> 'in_progress') end,
      'total', (select sum(marks) from public.cbt_questions where exam_id = e.id)) order by e.created_at desc)
    from public.cbt_exams e where e.school_id = s.school_id and e.status = 'published' and e.class_id = s.class_id), '[]'::jsonb);
end $$;

create or replace function public.cbt_publish(p_exam uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); ex public.cbt_exams%rowtype; missing int;
begin
  select * into ex from public.cbt_exams where id = p_exam and school_id = sc and status = 'draft';
  if not found then raise exception 'Exam not found or already published' using errcode = '23503'; end if;
  if ex.created_by <> auth.uid() and public.cur_role() <> 'admin' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.cbt_questions where exam_id = p_exam) then raise exception 'Add questions first' using errcode = '23514'; end if;
  select count(*) into missing from public.cbt_questions q where q.exam_id = p_exam and not exists (select 1 from public.cbt_answer_keys k where k.question_id = q.id);
  if missing > 0 then raise exception '% question(s) have no answer key', missing using errcode = '23514'; end if;
  update public.cbt_exams set status = 'published' where id = p_exam;
end $$;
create or replace function public.cbt_close(p_exam uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); a record;
begin
  update public.cbt_exams set status = 'closed' where id = p_exam and school_id = sc and status = 'published' and (created_by = auth.uid() or public.cur_role() = 'admin');
  if not found then raise exception 'Exam not found' using errcode = '23503'; end if;
  for a in select id from public.cbt_attempts where exam_id = p_exam and status = 'in_progress' loop perform public._cbt_grade(a.id); end loop;
end $$;

-- send CBT results into the score sheet (draft), scaled to the CA1 / CA2 / Exam maximum
create or replace function public.cbt_push_to_scores(p_exam uuid, p_field text) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); ex public.cbt_exams%rowtype; s public.schools%rowtype; r record; n int := 0; mx numeric; v numeric;
begin
  if p_field not in ('ca1','ca2','exam') then raise exception 'Choose CA1, CA2 or Exam' using errcode = '22023'; end if;
  select * into ex from public.cbt_exams where id = p_exam and school_id = sc and status in ('published','closed');
  if not found then raise exception 'Exam not found' using errcode = '23503'; end if;
  if ex.subject_id is null or ex.term_id is null then raise exception 'Set the subject and term on the exam first' using errcode = '23514'; end if;
  if not public._can_mark(ex.class_id, ex.subject_id) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  select * into s from public.schools where id = sc;
  mx := case p_field when 'ca1' then s.ca1_max when 'ca2' then s.ca2_max else s.exam_max end;
  for r in select a.student_id, max(a.score / nullif(a.total_marks, 0)) pct from public.cbt_attempts a where a.exam_id = p_exam and a.status <> 'in_progress' group by a.student_id loop
    v := round(coalesce(r.pct, 0) * mx, 2);
    begin
      if p_field = 'ca1' then
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca1) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set ca1 = excluded.ca1;
      elsif p_field = 'ca2' then
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca2) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set ca2 = excluded.ca2;
      else
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, exam) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set exam = excluded.exam;
      end if;
      n := n + 1;
    exception when others then null;   -- locked or not offered: skipped
    end;
  end loop;
  return n;
end $$;

-- ---------- import from the old EduKIT app (admin only, idempotent, audited) ----------
create or replace function public.import_enroll(p_term uuid, p_rows jsonb) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int := 0; r jsonb;
begin
  perform public._term_ok(p_term, sc);
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into public.enrollments (student_id, term_id, class_id, school_id)
    select (r ->> 'student_id')::uuid, p_term, (r ->> 'class_id')::uuid, sc
    where exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc)
      and exists (select 1 from public.classes where id = (r ->> 'class_id')::uuid and school_id = sc)
    on conflict (student_id, term_id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function public.import_bills(p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r jsonb; bid uuid; gross numeric; made int := 0; skipped int := 0; errs jsonb := '[]'::jsonb; d numeric;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      if exists (select 1 from public.bills where school_id = sc and bill_no = r ->> 'bill_no') then skipped := skipped + 1; continue; end if;
      if not exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc) then raise exception 'student not found'; end if;
      if not exists (select 1 from public.academic_terms where id = (r ->> 'term_id')::uuid and school_id = sc) then raise exception 'term not found'; end if;
      if exists (select 1 from public.bills where student_id = (r ->> 'student_id')::uuid and term_id = (r ->> 'term_id')::uuid and status = 'open') then skipped := skipped + 1; continue; end if;
      perform set_config('app.bill_edit', '1', true);
      insert into public.bills (school_id, student_id, term_id, class_id, bill_no, student_type, created_by)
      values (sc, (r ->> 'student_id')::uuid, (r ->> 'term_id')::uuid, (r ->> 'class_id')::uuid, r ->> 'bill_no', coalesce(nullif(r ->> 'student_type', ''), 'returning'), auth.uid()) returning id into bid;
      insert into public.bill_items (bill_id, school_id, item_name, amount)
      select bid, sc, left(coalesce(nullif(trim(i ->> 'name'), ''), 'Fee'), 120), greatest(0, coalesce((i ->> 'amount')::numeric, 0)) from jsonb_array_elements(coalesce(r -> 'items', '[]'::jsonb)) i;
      perform set_config('app.bill_edit', '', true);
      select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = bid;
      d := least(greatest(coalesce((r ->> 'discount')::numeric, 0), 0), gross);
      if d > 0 then update public.bills set discount = d, discount_reason = left(coalesce(nullif(r ->> 'reason', ''), 'Imported discount'), 150) where id = bid; end if;
      made := made + 1;
    exception when others then
      perform set_config('app.bill_edit', '', true);
      errs := errs || jsonb_build_object('bill_no', r ->> 'bill_no', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', made, 'skipped', skipped, 'errors', errs);
end $$;

create or replace function public.import_payments(p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r jsonb; made int := 0; skipped int := 0; errs jsonb := '[]'::jsonb; m text; rn text; ref text;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      rn := left(coalesce(nullif(trim(r ->> 'receipt_no'), ''), 'IMP-' || substr(md5(r::text), 1, 8)), 40);
      if exists (select 1 from public.payments where school_id = sc and receipt_no = rn) then skipped := skipped + 1; continue; end if;
      if not exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc) then raise exception 'student not found'; end if;
      m := case when (r ->> 'method') in ('cash','transfer','pos','cheque','online') then r ->> 'method' else 'cash' end;
      ref := nullif(trim(r ->> 'reference'), '');
      if m <> 'cash' and ref is not null and exists (select 1 from public.payments where school_id = sc and lower(reference) = lower(ref) and status = 'posted' and method <> 'cash') then ref := ref || '#' || rn; end if;
      insert into public.payments (school_id, student_id, amount, method, reference, paid_on, receipt_no, received_by)
      values (sc, (r ->> 'student_id')::uuid, (r ->> 'amount')::numeric, m, ref, coalesce(nullif(r ->> 'paid_on', '')::date, current_date), rn, auth.uid());
      made := made + 1;
    exception when others then errs := errs || jsonb_build_object('receipt_no', r ->> 'receipt_no', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', made, 'skipped', skipped, 'errors', errs);
end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array[
    'whoami()','rate_limit_me(text,int,int)','log_security_event(text,jsonb)','owner_create_school(text,text)','owner_set_school_active(uuid,boolean)',
    'open_term(text,int,date,date,date,int)','set_current_term(uuid)','create_bill(uuid,uuid,numeric,text,uuid[])','bulk_create_bills(uuid,uuid)','set_bill_discount(uuid,numeric,text)',
    'bill_add_item(uuid,text,numeric)','bill_remove_item(uuid)','void_bill(uuid,text)','set_opening_balance(uuid,numeric,text)','record_payment(uuid,numeric,text,text,date,uuid)',
    'record_family_payment(uuid,numeric,text,text,date)','void_payment(uuid,text)','write_off_debt(uuid,numeric,text)','submit_scores(uuid,uuid,uuid)','approve_scores(uuid,uuid,uuid)',
    'return_scores(uuid,uuid,uuid,text)','request_recall(uuid,uuid,uuid,text)','decide_recall(uuid,boolean,text)','class_results(uuid,uuid)','publish_results(uuid,uuid)','unpublish_results(uuid,uuid)',
    'student_report(uuid,uuid)','promote_students(uuid[],uuid,boolean)','next_code(text)','trash_item(text,uuid)','restore_item(text,uuid)','accept_application(uuid,uuid)','dashboard_stats()',
    'cbt_start(uuid)','cbt_save_answer(uuid,uuid,jsonb)','cbt_submit(uuid)','cbt_my_exams()','cbt_publish(uuid)','cbt_close(uuid)','cbt_push_to_scores(uuid,text)','import_enroll(uuid,jsonb)','import_bills(jsonb)','import_payments(jsonb)','grade_for(uuid,numeric)','remark_for(uuid,numeric)']
  loop execute format('grant execute on function public.%s to authenticated', f); end loop;
end $$;
-- service role only (Netlify Functions): lockout + rate limiting
revoke execute on function public.hit_rate_limit(text,int,int), public.login_locked(text,text), public.login_record(text,text,boolean) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text,int,int), public.login_locked(text,text), public.login_record(text,text,boolean) to service_role;
revoke execute on function public._need(text[]), public._term_ok(uuid,uuid), public._term_no(uuid), public._can_mark(uuid,uuid) from public, anon, authenticated;
-- EduKIT Web  |  05_views.sql
-- Read-only views. security_invoker = on means the caller's own RLS applies (a parent only sees their own children's rows).

-- one row per open bill with FIFO allocation of the student's payments (opening balance first, then oldest bills)
create or replace view public.v_bill_status with (security_invoker = on) as
with g as (
  select b.id, b.school_id, b.student_id, b.term_id, b.bill_no, b.discount, b.created_at, t.session, t.term,
         coalesce((select sum(amount) from public.bill_items bi where bi.bill_id = b.id), 0) gross
  from public.bills b join public.academic_terms t on t.id = b.term_id where b.status = 'open'),
n as (select g.*, greatest(0, gross - discount) net from g),
cr as (
  select s.id student_id,
    coalesce((select sum(amount) from public.payments p where p.student_id = s.id and p.status = 'posted'), 0)
  + coalesce((select sum(amount) from public.write_offs w where w.student_id = s.id), 0) credit,
    coalesce((select amount from public.opening_balances o where o.student_id = s.id), 0) opening
  from public.students s),
c as (
  select n.*, cr.credit, cr.opening,
    cr.opening + coalesce(sum(n.net) over (partition by n.student_id order by n.session, n.term, n.created_at, n.id rows between unbounded preceding and 1 preceding), 0) before_this
  from n join cr on cr.student_id = n.student_id)
select id as bill_id, school_id, student_id, term_id, bill_no, session, term, gross, discount, net,
       least(net, greatest(0, credit - before_this)) as paid,
       net - least(net, greatest(0, credit - before_this)) as balance
from c;

create or replace view public.v_student_balances with (security_invoker = on) as
select s.id as student_id, s.school_id, s.admission_no, s.first_name, s.last_name, s.class_id, s.family_id, s.status,
  coalesce(o.amount, 0) as opening,
  coalesce(b.net, 0) as billed,
  coalesce(p.paid, 0) as paid,
  coalesce(w.written_off, 0) as written_off,
  coalesce(o.amount, 0) + coalesce(b.net, 0) - coalesce(p.paid, 0) - coalesce(w.written_off, 0) as balance
from public.students s
left join public.opening_balances o on o.student_id = s.id
left join (select student_id, sum(net) net from public.v_bill_status group by student_id) b on b.student_id = s.id
left join (select student_id, sum(amount) paid from public.payments where status = 'posted' group by student_id) p on p.student_id = s.id
left join (select student_id, sum(amount) written_off from public.write_offs group by student_id) w on w.student_id = s.id
where s.deleted_at is null;

create or replace view public.v_stock_levels with (security_invoker = on) as
select i.id as item_id, i.school_id, i.name, i.category, i.unit, i.selling_price, i.reorder_level, i.active,
  coalesce(sum(case when m.kind in ('in','return_in','adjust_up') then m.qty else -m.qty end), 0) as on_hand
from public.stock_items i left join public.stock_movements m on m.item_id = i.id
group by i.id;

create or replace view public.v_attendance_summary with (security_invoker = on) as
select school_id, student_id, class_id,
  count(*) filter (where status = 'present') present, count(*) filter (where status = 'late') late,
  count(*) filter (where status = 'absent') absent, count(*) filter (where status = 'excused') excused, count(*) total
from public.attendance group by school_id, student_id, class_id;

grant select on public.v_bill_status, public.v_student_balances, public.v_stock_levels, public.v_attendance_summary to authenticated;
-- EduKIT Web  |  06_seed_defaults.sql
-- Default grading scale, report-card traits and a first term for every new school.
create or replace function public.bootstrap_school(p_school uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.grade_scales (school_id, min_score, grade, remark) values
    (p_school, 0, 'F', 'Fail'), (p_school, 40, 'E', 'Pass'), (p_school, 45, 'D', 'Fair'), (p_school, 50, 'C', 'Good'),
    (p_school, 60, 'B', 'Very Good'), (p_school, 70, 'A', 'Excellent') on conflict do nothing;
  insert into public.school_traits (school_id, kind, name, sort) values
    (p_school,'affective','Punctuality',1),(p_school,'affective','Neatness',2),(p_school,'affective','Politeness',3),(p_school,'affective','Honesty',4),
    (p_school,'affective','Cooperation with others',5),(p_school,'affective','Leadership',6),(p_school,'affective','Attentiveness',7),
    (p_school,'psychomotor','Handwriting',1),(p_school,'psychomotor','Games and sports',2),(p_school,'psychomotor','Drawing and painting',3),(p_school,'psychomotor','Musical skills',4)
  on conflict do nothing;
  insert into public.fee_items (school_id, name) values (p_school,'Tuition') on conflict do nothing;
end $$;
revoke execute on function public.bootstrap_school(uuid) from public, anon, authenticated;
-- EduKIT Web  |  07_storage.sql
-- Private bucket for school logos and student photos. Files live under "<school_id>/...".
-- Only members of that school can read; only admin / registrar can write; images only, max 1 MB.
-- (On a plain Postgres test database without Supabase Storage this file is skipped.)
do $$ begin
  if to_regclass('storage.buckets') is null then raise notice 'storage schema not found - skipped'; return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('school-files', 'school-files', false, 1048576, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = excluded.allowed_mime_types;
  drop policy if exists "school files read" on storage.objects;
  drop policy if exists "school files write" on storage.objects;
  drop policy if exists "school files update" on storage.objects;
  execute $p$create policy "school files read" on storage.objects for select to authenticated
    using (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.mfa_ok()))$p$;
  execute $p$create policy "school files write" on storage.objects for insert to authenticated
    with check (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.has_right('registrar')))$p$;
  execute $p$create policy "school files update" on storage.objects for update to authenticated
    using (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.has_right('registrar')))$p$;
end $$;
