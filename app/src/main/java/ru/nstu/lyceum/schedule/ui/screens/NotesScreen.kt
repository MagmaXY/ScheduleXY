package ru.nstu.lyceum.schedule.ui.screens

import androidx.compose.foundation.BorderStroke

import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator

import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Update
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import ru.nstu.lyceum.schedule.data.api.ClassItem
import ru.nstu.lyceum.schedule.data.api.ScheduleResponse
import ru.nstu.lyceum.schedule.data.api.TeacherItem
import ru.nstu.lyceum.schedule.data.local.NoteFilesManager
import ru.nstu.lyceum.schedule.data.local.NoteType
import ru.nstu.lyceum.schedule.data.local.NotesRepository
import ru.nstu.lyceum.schedule.data.local.ScheduleNote
import ru.nstu.lyceum.schedule.data.local.SlotType
import ru.nstu.lyceum.schedule.data.repository.PreferencesRepository
import ru.nstu.lyceum.schedule.data.sync.ClassShareRepository
import ru.nstu.lyceum.schedule.data.sync.SharedClassNoteDto
import ru.nstu.lyceum.schedule.ui.components.NoteEditDialog
import ru.nstu.lyceum.schedule.ui.util.MarkdownRenderer
import ru.nstu.lyceum.schedule.ui.util.NotesTimeHelper

