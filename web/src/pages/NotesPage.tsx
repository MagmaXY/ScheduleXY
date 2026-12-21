import React, { useState, useEffect } from 'react';
import { useNotesStore } from '../store/notesStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { useScheduleStore } from '../store/scheduleStore';
import { TargetSelector } from '../components/schedule/TargetSelector';
import { NoteEditDialog } from '../components/notes/NoteEditDialog';
import { LinkifiedText } from '../components/common/LinkifiedText';
import { Plus, Check, Edit3, Trash2, Clock, Paperclip, Download, Search, X, Share2, RotateCcw, Users, Copy } from 'lucide-react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { shareNoteViaSystem, resolveSharedNote } from '../utils/shareLink';
import { ScheduleNote } from '../types/notes';
import { downloadAttachment, formatFileSize } from '../services/noteFilesService';
import { yandexSyncService } from '../services/yandexSync';
import {
  shareNoteWithClass,
  fetchNewNotesForClass,
  importSharedNotes,
  SharedClassNoteDto,
  isMoodleAuthenticated,
  canShareToClass,
  getMoodleSession,
  loginWithMoodle,
} from '../services/classShareService';
import {
  getSavedGroupCode,
  setSavedGroupCode,
  createNoteGroup,
  joinNoteGroup,
  shareNoteToGroup,
  fetchNewGroupNotes,
  markGroupNotesImported,
  GroupNoteDto,
} from '../services/groupShareService';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { toLocalDateIso } from '../utils/dateUtils';
import { resolveScheduleWeekOffset } from '../utils/scheduleNav';
import {
  findNextLessonInCurrentWeek,
  resolvePendingTransfers,
  checkAndRelocateCancelledHomework,
} from '../utils/notesLessonHelper';

type FilterType = 'all' | 'homework' | 'note' | 'debts' | 'trash';

