import { del, get, set } from 'idb-keyval';
import { NoteAttachment } from '../types/notes';

const FILE_KEY_PREFIX = 'lyceum_note_file_';

interface StoredFileRecord {
  buffer: ArrayBuffer;
  mimeType: string;
}

export function generateAttachmentId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // ignore
  }
  return `att_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export async function saveLocalAttachmentBlob(id: string, blob: Blob): Promise<void> {
  const buffer = await blob.arrayBuffer();
  const record: StoredFileRecord = {
    buffer,
    mimeType: blob.type || 'application/octet-stream',
  };
  await set(`${FILE_KEY_PREFIX}${id}`, record);
}

export async function getLocalAttachmentBlob(id: string): Promise<Blob | null> {
  const record = await get<StoredFileRecord | Blob>(`${FILE_KEY_PREFIX}${id}`);
  if (!record) return null;
  if (record instanceof Blob) return record;
  return new Blob([record.buffer], {
    type: record.mimeType || 'application/octet-stream',
  });
}

export async function deleteLocalAttachmentBlob(id: string): Promise<void> {
  await del(`${FILE_KEY_PREFIX}${id}`);
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'file';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function downloadAttachment(
  att: NoteAttachment,
  remoteFetcher?: (remotePath: string) => Promise<Blob | null>
): Promise<boolean> {
  let blob = await getLocalAttachmentBlob(att.id);
  if (!blob && att.remotePath && remoteFetcher) {
    blob = await remoteFetcher(att.remotePath);
    if (blob) {
      await saveLocalAttachmentBlob(att.id, blob);
    }
  }
  if (!blob) return false;
  triggerBrowserDownload(blob, att.name);
  return true;
}
