import {
  DaySchedule,
  Lesson,
  ScheduleResponse,
  Subgroup,
  getChangesForLesson,
  normalizeSubject,
} from '../types/api';
import { ScheduleNote } from '../types/notes';
import { processLessons } from '../domain/schedulePairMerger';
import { formatFullDateGenitive, formatWeekRangeGenitive, parseLocalDate } from './dateUtils';

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

function resolveMondayDate(weekStartStr?: string | null, fallbackWeekOffset = 0): Date {
  if (weekStartStr) {
    const parsed = parseLocalDate(weekStartStr);
    if (!Number.isNaN(parsed.getTime())) {
      parsed.setHours(0, 0, 0, 0);
      return parsed;
    }
  }
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow + fallbackWeekOffset * 7);
  return d;
}

function getDayDateGenitiveLabel(
  weekStartStr: string | null | undefined,
  dayIndex: number,
  fallbackWeekOffset = 0
): string {
  const mon = resolveMondayDate(weekStartStr, fallbackWeekOffset);
  mon.setDate(mon.getDate() + dayIndex);
  return formatFullDateGenitive(mon);
}

function formatSubgroupLine(
  sg: Subgroup,
  sgIndex: number,
  changes: any[],
  defaultSubject: string,
  hasMultipleGroups: boolean,
  isTeacherMode: boolean
): string {
  const sgChange =
    changes.find((c) => c.subgroup && sg.label && String(c.subgroup) === String(sg.label)) ||
    (changes.length === 1 ? changes[0] : undefined);
  const isCancelled = sgChange?.isCancelledLesson === true || sgChange?.cancelled === true;
  const isReplaced = Boolean(sgChange) && !isCancelled;

  const rawSubj = isReplaced && sgChange?.subject ? sgChange.subject : sg.subject || defaultSubject;
  let subjectStr = rawSubj ? normalizeSubject(rawSubj) : '';
  if (isCancelled) subjectStr = `${subjectStr} (отменен)`;

  const teacherOrClass = isTeacherMode
    ? isReplaced && sgChange?.className
      ? sgChange.className
      : sg.className || ''
    : isReplaced && sgChange?.teacher
    ? sgChange.teacher
    : sg.teacher || '';

  const rawRoom = isReplaced && sgChange?.room ? sgChange.room : sg.room || '';
  const roomClean = rawRoom.trim().replace(/^\(/, '').replace(/\)$/, '');

  let groupPrefix = '';
  if (hasMultipleGroups || Boolean(sg.label)) {
    const labelDigits = (sg.label || '').replace(/\D+/g, '');
    const grpNum = labelDigits || String(sgIndex + 1);
    groupPrefix = `Группа ${grpNum}: `;
  }

  const parts: string[] = [];
  if (subjectStr) parts.push(subjectStr);
  if (teacherOrClass) parts.push(teacherOrClass);
  if (roomClean) parts.push(roomClean);

  return groupPrefix + parts.join(', ');
}

function formatSingleLesson(
  lines: string[],
  lesson: Lesson,
  scheduleResponse: ScheduleResponse | null | undefined,
  dayIndex: number,
  isTeacherMode: boolean,
  notes: ScheduleNote[] = [],
  includeHomework = false,
  includeNotes = false
) {
  const changes = scheduleResponse ? getChangesForLesson(scheduleResponse, dayIndex, lesson.num) : [];
  const prefix = `${lesson.num} (${lesson.time}):`;
  const indent = ' '.repeat(prefix.length + 1);
  const defaultSubj = lesson.subgroups.find((s) => s.subject)?.subject || '—';

  if (lesson.subgroups.length === 0) {
    lines.push(`${prefix} —`);
  } else {
    const hasMultiple = lesson.subgroups.length > 1;
    lesson.subgroups.forEach((sg, idx) => {
      const details = formatSubgroupLine(sg, idx, changes, defaultSubj, hasMultiple, isTeacherMode);
      lines.push(idx === 0 ? `${prefix} ${details}` : `${indent}${details}`);
    });
  }

  if (includeHomework) {
    notes
      .filter((n) => n.type === 'homework')
      .forEach((hw) => {
        const grp = hw.subgroup != null ? `[${hw.subgroup} гр] ` : '';
        lines.push(`${indent}📝 ДЗ: ${grp}${hw.text}`);
      });
  }
  if (includeNotes) {
    notes
      .filter((n) => n.type === 'note')
      .forEach((n) => {
        lines.push(`${indent}📌 Заметка: ${n.text}`);
      });
  }
}

