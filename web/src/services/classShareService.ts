import { NoteAttachment, ScheduleNote } from '../types/notes';
import { useNotesStore } from '../store/notesStore';
import { saveLocalAttachmentBlob, generateAttachmentId } from './noteFilesService';
import { yandexSyncService } from './yandexSync';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://grpsolitkhqzdmrswmfl.supabase.co';
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdycHNvbGl0a2hxemRtcnN3bWZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMDU2MjEsImV4cCI6MjExMTg4MTYyMX0.CAoi2I_OeOwEVzKggI1rm9TIYZkDitiDXF1-JhsRbQo';

const IMPORTED_IDS_KEY = 'lyceum_imported_shared_ids';
const MOODLE_SESSION_KEY = 'lyceum_moodle_session';
const TTL_MS = 21 * 24 * 60 * 60 * 1000; // 3 weeks

export interface MoodleSession {
  token: string;
  class_name: string;
  app_role: 'student' | 'teacher';
  full_name: string;
  expires_at: number;
}

export function getMoodleSession(): MoodleSession | null {
  try {
    const raw = localStorage.getItem(MOODLE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MoodleSession;
    if (!parsed?.token || !parsed?.expires_at || parsed.expires_at <= Date.now()) {
      localStorage.removeItem(MOODLE_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isMoodleAuthenticated(): boolean {
  return Boolean(getMoodleSession());
}

export function canShareToClass(targetClass: string): boolean {
  const session = getMoodleSession();
  if (!session) return false;
  if (session.app_role === 'teacher') return true;
  return Boolean(
    session.class_name &&
      session.class_name.toLowerCase() === targetClass.trim().toLowerCase()
  );
}

export function logoutMoodle(): void {
  localStorage.removeItem(MOODLE_SESSION_KEY);
}

export async function loginWithMoodle(
  username: string,
  password: string
): Promise<MoodleSession> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase не настроен');
  }
  const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/functions/v1/moodle-auth`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username: username.trim(), password }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.token) {
    throw new Error(data?.error || `Ошибка входа в СДО (HTTP ${res.status})`);
  }

  const session: MoodleSession = {
    token: data.token,
    class_name: data.class_name || '',
    app_role: data.app_role === 'teacher' ? 'teacher' : 'student',
    full_name: data.full_name || username.trim(),
    expires_at: data.expires_at || Date.now() + 30 * 24 * 60 * 60 * 1000,
  };
  localStorage.setItem(MOODLE_SESSION_KEY, JSON.stringify(session));
  return session;
}

export function isSupabaseConfigured(): boolean {
  return (
    !SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
    !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY') &&
    SUPABASE_URL.startsWith('https://')
  );
}

export interface SharedAttachmentDto {
  id: string;
  name: string;
  mime_type: string;
  size: number;
  remote_path?: string | null;
  public_url?: string | null;
}

export interface SharedClassNoteDto {
  id?: string;
  source_note_id: string;
  class_name: string;
  note_type: 'homework' | 'note';
  subject?: string | null;
  subgroup?: number | null;
  note_date: string;
  slot_type: 'before_lessons' | 'lesson' | 'after_lessons' | 'day_note';
  lesson_num?: number | null;
  text: string;
  attachments?: SharedAttachmentDto[];
  author_name?: string | null;
  created_at?: string;
  expires_at?: string;
}

function getImportedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(IMPORTED_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function markImportedIds(ids: string[]): void {
  if (ids.length === 0) return;
  const set = getImportedIds();
  ids.forEach((id) => set.add(id));
  const arr = Array.from(set).slice(-500);
  localStorage.setItem(IMPORTED_IDS_KEY, JSON.stringify(arr));
}

export async function shareNoteWithClass(note: ScheduleNote): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('База данных Supabase не настроена (укажите VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY)');
  }
  if (!yandexSyncService.isAuthorized()) {
    throw new Error('Поделиться можно только при включённой синхронизации с Яндекс.Диском');
  }
  const moodleSession = getMoodleSession();
  if (!moodleSession) {
    throw new Error('Войдите через СДО (Moodle), чтобы отправлять записи классу');
  }
  if (!canShareToClass(note.targetName)) {
    throw new Error(`Вы можете делиться ДЗ только со своим классом (${moodleSession.class_name || 'не определён'})`);
  }

  const { note: preparedNote, publicUrls } = await yandexSyncService.prepareNoteForClassShare(note);
  const yandexState = yandexSyncService.getState();

  const sharedAttachments: SharedAttachmentDto[] = (preparedNote.attachments || []).map((att) => ({
    id: att.id,
    name: att.name,
    mime_type: att.mimeType || 'application/octet-stream',
    size: att.size || 0,
    remote_path: att.remotePath || null,
    public_url: publicUrls[att.id] || null,
  }));

  const payload = {
    source_note_id: preparedNote.id,
    class_name: preparedNote.targetName,
    note_type: preparedNote.type,
    subject: preparedNote.subject || null,
    subgroup: preparedNote.subgroup ?? null,
    note_date: preparedNote.date,
    slot_type: preparedNote.slotType || 'lesson',
    lesson_num: preparedNote.lessonNum ?? null,
    text: preparedNote.text,
    attachments: sharedAttachments,
    author_name: moodleSession.full_name || yandexState.username || null,
    expires_at: new Date(Date.now() + TTL_MS).toISOString(),
  };

  const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  const res = await fetch(
    `${baseUrl}/rest/v1/shared_notes?on_conflict=class_name,source_note_id`,
    {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${moodleSession.token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Ошибка публикации в БД (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  markImportedIds([preparedNote.id]);
}

export async function fetchNewNotesForClass(className: string): Promise<SharedClassNoteDto[]> {
  if (!isSupabaseConfigured()) {
    throw new Error('База данных Supabase не настроена (укажите VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY)');
  }

  const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  const url =
    `${baseUrl}/rest/v1/shared_notes` +
    `?class_name=eq.${encodeURIComponent(className)}` +
    `&expires_at=gt.${encodeURIComponent(nowIso)}` +
    `&order=created_at.desc` +
    `&limit=100`;

  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Ошибка загрузки из БД (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const allRemote: SharedClassNoteDto[] = await res.json();
  const localNotes = useNotesStore.getState().notes;
  const existingIds = new Set(localNotes.filter((n) => !n.deleted && !n.deletedAt).map((n) => n.id));
  const importedIds = getImportedIds();

  return allRemote.filter(
    (item) =>
      Boolean(item.source_note_id) &&
      !existingIds.has(item.source_note_id) &&
      !importedIds.has(item.source_note_id)
  );
}

export async function importSharedNotes(items: SharedClassNoteDto[]): Promise<number> {
  if (items.length === 0) return 0;

  const notesStore = useNotesStore.getState();
  const currentNotes = [...notesStore.notes];
  const newlyImportedIds: string[] = [];
  const now = Date.now();

  for (const item of items) {
    const downloadedAttachments: NoteAttachment[] = [];
    for (const att of item.attachments || []) {
      const attId = att.id || generateAttachmentId();
      if (att.public_url) {
        const blob = await yandexSyncService.downloadPublicAttachmentBlob(att.public_url);
        if (blob) {
          await saveLocalAttachmentBlob(attId, blob);
        }
      }
      downloadedAttachments.push({
        id: attId,
        name: att.name,
        mimeType: att.mime_type || 'application/octet-stream',
        size: att.size || 0,
        remotePath: undefined, // Will upload to personal Yandex Disk on sync if enabled
        createdAt: now,
      });
    }

    const noteId = item.source_note_id || generateAttachmentId();
    const newNote: ScheduleNote = {
      id: noteId,
      targetName: item.class_name,
      type: item.note_type === 'note' ? 'note' : 'homework',
      subject: item.subject || undefined,
      subgroup: item.subgroup ?? undefined,
      date: item.note_date,
      slotType: item.slot_type || 'lesson',
      lessonNum: item.lesson_num ?? undefined,
      text: item.text,
      attachments: downloadedAttachments,
      isCompleted: false,
      createdAt: now,
      updatedAt: now,
    };

    const existingIdx = currentNotes.findIndex((n) => n.id === noteId);
    if (existingIdx >= 0) {
      currentNotes[existingIdx] = newNote;
    } else {
      currentNotes.push(newNote);
    }

    if (item.source_note_id) {
      newlyImportedIds.push(item.source_note_id);
    }
  }

  await notesStore.setNotesDirectly(currentNotes);
  markImportedIds(newlyImportedIds);

  if (yandexSyncService.isAuthorized()) {
    await yandexSyncService.sync();
  }

  return items.length;
}
