import { NoteAttachment, ScheduleNote } from '../types/notes';
import { useNotesStore } from '../store/notesStore';
import { getProxiedUrl } from '../api/client';
import { getLocalAttachmentBlob } from './noteFilesService';

const YANDEX_TOKEN_KEY = 'lyceum_yandex_token';
const YANDEX_USER_KEY = 'lyceum_yandex_user';
const YANDEX_SYNC_TIME_KEY = 'lyceum_yandex_last_sync';
const YANDEX_REMOTE_FILE = 'app:/lyceum_notes.json';
const YANDEX_FILES_DIR = 'app:/files';

// OAuth Client ID from oauth.yandex.ru
export const DEFAULT_YANDEX_CLIENT_ID = '2954ef8874cf4e239c98b99a2cbedf36';

export interface YandexUserState {
  token: string | null;
  username: string | null;
  lastSyncTime: number | null;
  isSyncing: boolean;
  error: string | null;
}

class YandexSyncService {
  private syncInProgress = false;
  private listeners: (() => void)[] = [];

  public getState(): YandexUserState {
    return {
      token: localStorage.getItem(YANDEX_TOKEN_KEY),
      username: localStorage.getItem(YANDEX_USER_KEY),
      lastSyncTime: localStorage.getItem(YANDEX_SYNC_TIME_KEY)
        ? parseInt(localStorage.getItem(YANDEX_SYNC_TIME_KEY)!, 10)
        : null,
      isSyncing: this.syncInProgress,
      error: null,
    };
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }

  /**
   * Starts OAuth authorization redirect
   */
  public startLogin(clientId: string = DEFAULT_YANDEX_CLIENT_ID) {
    const redirectUri = window.location.origin + window.location.pathname;
    const authUrl = `https://oauth.yandex.ru/authorize?response_type=token&client_id=${encodeURIComponent(
      clientId
    )}&redirect_uri=${encodeURIComponent(redirectUri)}`;
    window.location.href = authUrl;
  }