export const NotesPage: React.FC = () => {
  const targetName = usePreferencesStore((s) => s.targetName);
  const targetType = usePreferencesStore((s) => s.targetType);
  const loadSchedule = useScheduleStore((s) => s.loadSchedule);
  const archiveWeeksList = useScheduleStore((s) => s.archiveWeeksList);
  const setSelectedDayIndex = useScheduleStore((s) => s.setSelectedDayIndex);
  const setSelectedArchiveWeek = useScheduleStore((s) => s.setSelectedArchiveWeek);
  const setArchiveDayIndex = useScheduleStore((s) => s.setArchiveDayIndex);
  const loadArchiveSchedule = useScheduleStore((s) => s.loadArchiveSchedule);
  const isTeacherMode = targetType === 'teacher';
  const currentSchedule = useScheduleStore((s) => s.currentSchedule);
  const studentSubgroup = usePreferencesStore((s) => s.studentSubgroup);
  const studentTechnologySubgroup = usePreferencesStore((s) => s.studentTechnologySubgroup);

  const notes = useNotesStore((s) => s.notes);
  const addNote = useNotesStore((s) => s.addNote);
  const updateNote = useNotesStore((s) => s.updateNote);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const restoreNote = useNotesStore((s) => s.restoreNote);
  const permanentlyDeleteNote = useNotesStore((s) => s.permanentlyDeleteNote);
  const emptyTrash = useNotesStore((s) => s.emptyTrash);
  const toggleCompleted = useNotesStore((s) => s.toggleCompleted);
  const transferHomework = useNotesStore((s) => s.transferHomework);
  const markTransferPending = useNotesStore((s) => s.markTransferPending);
  const updateNotes = useNotesStore((s) => s.updateNotes);

  const { code: sharedCode, groupCode: urlGroupCode } = useParams<{ code?: string; groupCode?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const focusNoteId = searchParams.get('noteId');
  const focusDate = searchParams.get('date');

  useEffect(() => {
    if (focusNoteId) {
      const el = document.getElementById(`note_${focusNoteId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (focusDate) {
      const target = filteredNotes.find((n) => n.date >= focusDate);
      if (target) {
        const el = document.getElementById(`note_${target.id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [focusNoteId, focusDate]);

  const processedShareCodeRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (!sharedCode || processedShareCodeRef.current === sharedCode) return;
    processedShareCodeRef.current = sharedCode;
    let cancelled = false;
    (async () => {
      const payload = await resolveSharedNote(sharedCode);
      if (cancelled) return;
      if (!payload) {
        navigate('/notes', { replace: true });
        return;
      }
      const kind = payload.tp === 'homework' ? 'ДЗ' : 'Заметка';
      const subj = payload.s ? ` (${payload.s})` : '';
      if (window.confirm(`Добавить ${kind}${subj} на ${payload.d}?\n\n${payload.txt}`)) {
        addNote({
          targetName: payload.t,
          type: payload.tp,
          subject: payload.s,
          subgroup: payload.sg,
          date: payload.d,
          slotType: payload.st,
          lessonNum: payload.ln,
          text: payload.txt,
          isCompleted: false,
        });
      }
      navigate('/notes', { replace: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [sharedCode, addNote, navigate]);

  const [filterType, setFilterType] = useState<FilterType>('all');
  const [editingNote, setEditingNote] = useState<ScheduleNote | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [dialogInitialType, setDialogInitialType] = useState<'homework' | 'note'>('homework');
  const [shareChoiceNote, setShareChoiceNote] = useState<ScheduleNote | null>(null);
  const [savedGroupCode, setSavedGroupCodeState] = useState<string | null>(() => getSavedGroupCode());
  const [groupCodeInput, setGroupCodeInput] = useState('');
  const [groupStatusMsg, setGroupStatusMsg] = useState<string | null>(null);
  const [pendingGroupNotes, setPendingGroupNotes] = useState<GroupNoteDto[]>([]);
  const [selectedGroupNoteIds, setSelectedGroupNoteIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!urlGroupCode) return;
    (async () => {
      const res = await joinNoteGroup(urlGroupCode);
      if (res.ok) {
        setSavedGroupCodeState(urlGroupCode.trim().toUpperCase());
        alert(`Вы подключились к группе ${urlGroupCode.trim().toUpperCase()}${res.name ? ` (${res.name})` : ''}`);
      } else {
        alert(res.error || 'Не удалось подключиться к группе');
      }
      navigate('/notes', { replace: true });
    })();
  }, [urlGroupCode, navigate]);

  useEffect(() => {
    const handler = async () => {
      const code = getSavedGroupCode();
      if (!code || isTeacherMode) return;
      const localIds = new Set(notes.map((n) => n.id));
      const fresh = await fetchNewGroupNotes(code, localIds);
      if (fresh.length === 0) {
        alert('Новых заметок в группе не найдено');
        return;
      }
      setPendingGroupNotes(fresh);
      setSelectedGroupNoteIds(new Set(fresh.map((n) => n.source_note_id)));
    };
    window.addEventListener('lyceum-refresh-notes', handler);
    return () => window.removeEventListener('lyceum-refresh-notes', handler);
  }, [notes, isTeacherMode]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const [isYandexAuthorized, setIsYandexAuthorized] = useState(() => yandexSyncService.isAuthorized());
  const [sharingNoteId, setSharingNoteId] = useState<string | null>(null);
  const [isCheckingClassNotes, setIsCheckingClassNotes] = useState(false);
  const [incomingSharedNotes, setIncomingSharedNotes] = useState<SharedClassNoteDto[] | null>(null);
  const [selectedSharedIds, setSelectedSharedIds] = useState<Set<string>>(new Set());
  const [isImportingShared, setIsImportingShared] = useState(false);
  const [pendingShareNote, setPendingShareNote] = useState<ScheduleNote | null>(null);
  const [showMoodleModal, setShowMoodleModal] = useState(false);
  const [moodleUsername, setMoodleUsername] = useState('');
  const [moodlePassword, setMoodlePassword] = useState('');
  const [isMoodleLoggingIn, setIsMoodleLoggingIn] = useState(false);

  useEffect(() => {
    return yandexSyncService.subscribe(() => {
      setIsYandexAuthorized(yandexSyncService.isAuthorized());
    });
  }, []);

  const todayIso = toLocalDateIso();

  // Target-filtered notes
  const targetNotes = notes.filter((n) => n.targetName === targetName);
  const trashCount = targetNotes.filter((n) => Boolean(n.deletedAt || n.deleted)).length;

  const formatDateWithDay = (dateStr: string): string => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      const dayNames = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
      const monthNames = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
      return `${d} ${monthNames[date.getMonth()]}, ${dayNames[date.getDay()]}`;
    } catch {
      return dateStr;
    }
  };

  // Debts: Overdue uncompleted homework or transferPending homework
  const debts = targetNotes.filter(
    (n) => !n.deletedAt && !n.deleted && n.type === 'homework' && !n.isCompleted && (n.date < todayIso || n.transferPending)
  );

  const filteredNotes = targetNotes.filter((n) => {
    const isDeleted = Boolean(n.deletedAt || n.deleted);
    if (filterType === 'trash') {
      if (!isDeleted) return false;
    } else {
      if (isDeleted) return false;
      if (filterType === 'homework') {
        if (n.type !== 'homework') return false;
      } else if (filterType === 'note') {
        if (n.type !== 'note') return false;
      } else if (filterType === 'debts') {
        if (!(n.type === 'homework' && !n.isCompleted && (n.date < todayIso || n.transferPending))) return false;
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase().replace(/ё/g, 'е');
      const hay = [
        n.text,
        n.subject || '',
        n.date || '',
        ...(n.attachments || []).map((a) => a.name),
      ]
        .join(' ')
        .toLowerCase()
        .replace(/ё/g, 'е');
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Automatically trigger Phase 2 & Phase 3 whenever schedule updates
  useEffect(() => {
    if (!currentSchedule) return;

    // Phase 3: Check and relocate cancelled homework
    const { updatedNotes: afterRelocate } = checkAndRelocateCancelledHomework(
      notes,
      currentSchedule,
      studentSubgroup,
      studentTechnologySubgroup,
      isTeacherMode ? false : /^[5-8]/.test(targetName.trim())
    );

    // Phase 2: Resolve pending transfers
    const afterResolve = resolvePendingTransfers(
      afterRelocate,
      currentSchedule,
      studentSubgroup,
      studentTechnologySubgroup,
      isTeacherMode ? false : /^[5-8]/.test(targetName.trim())
    );

    // If changes occurred, save to store
    if (JSON.stringify(afterResolve) !== JSON.stringify(notes)) {
      updateNotes(afterResolve);
    }
  }, [currentSchedule, notes, targetName, studentSubgroup, studentTechnologySubgroup, isTeacherMode, updateNotes]);

  const categories: FilterType[] = isTeacherMode
    ? ['all', 'note', 'trash']
    : ['all', 'homework', 'note', 'debts', 'trash'];

  // Swipe gestures for touch and LMB mouse drag
  const swipeHandlers = useSwipeGesture({
    onSwipeLeft: () => {
      const curIdx = categories.indexOf(filterType);
      const nextIdx = (curIdx + 1) % categories.length;
      setFilterType(categories[nextIdx]);
    },
    onSwipeRight: () => {
      const curIdx = categories.indexOf(filterType);
      const prevIdx = (curIdx - 1 + categories.length) % categories.length;
      setFilterType(categories[prevIdx]);
    },
  });

  // Arrow key and Digit hotkey navigation for categories
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      const curIdx = categories.indexOf(filterType);
      if (e.key === 'ArrowRight') {
        const nextIdx = (curIdx + 1) % categories.length;
        setFilterType(categories[nextIdx]);
      } else if (e.key === 'ArrowLeft') {
        const prevIdx = (curIdx - 1 + categories.length) % categories.length;
        setFilterType(categories[prevIdx]);
      } else if (e.key >= '1' && e.key <= '5') {
        const num = parseInt(e.key, 10);
        if (num <= categories.length) {
          setFilterType(categories[num - 1]);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filterType, categories]);

  return (
    <div
      {...swipeHandlers}
      className="w-full max-w-4xl mx-auto flex-1 flex flex-col bg-[var(--md-background)] relative lg:border-x border-[var(--md-border-light)]"
    >
      {/* Top Unified Header Bar */}
      <div className="bg-[var(--md-surface)] border-b border-[var(--md-border-light)] transition-colors">
        <div className="px-3 pt-2.5 pb-1">
          <TargetSelector onTargetChanged={() => loadSchedule()} />
        </div>
        <div data-no-swipe="true" className="flex items-center justify-between px-3 pb-2 pt-0.5">
          <div className="flex items-center justify-between sm:justify-start w-full sm:w-auto gap-1.5 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setFilterType('all')}
              className={`flex-1 sm:flex-initial flex items-center justify-center h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
                filterType === 'all'
                  ? 'bg-[var(--md-surface-variant)] border-[var(--md-border)] text-[var(--md-text-primary)] font-bold shadow-sm'
                  : 'border-[var(--md-border)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/40'
              }`}
            >
              Все
            </button>

            {!isTeacherMode && (
              <button
                onClick={() => setFilterType('homework')}
                className={`flex-1 sm:flex-initial flex items-center justify-center h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
                  filterType === 'homework'
                    ? 'bg-[var(--md-surface-variant)] border-[var(--md-border)] text-[var(--md-text-primary)] font-bold shadow-sm'
                    : 'border-[var(--md-border)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/40'
                }`}
              >
                ДЗ
              </button>
            )}

            <button
              onClick={() => setFilterType('note')}
              className={`flex-1 sm:flex-initial flex items-center justify-center h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
                filterType === 'note'
                  ? 'bg-[var(--md-surface-variant)] border-[var(--md-border)] text-[var(--md-text-primary)] font-bold shadow-sm'
                  : 'border-[var(--md-border)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/40'
              }`}
            >
              Заметки
            </button>

            {!isTeacherMode && (
              <button
                onClick={() => setFilterType('debts')}
                className={`flex-1 sm:flex-initial justify-center h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
                  filterType === 'debts'
                    ? 'bg-red-500/20 border-red-500/50 text-red-600 dark:text-red-400 font-bold shadow-sm'
                    : 'border-[var(--md-border)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/40'
                }`}
              >
                <span>Долги</span>
                {debts.length > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      filterType === 'debts'
                        ? 'bg-red-600 text-white'
                        : 'bg-red-500 text-white'
                    }`}
                  >
                    {debts.length}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={() => setFilterType('trash')}
              className={`flex-1 sm:flex-initial justify-center h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
                filterType === 'trash'
                  ? 'bg-[var(--md-surface-variant)] border-[var(--md-border)] text-[var(--md-text-primary)] font-bold shadow-sm'
                  : 'border-[var(--md-border)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/40'
              }`}
            >
              <span>Корзина</span>
              {trashCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--md-surface-variant)] text-[var(--md-text-primary)]">
                  {trashCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 ml-2 shrink-0">


          </div>
        </div>
        <div className="px-3 pb-2.5">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[var(--md-text-muted)] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по ДЗ, заметкам, предметам и файлам..."
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-transparent border border-[var(--md-border)] text-xs text-[var(--md-text-primary)] placeholder:text-[var(--md-text-muted)] outline-none focus:border-[var(--nika-subject)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-0.5 rounded-full text-[var(--md-text-muted)] hover:text-[var(--md-text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="p-3 space-y-3 flex-1 flex flex-col">
        {/* Notes List */}
        {filteredNotes.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-12 px-4">
            <p className="text-sm font-medium text-[var(--md-border)] text-center">
              {filterType === 'debts'
                ? 'Долгов нет! Все задания выполнены.'
                : filterType === 'homework'
                ? 'Нет актуальных домашних заданий.'
                : filterType === 'note'
                ? 'Нет заметок.'
                : filterType === 'trash'
                ? 'Корзина пуста.'
                : 'Записей пока нет. Нажмите +, чтобы добавить!'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 pb-16 lg:pb-20">
            {filteredNotes.map((note) => {
              const isPast = note.date < todayIso;
              const isDebt = note.type === 'homework' && !note.isCompleted && (isPast || note.transferPending);
              const typeLabel =
                note.type === 'homework'
                  ? note.subject || 'ДЗ'
                  : note.slotType === 'before_lessons'
                  ? 'До уроков'
                  : note.slotType === 'after_lessons'
                  ? 'После уроков'
                  : note.slotType === 'lesson'
                  ? `Урок ${note.lessonNum || ''}`
                  : 'Заметка';

              return (
                <div
                  key={note.id}
                  className={`p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
                    isDebt
                      ? 'bg-red-500/10 border-red-500/30'
                      : note.isCompleted
                      ? 'bg-[var(--md-surface)]/60 border-[var(--md-border-light)] opacity-60'
                      : 'bg-[var(--md-surface)] border-[var(--md-border-light)] shadow-xs'
                  }`}
                >
                  {/* Header Row: Type / Subject on Left, Date on Right */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`font-bold text-sm truncate ${
                          isDebt
                            ? 'text-red-500'
                            : note.isCompleted
                            ? 'text-[var(--md-text-muted)]'
                            : 'text-[var(--md-text-primary)]'
                        }`}
                      >
                        {typeLabel}
                      </span>
                      {note.type === 'homework' && note.lessonNum && (
                        <span className="text-xs text-[var(--md-text-muted)] shrink-0">
                          ({note.lessonNum} урок)
                        </span>
                      )}
                    </div>

                    {/* Date badge on the right */}
                    {note.transferPending ? (
                      <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-[var(--nika-subject)]/15 text-[var(--nika-subject)] shrink-0">
                        Перенос на след. неделю
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          isDebt ? 'text-red-500' : 'text-[var(--md-text-muted)]'
                        }`}
                      >
                        {formatDateWithDay(note.date)}
                      </span>
                    )}
                  </div>

                  {/* Note Body Text */}
                  <div
                    className="cursor-pointer"
                    onClick={() => {
                      const parts = note.date.split('-');
                      if (parts.length === 3) {
                        const cellCal = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
                        const nav = resolveScheduleWeekOffset(cellCal, currentSchedule?.weekStart, archiveWeeksList);
                        if (nav) {
                          if (nav.weekOffset === 0) {
                            setSelectedDayIndex(nav.dayIndex);
                            loadSchedule();
                            navigate('/schedule');
                          } else {
                            setSelectedArchiveWeek(nav.weekOffset);
                            setArchiveDayIndex(nav.dayIndex);
                            loadArchiveSchedule(nav.weekOffset);
                            navigate('/archive');
                          }
                        }
                      }
                    }}
                  >
                    <p
                      className={`text-[13.5px] leading-relaxed whitespace-pre-wrap ${
                        note.isCompleted
                          ? 'line-through text-[var(--md-text-muted)]'
                          : 'text-[var(--md-text-primary)]'
                      }`}
                    >
                      <LinkifiedText text={note.text} />
                    </p>
                  </div>

                  {/* Attachments */}
                  {note.attachments && note.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {note.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={async () => {
                            const ok = await downloadAttachment(att, (p) =>
                              yandexSyncService.downloadAttachmentBlob(p)
                            );
                            if (!ok) {
                              alert('Не удалось скачать файл (проверьте вход в Яндекс.Диск).');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--md-surface-variant)]/70 border border-[var(--md-border-light)] text-xs text-[var(--md-text-primary)] hover:border-[var(--nika-subject)] transition-colors max-w-full"
                          title={`Скачать ${att.name}`}
                        >
                          <Paperclip className="w-3 h-3 text-[var(--nika-subject)] shrink-0" />
                          <span className="truncate max-w-[160px] font-medium">{att.name}</span>
                          <span className="text-[10px] text-[var(--md-text-muted)] shrink-0">
                            {formatFileSize(att.size)}
                          </span>
                          <Download className="w-3 h-3 text-[var(--nika-subject)] shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Bottom Action Row */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--md-border-light)]/40">
                    {/* Status Chip (Сдано / Не сдано) */}
                    <button
                      onClick={() => toggleCompleted(note.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                        note.isCompleted
                          ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                          : 'bg-[var(--md-surface-variant)] text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)]'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{note.isCompleted ? 'Сдано' : 'Не сдано'}</span>
                    </button>

                    {/* Transfer Button (if debt) + Edit Button next to Delete Button */}
                    <div className="flex items-center gap-1">
                      {note.type === 'homework' && !note.isCompleted && note.subject && !note.transferPending && (
                        <button
                          onClick={() => {
                            const targetSg =
                              note.subgroup ??
                              (note.subject!.toLowerCase().includes('технолог') && /^[5-8]/.test(targetName.trim())
                                ? studentTechnologySubgroup
                                : studentSubgroup);

                            const searchFromDate = note.date > todayIso ? note.date : todayIso;
                            const nextInWeek = findNextLessonInCurrentWeek(
                              currentSchedule,
                              note.subject!,
                              targetSg,
                              searchFromDate,
                              note.date === searchFromDate ? note.lessonNum : null,
                              false,
                              studentTechnologySubgroup,
                              isTeacherMode ? false : /^[5-8]/.test(targetName.trim())
                            );

                            if (nextInWeek) {
                              transferHomework(note.id, nextInWeek[0], nextInWeek[1]);
                              alert(`Перенесено на ${nextInWeek[0]} (${nextInWeek[1]} урок)`);
                            } else {
                              markTransferPending(note.id);
                              alert('Перенесено на след. неделю (будет привязано к ближайшему уроку)');
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-[var(--nika-subject)]/10 text-[var(--nika-subject)] hover:bg-[var(--nika-subject)]/20 transition-colors flex items-center gap-1 text-[11px] font-semibold mr-1"
                          title="Перенести на следующий урок"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>На след. урок</span>
                        </button>
                      )}

                      {!isTeacherMode && filterType !== 'trash' && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (savedGroupCode) {
                              setShareChoiceNote(note);
                              return;
                            }
                            try {
                              const showSubgroup = (() => {
                                if (!note.subgroup || !note.lessonNum || !currentSchedule?.days) return false;
                                const d = new Date(note.date + 'T00:00:00');
                                const dayIdx = (d.getDay() + 6) % 7;
                                const lesson = currentSchedule.days
                                  .find((ds) => ds.dayIndex === dayIdx)
                                  ?.lessons.find((l) => l.num === note.lessonNum);
                                return (lesson?.subgroups?.length || 0) > 1;
                              })();
                              const res = await shareNoteViaSystem(note, showSubgroup);
                              if (res === 'copied') {
                                alert('Ссылка и текст ДЗ скопированы!');
                              }
                            } catch (err: any) {
                              alert(err?.message || 'Ошибка');
                            }
                          }}
                          className="p-1.5 rounded-lg text-[var(--md-text-secondary)] hover:bg-[var(--md-surface-variant)] transition-colors disabled:opacity-50"
                          title="Поделиться с классом"
                        >
                          <Share2 className={`w-4 h-4 ${sharingNoteId === note.id ? 'animate-pulse' : ''}`} />
                        </button>
                      )}

                      {filterType === 'trash' ? (
                        <button
                          onClick={() => restoreNote(note.id)}
                          className="p-1.5 rounded-lg text-[var(--md-text-secondary)] hover:text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                          title="Восстановить"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingNote(note);
                            setIsDialogOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-[var(--md-text-secondary)] hover:bg-[var(--md-surface-variant)] transition-colors"
                          title="Редактировать"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        onClick={() =>
                          filterType === 'trash'
                            ? permanentlyDeleteNote(note.id)
                            : deleteNote(note.id)
                        }
                        className="p-1.5 rounded-lg text-[var(--md-text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors"
                        title={filterType === 'trash' ? 'Удалить навсегда' : 'Удалить'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Action Button (FAB) aligned within container bounds */}
      <div className="fixed bottom-24 lg:bottom-8 inset-x-0 z-30 pointer-events-none">
        <div className="max-w-4xl mx-auto px-5 flex justify-end">
        <div className="relative pointer-events-auto">
          <button
            onClick={() => {
              if (isTeacherMode) {
                setEditingNote(null);
                setIsDialogOpen(true);
              } else {
                setAddMenuOpen((v) => !v);
              }
            }}
            className="w-14 h-14 rounded-2xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] shadow-xl flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
            title="Создать заметку или ДЗ"
          >
            <Plus className="w-7 h-7" />
          </button>

          {!isTeacherMode && addMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setAddMenuOpen(false)}
              />
              <div className="absolute right-0 bottom-16 z-40 w-44 rounded-2xl bg-[var(--md-surface)] border border-[var(--md-border)] shadow-xl py-1 animate-in fade-in zoom-in-95 duration-100">
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setEditingNote(null);
                    setDialogInitialType('homework');
                    setIsDialogOpen(true);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm font-medium text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)] transition-colors"
                >
                  ДЗ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setEditingNote(null);
                    setDialogInitialType('note');
                    setIsDialogOpen(true);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm font-medium text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)] transition-colors"
                >
                  Заметка
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    setGroupStatusMsg(null);
                    setGroupCodeInput(savedGroupCode || '');
                    setGroupModalOpen(true);
                  }}
                  className="w-full text-left px-4 py-2.5 text-sm font-medium text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)] transition-colors"
                >
                  Группа
                </button>
              </div>
            </>
          )}
        </div>
        </div>
      </div>

      {/* Share choice modal (Group vs Link) */}
      {shareChoiceNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareChoiceNote(null);
          }}
        >
          <div className="w-full max-w-xs rounded-3xl bg-[var(--md-surface)] border border-[var(--md-border)] p-5 shadow-2xl space-y-2.5">
            <h3 className="text-base font-bold text-[var(--md-text-primary)] mb-2">Поделиться</h3>
            <button
              type="button"
              onClick={async () => {
                const n = shareChoiceNote;
                const code = savedGroupCode;
                setShareChoiceNote(null);
                if (!n || !code) return;
                try {
                  const ok = await shareNoteToGroup(code, n);
                  alert(ok ? `Отправлено в группу ${code}` : 'Не удалось отправить в группу');
                } catch {
                  alert('Ошибка отправки в группу');
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] text-sm font-bold hover:opacity-90 transition-opacity"
            >
              Отправить в группу
            </button>
            <button
              type="button"
              onClick={async () => {
                const n = shareChoiceNote;
                setShareChoiceNote(null);
                if (!n) return;
                try {
                  const showSubgroup = (() => {
                    if (!n.subgroup || !n.lessonNum || !currentSchedule?.days) return false;
                    const d = new Date(n.date + 'T00:00:00');
                    const dayIdx = (d.getDay() + 6) % 7;
                    const lesson = currentSchedule.days
                      .find((ds) => ds.dayIndex === dayIdx)
                      ?.lessons.find((l) => l.num === n.lessonNum);
                    return (lesson?.subgroups?.length || 0) > 1;
                  })();
                  const res = await shareNoteViaSystem(n, showSubgroup);
                  if (res === 'copied') alert('Ссылка и текст ДЗ скопированы!');
                } catch (err: any) {
                  alert(err?.message || 'Ошибка');
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-[var(--md-surface-variant)] text-[var(--md-text-primary)] text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Поделиться ссылкой
            </button>
            <button
              type="button"
              onClick={() => setShareChoiceNote(null)}
              className="w-full py-2 text-xs font-medium text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)]"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {/* Group Modal */}
      {groupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGroupModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-3xl bg-[var(--md-surface)] border border-[var(--md-border)] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--md-text-primary)]">Группа заметок</h3>
              <button onClick={() => setGroupModalOpen(false)} className="p-1 text-[var(--md-text-muted)]">
                <X className="w-5 h-5" />
              </button>
            </div>

            {savedGroupCode ? (
              <div className="space-y-3 text-center">
                <div className="text-xs text-[var(--md-text-muted)]">Ваш код группы:</div>
                <div className="py-3 px-4 rounded-2xl bg-[var(--md-surface-variant)] text-2xl font-extrabold tracking-[0.35em] text-[var(--md-text-primary)]">
                  {savedGroupCode}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(savedGroupCode);
                      setGroupStatusMsg('Код скопирован');
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Скопировать</span>
                  </button>
                  <button
                    onClick={() => {
                      const url = `https://magmaxy.github.io/ScheduleXY/#/g/${savedGroupCode}`;
                      if (navigator.share) {
                        navigator.share({ title: 'Группа ScheduleXY', url }).catch(() => {});
                      } else {
                        navigator.clipboard.writeText(url);
                        setGroupStatusMsg('Ссылка скопирована');
                      }
                    }}
                    className="flex-1 py-2 px-3 rounded-xl border border-[var(--md-border)] text-[var(--md-text-primary)] text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Ссылка</span>
                  </button>
                </div>
                <button
                  onClick={() => {
                    setSavedGroupCode(null);
                    setSavedGroupCodeState(null);
                    setGroupCodeInput('');
                    setGroupStatusMsg('Вы вышли из группы');
                  }}
                  className="w-full py-2 rounded-xl text-xs font-bold text-red-500 hover:bg-red-500/10"
                >
                  Выйти из группы
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={groupCodeInput}
                    onChange={(e) => setGroupCodeInput(e.target.value.toUpperCase())}
                    placeholder="Код группы (6 символов)"
                    maxLength={8}
                    className="flex-1 px-3 py-2 rounded-xl bg-[var(--md-surface-variant)] border border-[var(--md-border)] text-xs font-bold tracking-widest uppercase text-[var(--md-text-primary)] outline-none"
                  />
                  <button
                    onClick={async () => {
                      const res = await joinNoteGroup(groupCodeInput);
                      if (res.ok) {
                        setSavedGroupCodeState(groupCodeInput.trim().toUpperCase());
                        setGroupStatusMsg(`Подключено${res.name ? `: ${res.name}` : ''}`);
                      } else {
                        setGroupStatusMsg(res.error || 'Ошибка');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] text-xs font-bold"
                  >
                    Войти
                  </button>
                </div>
                <button
                  onClick={async () => {
                    const code = await createNoteGroup(targetName);
                    if (code) {
                      setSavedGroupCodeState(code);
                      setGroupCodeInput(code);
                      setGroupStatusMsg('Группа создана!');
                    } else {
                      setGroupStatusMsg('Не удалось создать группу');
                    }
                  }}
                  className="w-full py-2.5 rounded-xl border border-[var(--md-border)] text-xs font-bold text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]"
                >
                  Создать новую группу
                </button>
              </div>
            )}

            {groupStatusMsg && (
              <p className="text-xs text-center font-medium text-[var(--nika-subject)]">{groupStatusMsg}</p>
            )}
          </div>
        </div>
      )}

      {/* Pending Group Notes Import Modal */}
      {pendingGroupNotes.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-[var(--md-surface)] border border-[var(--md-border)] p-5 shadow-2xl space-y-3">
            <h3 className="text-base font-bold text-[var(--md-text-primary)]">
              Новые заметки в группе ({pendingGroupNotes.length})
            </h3>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {pendingGroupNotes.map((gn) => {
                const checked = selectedGroupNoteIds.has(gn.source_note_id);
                return (
                  <label
                    key={gn.source_note_id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--md-surface-variant)]/50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = new Set(selectedGroupNoteIds);
                        if (e.target.checked) next.add(gn.source_note_id);
                        else next.delete(gn.source_note_id);
                        setSelectedGroupNoteIds(next);
                      }}
                      className="mt-0.5 accent-[var(--nika-subject)]"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-bold text-[var(--md-text-primary)]">
                        {gn.subject || (gn.note_type === 'homework' ? 'ДЗ' : 'Заметка')} · {gn.note_date}
                      </div>
                      <div className="text-[var(--md-text-secondary)] line-clamp-2">{gn.text}</div>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  markGroupNotesImported(pendingGroupNotes.map((n) => n.source_note_id));
                  setPendingGroupNotes([]);
                }}
                className="flex-1 py-2 rounded-xl border border-[var(--md-border)] text-xs font-bold text-[var(--md-text-secondary)]"
              >
                Пропустить
              </button>
              <button
                onClick={() => {
                  for (const gn of pendingGroupNotes) {
                    if (selectedGroupNoteIds.has(gn.source_note_id)) {
                      addNote({
                        targetName: gn.class_name || targetName,
                        type: gn.note_type,
                        subject: gn.subject || undefined,
                        subgroup: gn.subgroup || undefined,
                        date: gn.note_date,
                        slotType: gn.slot_type,
                        lessonNum: gn.lesson_num || undefined,
                        text: gn.text,
                        isCompleted: false,
                      });
                    }
                  }
                  markGroupNotesImported(pendingGroupNotes.map((n) => n.source_note_id));
                  setPendingGroupNotes([]);
                }}
                className="flex-1 py-2 rounded-xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] text-xs font-bold"
              >
                Добавить выбранные
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog */}
      {isDialogOpen && (
        <NoteEditDialog
          targetName={targetName}
          initialDate={todayIso}
          initialType={dialogInitialType}
          existingNote={editingNote}
          onSave={(data) => {
            if (editingNote) {
              updateNote({ ...editingNote, ...data });
            } else {
              addNote(data);
            }
          }}
          onDelete={(id) => deleteNote(id)}
          onClose={() => {
            setIsDialogOpen(false);
            setEditingNote(null);
          }}
        />
      )}

      {/* Import Shared Class Notes Modal */}
      {incomingSharedNotes && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !isImportingShared && setIncomingSharedNotes(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[var(--md-surface)] border border-[var(--md-border-light)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--md-border-light)]">
              <h3 className="text-base font-bold text-[var(--md-text-primary)]">
                Новые записи ({targetName})
              </h3>
              <p className="text-xs text-[var(--md-text-muted)] mt-0.5">
                {isYandexAuthorized
                  ? 'Файлы сохранятся в кеш и загрузятся на ваш Яндекс.Диск'
                  : 'Записи и файлы сохранятся локально в кеш'}
              </p>
            </div>

            <div className="p-3 space-y-2 overflow-y-auto flex-1">
              {incomingSharedNotes.map((item) => {
                const checked = selectedSharedIds.has(item.source_note_id);
                const title = item.note_type === 'homework' ? item.subject || 'ДЗ' : 'Заметка';
                const attCount = item.attachments?.length || 0;
                return (
                  <label
                    key={item.source_note_id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--md-surface-variant)]/50 border border-[var(--md-border-light)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isImportingShared}
                      onChange={(e) => {
                        const next = new Set(selectedSharedIds);
                        if (e.target.checked) next.add(item.source_note_id);
                        else next.delete(item.source_note_id);
                        setSelectedSharedIds(next);
                      }}
                      className="mt-1 accent-[var(--nika-subject)]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--md-text-primary)] truncate">
                          {title}
                        </span>
                        <span className="text-[11px] text-[var(--md-text-muted)] shrink-0">
                          {formatDateWithDay(item.note_date)}
                        </span>
                      </div>
                      {item.text && (
                        <p className="text-xs text-[var(--md-text-secondary)] line-clamp-3 mt-1 whitespace-pre-wrap">
                          {item.text}
                        </p>
                      )}
                      {(attCount > 0 || item.author_name) && (
                        <div className="text-[11px] text-[var(--nika-subject)] mt-1 font-medium">
                          {[
                            attCount > 0 ? `Файлов: ${attCount}` : '',
                            item.author_name ? `От: ${item.author_name}` : '',
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="px-4 py-3 border-t border-[var(--md-border-light)] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isImportingShared}
                onClick={() => setIncomingSharedNotes(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--md-text-secondary)] hover:bg-[var(--md-surface-variant)]"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={isImportingShared || selectedSharedIds.size === 0}
                onClick={async () => {
                  setIsImportingShared(true);
                  try {
                    const chosen = incomingSharedNotes.filter((n) =>
                      selectedSharedIds.has(n.source_note_id)
                    );
                    const count = await importSharedNotes(chosen);
                    setIncomingSharedNotes(null);
                    const suffix = isYandexAuthorized
                      ? ' и синхронизировано с Яндекс.Диском'
                      : '';
                    alert(`Сохранено в кеш: ${count}${suffix}`);
                  } catch (err: any) {
                    alert(err?.message || 'Ошибка импорта');
                  } finally {
                    setIsImportingShared(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--nika-subject)] text-[var(--md-on-primary)] disabled:opacity-50"
              >
                {isImportingShared
                  ? 'Копирование...'
                  : `Скопировать (${selectedSharedIds.size})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Moodle Auth Modal */}
      {showMoodleModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => {
            if (!isMoodleLoggingIn) {
              setShowMoodleModal(false);
              setPendingShareNote(null);
            }
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!moodleUsername.trim() || !moodlePassword) return;
              setIsMoodleLoggingIn(true);
              try {
                const session = await loginWithMoodle(moodleUsername, moodlePassword);
                setShowMoodleModal(false);
                setMoodlePassword('');
                const roleLabel =
                  session.app_role === 'teacher' ? 'Учитель' : `Класс ${session.class_name}`;
                alert(`СДО подключено: ${roleLabel}`);
                const noteToShare = pendingShareNote;
                setPendingShareNote(null);
                if (noteToShare && canShareToClass(noteToShare.targetName)) {
                  setSharingNoteId(noteToShare.id);
                  try {
                    await shareNoteWithClass(noteToShare);
                    alert(`Опубликовано для ${noteToShare.targetName} на 3 недели`);
                  } finally {
                    setSharingNoteId(null);
                  }
                }
              } catch (err: any) {
                alert(err?.message || 'Ошибка входа в СДО');
              } finally {
                setIsMoodleLoggingIn(false);
              }
            }}
            className="w-full max-w-sm rounded-2xl bg-[var(--md-surface)] border border-[var(--md-border-light)] shadow-2xl p-4 space-y-3"
          >
            <div>
              <h3 className="text-base font-bold text-[var(--md-text-primary)]">
                Подтверждение через СДО (Moodle)
              </h3>
              <p className="text-xs text-[var(--md-text-muted)] mt-1">
                Войдите под учётной записью СДО лицея (lyceum.nstu.ru/sdo), чтобы закрепить ваш класс и делиться ДЗ.
              </p>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={moodleUsername}
                onChange={(e) => setMoodleUsername(e.target.value)}
                placeholder="Логин СДО"
                disabled={isMoodleLoggingIn}
                required
                className="w-full h-9 px-3 rounded-xl bg-[var(--md-surface-variant)]/50 border border-[var(--md-border-light)] text-xs text-[var(--md-text-primary)] outline-none focus:border-[var(--nika-subject)]"
              />
              <input
                type="password"
                value={moodlePassword}
                onChange={(e) => setMoodlePassword(e.target.value)}
                placeholder="Пароль СДО"
                disabled={isMoodleLoggingIn}
                required
                className="w-full h-9 px-3 rounded-xl bg-[var(--md-surface-variant)]/50 border border-[var(--md-border-light)] text-xs text-[var(--md-text-primary)] outline-none focus:border-[var(--nika-subject)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isMoodleLoggingIn}
                onClick={() => {
                  setShowMoodleModal(false);
                  setPendingShareNote(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--md-text-secondary)] hover:bg-[var(--md-surface-variant)]"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={isMoodleLoggingIn || !moodleUsername.trim() || !moodlePassword}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--nika-subject)] text-[var(--md-on-primary)] disabled:opacity-50"
              >
                {isMoodleLoggingIn ? 'Вход...' : 'Войти'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