@Composable
fun NotesScreen(
    notesRepository: NotesRepository,
    classesList: List<ClassItem> = emptyList(),
    teachersList: List<TeacherItem> = emptyList(),
    targetType: String = PreferencesRepository.TYPE_CLASS,
    targetName: String = "",
    isFavorite: Boolean = false,
    favoriteClass: String? = null,
    favoriteTeacher: String? = null,
    classTeachers: List<String> = emptyList(),
    teacherClasses: List<String> = emptyList(),
    onTargetTypeChanged: (String) -> Unit = {},
    onTargetNameChanged: (String) -> Unit = {},
    onToggleFavorite: () -> Unit = {},
    targetDateFocus: String? = null,
    scheduleResponse: ScheduleResponse?,
    userSubgroup: Int = 1,
    userTechSubgroup: Int = 1,
    isMiddleSchool: Boolean = false,
    overlaySwipeAnimation: Boolean = true,
    onDownloadRemoteFile: (suspend (String) -> ByteArray?)? = null,
    isYandexSynced: Boolean = false,
    classShareRepository: ClassShareRepository? = null,
    onNavigateToSchedule: ((weekOffset: Int, dayIndex: Int) -> Unit)? = null
) {
    val isTeacherMode = targetType == PreferencesRepository.TYPE_TEACHER
    var dropdownExpanded by remember { mutableStateOf(false) }
    var filterQuery by remember { mutableStateOf("") }

    val context = LocalContext.current
    val colorScheme = MaterialTheme.colorScheme
    val allNotes by notesRepository.allNotes.collectAsState()

    var selectedFilter by remember { mutableStateOf("ALL") } // ALL, HW, NOTES, DEBTS
    var noteToEdit by remember { mutableStateOf<ScheduleNote?>(null) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var createDialogType by remember(isTeacherMode) { mutableStateOf(if (isTeacherMode) NoteType.NOTE else NoteType.HOMEWORK) }
    var searchQuery by remember { mutableStateOf("") }
    val screenScope = rememberCoroutineScope()
    var isCheckingClassNotes by remember { mutableStateOf(false) }
    var incomingSharedNotes by remember { mutableStateOf<List<SharedClassNoteDto>?>(null) }
    var isImportingShared by remember { mutableStateOf(false) }
    var sharingNoteId by remember { mutableStateOf<String?>(null) }
    var pendingShareNote by remember { mutableStateOf<ScheduleNote?>(null) }
    var showMoodleLoginDialog by remember { mutableStateOf(false) }
    var isMoodleLoggingIn by remember { mutableStateOf(false) }

    val groupRepo = remember { ru.nstu.lyceum.schedule.data.sync.GroupShareRepository(context) }
    var savedGroupCode by remember { mutableStateOf(groupRepo.getSavedGroupCode()) }
    var showGroupDialog by remember { mutableStateOf(false) }
    var addMenuExpanded by remember { mutableStateOf(false) }
    var groupCodeInput by remember { mutableStateOf("") }
    var groupStatus by remember { mutableStateOf<String?>(null) }
    var groupBusy by remember { mutableStateOf(false) }
    var shareMenuNote by remember { mutableStateOf<ScheduleNote?>(null) }

    val todayIso = remember { NotesTimeHelper.getTodayIso() }

    // Filter by target class / teacher
    val currentTargetNotes = remember(allNotes, targetName) {
        allNotes.filter { it.targetName == targetName }
    }

    val debts = remember(currentTargetNotes, todayIso) {
        currentTargetNotes.filter {
            !it.isDeleted && it.type == NoteType.HOMEWORK && !it.isCompleted && (it.date < todayIso || it.transferPending)
        }.sortedBy { it.date }
    }

    val displayedNotes = remember(currentTargetNotes, selectedFilter, todayIso, searchQuery) {
        val base = when (selectedFilter) {
            "HW" -> currentTargetNotes.filter { it.type == NoteType.HOMEWORK && (it.date >= todayIso || it.transferPending) }
                .sortedWith(compareBy({ if (it.transferPending) "9999-99-99" else it.date }, { it.lessonNum ?: 99 }))
            "NOTES" -> currentTargetNotes.filter { it.type == NoteType.NOTE && it.date >= todayIso }
                .sortedWith(compareBy({ it.date }, { it.slotType.ordinal }, { it.lessonNum ?: 99 }))
            "DEBTS" -> debts
            else -> currentTargetNotes.filter { it.date >= todayIso || it.transferPending }
                .sortedWith(compareBy({ if (it.transferPending) "9999-99-99" else it.date }, { it.type.ordinal }, { it.lessonNum ?: 99 }))
        }
        val q = searchQuery.trim().lowercase().replace('ё', 'е')
        if (q.isEmpty()) {
            base
        } else {
            base.filter { note ->
                val hay = buildString {
                    append(note.text).append(' ')
                    append(note.subject ?: "").append(' ')
                    append(note.date).append(' ')
                    note.attachments?.forEach { append(it.name).append(' ') }
                }.lowercase().replace('ё', 'е')
                hay.contains(q)
            }
        }
    }

    LaunchedEffect(scheduleResponse) {
        if (scheduleResponse != null) {
            NotesTimeHelper.checkAndRelocateCancelledHomework(
                notesRepository = notesRepository,
                schedule = scheduleResponse,
                userSubgroup = userSubgroup,
                userTechSubgroup = userTechSubgroup,
                isMiddleSchool = isMiddleSchool
            )
            NotesTimeHelper.resolvePendingTransfers(
                notesRepository = notesRepository,
                schedule = scheduleResponse,
                userSubgroup = userSubgroup,
                userTechSubgroup = userTechSubgroup,
                isMiddleSchool = isMiddleSchool
            )
        }
    }

    val listState = rememberLazyListState()

    // Auto-scroll to targetDateFocus if provided
    LaunchedEffect(targetDateFocus) {
        if (!targetDateFocus.isNullOrBlank()) {
            val idx = displayedNotes.indexOfFirst { it.date == targetDateFocus }
            if (idx >= 0) {
                listState.animateScrollToItem(idx)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colorScheme.background)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Top Header: Target Selector (Classes, Teachers, Dropdown, Favorite Star) & Filter Chips
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = colorScheme.surface,
                tonalElevation = 1.dp
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    // Top row with Class/Teacher toggle and Selector Box with Star Favorite Button
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        // Left: Two flat rectangles of background color without borders/corners
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val classSelected = !isTeacherMode
                            Box(
                                modifier = Modifier
                                    .height(34.dp)
                                    .clickable { onTargetTypeChanged(PreferencesRepository.TYPE_CLASS) }
                                    .padding(horizontal = 10.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = "Классы",
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = if (classSelected) FontWeight.Bold else FontWeight.Medium,
                                        fontSize = 13.sp
                                    ),
                                    color = if (classSelected) colorScheme.onSurface else colorScheme.onSurfaceVariant
                                )
                            }

                            Spacer(modifier = Modifier.width(4.dp))

                            val teacherSelected = isTeacherMode
                            Box(
                                modifier = Modifier
                                    .height(34.dp)
                                    .clickable { onTargetTypeChanged(PreferencesRepository.TYPE_TEACHER) }
                                    .padding(horizontal = 10.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = "Учителя",
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = if (teacherSelected) FontWeight.Bold else FontWeight.Medium,
                                        fontSize = 13.sp
                                    ),
                                    color = if (teacherSelected) colorScheme.onSurface else colorScheme.onSurfaceVariant
                                )
                            }
                        }

                        // Right: Target Selector Box and Star Favorite Button
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            // Target Selector Box: no borders, fill in color of header, icon 👥 or 👤
                            Box {
                                Surface(
                                    modifier = Modifier
                                        .height(34.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable { dropdownExpanded = true },
                                    shape = RoundedCornerShape(8.dp),
                                    color = colorScheme.surface
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxHeight()
                                            .padding(horizontal = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(
                                            imageVector = if (isTeacherMode) Icons.Default.Person else Icons.Default.Group,
                                            contentDescription = null,
                                            tint = colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(15.dp)
                                        )
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text(
                                            text = targetName.ifEmpty { if (isTeacherMode) "Учитель" else "Класс" },
                                            style = MaterialTheme.typography.titleSmall.copy(
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 12.5.sp
                                            ),
                                            color = colorScheme.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Spacer(modifier = Modifier.width(2.dp))
                                        Icon(
                                            imageVector = Icons.Default.ArrowDropDown,
                                            contentDescription = "Выбрать",
                                            tint = colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }

                                DropdownMenu(
                                    expanded = dropdownExpanded,
                                    onDismissRequest = {
                                        dropdownExpanded = false
                                        filterQuery = ""
                                    },
                                    modifier = Modifier
                                        .fillMaxWidth(0.85f)
                                        .height(360.dp)
                                        .background(colorScheme.surfaceContainerHigh)
                                ) {
                                    OutlinedTextField(
                                        value = filterQuery,
                                        onValueChange = { filterQuery = it },
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(8.dp),
                                        placeholder = { Text("Поиск...", style = MaterialTheme.typography.bodyMedium, color = colorScheme.outline) },
                                        colors = OutlinedTextFieldDefaults.colors(
                                            focusedTextColor = colorScheme.onSurface,
                                            unfocusedTextColor = colorScheme.onSurface,
                                            focusedContainerColor = colorScheme.surface,
                                            unfocusedContainerColor = colorScheme.surface,
                                            cursorColor = colorScheme.primary,
                                            focusedBorderColor = colorScheme.primary,
                                            unfocusedBorderColor = colorScheme.outlineVariant
                                        ),
                                        singleLine = true
                                    )

                                    val groups = remember(isTeacherMode, classesList, teachersList, favoriteClass, favoriteTeacher, classTeachers, teacherClasses) {
                                        if (isTeacherMode) {
                                            val allNames = teachersList.map { it.name }
                                            val favItem = favoriteTeacher?.takeIf { ft -> allNames.any { it.equals(ft, ignoreCase = true) } }
                                                ?.let { ft -> allNames.first { it.equals(ft, ignoreCase = true) } }
                                            val cTeachers = classTeachers.mapNotNull { ct ->
                                                allNames.firstOrNull { it.equals(ct, ignoreCase = true) || it.contains(ct, ignoreCase = true) }
                                            }.filter { it != favItem }.distinct()
                                            val other = allNames.filter { it != favItem && it !in cTeachers }

                                            buildList {
                                                if (favItem != null) {
                                                    add("Избранный учитель" to listOf(favItem))
                                                }
                                                if (cTeachers.isNotEmpty()) {
                                                    val header = if (!favoriteClass.isNullOrBlank()) "Учителя $favoriteClass" else "Учителя класса"
                                                    add(header to cTeachers)
                                                }
                                                if (other.isNotEmpty()) {
                                                    val header = if (favItem != null || cTeachers.isNotEmpty()) "Все учителя" else null
                                                    add(header to other)
                                                }
                                            }
                                        } else {
                                            val allNames = classesList.map { it.name }
                                            val favItem = favoriteClass?.takeIf { it in allNames }
                                            val gradePrefix = favoriteClass?.takeWhile { it.isDigit() }
                                            val parallel = if (!gradePrefix.isNullOrBlank()) {
                                                allNames.filter { it != favItem && it.takeWhile { c -> c.isDigit() } == gradePrefix }
                                            } else emptyList()
                                            val tClasses = teacherClasses.filter { it in allNames && it != favItem && it !in parallel }
                                            val other = allNames.filter { it != favItem && it !in parallel && it !in tClasses }

                                            buildList {
                                                if (favItem != null) {
                                                    add("Избранный класс" to listOf(favItem))
                                                }
                                                if (parallel.isNotEmpty()) {
                                                    add("Параллель $gradePrefix классов" to parallel)
                                                }
                                                if (tClasses.isNotEmpty()) {
                                                    val header = if (!favoriteTeacher.isNullOrBlank()) "Уроки: $favoriteTeacher" else "Классы учителя"
                                                    add(header to tClasses)
                                                }
                                                if (other.isNotEmpty()) {
                                                    val header = if (favItem != null || parallel.isNotEmpty() || tClasses.isNotEmpty()) "Все классы" else null
                                                    add(header to other)
                                                }
                                            }
                                        }
                                    }

                                    @Composable
                                    fun RenderDropdownItem(name: String) {
                                        val isFav = (isTeacherMode && name.equals(favoriteTeacher, ignoreCase = true)) ||
                                                (!isTeacherMode && name == favoriteClass)
                                        val isCurrent = name == targetName
                                        DropdownMenuItem(
                                            text = {
                                                Row(verticalAlignment = Alignment.CenterVertically) {
                                                    Icon(
                                                        imageVector = if (isFav) Icons.Default.Star else (if (isTeacherMode) Icons.Default.Person else Icons.Default.Group),
                                                        contentDescription = null,
                                                        tint = if (isCurrent) colorScheme.primary else colorScheme.onSurfaceVariant,
                                                        modifier = Modifier.size(15.dp)
                                                    )
                                                    Spacer(modifier = Modifier.width(6.dp))
                                                    Text(
                                                        name,
                                                        style = MaterialTheme.typography.bodyMedium.copy(
                                                            fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Normal
                                                        ),
                                                        color = if (isCurrent) colorScheme.primary else colorScheme.onSurface
                                                    )
                                                }
                                            },
                                            colors = MenuDefaults.itemColors(textColor = colorScheme.onSurface),
                                            onClick = {
                                                onTargetNameChanged(name)
                                                dropdownExpanded = false
                                                filterQuery = ""
                                            }
                                        )
                                    }

                                    if (filterQuery.isNotBlank()) {
                                        val query = filterQuery.trim()
                                        val filteredItems = groups.flatMap { it.second }.distinct().filter { it.contains(query, ignoreCase = true) }
                                        filteredItems.forEach { name ->
                                            RenderDropdownItem(name)
                                        }
                                    } else {
                                        groups.forEach { (header, groupItems) ->
                                            if (!header.isNullOrBlank()) {
                                                Text(
                                                    text = header,
                                                    style = MaterialTheme.typography.labelSmall.copy(
                                                        fontWeight = FontWeight.SemiBold,
                                                        fontSize = 11.sp
                                                    ),
                                                    color = colorScheme.onSurfaceVariant,
                                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)
                                                )
                                            }
                                            groupItems.forEach { name ->
                                                RenderDropdownItem(name)
                                            }
                                        }
                                    }
                                }
                            }

                            // Favorite Star Button: fill in color of header, no borders/box outline, dark gray star
                            val favIconColor = colorScheme.onSurfaceVariant

                            IconButton(
                                onClick = onToggleFavorite,
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    imageVector = if (isFavorite) Icons.Filled.Star else Icons.Outlined.StarOutline,
                                    contentDescription = "Избранное",
                                    tint = favIconColor,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                    }

                    // Filters row (horizontal scrollable list) and "Очистить сделанные"
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier
                                .weight(1f, fill = false)
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            FilterChip(
                                selected = selectedFilter == "ALL",
                                onClick = { selectedFilter = "ALL" },
                                label = { Text("Все") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = colorScheme.primaryContainer,
                                    selectedLabelColor = colorScheme.onPrimaryContainer
                                )
                            )

                            if (!isTeacherMode) {
                                FilterChip(
                                    selected = selectedFilter == "HW",
                                    onClick = { selectedFilter = "HW" },
                                    label = { Text("ДЗ") },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = colorScheme.primaryContainer,
                                        selectedLabelColor = colorScheme.onPrimaryContainer
                                    )
                                )
                            }

                            FilterChip(
                                selected = selectedFilter == "NOTES",
                                onClick = { selectedFilter = "NOTES" },
                                label = { Text("Заметки") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = colorScheme.primaryContainer,
                                    selectedLabelColor = colorScheme.onPrimaryContainer
                                )
                            )

                            if (!isTeacherMode) {
                                FilterChip(
                                    selected = selectedFilter == "DEBTS",
                                    onClick = { selectedFilter = "DEBTS" },
                                    label = {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text("Долги")
                                            if (debts.isNotEmpty()) {
                                                Spacer(modifier = Modifier.width(4.dp))
                                                Surface(
                                                    shape = CircleShape,
                                                    color = colorScheme.error,
                                                    modifier = Modifier.size(16.dp)
                                                ) {
                                                    Box(contentAlignment = Alignment.Center) {
                                                        Text(
                                                            text = debts.size.toString(),
                                                            style = MaterialTheme.typography.labelSmall.copy(
                                                                fontSize = 9.sp,
                                                                fontWeight = FontWeight.Bold
                                                            ),
                                                            color = colorScheme.onError
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = colorScheme.errorContainer,
                                        selectedLabelColor = colorScheme.onErrorContainer
                                    )
                                )
                            }

                            val trashCount = remember(allNotes, targetName) {
                                allNotes.count { it.targetName == targetName && it.isDeleted }
                            }
                            FilterChip(
                                selected = selectedFilter == "TRASH",
                                onClick = { selectedFilter = "TRASH" },
                                label = { Text(if (trashCount > 0) "Корзина ($trashCount)" else "Корзина") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = colorScheme.surfaceVariant,
                                    selectedLabelColor = colorScheme.onSurface
                                )
                            )
                        }

                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (false && !isTeacherMode && classShareRepository != null && targetName.isNotBlank()) {
                                IconButton(
                                    onClick = {
                                        if (!classShareRepository.isMoodleAuthenticated()) {
                                            showMoodleLoginDialog = true
                                        } else if (!classShareRepository.canShareToClass(targetName)) {
                                            val myClass = classShareRepository.getMoodleClassName() ?: "не определён"
                                            Toast.makeText(
                                                context,
                                                "Вы можете скачивать ДЗ только своего класса ($myClass)",
                                                Toast.LENGTH_LONG
                                            ).show()
                                        } else if (!isCheckingClassNotes) {
                                            isCheckingClassNotes = true
                                            screenScope.launch {
                                                val res = classShareRepository.fetchNewNotesForClass(targetName)
                                                isCheckingClassNotes = false
                                                res.onSuccess { fresh ->
                                                    if (fresh.isEmpty()) {
                                                        Toast.makeText(context, "Новых записей для $targetName нет", Toast.LENGTH_SHORT).show()
                                                    } else {
                                                        incomingSharedNotes = fresh
                                                    }
                                                }.onFailure { err ->
                                                    Toast.makeText(context, err.message ?: "Ошибка обновления", Toast.LENGTH_LONG).show()
                                                }
                                            }
                                        }
                                    },
                                    modifier = Modifier.size(34.dp)
                                ) {
                                    if (isCheckingClassNotes) {
                                        CircularProgressIndicator(
                                            modifier = Modifier.size(16.dp),
                                            strokeWidth = 2.dp,
                                            color = colorScheme.primary
                                        )
                                    } else {
                                        Icon(
                                            imageVector = Icons.Default.Refresh,
                                            contentDescription = "Обновить ДЗ и заметки класса",
                                            tint = colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                            }

                        }
                    }

                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = androidx.compose.ui.graphics.Color.Transparent,
                        border = androidx.compose.foundation.BorderStroke(1.dp, colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 4.dp, end = 4.dp, top = 2.dp, bottom = 8.dp)
                            .height(38.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 10.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Search,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp),
                                tint = colorScheme.onSurfaceVariant
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Box(
                                modifier = Modifier.weight(1f),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (searchQuery.isEmpty()) {
                                    Text(
                                        "Поиск по ДЗ, заметкам, предметам и файлам...",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                androidx.compose.foundation.text.BasicTextField(
                                    value = searchQuery,
                                    onValueChange = { searchQuery = it },
                                    singleLine = true,
                                    textStyle = MaterialTheme.typography.bodySmall.copy(color = colorScheme.onSurface),
                                    cursorBrush = androidx.compose.ui.graphics.SolidColor(colorScheme.primary),
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                            if (searchQuery.isNotEmpty()) {
                                IconButton(onClick = { searchQuery = "" }, modifier = Modifier.size(24.dp)) {
                                    Icon(
                                        imageVector = Icons.Default.Close,
                                        contentDescription = "Очистить",
                                        modifier = Modifier.size(15.dp),
                                        tint = colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }
                    }
                }
            }

            HorizontalDivider(thickness = 0.5.dp, color = colorScheme.outlineVariant)

            val filterTabs = remember(isTeacherMode) {
                if (isTeacherMode) listOf("ALL", "NOTES", "TRASH") else listOf("ALL", "HW", "NOTES", "DEBTS", "TRASH")
            }
            var totalDragX by remember { mutableFloatStateOf(0f) }

            // Side slides container with horizontal swipe detection and flip/slide animation
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(selectedFilter, isTeacherMode) {
                        detectHorizontalDragGestures(
                            onDragStart = { totalDragX = 0f },
                            onDragEnd = {
                                val currentIdx = filterTabs.indexOf(selectedFilter)
                                if (currentIdx != -1 && filterTabs.isNotEmpty()) {
                                    if (totalDragX < -60f) {
                                        // Swipe left -> next slide (cyclic)
                                        val nextIdx = (currentIdx + 1) % filterTabs.size
                                        selectedFilter = filterTabs[nextIdx]
                                    } else if (totalDragX > 60f) {
                                        // Swipe right -> previous slide (cyclic)
                                        val prevIdx = if (currentIdx - 1 < 0) filterTabs.size - 1 else currentIdx - 1
                                        selectedFilter = filterTabs[prevIdx]
                                    }
                                }
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                totalDragX += dragAmount
                            }
                        )
                    }
            ) {
                AnimatedContent(
                    targetState = selectedFilter,
                    transitionSpec = {
                        if (overlaySwipeAnimation) {
                            val targetIdx = filterTabs.indexOf(targetState)
                            val initialIdx = filterTabs.indexOf(initialState)
                            val forward = when {
                                initialIdx == filterTabs.size - 1 && targetIdx == 0 -> true
                                initialIdx == 0 && targetIdx == filterTabs.size - 1 -> false
                                else -> targetIdx > initialIdx
                            }
                            if (forward) {
                                (slideInHorizontally(
                                    animationSpec = tween(300, easing = CubicBezierEasing(0.2f, 0f, 0f, 1f))
                                ) { fullWidth -> fullWidth } + fadeIn(tween(150)))
                                    .togetherWith(
                                        slideOutHorizontally(
                                            animationSpec = tween(300, easing = CubicBezierEasing(0.2f, 0f, 0f, 1f))
                                        ) { fullWidth -> -fullWidth } + fadeOut(tween(150))
                                    )
                            } else {
                                (slideInHorizontally(
                                    animationSpec = tween(300, easing = CubicBezierEasing(0.2f, 0f, 0f, 1f))
                                ) { fullWidth -> -fullWidth } + fadeIn(tween(150)))
                                    .togetherWith(
                                        slideOutHorizontally(
                                            animationSpec = tween(300, easing = CubicBezierEasing(0.2f, 0f, 0f, 1f))
                                        ) { fullWidth -> fullWidth } + fadeOut(tween(150))
                                    )
                            }
                        } else {
                            EnterTransition.None.togetherWith(ExitTransition.None)
                        }
                    },
                    label = "notes_slide_content"
                ) { currentFilter ->
                    val filterNotes = remember(currentTargetNotes, currentFilter, todayIso, searchQuery) {
                        val base = when (currentFilter) {
                            "TRASH" -> allNotes.filter { it.targetName == targetName && it.isDeleted }
                                .sortedByDescending { it.deletedAt ?: it.updatedAt }
                            "HW" -> currentTargetNotes.filter { !it.isDeleted && it.type == NoteType.HOMEWORK }
                                .sortedWith(compareBy({ it.date }, { it.lessonNum ?: 99 }))
                            "NOTES" -> currentTargetNotes.filter { !it.isDeleted && it.type == NoteType.NOTE }
                                .sortedWith(compareBy({ it.date }, { it.slotType.ordinal }, { it.lessonNum ?: 99 }))
                            "DEBTS" -> debts
                            else -> currentTargetNotes.filter { !it.isDeleted }
                                .sortedWith(compareBy({ it.date }, { it.type.ordinal }, { it.lessonNum ?: 99 }))
                        }
                        val q = searchQuery.trim().lowercase().replace('ё', 'е')
                        if (q.isEmpty()) {
                            base
                        } else {
                            base.filter { note ->
                                val hay = buildString {
                                    append(note.text).append(' ')
                                    append(note.subject ?: "").append(' ')
                                    append(note.date).append(' ')
                                    note.attachments?.forEach { append(it.name).append(' ') }
                                }.lowercase().replace('ё', 'е')
                                hay.contains(q)
                            }
                        }
                    }

                    if (filterNotes.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(32.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = when (currentFilter) {
                                    "TRASH" -> "Корзина пуста."
                                    "DEBTS" -> "Долгов нет! Все задания выполнены."
                                    "HW" -> "Нет актуальных домашних заданий."
                                    "NOTES" -> "Нет заметок."
                                    else -> "Записей пока нет. Нажмите +, чтобы добавить!"
                                },
                                style = MaterialTheme.typography.bodyMedium,
                                color = colorScheme.outline,
                                textAlign = androidx.compose.ui.text.style.TextAlign.Center
                            )
                        }
                    } else {
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            items(filterNotes, key = { it.id }) { note ->
                                val isDebt = note.type == NoteType.HOMEWORK && !note.isCompleted && note.date < todayIso

                                NoteItemCard(
                                    note = note,
                                    isDebt = isDebt,
                                    onDownloadRemoteFile = onDownloadRemoteFile,
                                    canShareWithClass = !isTeacherMode && currentFilter != "TRASH",
                                    isSharing = false,
                                    onShareWithClass = {
                                        if (!isTeacherMode && !savedGroupCode.isNullOrBlank()) {
                                            shareMenuNote = note
                                        } else {
                                            val showSubgroup = if (note.subgroup != null && note.lessonNum != null) {
                                                val dayIdx = try {
                                                    java.time.LocalDate.parse(note.date).dayOfWeek.value - 1
                                                } catch (_: Exception) { -1 }
                                                val lesson = scheduleResponse?.days
                                                    ?.firstOrNull { it.dayIndex == dayIdx }
                                                    ?.lessons
                                                    ?.firstOrNull { it.num == note.lessonNum }
                                                (lesson?.subgroups?.size ?: 0) > 1
                                            } else false
                                            screenScope.launch {
                                                ru.nstu.lyceum.schedule.utils.ShareLinkHelper.shareNoteHybrid(context, note, showSubgroup)
                                            }
                                        }
                                    },
                                    onToggleCompleted = { notesRepository.toggleCompleted(note.id) },
                                    isTrash = selectedFilter == "TRASH",
                                    onRestore = {
                                        notesRepository.restoreNote(note.id)
                                        Toast.makeText(context, "Запись восстановлена", Toast.LENGTH_SHORT).show()
                                    },
                                    onEdit = { noteToEdit = note },
                                    onOpenSchedule = {
                                        val parts = note.date.split("-")
                                        if (parts.size == 3 && onNavigateToSchedule != null) {
                                            val cellCal = java.util.Calendar.getInstance().apply {
                                                set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt(), 0, 0, 0)
                                                set(java.util.Calendar.MILLISECOND, 0)
                                            }
                                            val nav = resolveScheduleWeekOffset(cellCal, scheduleResponse?.weekStart, emptyList())
                                            if (nav != null) {
                                                onNavigateToSchedule(nav.first, nav.second)
                                            }
                                        }
                                    },
                                    onDelete = {
                                        if (selectedFilter == "TRASH") {
                                            notesRepository.permanentlyDeleteNote(note.id)
                                            Toast.makeText(context, "Удалено навсегда", Toast.LENGTH_SHORT).show()
                                        } else {
                                            notesRepository.deleteNote(note.id)
                                            Toast.makeText(context, "Перемещено в корзину", Toast.LENGTH_SHORT).show()
                                        }
                                    },
                                    onTransferToNextLesson = {
                                        val subj = note.subject
                                        if (!subj.isNullOrBlank()) {
                                            val nextInWeek = NotesTimeHelper.findNextLessonInCurrentWeek(
                                                schedule = scheduleResponse,
                                                subject = subj,
                                                targetSubgroup = note.subgroup,
                                                fromDateIso = todayIso,
                                                afterLessonNum = if (note.date == todayIso) note.lessonNum else null,
                                                userTechSubgroup = userTechSubgroup,
                                                isMiddleSchool = isMiddleSchool
                                            )
                                            if (nextInWeek != null) {
                                                notesRepository.transferHomework(
                                                    id = note.id,
                                                    targetDate = nextInWeek.first,
                                                    targetLessonNum = nextInWeek.second
                                                )
                                                val dateLabel = NotesTimeHelper.formatDateRussian(nextInWeek.first)
                                                Toast.makeText(context, "Перенесено на $dateLabel (${nextInWeek.second} урок)", Toast.LENGTH_SHORT).show()
                                            } else {
                                                notesRepository.markTransferPending(note.id)
                                                Toast.makeText(
                                                    context,
                                                    "Перенесено на след. неделю (будет привязано к ближайшему уроку)",
                                                    Toast.LENGTH_LONG
                                                ).show()
                                            }
                                        }
                                    }
                                )
                            }

                            item {
                                Spacer(modifier = Modifier.height(72.dp))
                            }
                        }
                    }
                }
            }
        }

        // Add Note FAB (+ opens menu with ДЗ / Заметка / Группа in class mode)
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(16.dp)
        ) {
            FloatingActionButton(
                onClick = {
                    if (isTeacherMode) {
                        createDialogType = NoteType.NOTE
                        showCreateDialog = true
                    } else {
                        addMenuExpanded = true
                    }
                },
                containerColor = colorScheme.primary,
                contentColor = colorScheme.onPrimary,
                shape = RoundedCornerShape(16.dp)
            ) {
                Icon(Icons.Default.Add, contentDescription = "Добавить запись")
            }

            if (!isTeacherMode) {
                DropdownMenu(
                    expanded = addMenuExpanded,
                    onDismissRequest = { addMenuExpanded = false },
                    modifier = Modifier.background(colorScheme.surfaceContainerHigh)
                ) {
                    DropdownMenuItem(
                        text = { Text("ДЗ", style = MaterialTheme.typography.bodyMedium) },
                        onClick = {
                            addMenuExpanded = false
                            createDialogType = NoteType.HOMEWORK
                            showCreateDialog = true
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Заметка", style = MaterialTheme.typography.bodyMedium) },
                        onClick = {
                            addMenuExpanded = false
                            createDialogType = NoteType.NOTE
                            showCreateDialog = true
                        }
                    )
                    DropdownMenuItem(
                        text = {
                            val code = savedGroupCode
                            Text(
                                text = if (!code.isNullOrBlank()) "Группа ($code)" else "Группа",
                                style = MaterialTheme.typography.bodyMedium
                            )
                        },
                        onClick = {
                            addMenuExpanded = false
                            groupStatus = null
                            groupCodeInput = ""
                            savedGroupCode = groupRepo.getSavedGroupCode()
                            showGroupDialog = true
                        }
                    )
                }
            }
        }
    }

    // Share choice dialog (Group vs Link)
    shareMenuNote?.let { targetNote ->
        AlertDialog(
            onDismissRequest = { shareMenuNote = null },
            title = { Text("Поделиться") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            val code = savedGroupCode ?: return@Button
                            shareMenuNote = null
                            screenScope.launch {
                                val ok = groupRepo.shareNoteToGroup(code, targetNote)
                                Toast.makeText(
                                    context,
                                    if (ok) "Отправлено в группу $code" else "Не удалось отправить в группу",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text("Отправить в группу")
                    }
                    OutlinedButton(
                        onClick = {
                            shareMenuNote = null
                            val showSubgroup = if (targetNote.subgroup != null && targetNote.lessonNum != null) {
                                val dayIdx = try {
                                    java.time.LocalDate.parse(targetNote.date).dayOfWeek.value - 1
                                } catch (_: Exception) { -1 }
                                val lesson = scheduleResponse?.days
                                    ?.firstOrNull { it.dayIndex == dayIdx }
                                    ?.lessons
                                    ?.firstOrNull { it.num == targetNote.lessonNum }
                                (lesson?.subgroups?.size ?: 0) > 1
                            } else false
                            screenScope.launch {
                                ru.nstu.lyceum.schedule.utils.ShareLinkHelper.shareNoteHybrid(context, targetNote, showSubgroup)
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text("Поделиться ссылкой")
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { shareMenuNote = null }) {
                    Text("Закрыть")
                }
            }
        )
    }

    // Group modal dialog
    if (showGroupDialog) {
        val currentCode = savedGroupCode
        AlertDialog(
            onDismissRequest = { showGroupDialog = false },
            title = { Text("Группа") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (currentCode.isNullOrBlank()) {
                        OutlinedTextField(
                            value = groupCodeInput,
                            onValueChange = { groupCodeInput = it.uppercase().take(6) },
                            label = { Text("Код группы (6 символов)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = {
                                if (groupBusy) return@Button
                                groupBusy = true
                                screenScope.launch {
                                    val (ok, msg) = groupRepo.joinGroup(groupCodeInput)
                                    groupStatus = msg
                                    if (ok) savedGroupCode = groupRepo.getSavedGroupCode()
                                    groupBusy = false
                                }
                            },
                            enabled = !groupBusy && groupCodeInput.trim().length == 6,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("Войти")
                        }
                        OutlinedButton(
                            onClick = {
                                if (groupBusy) return@OutlinedButton
                                groupBusy = true
                                screenScope.launch {
                                    val code = groupRepo.createGroup(targetName)
                                    if (code != null) {
                                        savedGroupCode = code
                                        groupStatus = "Группа создана: $code"
                                    } else {
                                        groupStatus = "Ошибка создания группы"
                                    }
                                    groupBusy = false
                                }
                            },
                            enabled = !groupBusy,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("Создать новую группу")
                        }
                        groupStatus?.let {
                            Text(
                                text = it,
                                style = MaterialTheme.typography.bodySmall,
                                color = if (it.startsWith("Подключено") || it.startsWith("Группа создана")) colorScheme.primary else colorScheme.error
                            )
                        }
                    } else {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = colorScheme.surfaceContainerLow,
                            border = BorderStroke(1.dp, colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text(
                                    text = currentCode,
                                    style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold),
                                    color = colorScheme.primary
                                )
                                groupStatus?.let {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(text = it, style = MaterialTheme.typography.bodySmall, color = colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedButton(
                                onClick = {
                                    val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager
                                    clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("Group Code", currentCode))
                                    Toast.makeText(context, "Код скопирован: $currentCode", Toast.LENGTH_SHORT).show()
                                },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(10.dp)
                            ) {
                                Text("Скопировать")
                            }
                            OutlinedButton(
                                onClick = {
                                    val link = "https://magmaxy.github.io/ScheduleXY/#/g/$currentCode"
                                    val sendIntent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                                        type = "text/plain"
                                        putExtra(android.content.Intent.EXTRA_TEXT, "Присоединяйся к группе $targetName в #ScheduleXY:\n$link")
                                    }
                                    context.startActivity(android.content.Intent.createChooser(sendIntent, "Поделиться группой"))
                                },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(10.dp)
                            ) {
                                Text("Ссылка")
                            }
                        }
                        TextButton(
                            onClick = {
                                groupRepo.setSavedGroupCode(null)
                                savedGroupCode = null
                                groupStatus = null
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Выйти из группы", color = colorScheme.error)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showGroupDialog = false }) {
                    Text("Закрыть")
                }
            }
        )
    }

    // Dialog for creating
    if (showCreateDialog) {
        NoteEditDialog(
            defaultType = createDialogType,
            targetName = targetName,
            isTeacherMode = isTeacherMode,
            defaultDateIso = targetDateFocus ?: todayIso,
            userSubgroup = userSubgroup,
            userTechSubgroup = userTechSubgroup,
            isMiddleSchool = isMiddleSchool,
            scheduleResponse = scheduleResponse,
            onDownloadRemoteFile = onDownloadRemoteFile,
            onSave = { newNote ->
                notesRepository.addNote(newNote)
                showCreateDialog = false
                Toast.makeText(context, "Запись сохранена", Toast.LENGTH_SHORT).show()
            },
            onDismiss = { showCreateDialog = false }
        )
    }

    // Dialog for editing
    if (noteToEdit != null) {
        NoteEditDialog(
            initialNote = noteToEdit,
            targetName = targetName,
            isTeacherMode = isTeacherMode,
            defaultDateIso = noteToEdit!!.date,
            defaultLessonNum = noteToEdit!!.lessonNum,
            defaultSubject = noteToEdit!!.subject,
            userSubgroup = userSubgroup,
            userTechSubgroup = userTechSubgroup,
            isMiddleSchool = isMiddleSchool,
            scheduleResponse = scheduleResponse,
            onDownloadRemoteFile = onDownloadRemoteFile,
            onSave = { updatedNote ->
                notesRepository.updateNote(updatedNote)
                noteToEdit = null
                Toast.makeText(context, "Запись обновлена", Toast.LENGTH_SHORT).show()
            },
            onDelete = { noteId ->
                notesRepository.deleteNote(noteId)
                noteToEdit = null
                Toast.makeText(context, "Запись удалена", Toast.LENGTH_SHORT).show()
            },
            onDismiss = { noteToEdit = null }
        )
    }

    if (incomingSharedNotes != null && classShareRepository != null) {
        SharedNotesImportDialog(
            className = targetName,
            items = incomingSharedNotes!!,
            isImporting = isImportingShared,
            isYandexSynced = isYandexSynced,
            onImport = { selectedItems ->
                isImportingShared = true
                screenScope.launch {
                    val res = classShareRepository.importSharedNotes(selectedItems)
                    isImportingShared = false
                    incomingSharedNotes = null
                    res.onSuccess { count ->
                        val suffix = if (isYandexSynced) " и синхронизировано с Яндекс.Диском" else ""
                        Toast.makeText(context, "Сохранено в кеш: $count$suffix", Toast.LENGTH_LONG).show()
                    }.onFailure { err ->
                        Toast.makeText(context, err.message ?: "Ошибка импорта", Toast.LENGTH_LONG).show()
                    }
                }
            },
            onDismiss = {
                if (!isImportingShared) incomingSharedNotes = null
            }
        )
    }


}

@Composable
private fun MoodleLoginDialog(
    isLoading: Boolean,
    onLogin: (String, String) -> Unit,
    onDismiss: () -> Unit
) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val colorScheme = MaterialTheme.colorScheme

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = "Подтверждение через СДО (Moodle)",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Войдите под учётной записью СДО лицея (lyceum.nstu.ru/sdo), чтобы закрепить ваш класс и делиться ДЗ.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colorScheme.onSurfaceVariant
                )
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it },
                    label = { Text("Логин СДО") },
                    singleLine = true,
                    enabled = !isLoading,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Пароль СДО") },
                    singleLine = true,
                    enabled = !isLoading,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onLogin(username, password) },
                enabled = !isLoading && username.isNotBlank() && password.isNotBlank()
            ) {
                if (isLoading) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = colorScheme.onPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Вход...")
                } else {
                    Text("Войти")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !isLoading) {
                Text("Отмена")
            }
        }
    )
}

@Composable
private fun SharedNotesImportDialog(
    className: String,
    items: List<SharedClassNoteDto>,
    isImporting: Boolean,
    isYandexSynced: Boolean,
    onImport: (List<SharedClassNoteDto>) -> Unit,
    onDismiss: () -> Unit
) {
    var selectedIds by remember(items) {
        mutableStateOf(items.map { it.sourceNoteId }.toSet())
    }
    val colorScheme = MaterialTheme.colorScheme

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text(
                    text = "Новые записи ($className)",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                )
                Text(
                    text = if (isYandexSynced) {
                        "Файлы сохранятся в кеш и загрузятся на ваш Яндекс.Диск"
                    } else {
                        "Записи и файлы сохранятся локально в кеш"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colorScheme.onSurfaceVariant
                )
            }
        },
        text = {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(300.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(items, key = { it.sourceNoteId }) { item ->
                    val checked = item.sourceNoteId in selectedIds
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colorScheme.surfaceContainerHigh,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !isImporting) {
                                selectedIds = if (checked) {
                                    selectedIds - item.sourceNoteId
                                } else {
                                    selectedIds + item.sourceNoteId
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.Top
                        ) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { isChecked ->
                                    if (!isImporting) {
                                        selectedIds = if (isChecked) {
                                            selectedIds + item.sourceNoteId
                                        } else {
                                            selectedIds - item.sourceNoteId
                                        }
                                    }
                                },
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    val title = if (item.noteType == "homework") {
                                        item.subject ?: "ДЗ"
                                    } else {
                                        "Заметка"
                                    }
                                    Text(
                                        text = title,
                                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                                        color = colorScheme.onSurface
                                    )
                                    Text(
                                        text = NotesTimeHelper.formatDateWithDay(item.noteDate),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = colorScheme.onSurfaceVariant
                                    )
                                }
                                if (item.text.isNotBlank()) {
                                    Spacer(modifier = Modifier.height(2.dp))
                                    Text(
                                        text = item.text,
                                        style = MaterialTheme.typography.bodySmall,
                                        maxLines = 3,
                                        overflow = TextOverflow.Ellipsis,
                                        color = colorScheme.onSurface
                                    )
                                }
                                val attCount = item.attachments?.size ?: 0
                                if (attCount > 0 || !item.authorName.isNullOrBlank()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    val meta = buildList {
                                        if (attCount > 0) add("Файлов: $attCount")
                                        if (!item.authorName.isNullOrBlank()) add("От: ${item.authorName}")
                                    }.joinToString(" • ")
                                    Text(
                                        text = meta,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = colorScheme.primary
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val chosen = items.filter { it.sourceNoteId in selectedIds }
                    onImport(chosen)
                },
                enabled = !isImporting && selectedIds.isNotEmpty()
            ) {
                if (isImporting) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = colorScheme.onPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Копирование...")
                } else {
                    Text("Скопировать (${selectedIds.size})")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !isImporting) {
                Text("Отмена")
            }
        }
    )
}

