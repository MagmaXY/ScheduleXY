import { ScheduleNote } from '../types/notes';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './classShareService';

const GROUP_CODE_KEY = 'lyceum_note_group_code';
const IMPORTED_GROUP_IDS_KEY = 'lyceum_imported_group_note_ids';

export interface GroupNoteDto {
  id: string;
  group_code: string;
  source_note_id: string;
  class_name: string;
  note_type: 'homework' | 'note';
  subject?: string | null;
  subgroup?: number | null;
  note_date: string;
  slot_type: 'before_lessons' | 'lesson' | 'after_lessons' | 'day_note';
  lesson_num?: number | null;
  text: string;
}

function getSupabaseConfig(): { url: string; key: string } {
  return {
    url: SUPABASE_URL,
    key: SUPABASE_ANON_KEY,
  };
}

export function getSavedGroupCode(): string | null {
  try {
    return localStorage.getItem(GROUP_CODE_KEY);
  } catch {
    return null;
  }
}

export function setSavedGroupCode(code: string | null): void {
  try {
    if (code) {
      localStorage.setItem(GROUP_CODE_KEY, code.trim().toUpperCase());
    } else {
      localStorage.removeItem(GROUP_CODE_KEY);
    }
  } catch {}
}

function generateGroupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export async function createNoteGroup(name: string): Promise<string | null> {
  const { url, key } = getSupabaseConfig();
  if (!key) return null;
  const code = generateGroupCode();
  try {
    const res = await fetch(`${url}/rest/v1/note_groups`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ code, name }),
    });
    if (res.ok) {
      setSavedGroupCode(code);
      return code;
    }
  } catch {}
  return null;
}

export async function joinNoteGroup(code: string): Promise<{ ok: boolean; name?: string; error?: string }> {
  const clean = code.trim().toUpperCase();
  if (!clean) return { ok: false, error: 'Введите код группы' };
  const { url, key } = getSupabaseConfig();
  if (!key) return { ok: false, error: 'Supabase не настроен' };
  try {
    const res = await fetch(`${url}/rest/v1/note_groups?code=eq.${encodeURIComponent(clean)}&select=code,name`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });
    if (!res.ok) return { ok: false, error: 'Ошибка соединения' };
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: false, error: 'Группа с таким кодом не найдена' };
    }
    setSavedGroupCode(clean);
    return { ok: true, name: rows[0].name };
  } catch {
    return { ok: false, error: 'Ошибка сети' };
  }
}

export async function shareNoteToGroup(groupCode: string, note: ScheduleNote): Promise<boolean> {
  const { url, key } = getSupabaseConfig();
  if (!key) return false;
  try {
    const res = await fetch(`${url}/rest/v1/group_notes?on_conflict=group_code,source_note_id`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        group_code: groupCode.trim().toUpperCase(),
        source_note_id: note.id,
        class_name: note.targetName,
        note_type: note.type,
        subject: note.subject || null,
        subgroup: note.subgroup || null,
        note_date: note.date,
        slot_type: note.slotType,
        lesson_num: note.lessonNum || null,
        text: note.text,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function getImportedGroupNoteIds(): Set<string> {
  try {
    const raw = localStorage.getItem(IMPORTED_GROUP_IDS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function markGroupNotesImported(ids: string[]): void {
  try {
    const cur = getImportedGroupNoteIds();
    ids.forEach((id) => cur.add(id));
    localStorage.setItem(IMPORTED_GROUP_IDS_KEY, JSON.stringify(Array.from(cur).slice(-500)));
  } catch {}
}

export async function fetchNewGroupNotes(groupCode: string, localNoteIds: Set<string>): Promise<GroupNoteDto[]> {
  const { url, key } = getSupabaseConfig();
  if (!key) return [];
  try {
    const res = await fetch(
      `${url}/rest/v1/group_notes?group_code=eq.${encodeURIComponent(groupCode.trim().toUpperCase())}&select=*&order=created_at.desc&limit=50`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      }
    );
    if (!res.ok) return [];
    const rows: GroupNoteDto[] = await res.json();
    const imported = getImportedGroupNoteIds();
    return rows.filter((r) => !imported.has(r.source_note_id) && !localNoteIds.has(r.source_note_id));
  } catch {
    return [];
  }
}
