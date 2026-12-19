import React, { useMemo, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useScheduleStore } from '../store/scheduleStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { TargetSelector } from '../components/schedule/TargetSelector';
import { Copy, Check } from 'lucide-react';
import { DaySelector } from '../components/common/DaySelector';
import { LessonCard } from '../components/schedule/LessonCard';
import { PairCard } from '../components/schedule/PairCard';
import { WeekScheduleTable } from '../components/schedule/WeekScheduleTable';
import { processLessons } from '../domain/schedulePairMerger';
import { getChangesForLesson, isScheduleForTeacher } from '../types/api';
import { Calendar } from 'lucide-react';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { useCanUseWeekView } from '../hooks/useCanUseWeekView';
import {
  formatFullDateGenitive,
  formatWeekRangeGenitive,
  parseLocalDate,
} from '../utils/dateUtils';

function formatArchiveWeekChip(isoMonday: string): string {
  try {
    const parts = isoMonday.split('-');
    if (parts.length === 3) {
      const cal = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      const startDay = cal.getDate();
      const startMonth = cal.getMonth();

      cal.setDate(cal.getDate() + 5); // Saturday
      const endDay = cal.getDate();
      const endMonth = cal.getMonth();

      const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
      return startMonth === endMonth
        ? `${startDay}–${endDay} ${months[startMonth] || ''}`
        : `${startDay} ${months[startMonth] || ''}–${endDay} ${months[endMonth] || ''}`;
    }
  } catch {
    // fallback
  }
  return isoMonday;
}

