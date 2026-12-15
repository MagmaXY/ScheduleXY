import { lyceumApi } from './endpoints';
import { cacheManager } from '../cache/cacheManager';
import {
  ArchiveResponse,
  ClassesResponse,
  EventsResponse,
  FreeRoomsResponse,
  FreeTeachersResponse,
  ScheduleChanges,
  getChangesForLesson,
  isCancelledLesson,
  ScheduleResponse,
  TeachersResponse,
} from '../types/api';
import {
  generateFullLocalFreeRooms,
  generateFullLocalFreeTeachers,
} from '../domain/freeAvailabilityEngine';

function getCurrentMondayIso(): string {
  const now = new Date();
  const day = now.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function injectMissingLessonsFromChanges(schedule: ScheduleResponse): ScheduleResponse {
  if (!schedule.changes || !schedule.days?.length) return schedule;
  let changed = false;
  const newDays = schedule.days.map((day) => {
    const existingNums = new Set(day.lessons.map((l) => l.num));
    const added: typeof day.lessons = [];
    for (let num = 1; num <= 10; num++) {
      if (existingNums.has(num)) continue;
      const ch = getChangesForLesson(schedule, day.dayIndex, num);
      if (ch.some((c) => !isCancelledLesson(c))) {
        added.push({ num, time: '', subgroups: [] });
      }
    }
    if (added.length === 0) return day;
    changed = true;
    return {
      ...day,
      lessons: [...day.lessons, ...added].sort((a, b) => a.num - b.num),
    };
  });
  return changed ? { ...schedule, days: newDays } : schedule;
}

function normalizeScheduleWeekStart(res: ScheduleResponse, week: number): ScheduleResponse {
  if (week !== 0) return res;
  const curMonday = getCurrentMondayIso();
  if (!res.weekStart || res.weekStart < curMonday) {
    return { ...res, weekStart: curMonday };
  }
  return res;
}

export function mergeArchiveWeeksWithChanges(
  apiWeeks: string[],
  changes?: ScheduleChanges | null
): string[] {
  const curMonday = getCurrentMondayIso();
  const weekSet = new Set<string>(apiWeeks || []);

  const collectFromMap = (map?: Record<string, unknown> | null) => {
    if (!map) return;
    for (const key of Object.keys(map)) {
      const datePart = key.split('|')[1]?.trim();
      if (!datePart) continue;
      const parts = datePart.split('.');
      if (parts.length !== 3) continue;
      const dd = parseInt(parts[0], 10);
      const mm = parseInt(parts[1], 10);
      const yyyy = parseInt(parts[2], 10);
      if (isNaN(dd) || isNaN(mm) || isNaN(yyyy)) continue;
      const d = new Date(yyyy, mm - 1, dd);
      const day = d.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
      const monIso = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(
        mon.getDate()
      ).padStart(2, '0')}`;
      if (monIso < curMonday) {
        weekSet.add(monIso);
      }
    }
  };

  collectFromMap(changes?.class);
  collectFromMap(changes?.teacher);

  return Array.from(weekSet).sort((a, b) => b.localeCompare(a));
}

export const scheduleRepository = {
  async getClasses(): Promise<ClassesResponse> {
    try {
      const res = await lyceumApi.getClasses();
      if (res.items?.length > 0) {
        await cacheManager.saveClasses(res);
      }
      return res;
    } catch {
      const cached = await cacheManager.getClasses();
      return cached || { items: [] };
    }
  },

  async getTeachers(): Promise<TeachersResponse> {
    try {
      const res = await lyceumApi.getTeachers();
      if (res.items?.length > 0) {
        await cacheManager.saveTeachers(res);
      }
      return res;
    } catch {
      const cached = await cacheManager.getTeachers();
      return cached || { items: [] };
    }
  },

  async getSchedule(
    type: string,
    name: string,
    week = 0
  ): Promise<ScheduleResponse> {
    try {
      let res =
        type === 'teacher'
          ? await lyceumApi.getTeacherSchedule(name, week)
          : await lyceumApi.getClassSchedule(name, week);

      if (type === 'teacher') {
        res = await this.enrichTeacherScheduleWithGroupLabels(name, week, res);
      }

      res = normalizeScheduleWeekStart(res, week);
      res = injectMissingLessonsFromChanges(res);
      if (false && week === 0 && type === 'teacher') {
        const allClassScheds = await cacheManager.getAllCachedClassSchedules(0);
        if (allClassScheds.length > 0) {
          const norm = (v?: string | null) =>
            (v || '').trim().replace(/\s+/g, ' ').replace(/ё/gi, 'е').toLowerCase();
          const normRoom = (v?: string | null) =>
            (v || '').trim().replace(/^\(|\)$/g, '').toLowerCase();
          const isTeacher = type === 'teacher';
          const normTarget = norm(name);
          res = {
            ...res,
            days: res.days.map((day, dayIdx) => ({
              ...day,
              lessons: day.lessons.map((lesson) => {
                const targetSubgroups =
                  lesson.subgroups.length > 0
                    ? lesson.subgroups
                    : getChangesForLesson(res, dayIdx, lesson.num)
                        .filter((c) => !isCancelledLesson(c))
                        .map((c) => ({
                          label: c.group || c.subgroup || c.label || '',
                          subject: c.subject || '',
                          teacher: c.teacher || '',
                          room: c.room || '',
                          className: c.className || '',
                        }));
                if (targetSubgroups.length === 0) return lesson;
                return {
                  ...lesson,
                  subgroups: targetSubgroups.map((sg) => {
                  const sgTeacher = norm(sg.teacher);
                  const sgRoom = normRoom(sg.room);
                  const matched: string[] = [];
                  for (const clsSched of allClassScheds) {
                    const clsName = clsSched.className?.trim();
                    if (!clsName) continue;
                    if (!isTeacher && norm(clsName) === normTarget) continue;
                    const clsDay = clsSched.days[dayIdx];
                    const clsLesson = clsDay?.lessons.find((l) => l.num === lesson.num);
                    const hasSubgroupMatch = clsLesson?.subgroups.some((csg) => {
                      const cTeacher = norm(csg.teacher);
                      const cRoom = normRoom(csg.room);
                      if (isTeacher) {
                        return cTeacher === normTarget && (!sgRoom || !cRoom || cRoom === sgRoom);
                      }
                      return Boolean(sgTeacher && cTeacher === sgTeacher && sgRoom && cRoom === sgRoom);
                    });
                    const clsWithFreshChanges = res.changes
                      ? { ...clsSched, changes: res.changes, weekStart: res.weekStart || clsSched.weekStart }
                      : clsSched;
                    const clsChanges = getChangesForLesson(clsWithFreshChanges, dayIdx, lesson.num).filter(
                      (c) => !isCancelledLesson(c)
                    );
                    const hasChangeMatch = clsChanges.some((ch) => {
                      const cTeacher = norm(ch.teacher);
                      const cRoom = normRoom(ch.room);
                      if (isTeacher) {
                        return cTeacher === normTarget && (!sgRoom || !cRoom || cRoom === sgRoom);
                      }
                      return Boolean(sgTeacher && cTeacher === sgTeacher && sgRoom && cRoom === sgRoom);
                    });
                    if ((hasSubgroupMatch || hasChangeMatch) && !matched.includes(clsName)) {
                      matched.push(clsName);
                    }
                  }
                  if (matched.length === 0) return sg;
                  const existing = (sg.className || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  return {
                    ...sg,
                    className: Array.from(new Set([...existing, ...matched])).join(', '),
                  };
                }),
                };
              }),
            })),
          };
        }
      }

      await cacheManager.saveSchedule(type, name, week, res);

      if (week === 0 && type === 'teacher') {
        // Silently update changes in cache for other cached schedules
        cacheManager.updateCachedScheduleChanges(res.exportDate, res.changes);
      }

      return res;
    } catch (err) {
      const cached = await cacheManager.getSchedule(type, name, week);
      if (cached && !JSON.stringify(cached).includes('\uFFFD')) {
        return normalizeScheduleWeekStart(cached, week);
      }
      throw err;
    }
  },

  async enrichTeacherScheduleWithGroupLabels(
    teacherName: string,
    week: number,
    teacherSchedule: ScheduleResponse
  ): Promise<ScheduleResponse> {
    try {
      const classNames = new Set<string>();
      for (const day of teacherSchedule.days) {
        for (const lesson of day.lessons) {
          for (const sg of lesson.subgroups) {
            const c = sg.className?.trim();
            if (c) classNames.add(c);
          }
        }
      }

      if (classNames.size === 0) return teacherSchedule;

      const classSchedules = new Map<string, ScheduleResponse>();
      const classesToFetch: string[] = [];

      for (const c of Array.from(classNames)) {
        const cached = await cacheManager.getSchedule('class', c, week);
        if (cached && !JSON.stringify(cached).includes('\uFFFD')) {
          classSchedules.set(c, cached);
        } else {
          classesToFetch.push(c);
        }
      }

      if (classesToFetch.length > 0) {
        await Promise.all(
          classesToFetch.map(async (c) => {
            try {
              const sched = await lyceumApi.getClassSchedule(c, week);
              await cacheManager.saveSchedule('class', c, week, sched);
              classSchedules.set(c, sched);
            } catch {
              // ignore
            }
          })
        );
      }

      const cleanTeacher = teacherName.replace(/\s+/g, '').toLowerCase();

      const newDays = teacherSchedule.days.map((day) => {
        const newLessons = day.lessons.map((lesson) => {
          const newSubgroups = lesson.subgroups.map((sg) => {
            const cName = sg.className?.trim();
            if (cName && !sg.label) {
              const classSched = classSchedules.get(cName);
              const matchingClassDay = classSched?.days.find(
                (d) => d.dayIndex === day.dayIndex
              );
              const matchingClassLesson = matchingClassDay?.lessons.find(
                (l) => l.num === lesson.num
              );
              const matchingSg = matchingClassLesson?.subgroups.find((csg) => {
                const cTeacher = (csg.teacher || '')
                  .replace(/\s+/g, '')
                  .toLowerCase();
                return (
                  cTeacher === cleanTeacher ||
                  (cTeacher.length > 0 && cleanTeacher.includes(cTeacher)) ||
                  (cleanTeacher.length > 0 && cTeacher.includes(cleanTeacher))
                );
              });
              if (matchingSg?.label) {
                return { ...sg, label: matchingSg.label };
              }
            }
            return sg;
          });
          return { ...lesson, subgroups: newSubgroups };
        });
        return { ...day, lessons: newLessons };
      });

      return { ...teacherSchedule, days: newDays };
    } catch {
      return teacherSchedule;
    }
  },

  async prefetchAllClasses(force = false): Promise<ScheduleResponse[]> {
    const cached = await cacheManager.getAllCachedClassSchedules(0);
    if (!force && cached.length >= 35) {
      return cached.map((s) => normalizeScheduleWeekStart(s, 0));
    }

    let classes: { name: string }[] = [];
    try {
      const cls = await lyceumApi.getClasses();
      classes = cls.items;
    } catch {
      const c = await cacheManager.getClasses();
      classes = c?.items || [];
    }

    if (classes.length === 0) return cached;

    const results: ScheduleResponse[] = [];
    // Fetch in batches of 6
    for (let i = 0; i < classes.length; i += 6) {
      const batch = classes.slice(i, i + 6);
      const batchResults = await Promise.all(
        batch.map(async (cls) => {
          try {
            const s = normalizeScheduleWeekStart(await lyceumApi.getClassSchedule(cls.name, 0), 0);
            await cacheManager.saveSchedule('class', cls.name, 0, s);
            return s;
          } catch {
            const c = await cacheManager.getSchedule('class', cls.name, 0);
            return c ? normalizeScheduleWeekStart(c, 0) : null;
          }
        })
      );
      results.push(...batchResults.filter((s): s is ScheduleResponse => Boolean(s)));
    }

    return results.length > 0 ? results : cached;
  },

  async getFreeRooms(
    adminPassword = '',
    dayIndex = 0,
    lessonNum = 1
  ): Promise<FreeRoomsResponse> {
    try {
      return await lyceumApi.getFreeRooms(adminPassword || 'licey2026');
    } catch {
      const allClassSchedules = await this.prefetchAllClasses();
      const globalChanges = allClassSchedules.find(
        (s) => s.changes && Object.keys(s.changes.class || {}).length > 0
      )?.changes;
      const globalWeekStart = allClassSchedules.find((s) => s.weekStart)?.weekStart;
      return generateFullLocalFreeRooms(allClassSchedules, globalChanges, globalWeekStart);
    }
  },

  async getFreeTeachers(
    adminPassword = '',
    dayIndex = 0,
    lessonNum = 1
  ): Promise<FreeTeachersResponse> {
    try {
      return await lyceumApi.getFreeTeachers(adminPassword || 'licey2026');
    } catch {
      const teachers = (await this.getTeachers()).items;
      const allClassSchedules = await this.prefetchAllClasses();
      const globalChanges = allClassSchedules.find(
        (s) => s.changes && Object.keys(s.changes.class || {}).length > 0
      )?.changes;
      const globalWeekStart = allClassSchedules.find((s) => s.weekStart)?.weekStart;
      return generateFullLocalFreeTeachers(
        allClassSchedules,
        teachers,
        globalChanges,
        globalWeekStart
      );
    }
  },

  async getArchiveWeeks(): Promise<ArchiveResponse> {
    try {
      const res = await lyceumApi.getArchiveWeeks();
      if (res.weeks?.length > 0) {
        await cacheManager.saveArchiveWeeks(res);
      }
      return res;
    } catch {
      const cached = await cacheManager.getArchiveWeeks();
      return cached || { weeks: [] };
    }
  },

  async getEvents(): Promise<EventsResponse> {
    try {
      const res = await lyceumApi.getEvents();
      if (res.items?.length > 0) {
        await cacheManager.saveEvents(res);
      }
      return res;
    } catch {
      const cached = await cacheManager.getEvents();
      return cached || { items: [], categories: [] };
    }
  },
};