@Composable
private fun NoteItemCard(
    note: ScheduleNote,
    isDebt: Boolean,
    onDownloadRemoteFile: (suspend (String) -> ByteArray?)? = null,
    canShareWithClass: Boolean = false,
    isSharing: Boolean = false,
    onShareWithClass: () -> Unit = {},
    onToggleCompleted: () -> Unit,
    isTrash: Boolean = false,
    onRestore: () -> Unit = {},
    onEdit: () -> Unit,
    onOpenSchedule: () -> Unit = {},
    onDelete: () -> Unit,
    onTransferToNextLesson: () -> Unit
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val colorScheme = MaterialTheme.colorScheme
    val isCompleted = note.isCompleted

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = when {
            isDebt -> colorScheme.errorContainer.copy(alpha = 0.2f)
            isCompleted -> colorScheme.surfaceContainerLow
            else -> colorScheme.surfaceContainerHigh
        },
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { onOpenSchedule() }
                .padding(horizontal = 12.dp, vertical = 10.dp)
        ) {
            // Header Row: Type / Slot info + Date badge
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val typeLabel = when {
                        note.type == NoteType.HOMEWORK -> note.subject ?: "ДЗ"
                        note.slotType == SlotType.BEFORE_LESSONS -> "До уроков"
                        note.slotType == SlotType.AFTER_LESSONS -> "После уроков"
                        note.slotType == SlotType.LESSON -> "Урок ${note.lessonNum ?: ""}"
                        else -> "Заметка"
                    }

                    Text(
                        text = typeLabel,
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                        color = when {
                            isDebt -> colorScheme.error
                            isCompleted -> colorScheme.outlineVariant
                            else -> colorScheme.onSurface
                        }
                    )

                    if (note.slotType == SlotType.LESSON && note.type == NoteType.HOMEWORK && note.lessonNum != null) {
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "(${note.lessonNum} урок)",
                            style = MaterialTheme.typography.labelSmall,
                            color = colorScheme.onSurfaceVariant
                        )
                    }
                }

                // Date or Transfer Badge
                if (note.transferPending) {
                    Surface(
                        shape = RoundedCornerShape(4.dp),
                        color = colorScheme.primaryContainer,
                        modifier = Modifier.padding(start = 4.dp)
                    ) {
                        Text(
                            text = "Перенос на след. неделю",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold, fontSize = 11.sp),
                            color = colorScheme.onPrimaryContainer,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                } else {
                    Text(
                        text = NotesTimeHelper.formatDateWithDay(note.date),
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = if (isDebt) colorScheme.error else colorScheme.onSurfaceVariant
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            // Text with markdown and clickable links
            val parsedText = MarkdownRenderer.parseMarkdown(note.text, linkify = true)
            val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
            @Suppress("DEPRECATION")
            androidx.compose.foundation.text.ClickableText(
                text = parsedText,
                style = MaterialTheme.typography.bodyMedium.copy(
                    fontSize = 13.5.sp,
                    lineHeight = 17.sp,
                    color = if (isCompleted) colorScheme.outlineVariant else colorScheme.onSurface,
                    textDecoration = if (isCompleted) TextDecoration.LineThrough else TextDecoration.None
                ),
                onClick = { offset ->
                    val urlAnnotation = parsedText.getStringAnnotations(tag = "URL", start = offset, end = offset).firstOrNull()
                    if (urlAnnotation != null) {
                        try {
                            uriHandler.openUri(urlAnnotation.item)
                        } catch (_: Exception) {}
                    } else {
                        onEdit()
                    }
                }
            )

            val noteAttachments = note.attachments.orEmpty()
            if (noteAttachments.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    noteAttachments.forEach { att ->
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = colorScheme.surfaceVariant.copy(alpha = 0.65f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    coroutineScope.launch {
                                        val (_, msg) = NoteFilesManager.openOrDownloadAttachment(
                                            context = context,
                                            attachment = att,
                                            remoteBytesFetcher = onDownloadRemoteFile
                                        )
                                        if (msg != null) {
                                            Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                }
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.AttachFile,
                                    contentDescription = null,
                                    tint = colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = att.name,
                                    style = MaterialTheme.typography.labelMedium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    color = colorScheme.onSurface,
                                    modifier = Modifier.weight(1f)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = NoteFilesManager.formatFileSize(att.size),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = colorScheme.onSurfaceVariant
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Icon(
                                    imageVector = Icons.Default.Download,
                                    contentDescription = "Скачать",
                                    tint = colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(15.dp)
                                )
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Action Buttons Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Completed Checkbox / Status
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = if (isCompleted) colorScheme.primaryContainer else colorScheme.surfaceVariant,
                    modifier = Modifier.clickable { onToggleCompleted() }
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Check,
                            contentDescription = null,
                            tint = if (isCompleted) colorScheme.onPrimaryContainer else colorScheme.outline,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = if (isCompleted) "Сдано" else "Не сдано",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                            color = if (isCompleted) colorScheme.onPrimaryContainer else colorScheme.onSurfaceVariant
                        )
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (note.type == NoteType.HOMEWORK && !isCompleted && !note.subject.isNullOrBlank() && !note.transferPending) {
                        // Transfer to next lesson button
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = colorScheme.primary.copy(alpha = 0.12f),
                            modifier = Modifier
                                .clickable { onTransferToNextLesson() }
                                .padding(end = 4.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Update,
                                    contentDescription = null,
                                    tint = colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = "На след. урок",
                                    style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                                    color = colorScheme.primary
                                )
                            }
                        }
                    }

                    if (canShareWithClass) {
                        IconButton(
                            onClick = onShareWithClass,
                            enabled = !isSharing,
                            modifier = Modifier.size(30.dp)
                        ) {
                            if (isSharing) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(14.dp),
                                    strokeWidth = 2.dp,
                                    color = colorScheme.primary
                                )
                            } else {
                                Icon(
                                    imageVector = Icons.Default.Share,
                                    contentDescription = "Поделиться с классом",
                                    tint = colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }

                    if (isTrash) {
                        IconButton(onClick = onRestore, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "Восстановить",
                                tint = colorScheme.primary,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    } else {
                        IconButton(onClick = onEdit, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = Icons.Default.Edit,
                                contentDescription = "Редактировать",
                                tint = colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }

                    IconButton(onClick = onDelete, modifier = Modifier.size(30.dp)) {
                        Icon(
                            imageVector = Icons.Default.DeleteOutline,
                            contentDescription = "Удалить",
                            tint = colorScheme.error.copy(alpha = 0.8f),
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }
    }
}
