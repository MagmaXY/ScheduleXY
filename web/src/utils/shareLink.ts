import { ScheduleNote, SlotType } from '../types/notes';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../services/classShareService';

export interface SharedNotePayload {
  t: string; // targetName (e.g. 10-3)
  tp: 'homework' | 'note';
  s?: string; // subject
  sg?: number; // subgroup
  d: string; // date YYYY-MM-DD
  st: SlotType;
  ln?: number; // lessonNum
  txt: string; // text
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(norm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeSharedNote(note: ScheduleNote): string {
  const payload: SharedNotePayload = {
    t: note.targetName,
    tp: note.type,
    s: note.subject || undefined,
    sg: note.subgroup || undefined,
    d: note.date,
    st: note.slotType,
    ln: note.lessonNum || undefined,
    txt: note.text,
  };
  return toBase64Url(JSON.stringify(payload));
}

export function decodeSharedNote(encoded: string): SharedNotePayload | null {
  try {
    const json = fromBase64Url(encoded.trim());
    const obj = JSON.parse(json) as SharedNotePayload;
    if (!obj || !obj.t || !obj.d || typeof obj.txt !== 'string') return null;
    return obj;
  } catch {
    return null;
  }
}

function uuidToShort(uuid: string): string {
  const hex = uuid.replace(/-/g, '');
  if (hex.length !== 32) return uuid;
  let bin = '';
  for (let i = 0; i < 32; i += 2) {
    bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function shortToUuid(short: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(short)) {
    return short;
  }
  try {
    const pad = short.length % 4 === 0 ? '' : '='.repeat(4 - (short.length % 4));
    const bin = atob(short.replace(/-/g, '+').replace(/_/g, '/') + pad);
    if (bin.length !== 16) return short;
    let hex = '';
    for (let i = 0; i < 16; i++) {
      hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } catch {
    return short;
  }
}

function generateShortCode(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildShareMessage(note: ScheduleNote, shortId?: string, showSubgroup = true): { url: string; text: string } {
  const code = shortId || encodeSharedNote(note);
  const url = `https://magmaxy.github.io/ScheduleXY/#/s/${code}`;
  const datePart = note.date ? note.date.split('-').reverse().slice(0, 2).join('.') : '';
  const lessonPart = note.lessonNum ? `, ${note.lessonNum} ур.` : '';
  const meta = `(${datePart}${lessonPart} · ${note.targetName})`;

  let header = '';
  if (note.type === 'homework') {
    const subj = note.subject || 'ДЗ';
    const sg = showSubgroup && note.subgroup ? ` · ${note.subgroup} гр.` : '';
    header = `📚 ${subj}${sg} ${meta}`;
  } else {
    const slotLabel =
      note.slotType === 'before_lessons'
        ? 'До уроков'
        : note.slotType === 'after_lessons'
        ? 'После уроков'
        : note.lessonNum
        ? `${note.lessonNum} ур.`
        : 'Заметка';
    const noteMeta = `(${datePart} · ${note.targetName})`;
    header = `📝 ${slotLabel} ${noteMeta}`;
  }

  const text = `${header}\n${note.text}\n\n#ScheduleXY\n${url}`;
  return { url, text };
}

async function trySaveToSupabase(note: ScheduleNote): Promise<string | undefined> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const params = new URLSearchParams({
      class_name: `eq.${note.targetName}`,
      note_type: `eq.${note.type}`,
      note_date: `eq.${note.date}`,
      slot_type: `eq.${note.slotType}`,
      text: `eq.${note.text}`,
      subject: note.subject ? `eq.${note.subject}` : 'is.null',
      subgroup: note.subgroup != null ? `eq.${note.subgroup}` : 'is.null',
      lesson_num: note.lessonNum != null ? `eq.${note.lessonNum}` : 'is.null',
      select: 'short_code,id',
      limit: '1',
    });
    const checkRes = await fetch(`${SUPABASE_URL}/rest/v1/shared_notes?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    if (checkRes.ok) {
      const existing = await checkRes.json();
      if (Array.isArray(existing) && existing[0]) {
        clearTimeout(timer);
        return String(existing[0].short_code || existing[0].id);
      }
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/shared_notes?on_conflict=class_name,source_note_id`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify({
        source_note_id: note.id,
        short_code: generateShortCode(),
        class_name: note.targetName,
        note_type: note.type,
        subject: note.subject || null,
        subgroup: note.subgroup || null,
        note_date: note.date,
        slot_type: note.slotType,
        lesson_num: note.lessonNum || null,
        text: note.text,
        attachments: [],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return undefined;
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0]) {
      return String(rows[0].short_code || rows[0].id);
    }
  } catch {
    // Fallback to inline Base64
  }
  return undefined;
}

export async function resolveSharedNote(code: string): Promise<SharedNotePayload | null> {
  const inline = decodeSharedNote(code);
  if (inline) return inline;
  try {
    const trimmed = code.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const query = isUuid
      ? `id=eq.${encodeURIComponent(trimmed)}`
      : trimmed.length <= 12
      ? `short_code=eq.${encodeURIComponent(trimmed)}`
      : `id=eq.${encodeURIComponent(shortToUuid(trimmed))}`;
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/shared_notes?${query}&select=*`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return null;
    return {
      t: row.class_name,
      tp: row.note_type === 'note' ? 'note' : 'homework',
      s: row.subject || undefined,
      sg: row.subgroup || undefined,
      d: row.note_date,
      st: (row.slot_type as SlotType) || 'lesson',
      ln: row.lesson_num || undefined,
      txt: row.text,
    };
  } catch {
    return null;
  }
}

export async function shareNoteViaSystem(note: ScheduleNote, showSubgroup = true): Promise<'shared' | 'copied'> {
  const shortId = await trySaveToSupabase(note);
  const { text } = buildShareMessage(note, shortId, showSubgroup);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'ScheduleXY', text });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'shared';
    }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