export function formatScheduleForCopy(params: {
  dayTitle: string;
  lessons: Lesson[];
  scheduleResponse?: ScheduleResponse | null;
  dayIndex: number;
  isTeacherMode?: boolean;
  targetName?: string;
  showPairsSetting?: boolean;
  notesForDay?: ScheduleNote[];
  includeHomework?: boolean;
  includeNotes?: boolean;
  headerPrefix?: string;
}): string {
  const {
    dayTitle,
    lessons,
    scheduleResponse,
    dayIndex,
    isTeacherMode = false,
    targetName = '',
    showPairsSetting = false,
    notesForDay = [],
    includeHomework = false,
    includeNotes = false,
    headerPrefix = '📆 ',
  } = params;

  const lines: string[] = [`${headerPrefix}${dayTitle}`, ''];

  if (includeNotes) {
    const beforeNote = notesForDay.find((n) => n.slotType === 'before_lessons');
    if (beforeNote?.text?.trim()) {
      lines.push(`📌 До уроков: ${beforeNote.text}`, '');
    }
  }

  const items = processLessons(lessons, isTeacherMode, targetName, showPairsSetting);

  items.forEach((item, idx) => {
    if (item.type === 'single') {
      const lNotes = notesForDay.filter(
        (n) => n.slotType === 'lesson' && n.lessonNum === item.lesson.num
      );
      formatSingleLesson(
        lines,
        item.lesson,
        scheduleResponse,
        dayIndex,
        isTeacherMode,
        lNotes,
        includeHomework,
        includeNotes
      );
    } else {
      const l1 = item.firstLesson;
      const l2 = item.secondLesson;
      const ch1 = scheduleResponse ? getChangesForLesson(scheduleResponse, dayIndex, l1.num) : [];
      const ch2 = scheduleResponse ? getChangesForLesson(scheduleResponse, dayIndex, l2.num) : [];
      const pairPrefix = `${item.pairRoman} (${item.pairTimes}):`;
      const indent = ' '.repeat(pairPrefix.length + 1);
      const pNotes = notesForDay.filter(
        (n) =>
          n.slotType === 'lesson' &&
          (n.lessonNum === l1.num || n.lessonNum === l2.num)
      );

      const s1 = l1.subgroups.map((s) => s.subject || '').join('|');
      const s2 = l2.subgroups.map((s) => s.subject || '').join('|');
      const identical = s1 === s2 && ch1.length === 0 && ch2.length === 0;

      if (identical) {
        const defaultSubj = l1.subgroups.find((s) => s.subject)?.subject || '—';
        if (l1.subgroups.length === 0) {
          lines.push(`${pairPrefix} —`);
        } else {
          const hasMultiple = l1.subgroups.length > 1;
          l1.subgroups.forEach((sg, sgIdx) => {
            const details = formatSubgroupLine(sg, sgIdx, ch1, defaultSubj, hasMultiple, isTeacherMode);
            lines.push(sgIdx === 0 ? `${pairPrefix} ${details}` : `${indent}${details}`);
          });
        }
      } else {
        const d1 = l1.subgroups
          .map((sg, sgIdx) =>
            formatSubgroupLine(
              sg,
              sgIdx,
              ch1,
              l1.subgroups.find((s) => s.subject)?.subject || '—',
              false,
              isTeacherMode
            )
          )
          .join(', ');
        const d2 = l2.subgroups
          .map((sg, sgIdx) =>
            formatSubgroupLine(
              sg,
              sgIdx,
              ch2,
              l2.subgroups.find((s) => s.subject)?.subject || '—',
              false,
              isTeacherMode
            )
          )
          .join(', ');
        lines.push(`${pairPrefix} (${l1.time}) ${d1}`);
        lines.push(`${indent}(${l2.time}) ${d2}`);
      }

      if (includeHomework) {
        pNotes
          .filter((n) => n.type === 'homework')
          .forEach((hw) => {
            const grp = hw.subgroup != null ? `[${hw.subgroup} гр] ` : '';
            lines.push(`${indent}📝 ДЗ: ${grp}${hw.text}`);
          });
      }
      if (includeNotes) {
        pNotes
          .filter((n) => n.type === 'note')
          .forEach((n) => {
            lines.push(`${indent}📌 Заметка: ${n.text}`);
          });
      }
    }

    if (idx < items.length - 1) {
      lines.push('');
    }
  });

  if (includeNotes) {
    const afterNote = notesForDay.find((n) => n.slotType === 'after_lessons');
    if (afterNote?.text?.trim()) {
      lines.push('', `📌 После уроков: ${afterNote.text}`);
    }
  }

  return lines.join('\n').trimEnd();
}

export function formatWeekScheduleForCopy(params: {
  scheduleResponse?: ScheduleResponse | null;
  fallbackWeekOffset?: number;
  isTeacherMode?: boolean;
  targetName?: string;
  showPairsSetting?: boolean;
  notesByDayIndex?: Record<number, ScheduleNote[]>;
  includeHomework?: boolean;
  includeNotes?: boolean;
}): string {
  const {
    scheduleResponse,
    fallbackWeekOffset = 0,
    isTeacherMode = false,
    targetName = '',
    showPairsSetting = false,
    notesByDayIndex = {},
    includeHomework = false,
    includeNotes = false,
  } = params;

  const weekStart = scheduleResponse?.weekStart;
  const mon = resolveMondayDate(weekStart, fallbackWeekOffset);
  const weekRangeLabel = formatWeekRangeGenitive(mon);

  const blocks: string[] = [`📆 Вся неделя, ${weekRangeLabel}`, ''];

  for (let dayIdx = 0; dayIdx < 6; dayIdx++) {
    if (dayIdx > 0) blocks.push('');
    const dayName = DAY_NAMES[dayIdx] || 'День';
    const dateLabel = getDayDateGenitiveLabel(weekStart, dayIdx, fallbackWeekOffset);
    const fullDayTitle = `${dayName}, ${dateLabel}`;

    const ds: DaySchedule | undefined = scheduleResponse?.days?.find((d) => d.dayIndex === dayIdx);
    const lessons = ds?.lessons || [];
    const notesForDay = notesByDayIndex[dayIdx] || [];
    const hasIncludedBeforeOrAfter =
      includeNotes &&
      notesForDay.some(
        (n) =>
          (n.slotType === 'before_lessons' || n.slotType === 'after_lessons') && n.text?.trim()
      );

    if (lessons.length === 0 && !hasIncludedBeforeOrAfter) {
      blocks.push(`📅 ${fullDayTitle}`);
      blocks.push('Занятий нет');
    } else {
      blocks.push(
        formatScheduleForCopy({
          dayTitle: fullDayTitle,
          lessons,
          scheduleResponse,
          dayIndex: dayIdx,
          isTeacherMode,
          targetName,
          showPairsSetting,
          notesForDay,
          includeHomework,
          includeNotes,
          headerPrefix: '📅 ',
        })
      );
    }
  }

  return blocks.join('\n').trimEnd();
}
