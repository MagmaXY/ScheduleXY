package ru.nstu.lyceum.schedule.data.repository

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withContext
import ru.nstu.lyceum.schedule.data.api.ArchiveResponse
import ru.nstu.lyceum.schedule.data.api.ClassesResponse
import ru.nstu.lyceum.schedule.data.api.EventsResponse
import ru.nstu.lyceum.schedule.data.api.FreeRoomsResponse
import ru.nstu.lyceum.schedule.data.api.FreeTeachersResponse
import ru.nstu.lyceum.schedule.data.api.LyceumApiService
import ru.nstu.lyceum.schedule.data.api.ScheduleResponse
import ru.nstu.lyceum.schedule.data.api.TeachersResponse
import ru.nstu.lyceum.schedule.data.local.CacheManager
import ru.nstu.lyceum.schedule.data.local.FreeAvailabilityEngine

class ScheduleRepository(
    private val api: LyceumApiService,
    private val cache: CacheManager,
    private val prefs: PreferencesRepository
) {

    private fun getCurrentMondayIso(): String {
        val cal = java.util.Calendar.getInstance()
        val dow = cal.get(java.util.Calendar.DAY_OF_WEEK)
        val diffToMonday = if (dow == java.util.Calendar.SUNDAY) -6 else java.util.Calendar.MONDAY - dow
        cal.add(java.util.Calendar.DAY_OF_MONTH, diffToMonday)
        return String.format(
            java.util.Locale.US,
            "%04d-%02d-%02d",
            cal.get(java.util.Calendar.YEAR),
            cal.get(java.util.Calendar.MONTH) + 1,
            cal.get(java.util.Calendar.DAY_OF_MONTH)
        )
    }

    @Volatile
    private var cachedAllClassSchedulesMem: List<ScheduleResponse> = emptyList()
    @Volatile
    private var cachedAllClassSchedulesTime: Long = 0L

    private fun getCachedAllClassSchedulesFast(): List<ScheduleResponse> {
        val now = System.currentTimeMillis()
        if (cachedAllClassSchedulesMem.isNotEmpty() && now - cachedAllClassSchedulesTime < 30_000L) {
            return cachedAllClassSchedulesMem
        }
        val loaded = cache.getAllCachedClassSchedules(0)
        if (loaded.isNotEmpty()) {
            cachedAllClassSchedulesMem = loaded
            cachedAllClassSchedulesTime = now
        }
        return loaded
    }

    private fun enrichWithCombinedClasses(
        type: String,
        targetName: String,
        response: ScheduleResponse
    ): ScheduleResponse = try {
        val allClassScheds = getCachedAllClassSchedulesFast()
        if (allClassScheds.isEmpty()) response else {

        fun norm(v: String?): String = (v ?: "").trim().replace("\\s+".toRegex(), " ").replace('ё', 'е').replace('Ё', 'Е').lowercase()
        fun normRoom(v: String?): String = (v ?: "").trim().removePrefix("(").removeSuffix(")").lowercase()

        val isTeacher = type == PreferencesRepository.TYPE_TEACHER
        val normTarget = norm(targetName)

        // Pre-index changes by (className_lower, dateStr, lessonNum) in O(M) instead of O(N*M)
        val wsDate = response.weekStart?.let {
            try { java.time.LocalDate.parse(it) } catch (_: Exception) { null }
        }
        val dayDateStrs = (0..5).map { d ->
            wsDate?.plusDays(d.toLong())?.let {
                String.format(java.util.Locale.US, "%02d.%02d.%04d", it.dayOfMonth, it.monthValue, it.year)
            } ?: ""
        }
        val indexedChanges = HashMap<String, MutableList<ru.nstu.lyceum.schedule.data.api.ScheduleChangeItem>>()
        response.changes?.classChanges?.forEach { (key, item) ->
            if (item.isCancelledLesson) return@forEach
            val parts = key.split("|")
            val kTarget = norm(parts.getOrNull(0))
            val kDate = parts.getOrNull(1)?.trim() ?: item.dateStr ?: ""
            val kNum = parts.getOrNull(2)?.trim()?.toIntOrNull() ?: item.lessonNum ?: return@forEach
            if (kTarget.isNotEmpty() && kDate.isNotEmpty()) {
                indexedChanges.getOrPut("$kTarget|$kDate|$kNum") { mutableListOf() }.add(item)
            }
        }

        val newDays = response.days.mapIndexed { dayIdx, day ->
            val dateStr = dayDateStrs.getOrElse(dayIdx) { "" }
            val newLessons = day.lessons.map { lesson ->
                val selfChanges = response.getChangesForLesson(dayIdx, lesson.num).filter { !it.isCancelledLesson }
                val targetSubgroups = if (lesson.subgroups.isNotEmpty()) {
                    lesson.subgroups
                } else {
                    if (selfChanges.isEmpty()) return@map lesson
                    selfChanges.map { c ->
                        ru.nstu.lyceum.schedule.data.api.Subgroup(
                            label = c.group ?: c.subgroup ?: c.label,
                            subject = c.subject,
                            teacher = c.teacher,
                            room = c.room,
                            className = c.className
                        )
                    }
                }
                val newSubgroups = targetSubgroups.map { sg ->
                    val matchingSelfChange = selfChanges.firstOrNull { ch ->
                        val chGrp = (ch.group ?: ch.subgroup ?: ch.label)?.trim()
                        val sgGrp = sg.label?.trim()
                        (chGrp.isNullOrEmpty() || sgGrp.isNullOrEmpty() || chGrp == sgGrp)
                    }
                    val sgTeacher = norm(matchingSelfChange?.teacher?.takeIf { it.isNotBlank() } ?: sg.teacher)
                    val sgRoom = normRoom(matchingSelfChange?.room?.takeIf { it.isNotBlank() } ?: sg.room)
                    val matchedClasses = mutableListOf<String>()

                    for (clsSched in allClassScheds) {
                        val clsName = clsSched.className?.trim() ?: continue
                        val normCls = norm(clsName)
                        if (!isTeacher && normCls == normTarget) continue
                        val clsChanges = if (dateStr.isNotEmpty()) {
                            indexedChanges["$normCls|$dateStr|${lesson.num}"].orEmpty()
                        } else emptyList()

                        val hasMatch = if (clsChanges.isNotEmpty()) {
                            clsChanges.any { ch ->
                                val cTeacher = norm(ch.teacher)
                                val cRoom = normRoom(ch.room)
                                if (isTeacher) {
                                    cTeacher == normTarget && (sgRoom.isEmpty() || cRoom.isEmpty() || cRoom == sgRoom)
                                } else {
                                    sgTeacher.isNotEmpty() && cTeacher == sgTeacher && sgRoom.isNotEmpty() && cRoom == sgRoom
                                }
                            }
                        } else {
                            val clsDay = clsSched.days.getOrNull(dayIdx)
                            val clsLesson = clsDay?.lessons?.firstOrNull { it.num == lesson.num }
                            clsLesson?.subgroups?.any { csg ->
                                val cTeacher = norm(csg.teacher)
                                val cRoom = normRoom(csg.room)
                                if (isTeacher) {
                                    cTeacher == normTarget && (sgRoom.isEmpty() || cRoom.isEmpty() || cRoom == sgRoom)
                                } else {
                                    sgTeacher.isNotEmpty() && cTeacher == sgTeacher && sgRoom.isNotEmpty() && cRoom == sgRoom
                                }
                            } == true
                        }
                        if (hasMatch && !matchedClasses.contains(clsName)) {
                            matchedClasses.add(clsName)
                        }
                    }

                    if (matchedClasses.isNotEmpty()) {
                        val existing = (sg.className ?: "").split(",").map { it.trim() }.filter { it.isNotEmpty() }
                        val merged = (existing + matchedClasses).distinct().joinToString(", ")
                        sg.copy(className = merged)
                    } else {
                        sg
                    }
                }
                lesson.copy(subgroups = newSubgroups)
            }
            day.copy(lessons = newLessons)
        }
        response.copy(days = newDays)
        }
    } catch (_: Exception) {
        response
    }

    private fun injectMissingLessonsFromChanges(response: ScheduleResponse): ScheduleResponse {
        if (response.changes == null || response.days.isEmpty()) return response
        var changed = false
        val newDays = response.days.map { day ->
            val existingNums = day.lessons.map { it.num }.toSet()
            val added = mutableListOf<ru.nstu.lyceum.schedule.data.api.Lesson>()
            for (num in 1..10) {
                if (num in existingNums) continue
                val ch = response.getChangesForLesson(day.dayIndex, num)
                if (ch.any { !it.isCancelledLesson }) {
                    added.add(ru.nstu.lyceum.schedule.data.api.Lesson(num = num, time = "", subgroups = emptyList()))
                }
            }
            if (added.isEmpty()) {
                day
            } else {
                changed = true
                day.copy(lessons = (day.lessons + added).sortedBy { it.num })
            }
        }
        return if (changed) response.copy(days = newDays) else response
    }

    private fun normalizeScheduleWeekStart(response: ScheduleResponse, week: Int): ScheduleResponse {
        val normalized = if (week != 0) {
            response
        } else {
            val curMonday = getCurrentMondayIso()
            val ws = response.weekStart
            if (ws.isNullOrBlank() || ws < curMonday) {
                response.copy(weekStart = curMonday)
            } else {
                response
            }
        }
        return injectMissingLessonsFromChanges(normalized)
    }

    fun mergeArchiveWeeksWithChanges(
        apiWeeks: List<String>,
        changes: ru.nstu.lyceum.schedule.data.api.ScheduleChanges?
    ): List<String> {
        val curMonday = getCurrentMondayIso()
        val weekSet = linkedSetOf<String>()
        weekSet.addAll(apiWeeks)

        fun collectKeys(keys: Set<String>?) {
            keys?.forEach { key ->
                val datePart = key.split("|").getOrNull(1)?.trim() ?: return@forEach
                val parts = datePart.split(".")
                if (parts.size != 3) return@forEach
                val dd = parts[0].toIntOrNull() ?: return@forEach
                val mm = parts[1].toIntOrNull() ?: return@forEach
                val yyyy = parts[2].toIntOrNull() ?: return@forEach
                val cal = java.util.Calendar.getInstance().apply {
                    set(yyyy, mm - 1, dd, 0, 0, 0)
                    set(java.util.Calendar.MILLISECOND, 0)
                }
                val dow = cal.get(java.util.Calendar.DAY_OF_WEEK)
                val diff = if (dow == java.util.Calendar.SUNDAY) -6 else java.util.Calendar.MONDAY - dow
                cal.add(java.util.Calendar.DAY_OF_MONTH, diff)
                val monIso = String.format(
                    java.util.Locale.US,
                    "%04d-%02d-%02d",
                    cal.get(java.util.Calendar.YEAR),
                    cal.get(java.util.Calendar.MONTH) + 1,
                    cal.get(java.util.Calendar.DAY_OF_MONTH)
                )
                if (monIso < curMonday) {
                    weekSet.add(monIso)
                }
            }
        }

        collectKeys(changes?.classChanges?.keys)
        collectKeys(changes?.teacherChanges?.keys)

        return weekSet.sortedDescending()
    }

    suspend fun getClasses(): ClassesResponse = withContext(Dispatchers.IO) {
        try {
            val response = api.getClasses()
            if (response.items.isNotEmpty()) {
                cache.saveClasses(response)
            }
            response
        } catch (e: Exception) {
            cache.getClasses() ?: ClassesResponse()
        }
    }

    suspend fun getTeachers(): TeachersResponse = withContext(Dispatchers.IO) {
        try {
            val response = api.getTeachers()
            if (response.items.isNotEmpty()) {
                cache.saveTeachers(response)
            }
            response
        } catch (e: Exception) {
            cache.getTeachers() ?: TeachersResponse()
        }
    }

    suspend fun getSchedule(type: String, name: String, week: Int = 0): Result<ScheduleResponse> = withContext(Dispatchers.IO) {
        try {
            var response = if (type == PreferencesRepository.TYPE_TEACHER) {
                api.getTeacherSchedule(name, week)
            } else {
                api.getClassSchedule(name, week)
            }

            if (type == PreferencesRepository.TYPE_TEACHER) {
                response = enrichTeacherScheduleWithGroupLabels(name, week, response)
            }

            response = normalizeScheduleWeekStart(response, week)

            cache.saveSchedule(type, name, week, response)
            if (week == 0) {
                // Silently update changes in cache for all other cached schedules in background (non-blocking)
                java.util.concurrent.Executors.newSingleThreadExecutor().execute {
                    try {
                        cache.updateCachedScheduleChanges(response.exportDate, response.changes)
                    } catch (_: Exception) {}
                }

                // Check notifications for both favorite class and favorite teacher
                try {
                    ru.nstu.lyceum.schedule.notifications.ScheduleNotificationManager.checkForScheduleUpdates(
                        context = ru.nstu.lyceum.schedule.LyceumApp.instance,
                        newSchedule = response
                    )
                } catch (_: Exception) {}
            }
            Result.success(response)
        } catch (e: Exception) {
            val cached = cache.getSchedule(type, name, week)
            if (cached != null) {
                Result.success(normalizeScheduleWeekStart(cached, week))
            } else {
                Result.failure(e)
            }
        }
    }

    /**
     * Enriches teacher schedule subgroups with subgroup labels (e.g. "гр. 1", "гр. 2")
     * fetched from the corresponding class schedules.
     */
    private suspend fun enrichTeacherScheduleWithGroupLabels(
        teacherName: String,
        week: Int,
        teacherSchedule: ScheduleResponse
    ): ScheduleResponse = withContext(Dispatchers.IO) {
        try {
            // Find all distinct classes mentioned in this teacher's schedule
            val classNames = mutableSetOf<String>()
            teacherSchedule.days.forEach { day ->
                day.lessons.forEach { lesson ->
                    lesson.subgroups.forEach { sg ->
                        val c = sg.className?.trim()
                        if (!c.isNullOrBlank()) {
                            classNames.add(c)
                        }
                    }
                }
            }

            if (classNames.isEmpty()) return@withContext teacherSchedule

            // Fetch class schedules (from cache or API)
            val classSchedules = mutableMapOf<String, ScheduleResponse>()
            val classesToFetch = mutableListOf<String>()

            for (c in classNames) {
                val cached = cache.getSchedule(PreferencesRepository.TYPE_CLASS, c, week)
                if (cached != null) {
                    classSchedules[c] = cached
                } else {
                    classesToFetch.add(c)
                }
            }

            if (classesToFetch.isNotEmpty()) {
                val dispatcher = Dispatchers.IO.limitedParallelism(6)
                val deferreds = classesToFetch.map { c ->
                    async(dispatcher) {
                        try {
                            val sched = api.getClassSchedule(c, week)
                            cache.saveSchedule(PreferencesRepository.TYPE_CLASS, c, week, sched)
                            c to sched
                        } catch (_: Exception) {
                            null
                        }
                    }
                }
                deferreds.awaitAll().filterNotNull().forEach { (c, sched) ->
                    classSchedules[c] = sched
                }
            }

            val cleanTeacher = teacherName.replace("\\s+".toRegex(), "").lowercase()

            val newDays = teacherSchedule.days.map { day ->
                val newLessons = day.lessons.map { lesson ->
                    val newSubgroups = lesson.subgroups.map { sg ->
                        val cName = sg.className?.trim()
                        if (!cName.isNullOrBlank() && sg.label.isNullOrBlank()) {
                            val classSched = classSchedules[cName]
                            val matchingClassDay = classSched?.days?.firstOrNull { it.dayIndex == day.dayIndex }
                            val matchingClassLesson = matchingClassDay?.lessons?.firstOrNull { it.num == lesson.num }
                            val matchingSg = matchingClassLesson?.subgroups?.firstOrNull { csg ->
                                val cTeacher = (csg.teacher ?: "").replace("\\s+".toRegex(), "").lowercase()
                                cTeacher == cleanTeacher || (cTeacher.isNotEmpty() && cleanTeacher.contains(cTeacher)) || (cleanTeacher.isNotEmpty() && cTeacher.contains(cleanTeacher))
                            }
                            if (matchingSg != null && !matchingSg.label.isNullOrBlank()) {
                                sg.copy(label = matchingSg.label)
                            } else {
                                sg
                            }
                        } else {
                            sg
                        }
                    }
                    lesson.copy(subgroups = newSubgroups)
                }
                day.copy(lessons = newLessons)
            }

            teacherSchedule.copy(days = newDays)
        } catch (_: Exception) {
            teacherSchedule
        }
    }

    /**
     * Silently fetches schedule for any target and updates its cache in the background without triggering notifications.
     */
    suspend fun fetchAndCacheDirectly(type: String, name: String, week: Int = 0): ScheduleResponse? = withContext(Dispatchers.IO) {
        try {
            var response = if (type == PreferencesRepository.TYPE_TEACHER) {
                api.getTeacherSchedule(name, week)
            } else {
                api.getClassSchedule(name, week)
            }
            if (type == PreferencesRepository.TYPE_TEACHER) {
                response = enrichTeacherScheduleWithGroupLabels(name, week, response)
            }
            response = normalizeScheduleWeekStart(response, week)
            cache.saveSchedule(type, name, week, response)
            response
        } catch (_: Exception) {
            null
        }
    }

    suspend fun getArchiveWeeks(): ArchiveResponse = withContext(Dispatchers.IO) {
        try {
            val response = api.getArchiveWeeks()
            if (response.weeks.isNotEmpty()) {
                cache.saveArchiveWeeks(response)
            }
            response
        } catch (e: Exception) {
            cache.getArchiveWeeks() ?: ArchiveResponse()
        }
    }

    suspend fun getEvents(): EventsResponse = withContext(Dispatchers.IO) {
        try {
            val response = api.getEvents()
            if (response.items.isNotEmpty()) {
                cache.saveEvents(response)
            }
            response
        } catch (e: Exception) {
            cache.getEvents() ?: EventsResponse()
        }
    }

    fun getCachedSchedule(type: String, name: String, week: Int = 0): ScheduleResponse? {
        return cache.getSchedule(type, name, week)
    }

    fun getCachedAllClassSchedules(): List<ScheduleResponse> {
        return cache.getAllCachedClassSchedules(0)
    }

    suspend fun clearCache() = withContext(Dispatchers.IO) {
        cache.clearCache()
    }

    suspend fun prefetchAllClasses(force: Boolean = false): List<ScheduleResponse> = withContext(Dispatchers.IO) {
        val cached = cache.getAllCachedClassSchedules(0)
        if (!force && cached.size >= 35) {
            return@withContext cached
        }

        val classes = try {
            api.getClasses().items
        } catch (e: Exception) {
            cache.getClasses()?.items ?: emptyList()
        }
        if (classes.isEmpty()) return@withContext cached

        val dispatcher = Dispatchers.IO.limitedParallelism(10)
        val deferreds = classes.map { cls ->
            async(dispatcher) {
                try {
                    val s = api.getClassSchedule(cls.name, 0)
                    cache.saveSchedule(PreferencesRepository.TYPE_CLASS, cls.name, 0, s)
                    s
                } catch (e: Exception) {
                    cache.getSchedule(PreferencesRepository.TYPE_CLASS, cls.name, 0)
                }
            }
        }
        val results = deferreds.awaitAll().filterNotNull()
        if (results.isNotEmpty()) results else cached
    }

    suspend fun getFreeRooms(dayIndex: Int, lessonNum: Int): FreeRoomsResponse = withContext(Dispatchers.IO) {
        try {
            // First attempt with admin password
            api.getFreeRooms(prefs.adminPassword)
        } catch (e: Exception) {
            // Seamlessly fall back to local calculation engine using all 39 class schedules
            val allClassSchedules = prefetchAllClasses()
            FreeAvailabilityEngine.generateFullLocalFreeRooms(allClassSchedules)
        }
    }

    suspend fun getFreeTeachers(dayIndex: Int, lessonNum: Int): FreeTeachersResponse = withContext(Dispatchers.IO) {
        try {
            // First attempt with admin password
            api.getFreeTeachers(prefs.adminPassword)
        } catch (e: Exception) {
            // Fallback to local calculation engine
            val teachers = getTeachers().items
            val allClassSchedules = prefetchAllClasses()
            FreeAvailabilityEngine.generateFullLocalFreeTeachers(allClassSchedules, teachers)
        }
    }

    suspend fun checkAdminPassword(password: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.checkAdminPassword(password)
            res.ok
        } catch (e: Exception) {
            false
        }
    }

    suspend fun refreshServer(): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = api.refreshSchedule()
            res.isSuccessful
        } catch (e: Exception) {
            false
        }
    }
}
