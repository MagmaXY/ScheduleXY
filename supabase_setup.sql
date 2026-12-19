-- ScheduleXY: Free Class Notes & Homework Sharing (Supabase)
-- 1. Create table with 3-week TTL (expires_at)
CREATE TABLE IF NOT EXISTS public.shared_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_note_id text NOT NULL,
  class_name text NOT NULL,
  note_type text NOT NULL CHECK (note_type IN ('homework', 'note')),
  subject text,
  subgroup integer,
  note_date text NOT NULL,
  slot_type text NOT NULL DEFAULT 'lesson',
  lesson_num integer,
  text text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  author_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '21 days'),
  CONSTRAINT shared_notes_class_source_unique UNIQUE (class_name, source_note_id)
);

-- Index for fast class queries and TTL cleanup
CREATE INDEX IF NOT EXISTS idx_shared_notes_class_expires
  ON public.shared_notes (class_name, expires_at DESC);

-- 2. Grant table privileges & enable Row Level Security (RLS)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shared_notes TO anon, authenticated;

ALTER TABLE public.shared_notes ENABLE ROW LEVEL SECURITY;

-- Allow anyone with the anon key to read non-expired notes
DROP POLICY IF EXISTS "Allow public read non-expired" ON public.shared_notes;
CREATE POLICY "Allow public read non-expired"
  ON public.shared_notes
  FOR SELECT
  TO anon, authenticated
  USING (expires_at > now());

-- Allow insert for anon & authenticated
DROP POLICY IF EXISTS "Allow public insert" ON public.shared_notes;
DROP POLICY IF EXISTS "Allow moodle class insert" ON public.shared_notes;
CREATE POLICY "Allow public insert"
  ON public.shared_notes
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- Allow upsert (UPDATE on conflict) for anon & authenticated
DROP POLICY IF EXISTS "Allow public update" ON public.shared_notes;
DROP POLICY IF EXISTS "Allow moodle class update" ON public.shared_notes;
CREATE POLICY "Allow public update"
  ON public.shared_notes
  FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- 3. Automatic cleanup of expired notes (3 weeks)
-- Option A: Trigger that cleans expired rows on every new insert (works without pg_cron)
CREATE OR REPLACE FUNCTION public.cleanup_expired_shared_notes()
RETURNS trigger AS $$
BEGIN
  DELETE FROM public.shared_notes WHERE expires_at < now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_cleanup_expired_shared_notes ON public.shared_notes;
CREATE TRIGGER trg_cleanup_expired_shared_notes
  AFTER INSERT ON public.shared_notes
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.cleanup_expired_shared_notes();

-- Option B (Optional): Daily pg_cron job at 03:00 UTC
-- Enable pg_cron in Supabase Dashboard -> Database -> Extensions first, then run:
-- SELECT cron.schedule(
--   'cleanup-shared-notes-daily',
--   '0 3 * * *',
--   $$DELETE FROM public.shared_notes WHERE expires_at < now();$$
-- );

-- ============================================================
-- Shared Note Groups (rooms by 6-char invite code)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.note_groups (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_code TEXT NOT NULL REFERENCES public.note_groups(code) ON DELETE CASCADE,
  source_note_id TEXT NOT NULL,
  class_name TEXT NOT NULL DEFAULT '',
  note_type TEXT NOT NULL DEFAULT 'homework',
  subject TEXT,
  subgroup INT,
  note_date TEXT NOT NULL,
  slot_type TEXT NOT NULL DEFAULT 'lesson',
  lesson_num INT,
  text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_code, source_note_id)
);

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT ON public.note_groups TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.group_notes TO anon, authenticated;

ALTER TABLE public.note_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_notes ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'note_groups' AND policyname = 'Public read note_groups') THEN
    CREATE POLICY "Public read note_groups" ON public.note_groups FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'note_groups' AND policyname = 'Public insert note_groups') THEN
    CREATE POLICY "Public insert note_groups" ON public.note_groups FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'group_notes' AND policyname = 'Public read group_notes') THEN
    CREATE POLICY "Public read group_notes" ON public.group_notes FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'group_notes' AND policyname = 'Public insert group_notes') THEN
    CREATE POLICY "Public insert group_notes" ON public.group_notes FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'group_notes' AND policyname = 'Public update group_notes') THEN
    CREATE POLICY "Public update group_notes" ON public.group_notes FOR UPDATE USING (true);
  END IF;
END $$;
