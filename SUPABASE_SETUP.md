# Supabase 저장소(과목/전략/기록) 설정

이 앱은 로그인한 사용자(`auth.uid()`) 기준으로 아래 4개 테이블에 데이터를 저장합니다.

- `subjects`: 과목
- `subject_strategies`: 과목별 전략(단계)
- `exam_records`: 시험 세션 기록
- `exam_record_stages`: 기록의 단계별 결과
- `chat_sessions`: 챗봇 세션 메타
- `chat_messages`: 세션별 메시지
- `chat_bookmarks`: 메시지 북마크

## 1) SQL 실행

Supabase 대시보드 → 해당 프로젝트 → **SQL Editor**에서 아래 SQL을 그대로 실행하세요.

```sql
-- Extensions (gen_random_uuid)
create extension if not exists pgcrypto;

-- SUBJECTS
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null,
  start_hour int not null,
  start_minute int not null,
  duration_min int not null,
  color text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subjects_user_id_idx on public.subjects(user_id);

-- STRATEGIES
create table if not exists public.subject_strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  sort_order int not null default 0,
  label text not null,
  minutes int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subject_strategies_user_id_idx on public.subject_strategies(user_id);
create index if not exists subject_strategies_subject_id_idx on public.subject_strategies(subject_id);

-- RECORDS
create table if not exists public.exam_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid references public.subjects (id) on delete set null,
  subject_label text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  planned_minutes int not null,
  spent_seconds int not null,
  status text not null check (status in ('completed','stopped')),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists exam_records_user_id_idx on public.exam_records(user_id);
create index if not exists exam_records_subject_id_idx on public.exam_records(subject_id);

-- RECORD STAGES
create table if not exists public.exam_record_stages (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.exam_records (id) on delete cascade,
  sort_order int not null default 0,
  label text not null,
  planned_minutes int not null,
  actual_seconds int not null,
  status text not null check (status in ('completed','partial'))
);

create index if not exists exam_record_stages_record_id_idx on public.exam_record_stages(record_id);

-- Updated_at trigger
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists set_subjects_updated_at on public.subjects;
create trigger set_subjects_updated_at
before update on public.subjects
for each row execute function public.set_updated_at();

drop trigger if exists set_subject_strategies_updated_at on public.subject_strategies;
create trigger set_subject_strategies_updated_at
before update on public.subject_strategies
for each row execute function public.set_updated_at();

-- RLS
alter table public.subjects enable row level security;
alter table public.subject_strategies enable row level security;
alter table public.exam_records enable row level security;
alter table public.exam_record_stages enable row level security;

-- subjects policies
drop policy if exists "subjects_select_own" on public.subjects;
create policy "subjects_select_own" on public.subjects
for select using (auth.uid() = user_id);

drop policy if exists "subjects_insert_own" on public.subjects;
create policy "subjects_insert_own" on public.subjects
for insert with check (auth.uid() = user_id);

drop policy if exists "subjects_update_own" on public.subjects;
create policy "subjects_update_own" on public.subjects
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "subjects_delete_own" on public.subjects;
create policy "subjects_delete_own" on public.subjects
for delete using (auth.uid() = user_id);

-- subject_strategies policies
drop policy if exists "strategies_select_own" on public.subject_strategies;
create policy "strategies_select_own" on public.subject_strategies
for select using (auth.uid() = user_id);

drop policy if exists "strategies_insert_own" on public.subject_strategies;
create policy "strategies_insert_own" on public.subject_strategies
for insert with check (auth.uid() = user_id);

drop policy if exists "strategies_update_own" on public.subject_strategies;
create policy "strategies_update_own" on public.subject_strategies
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "strategies_delete_own" on public.subject_strategies;
create policy "strategies_delete_own" on public.subject_strategies
for delete using (auth.uid() = user_id);

-- exam_records policies
drop policy if exists "records_select_own" on public.exam_records;
create policy "records_select_own" on public.exam_records
for select using (auth.uid() = user_id);

drop policy if exists "records_insert_own" on public.exam_records;
create policy "records_insert_own" on public.exam_records
for insert with check (auth.uid() = user_id);

drop policy if exists "records_update_own" on public.exam_records;
create policy "records_update_own" on public.exam_records
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "records_delete_own" on public.exam_records;
create policy "records_delete_own" on public.exam_records
for delete using (auth.uid() = user_id);

-- exam_record_stages policies (record_id로 소유권을 간접 확인)
drop policy if exists "record_stages_select_own" on public.exam_record_stages;
create policy "record_stages_select_own" on public.exam_record_stages
for select using (
  exists (
    select 1 from public.exam_records r
    where r.id = exam_record_stages.record_id and r.user_id = auth.uid()
  )
);

drop policy if exists "record_stages_insert_own" on public.exam_record_stages;
create policy "record_stages_insert_own" on public.exam_record_stages
for insert with check (
  exists (
    select 1 from public.exam_records r
    where r.id = exam_record_stages.record_id and r.user_id = auth.uid()
  )
);

drop policy if exists "record_stages_update_own" on public.exam_record_stages;
create policy "record_stages_update_own" on public.exam_record_stages
for update using (
  exists (
    select 1 from public.exam_records r
    where r.id = exam_record_stages.record_id and r.user_id = auth.uid()
  )
);

drop policy if exists "record_stages_delete_own" on public.exam_record_stages;
create policy "record_stages_delete_own" on public.exam_record_stages
for delete using (
  exists (
    select 1 from public.exam_records r
    where r.id = exam_record_stages.record_id and r.user_id = auth.uid()
  )
);

-- CHAT SESSIONS
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  filters jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists chat_sessions_user_id_idx on public.chat_sessions(user_id);

drop policy if exists "chat_sessions_select_own" on public.chat_sessions;
create policy "chat_sessions_select_own" on public.chat_sessions
for select using (auth.uid() = user_id);

drop policy if exists "chat_sessions_insert_own" on public.chat_sessions;
create policy "chat_sessions_insert_own" on public.chat_sessions
for insert with check (auth.uid() = user_id);

drop policy if exists "chat_sessions_update_own" on public.chat_sessions;
create policy "chat_sessions_update_own" on public.chat_sessions
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "chat_sessions_delete_own" on public.chat_sessions;
create policy "chat_sessions_delete_own" on public.chat_sessions
for delete using (auth.uid() = user_id);

-- CHAT MESSAGES
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  role text not null check (role in ('user','model')),
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_session_id_idx on public.chat_messages(session_id);

drop policy if exists "chat_messages_select_own" on public.chat_messages;
create policy "chat_messages_select_own" on public.chat_messages
for select using (
  exists (select 1 from public.chat_sessions s where s.id = chat_messages.session_id and s.user_id = auth.uid())
);

drop policy if exists "chat_messages_insert_own" on public.chat_messages;
create policy "chat_messages_insert_own" on public.chat_messages
for insert with check (
  exists (select 1 from public.chat_sessions s where s.id = chat_messages.session_id and s.user_id = auth.uid())
);

drop policy if exists "chat_messages_delete_own" on public.chat_messages;
create policy "chat_messages_delete_own" on public.chat_messages
for delete using (
  exists (select 1 from public.chat_sessions s where s.id = chat_messages.session_id and s.user_id = auth.uid())
);

-- CHAT BOOKMARKS
create table if not exists public.chat_bookmarks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade
);
create index if not exists chat_bookmarks_session_id_idx on public.chat_bookmarks(session_id);
create index if not exists chat_bookmarks_message_id_idx on public.chat_bookmarks(message_id);

drop policy if exists "chat_bookmarks_select_own" on public.chat_bookmarks;
create policy "chat_bookmarks_select_own" on public.chat_bookmarks
for select using (
  exists (select 1 from public.chat_sessions s where s.id = chat_bookmarks.session_id and s.user_id = auth.uid())
);

drop policy if exists "chat_bookmarks_insert_own" on public.chat_bookmarks;
create policy "chat_bookmarks_insert_own" on public.chat_bookmarks
for insert with check (
  exists (select 1 from public.chat_sessions s where s.id = chat_bookmarks.session_id and s.user_id = auth.uid())
);

drop policy if exists "chat_bookmarks_delete_own" on public.chat_bookmarks;
create policy "chat_bookmarks_delete_own" on public.chat_bookmarks
for delete using (
  exists (select 1 from public.chat_sessions s where s.id = chat_bookmarks.session_id and s.user_id = auth.uid())
);
```

## 2) 앱에서 기대하는 동작

- 로그인한 사용자별로 과목/전략/기록을 로드합니다.
- 과목 추가/전략 저장/기록 저장 시 Supabase에 즉시 저장합니다.
