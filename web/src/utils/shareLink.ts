import { ScheduleNote, SlotType } from '../types/notes';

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

export function buildShareMessage(note: ScheduleNote): { url: string; text: string } {
  const code = encodeSharedNote(note);
  const url = `https://magmaxy.github.io/ScheduleXY/#/s/${code}`;
  const kind = note.type === 'homework' ? '📚 ДЗ' : '📝 Заметка';
  const subj = note.subject ? ` · ${note.subject}` : '';
  const datePart = note.date ? note.date.split('-').reverse().slice(0, 2).join('.') : '';
  const lessonPart = note.lessonNum ? ` · ${note.lessonNum} ур.` : '';
  const header = `${kind}${subj} (${note.targetName} · ${datePart}${lessonPart})`;
  const text = `${header}\n${note.text}\n➕ Добавить в ScheduleXY: ${url}`;
  return { url, text };
}

export async function shareNoteViaSystem(note: ScheduleNote): Promise<'shared' | 'copied'> {
  const { text } = buildShareMessage(note);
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
