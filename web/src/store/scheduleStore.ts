import { create } from 'zustand';
import {
  CalendarEvent,
  ClassItem,
  EventCategory,
  ScheduleResponse,
  TeacherItem,
} from '../types/api';
import { mergeArchiveWeeksWithChanges, scheduleRepository } from '../api/scheduleRepository';
import { getDefaultScheduleDayIndex } from '../domain/bellSchedule';
import { usePreferencesStore } from './preferencesStore';

interface ScheduleState {
  currentSchedule: ScheduleResponse | null;
  archiveSchedule: ScheduleResponse | null;
  classesList: ClassItem[];
  teachersList: TeacherItem[];
  rawArchiveWeeksList: string[];
  archiveWeeksList: string[];
  eventsList: CalendarEvent[];
  eventCategories: EventCategory[];
  isLoading: boolean;
  selectedDayIndex: number;
  selectedArchiveWeek: number;
  archiveDayIndex: number;

  // Actions
  setSelectedDayIndex: (day: number) => void;
  setSelectedArchiveWeek: (week: number) => void;
  setArchiveDayIndex: (day: number) => void;
  initBaseData: () => Promise<void>;
  loadSchedule: (type?: string, name?: string, week?: number) => Promise<void>;
  loadArchiveSchedule: (week: number) => Promise<void>;
}

let latestScheduleReqId = 0;

export const useScheduleStore = create<ScheduleState>((set, get) => ({
  currentSchedule: null,
  archiveSchedule: null,
  classesList: [],
  teachersList: [],
  rawArchiveWeeksList: [],
  archiveWeeksList: [],
  eventsList: [],
  eventCategories: [],
  isLoading: false,
  selectedDayIndex: getDefaultScheduleDayIndex(),
  selectedArchiveWeek: -1,
  archiveDayIndex: 0,

  setSelectedDayIndex: (day) => set({ selectedDayIndex: day }),
  setSelectedArchiveWeek: (week) => set({ selectedArchiveWeek: week }),
  setArchiveDayIndex: (day) => set({ archiveDayIndex: day }),

  initBaseData: async () => {
    try {
      const [cls, tch, arch, ev] = await Promise.all([
        scheduleRepository.getClasses(),
        scheduleRepository.getTeachers(),
        scheduleRepository.getArchiveWeeks(),
        scheduleRepository.getEvents(),
      ]);

      const rawWeeks = arch.weeks || [];
      set({
        classesList: cls.items || [],
        teachersList: tch.items || [],
        rawArchiveWeeksList: rawWeeks,
        archiveWeeksList: mergeArchiveWeeksWithChanges(rawWeeks, get().currentSchedule?.changes),
        eventsList: ev.items || [],
        eventCategories: ev.categories || [],
      });
    } catch {
      // ignore
    }
  },

  loadSchedule: async (typeParam?: string, nameParam?: string, week = 0) => {
    const reqId = ++latestScheduleReqId;
    const prefs = usePreferencesStore.getState();
    const type = typeParam || prefs.targetType;
    const name = nameParam || prefs.targetName;
    set({ isLoading: true });
    try {
      const res = await scheduleRepository.getSchedule(type, name, week);
      if (reqId === latestScheduleReqId) {
        set({
          currentSchedule: res,
          archiveWeeksList: mergeArchiveWeeksWithChanges(get().rawArchiveWeeksList, res.changes),
          isLoading: false,
        });
      }
    } catch {
      if (reqId === latestScheduleReqId) {
        set({ isLoading: false });
      }
    }
  },

  loadArchiveSchedule: async (week) => {
    const prefs = usePreferencesStore.getState();
    set({ selectedArchiveWeek: week, isLoading: true });
    try {
      const targetIso = get().archiveWeeksList[Math.abs(week) - 1];
      const apiIdx = targetIso ? get().rawArchiveWeeksList.indexOf(targetIso) : -1;
      if (apiIdx >= 0 || !targetIso) {
        const apiWeek = apiIdx >= 0 ? -(apiIdx + 1) : week;
        const res = await scheduleRepository.getSchedule(
          prefs.targetType,
          prefs.targetName,
          apiWeek
        );
        set({ archiveSchedule: res, isLoading: false });
      } else {
        // Synthetic past week reconstructed from current week=0 base + past changes
        const res = await scheduleRepository.getSchedule(prefs.targetType, prefs.targetName, 0);
        set({ archiveSchedule: { ...res, weekStart: targetIso }, isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },
}));