export const ArchivePage: React.FC = () => {
  const navigate = useNavigate();
  const archiveSchedule = useScheduleStore((s) => s.archiveSchedule);
  const archiveWeeksList = useScheduleStore((s) => s.archiveWeeksList);
  const selectedArchiveWeek = useScheduleStore((s) => s.selectedArchiveWeek);
  const setSelectedArchiveWeek = useScheduleStore((s) => s.setSelectedArchiveWeek);
  const loadArchiveSchedule = useScheduleStore((s) => s.loadArchiveSchedule);
  const archiveDayIndex = useScheduleStore((s) => s.archiveDayIndex);
  const setArchiveDayIndex = useScheduleStore((s) => s.setArchiveDayIndex);
  const isLoading = useScheduleStore((s) => s.isLoading);

  const targetName = usePreferencesStore((s) => s.targetName);
  const setTargetType = usePreferencesStore((s) => s.setTargetType);
  const setTargetName = usePreferencesStore((s) => s.setTargetName);
  const showPairsSchedule = usePreferencesStore((s) => s.showPairsSchedule);
  const canUseWeekView = useCanUseWeekView();
  const [isWeekView, setIsWeekView] = useState(false);
  const effectiveWeekView = canUseWeekView && isWeekView;

  const isTeacher = isScheduleForTeacher(archiveSchedule);
  const daySchedule = archiveSchedule?.days?.find(
    (d) => d.dayIndex === archiveDayIndex
  );
  const lessons = daySchedule?.lessons || [];
  const processedItems = processLessons(
    lessons,
    isTeacher,
    targetName,
    showPairsSchedule
  );

  // Archive week options: weekParam is -1, -2, -3, -4...
  const weekOptions = useMemo(() => {
    return archiveWeeksList.slice(0, 4).map((isoMonday, index) => ({
      weekParam: -(index + 1),
      isoMonday,
      label: formatArchiveWeekChip(isoMonday),
    }));
  }, [archiveWeeksList]);

  // Initial load: ensure selectedArchiveWeek is negative and schedule is loaded
  useEffect(() => {
    if (selectedArchiveWeek >= 0) {
      setSelectedArchiveWeek(-1);
      loadArchiveSchedule(-1);
    } else if (!archiveSchedule) {
      loadArchiveSchedule(selectedArchiveWeek || -1);
    }
  }, [selectedArchiveWeek, archiveSchedule, loadArchiveSchedule, setSelectedArchiveWeek]);

  const handleSelectWeek = (weekParam: number) => {
    setSelectedArchiveWeek(weekParam);
    loadArchiveSchedule(weekParam);
  };

  const activeWeekOption = weekOptions.find((opt) => opt.weekParam === selectedArchiveWeek);
  const activeWeekIso = activeWeekOption?.isoMonday || null;

  const getArchiveMonday = (): Date => {
    const mondayIso = archiveSchedule?.weekStart || activeWeekIso;
    if (mondayIso) {
      return parseLocalDate(mondayIso);
    }
    const cal = new Date();
    const dayOfWeek = (cal.getDay() + 6) % 7;
    cal.setDate(cal.getDate() - dayOfWeek + selectedArchiveWeek * 7);
    return cal;
  };

  const weekRangeLabel = formatWeekRangeGenitive(getArchiveMonday());

  // Date label format: "21 ноября" (DaySelector itself will prepend the day name, preventing duplication)
  const getArchiveDateLabel = (): string => {
    const cal = getArchiveMonday();
    cal.setDate(cal.getDate() + archiveDayIndex);
    return formatFullDateGenitive(cal);
  };

  const getArchiveIso = (): string => {
    const cal = getArchiveMonday();
    cal.setDate(cal.getDate() + archiveDayIndex);
    const y = cal.getFullYear();
    const m = String(cal.getMonth() + 1).padStart(2, '0');
    const d = String(cal.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const handleTeacherClassClick = (name: string) => {
    if (isTeacher) {
      setTargetType('class');
      setTargetName(name);
    } else {
      setTargetType('teacher');
      setTargetName(name);
    }
    loadArchiveSchedule(selectedArchiveWeek);
  };

  const handleRoomClick = (room: string, lessonNum: number, dayIdx: number = archiveDayIndex) => {
    navigate(`/freerooms?day=${dayIdx}&lesson=${lessonNum}&room=${encodeURIComponent(room)}`);
  };

  const goNextInCycle = () => {
    if (effectiveWeekView) {
      setIsWeekView(false);
      setArchiveDayIndex(0);
    } else if (archiveDayIndex < 5) {
      setArchiveDayIndex(archiveDayIndex + 1);
    } else if (canUseWeekView) {
      setIsWeekView(true);
    } else {
      setArchiveDayIndex(0);
    }
  };

  const goPrevInCycle = () => {
    if (effectiveWeekView) {
      setIsWeekView(false);
      setArchiveDayIndex(5);
    } else if (archiveDayIndex > 0) {
      setArchiveDayIndex(archiveDayIndex - 1);
    } else if (canUseWeekView) {
      setIsWeekView(true);
    } else {
      setArchiveDayIndex(5);
    }
  };

  // Arrow key and Digit hotkey navigation: PC/Landscape (1 = Вся, 2-7 = Пн-Сб), Mobile portrait (1-6 = Пн-Сб)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowRight') {
        goNextInCycle();
      } else if (e.key === 'ArrowLeft') {
        goPrevInCycle();
      } else if (canUseWeekView) {
        if (e.key === '1') {
          setIsWeekView(true);
        } else if (e.key >= '2' && e.key <= '7') {
          setIsWeekView(false);
          setArchiveDayIndex(parseInt(e.key, 10) - 2);
        }
      } else if (e.key >= '1' && e.key <= '6') {
        setArchiveDayIndex(parseInt(e.key, 10) - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const [copied, setCopied] = useState(false);

  const handleCopyArchiveSchedule = () => {
    if (!daySchedule) return;
    const lines: string[] = [
      `📅 ${daySchedule.dayName}, ${getArchiveDateLabel()} (${targetName})`,
      '',
    ];
    for (const lsn of daySchedule.lessons) {
      if (lsn.subgroups.length === 0) continue;
      const parts = lsn.subgroups.map((sg) => {
        const sub = sg.subject || '';
        const t = sg.teacher ? ` (${sg.teacher})` : '';
        const r = sg.room ? ` [${sg.room}]` : '';
        const lbl = sg.label ? `${sg.label}: ` : '';
        return `${lbl}${sub}${t}${r}`;
      });
      lines.push(`${lsn.num}. ${parts.join(' / ')}`);
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return () => window.removeEventListener('keydown', handleKeyDown);
  }, [archiveDayIndex, setArchiveDayIndex, effectiveWeekView, canUseWeekView]);

  // Touch and LMB mouse drag swipe handling (includes "Вся" in cycle when available)
  const swipeHandlers = useSwipeGesture({
    onSwipeLeft: goNextInCycle,
    onSwipeRight: goPrevInCycle,
  });

  const [copied, setCopied] = useState(false);

  const handleCopyArchiveSchedule = () => {
    if (!daySchedule) return;
    const lines: string[] = [
      `📅 ${daySchedule.dayName}, ${getArchiveDateLabel()} (${targetName})`,
      '',
    ];
    for (const lsn of daySchedule.lessons) {
      if (lsn.subgroups.length === 0) continue;
      const parts = lsn.subgroups.map((sg) => {
        const sub = sg.subject || '';
        const t = sg.teacher ? ` (${sg.teacher})` : '';
        const r = sg.room ? ` [${sg.room}]` : '';
        const lbl = sg.label ? `${sg.label}: ` : '';
        return `${lbl}${sub}${t}${r}`;
      });
      lines.push(`${lsn.num}. ${parts.join(' / ')}`);
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      {...swipeHandlers}
      className={`w-full mx-auto flex-1 flex flex-col bg-[var(--md-background)] relative border-[var(--md-border-light)] ${
        effectiveWeekView ? 'max-w-none border-x-0' : 'max-w-4xl lg:border-x'
      }`}
    >
      {/* Top Unified Header Bar for Archive: Classes/Teachers, Target Box, Archive Week Switcher */}
      <div className="px-3 pt-3 pb-2 bg-[var(--md-surface)]">
        <TargetSelector
          hideFavoriteStar
          extraRight={
            weekOptions.length > 0 ? (
              <div data-no-swipe="true" className="flex items-center h-8 gap-1 ml-1 overflow-x-auto scrollbar-none">
                {weekOptions.map((opt) => {
                  const isSelected = opt.weekParam === selectedArchiveWeek;
                  const [copied, setCopied] = useState(false);

  const handleCopyArchiveSchedule = () => {
    if (!daySchedule) return;
    const lines: string[] = [
      `📅 ${daySchedule.dayName}, ${getArchiveDateLabel()} (${targetName})`,
      '',
    ];
    for (const lsn of daySchedule.lessons) {
      if (lsn.subgroups.length === 0) continue;
      const parts = lsn.subgroups.map((sg) => {
        const sub = sg.subject || '';
        const t = sg.teacher ? ` (${sg.teacher})` : '';
        const r = sg.room ? ` [${sg.room}]` : '';
        const lbl = sg.label ? `${sg.label}: ` : '';
        return `${lbl}${sub}${t}${r}`;
      });
      lines.push(`${lsn.num}. ${parts.join(' / ')}`);
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
                    <button
                      key={opt.weekParam}
                      onClick={() => handleSelectWeek(opt.weekParam)}
                      className={`h-8 px-2 rounded-lg text-xs whitespace-nowrap transition-colors ${
                        isSelected
                          ? 'font-bold text-[var(--md-text-primary)]'
                          : 'font-medium text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null
          }
          onTargetChanged={() => {
            loadArchiveSchedule(selectedArchiveWeek);
          }}
        />
      </div>

      {archiveWeeksList.length === 0 && !isLoading ? (
        <div className="py-12 text-center bg-[var(--md-surface)] m-3 rounded-2xl border border-[var(--md-border)] p-6">
          <Calendar className="w-8 h-8 text-[var(--md-text-muted)] mx-auto mb-2" />
          <p className="font-bold text-sm text-[var(--md-text-primary)]">
            Архив расписаний прошлых недель
          </p>
          <p className="text-xs text-[var(--md-text-muted)] mt-1">
            Список архива пока пуст
          </p>
        </div>
      ) : (
        <>
          <DaySelector
            selectedDayIndex={archiveDayIndex}
            currentDayIndex={-1}
            dateLabel={getArchiveDateLabel()}
            isWeekView={effectiveWeekView}
            weekRangeLabel={weekRangeLabel}
            onSelectWeekView={canUseWeekView ? () => setIsWeekView(true) : undefined}
            onDaySelected={(day) => {
              setIsWeekView(false);
              setArchiveDayIndex(day);
            }}
            onDateClick={() => {
              navigate('/calendar', { state: { date: getArchiveIso() } });
            }}
          />

          {!effectiveWeekView && daySchedule && (
            <div className="flex items-center justify-end px-4 pt-1 pb-0.5 bg-[var(--md-surface)]">
              <button
                onClick={handleCopyArchiveSchedule}
                className="w-9 h-9 flex items-center justify-center rounded-full text-[var(--md-text-secondary)] hover:text-[var(--md-text-primary)] hover:bg-[var(--md-surface-variant)]/60 active:scale-95 transition-all"
                title="Копировать расписание"
              >
                {copied ? <Check className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
              </button>
            </div>
          )}

          <div className="flex-1 bg-[var(--md-surface)] mt-1 flex flex-col">
            {isLoading ? (
              <div className="py-20 text-center">
                <div className="w-8 h-8 border-2 border-[var(--nika-subject)] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-xs text-[var(--md-text-muted)]">
                  Загрузка архивного расписания...
                </p>
              </div>
            ) : effectiveWeekView ? (
              <WeekScheduleTable
                schedule={archiveSchedule}
                targetName={targetName}
                showPairsSchedule={showPairsSchedule}
                weekOffset={selectedArchiveWeek}
                onTeacherClassClick={handleTeacherClassClick}
                onRoomClick={handleRoomClick}
                onCopyWeekClick={() => {
                  if (!archiveSchedule?.days) return;
                  const monday = parseLocalDate(archiveSchedule.weekStart || activeWeekIso);
                  const blocks: string[] = [`📅 Вся неделя, ${weekRangeLabel} (${targetName})`];
                  for (let dIdx = 0; dIdx < 6; dIdx++) {
                    const ds = archiveSchedule.days.find((d) => d.dayIndex === dIdx);
                    if (!ds || ds.lessons.length === 0) continue;
                    const dDate = new Date(monday);
                    dDate.setDate(monday.getDate() + dIdx);
                    blocks.push(`\n— ${ds.dayName}, ${formatFullDateGenitive(dDate)} —`);
                    ds.lessons.forEach((l) => {
                      const subj = l.subgroups.map((s) => s.subject).filter(Boolean).join(' / ') || '—';
                      const room = l.subgroups.map((s) => s.room).filter(Boolean).join(', ') || '';
                      const teacher = l.subgroups.map((s) => s.teacher).filter(Boolean).join(', ') || '';
                      const info = [teacher, room ? `каб. ${room}` : ''].filter(Boolean).join(', ');
                      blocks.push(`${l.num}. ${subj}${info ? ` (${info})` : ''}`);
                    });
                  }
                  navigator.clipboard.writeText(blocks.join('\n'));
                }}
                onDayHeaderClick={(dayIdx) => {
                  setIsWeekView(false);
                  setArchiveDayIndex(dayIdx);
                }}
                onDateClick={(dateIso) => navigate('/calendar', { state: { date: dateIso } })}
              />
            ) : (
              <div className="flex-1 flex flex-col">
                {processedItems.length === 0 ? (
                  <div className="py-16 text-center">
                    <p className="text-sm font-bold text-[var(--md-text-primary)]">
                      Нет занятий в выбранный день
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--md-border-light)]">
                    {processedItems.map((item, idx) => {
                      if (item.type === 'pair') {
                        const ch1 = getChangesForLesson(
                          archiveSchedule,
                          archiveDayIndex,
                          item.firstLesson.num
                        );
                        const ch2 = getChangesForLesson(
                          archiveSchedule,
                          archiveDayIndex,
                          item.secondLesson.num
                        );

                        const [copied, setCopied] = useState(false);

  const handleCopyArchiveSchedule = () => {
    if (!daySchedule) return;
    const lines: string[] = [
      `📅 ${daySchedule.dayName}, ${getArchiveDateLabel()} (${targetName})`,
      '',
    ];
    for (const lsn of daySchedule.lessons) {
      if (lsn.subgroups.length === 0) continue;
      const parts = lsn.subgroups.map((sg) => {
        const sub = sg.subject || '';
        const t = sg.teacher ? ` (${sg.teacher})` : '';
        const r = sg.room ? ` [${sg.room}]` : '';
        const lbl = sg.label ? `${sg.label}: ` : '';
        return `${lbl}${sub}${t}${r}`;
      });
      lines.push(`${lsn.num}. ${parts.join(' / ')}`);
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
                          <PairCard
                            key={idx}
                            pairNum={item.pairNum}
                            pairRoman={item.pairRoman}
                            pairTimes={item.pairTimes}
                            firstLesson={item.firstLesson}
                            secondLesson={item.secondLesson}
                            dayIndex={archiveDayIndex}
                            changes1={ch1}
                            changes2={ch2}
                            isTeacherMode={isTeacher}
                            isActiveNow={false}
                            onTeacherClassClick={handleTeacherClassClick}
                            onRoomClick={handleRoomClick}
                          />
                        );
                      }

                      const ch = getChangesForLesson(
                        archiveSchedule,
                        archiveDayIndex,
                        item.lesson.num
                      );

                      const [copied, setCopied] = useState(false);

  const handleCopyArchiveSchedule = () => {
    if (!daySchedule) return;
    const lines: string[] = [
      `📅 ${daySchedule.dayName}, ${getArchiveDateLabel()} (${targetName})`,
      '',
    ];
    for (const lsn of daySchedule.lessons) {
      if (lsn.subgroups.length === 0) continue;
      const parts = lsn.subgroups.map((sg) => {
        const sub = sg.subject || '';
        const t = sg.teacher ? ` (${sg.teacher})` : '';
        const r = sg.room ? ` [${sg.room}]` : '';
        const lbl = sg.label ? `${sg.label}: ` : '';
        return `${lbl}${sub}${t}${r}`;
      });
      lines.push(`${lsn.num}. ${parts.join(' / ')}`);
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
                        <LessonCard
                          key={idx}
                          lesson={item.lesson}
                          dayIndex={archiveDayIndex}
                          changes={ch}
                          isTeacherMode={isTeacher}
                          isActiveNow={false}
                          onTeacherClassClick={handleTeacherClassClick}
                          onRoomClick={handleRoomClick}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
