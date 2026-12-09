import React, { useState, useEffect } from 'react';
import { useNotesStore } from '../store/notesStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { useScheduleStore } from '../store/scheduleStore';
import { TargetSelector } from '../components/schedule/TargetSelector';
import { NoteEditDialog } from '../components/notes/NoteEditDialog';
import { LinkifiedText } from '../components/common/LinkifiedText';
import { Plus, Check, Edit3, Trash2, Clock, Paperclip, Download, Search, X, Share2, RefreshCw, RotateCcw } from 'lucide-react';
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
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { toLocalDateIso } from '../utils/dateUtils';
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
  const cleanupOldCompleted = useNotesStore((s) => s.cleanupOldCompleted);
  const transferHomework = useNotesStore((s) => s.transferHomework);
  const markTransferPending = useNotesStore((s) => s.markTransferPending);
  const updateNotes = useNotesStore((s) => s.updateNotes);

  const [filterType, setFilterType] = useState<FilterType>('all');
  const [editingNote, setEditingNote] = useState<ScheduleNote | null>(null);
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
  const completedCount = targetNotes.filter((n) => !n.deletedAt && !n.deleted && n.isCompleted).length;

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
      if (filterType === 'all') {
        if (!(n.date >= todayIso || n.isCompleted || n.transferPending)) return false;
      } else if (filterType === 'homework') {
        if (!(n.type === 'homework' && (n.date >= todayIso || n.transferPending))) return false;
      } else if (filterType === 'note') {
        if (!(n.type === 'note' && n.date >= todayIso)) return false;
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
    ? ['all', 'note']
    : ['all', 'homework', 'note', 'debts'];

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
      } else if (e.key >= '1' && e.key <= '4') {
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
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setFilterType('all')}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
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
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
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
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${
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
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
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
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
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
            {!isTeacherMode && targetName && (
              <button
                type="button"
                disabled={isCheckingClassNotes}
                onClick={async () => {
                  if (!isMoodleAuthenticated()) {
                    setShowMoodleModal(true);
                    return;
                  }
                  if (!canShareToClass(targetName)) {
                    const session = getMoodleSession();
                    alert(`Вы можете скачивать ДЗ только своего класса (${session?.class_name || 'не определён'})`);
                    return;
                  }
                  setIsCheckingClassNotes(true);
                  try {
                    const fresh = await fetchNewNotesForClass(targetName);
                    if (fresh.length === 0) {
                      alert(`Новых записей для ${targetName} нет`);
                    } else {
                      setSelectedSharedIds(new Set(fresh.map((n) => n.source_note_id)));
                      setIncomingSharedNotes(fresh);
                    }
                  } catch (err: any) {
                    alert(err?.message || 'Ошибка обновления');
                  } finally {
                    setIsCheckingClassNotes(false);
                  }
                }}
                className="h-8 px-2 rounded-lg text-xs font-medium text-[var(--nika-subject)] hover:bg-[var(--md-surface-variant)]/60 flex items-center gap-1 transition-colors disabled:opacity-50"
                title="Обновить ДЗ и заметки класса из общей базы"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isCheckingClassNotes ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Обновить</span>
              </button>
            )}

            {completedCount > 0 && (
              <button
                onClick={() => cleanupOldCompleted(0)}
                className="text-xs text-[var(--nika-subject)] hover:underline whitespace-nowrap font-medium"
              >
                Очистить сделанные
              </button>
            )}
            <button
              onClick={() => setFilterType('trash')}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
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
        </div>
        <div className="px-3 pb-2.5">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[var(--md-text-muted)] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по ДЗ, заметкам, предметам и файлам..."
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-[var(--md-surface-variant)]/50 border border-[var(--md-border-light)] text-xs text-[var(--md-text-primary)] placeholder:text-[var(--md-text-muted)] outline-none focus:border-[var(--nika-subject)]"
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
            <button
              onClick={() => setFilterType('trash')}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-all border ${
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
                      setEditingNote(note);
                      setIsDialogOpen(true);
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
                      {note.type === 'homework' && !note.isCompleted && note.subject && !note.transferPending && (isPast || note.date === todayIso) && (
                        <button
                          onClick={() => {
                            const targetSg =
                              note.subgroup ??
                              (note.subject!.toLowerCase().includes('технолог') && /^[5-8]/.test(targetName.trim())
                                ? studentTechnologySubgroup
                                : studentSubgroup);

                            const nextInWeek = findNextLessonInCurrentWeek(
                              currentSchedule,
                              note.subject!,
                              targetSg,
                              todayIso,
                              note.date === todayIso ? note.lessonNum : null,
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

                      {!isTeacherMode && isYandexAuthorized && (
                        <button
                          type="button"
                          disabled={sharingNoteId === note.id}
                          onClick={async () => {
                            if (!isMoodleAuthenticated()) {
                              setPendingShareNote(note);
                              setShowMoodleModal(true);
                              return;
                            }
                            if (!canShareToClass(note.targetName)) {
                              const session = getMoodleSession();
                              alert(`Вы можете делиться ДЗ только со своим классом (${session?.class_name || 'не определён'})`);
                              return;
                            }
                            setSharingNoteId(note.id);
                            try {
                              await shareNoteWithClass(note);
                              alert(`Опубликовано для ${note.targetName} на 3 недели`);
                            } catch (err: any) {
                              alert(err?.message || 'Ошибка публикации');
                            } finally {
                              setSharingNoteId(null);
                            }
                          }}
                          className="p-1.5 rounded-lg text-[var(--nika-subject)] hover:bg-[var(--nika-subject)]/10 transition-colors disabled:opacity-50"
                          title="Поделиться с классом"
                        >
                          <Share2 className={`w-4 h-4 ${sharingNoteId === note.id ? 'animate-pulse' : ''}`} />
                        </button>
                      )}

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

                      <button
                        onClick={() => deleteNote(note.id)}
                        className="p-1.5 rounded-lg text-[var(--md-text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors"
                        title="Удалить"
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

      {/* Floating Action Button (FAB) in the bottom-right corner */}
      <button
        onClick={() => {
          setEditingNote(null);
          setIsDialogOpen(true);
        }}
        className="fixed bottom-24 right-5 z-30 w-14 h-14 rounded-2xl bg-[var(--nika-subject)] text-[var(--md-on-primary)] shadow-xl flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
        title="Создать заметку или ДЗ"
      >
        <Plus className="w-7 h-7" />
      </button>

      {/* Dialog */}
      {isDialogOpen && (
        <NoteEditDialog
          targetName={targetName}
          initialDate={todayIso}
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
