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