  /**
   * Checks URL hash for access_token on app init / redirect return
   */
  public handleAuthCallback(): boolean {
    if (typeof window === 'undefined') return false;
    const hash = window.location.hash;
    if (!hash || !hash.includes('access_token=')) return false;

    try {
      const cleanHash = hash.replace(/^#\/?/, '');
      const params = new URLSearchParams(cleanHash);
      const token = params.get('access_token');
      if (token) {
        localStorage.setItem(YANDEX_TOKEN_KEY, token);
        // Clean hash without reload and reset to home route
        const cleanUrl = window.location.origin + window.location.pathname + '#/';
        window.history.replaceState(null, '', cleanUrl);

        // Fetch user info in background
        this.fetchUserInfo(token);
        // Trigger initial sync
        setTimeout(() => this.sync(), 500);
        this.notify();
        return true;
      }
    } catch (e) {
      console.error('Failed to parse Yandex OAuth callback', e);
    }
    return false;
  }

  public async fetchUserInfo(token?: string) {
    const authToken = token || localStorage.getItem(YANDEX_TOKEN_KEY);
    if (!authToken) return;

    try {
      const res = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { Authorization: `OAuth ${authToken}` },
      });
      if (res.ok) {
        const info = await res.json();
        const displayName =
          info.display_name || info.first_name || info.default_email || 'Пользователь';
        localStorage.setItem(YANDEX_USER_KEY, displayName);
        this.notify();
      }
    } catch {
      // ignore
    }
  }

  public logout() {
    localStorage.removeItem(YANDEX_TOKEN_KEY);
    localStorage.removeItem(YANDEX_USER_KEY);
    localStorage.removeItem(YANDEX_SYNC_TIME_KEY);
    this.notify();
  }

  /**
   * Performs bidirectional sync between local notes and Yandex Disk (app:/lyceum_notes.json)
   */
  public async sync(): Promise<{ success: boolean; message?: string }> {
    const token = localStorage.getItem(YANDEX_TOKEN_KEY);
    if (!token) return { success: false, message: 'Не авторизован' };
    if (this.syncInProgress) return { success: false, message: 'Синхронизация уже идёт' };

    this.syncInProgress = true;
    this.notify();

    try {
      // 1. Fetch remote notes if file exists
      let remoteNotes: ScheduleNote[] = [];
      let fileExists = false;

      let metaRes: Response;
      try {
        metaRes = await fetch(
          `https://cloud-api.yandex.net/v1/disk/resources/download?path=${encodeURIComponent(
            YANDEX_REMOTE_FILE
          )}`,
          {
            headers: { Authorization: `OAuth ${token}` },
          }
        );
      } catch (networkErr: any) {
        // If file does not exist yet on disk or network issues
        console.warn('Yandex download check error', networkErr);
        metaRes = new Response(null, { status: 404 });
      }

      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (meta.href) {
          try {
            // Proxied through active CORS proxy to avoid Yandex downloader CORS 403
            const proxyDownloadUrl = getProxiedUrl(meta.href);
            const downloadRes = await fetch(proxyDownloadUrl);
            if (downloadRes.ok) {
              const data = await downloadRes.json();
              if (Array.isArray(data)) {
                remoteNotes = data;
                fileExists = true;
              }
            }
          } catch (dlErr) {
            console.warn('Failed to download notes via proxy:', dlErr);
          }
        }
      } else if (metaRes.status === 401) {
        this.logout();
        throw new Error('Сессия Яндекс истекла. Войдите снова.');
      }

      // 2. Merge local and remote notes
      const notesStore = useNotesStore.getState();
      const localNotes = notesStore.notes;

      const mergedMap = new Map<string, ScheduleNote>();

      // Put all remote notes first
      for (const rn of remoteNotes) {
        mergedMap.set(rn.id, rn);
      }

      // Merge local notes (latest updatedAt wins)
      for (const ln of localNotes) {
        const existing = mergedMap.get(ln.id);
        if (!existing) {
          mergedMap.set(ln.id, ln);
        } else {
          const localTime = ln.updatedAt || ln.createdAt || 0;
          const remoteTime = existing.updatedAt || existing.createdAt || 0;
          if (localTime >= remoteTime) {
            mergedMap.set(ln.id, ln);
          }
        }
      }

      // Filter out permanently deleted notes (keep soft-deleted notes for Trash)
      let permDeletedSet = new Set<string>();
      try {
        const raw = localStorage.getItem('lyceum_permanently_deleted_notes');
        if (raw) permDeletedSet = new Set(JSON.parse(raw));
      } catch {}
      const activeNotes = Array.from(mergedMap.values()).filter((n) => !permDeletedSet.has(n.id));

      // 2.5 Upload any new local attachments to Yandex Disk (app:/files/)
      const finalNotes: ScheduleNote[] = [];
      let attachmentsChanged = false;
      for (const note of activeNotes) {
        if (!note.attachments || note.attachments.length === 0) {
          finalNotes.push(note);
          continue;
        }
        const updatedAtts: NoteAttachment[] = [];
        for (const att of note.attachments) {
          if (!att.remotePath) {
            const uploadedPath = await this.uploadAttachmentIfLocal(token, att);
            if (uploadedPath) {
              attachmentsChanged = true;
              updatedAtts.push({ ...att, remotePath: uploadedPath });
              continue;
            }
          }
          updatedAtts.push(att);
        }
        finalNotes.push({ ...note, attachments: updatedAtts });
      }

      // 3. Save merged list locally
      await notesStore.setNotesDirectly(finalNotes);

      // Only upload if local had newer or different data than remote
      const remoteJson = JSON.stringify(remoteNotes);
      const finalJson = JSON.stringify(finalNotes);

      if (remoteJson !== finalJson || attachmentsChanged) {
        // Retry upload up to 3 times with exponential backoff if 423 LOCKED
        for (let attempt = 0; attempt < 3; attempt++) {
          const uploadMetaRes = await fetch(
            `https://cloud-api.yandex.net/v1/disk/resources/upload?path=${encodeURIComponent(
              YANDEX_REMOTE_FILE
            )}&overwrite=true`,
            {
              headers: { Authorization: `OAuth ${token}` },
            }
          );

          if (uploadMetaRes.status === 423) {
            // Resource is temporarily locked by previous operation, wait 1.2s and retry
            await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
            continue;
          }

          if (uploadMetaRes.ok) {
            const uploadMeta = await uploadMetaRes.json();
            if (uploadMeta.href) {
              const proxyUploadUrl = getProxiedUrl(uploadMeta.href);
              const uploadRes = await fetch(proxyUploadUrl, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: finalJson,
              });

              if (!uploadRes.ok) {
                throw new Error(`Ошибка загрузки на Яндекс Диск: ${uploadRes.status}`);
              }
            }
            break;
          }
        }
      }

      const now = Date.now();
      localStorage.setItem(YANDEX_SYNC_TIME_KEY, now.toString());
      this.syncInProgress = false;
      this.notify();
      return { success: true };
    } catch (err: any) {
      console.error('Yandex Disk sync error:', err);
      this.syncInProgress = false;
      this.notify();
      return { success: false, message: err?.message || 'Ошибка синхронизации' };
    }
  }

  private async ensureRemoteFilesDir(token: string): Promise<void> {
    try {
      await fetch(
        `https://cloud-api.yandex.net/v1/disk/resources?path=${encodeURIComponent(YANDEX_FILES_DIR)}`,
        {
          method: 'PUT',
          headers: { Authorization: `OAuth ${token}` },
        }
      );
    } catch {
      // ignore if already exists (409)
    }
  }

  private async uploadAttachmentIfLocal(
    token: string,
    att: NoteAttachment
  ): Promise<string | null> {
    try {
      const blob = await getLocalAttachmentBlob(att.id);
      if (!blob) return null;

      await this.ensureRemoteFilesDir(token);
      const safeName = att.name.replace(/[/\\?%*:|"<>]/g, '_');
      const remotePath = `${YANDEX_FILES_DIR}/${att.id}_${safeName}`;

      const uploadMetaRes = await fetch(
        `https://cloud-api.yandex.net/v1/disk/resources/upload?path=${encodeURIComponent(
          remotePath
        )}&overwrite=true`,
        {
          headers: { Authorization: `OAuth ${token}` },
        }
      );
      if (!uploadMetaRes.ok) return null;
      const uploadMeta = await uploadMetaRes.json();
      if (!uploadMeta.href) return null;

      const uploadRes = await fetch(getProxiedUrl(uploadMeta.href), {
        method: 'PUT',
        headers: { 'Content-Type': att.mimeType || 'application/octet-stream' },
        body: blob,
      });
      return uploadRes.ok ? remotePath : null;
    } catch {
      return null;
    }
  }

  public async downloadAttachmentBlob(remotePath: string): Promise<Blob | null> {
    const token = localStorage.getItem(YANDEX_TOKEN_KEY);
    if (!token || !remotePath) return null;
    try {
      const metaRes = await fetch(
        `https://cloud-api.yandex.net/v1/disk/resources/download?path=${encodeURIComponent(
          remotePath
        )}`,
        {
          headers: { Authorization: `OAuth ${token}` },
        }
      );
      if (!metaRes.ok) return null;
      const meta = await metaRes.json();
      if (!meta.href) return null;
      const dlRes = await fetch(getProxiedUrl(meta.href));
      if (!dlRes.ok) return null;
      return await dlRes.blob();
    } catch {
      return null;
    }
  }

  public isAuthorized(): boolean {
    return Boolean(localStorage.getItem(YANDEX_TOKEN_KEY));
  }

  private async publishResourceAndGetUrl(token: string, remotePath: string): Promise<string | null> {
    try {
      const pubRes = await fetch(
        `https://cloud-api.yandex.net/v1/disk/resources/publish?path=${encodeURIComponent(remotePath)}`,
        {
          method: 'PUT',
          headers: { Authorization: `OAuth ${token}` },
        }
      );
      if (!pubRes.ok && pubRes.status !== 200 && pubRes.status !== 202) {
        return null;
      }

      const metaRes = await fetch(
        `https://cloud-api.yandex.net/v1/disk/resources?path=${encodeURIComponent(
          remotePath
        )}&fields=public_url,public_key`,
        {
          headers: { Authorization: `OAuth ${token}` },
        }
      );
      if (!metaRes.ok) return null;
      const meta = await metaRes.json();
      return meta.public_url || null;
    } catch {
      return null;
    }
  }

  public async prepareNoteForClassShare(
    note: ScheduleNote
  ): Promise<{ note: ScheduleNote; publicUrls: Record<string, string> }> {
    const token = localStorage.getItem(YANDEX_TOKEN_KEY);
    if (!token) {
      throw new Error('Войдите в Яндекс.Диск, чтобы поделиться');
    }

    const atts = note.attachments || [];
    const publicUrls: Record<string, string> = {};
    const updatedAtts: NoteAttachment[] = [];
    let changed = false;

    for (const att of atts) {
      let remotePath = att.remotePath || null;
      if (!remotePath) {
        remotePath = await this.uploadAttachmentIfLocal(token, att);
        if (remotePath) {
          changed = true;
        }
      }
      if (!remotePath) {
        throw new Error(`Не удалось загрузить файл «${att.name}» на Яндекс.Диск`);
      }

      const pubUrl = await this.publishResourceAndGetUrl(token, remotePath);
      if (!pubUrl) {
        throw new Error(`Не удалось сделать файл «${att.name}» публичным на Яндекс.Диске`);
      }
      publicUrls[att.id] = pubUrl;
      updatedAtts.push({ ...att, remotePath });
    }

    const finalNote: ScheduleNote = { ...note, attachments: updatedAtts };
    if (changed) {
      await useNotesStore.getState().updateNote(finalNote);
    }
    return { note: finalNote, publicUrls };
  }

  public async downloadPublicAttachmentBlob(publicUrl: string): Promise<Blob | null> {
    try {
      const metaRes = await fetch(
        `https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=${encodeURIComponent(
          publicUrl
        )}`
      );
      if (!metaRes.ok) return null;
      const meta = await metaRes.json();
      if (!meta.href) return null;
      const dlRes = await fetch(getProxiedUrl(meta.href));
      if (!dlRes.ok) return null;
      return await dlRes.blob();
    } catch {
      return null;
    }
  }
}

export const yandexSyncService = new YandexSyncService();
