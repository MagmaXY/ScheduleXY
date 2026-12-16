package ru.nstu.lyceum.schedule.data.sync

import android.content.Context
import android.net.Uri
import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import ru.nstu.lyceum.schedule.data.local.NoteAttachment
import ru.nstu.lyceum.schedule.data.local.NoteFilesManager
import ru.nstu.lyceum.schedule.data.local.NoteType
import ru.nstu.lyceum.schedule.data.local.NotesRepository
import ru.nstu.lyceum.schedule.data.local.ScheduleNote
import ru.nstu.lyceum.schedule.data.local.SlotType
import ru.nstu.lyceum.schedule.data.repository.PreferencesRepository
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Configuration for the free Supabase REST API backend.
 * Replace SUPABASE_URL and SUPABASE_ANON_KEY with your project credentials.
 */
object SupabaseConfig {
    const val SUPABASE_URL = "https://grpsolitkhqzdmrswmfl.supabase.co"
    const val SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdycHNvbGl0a2hxemRtcnN3bWZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMDU2MjEsImV4cCI6MjExMTg4MTYyMX0.CAoi2I_OeOwEVzKggI1rm9TIYZkDitiDXF1-JhsRbQo"

    fun isConfigured(): Boolean =
        !SUPABASE_URL.contains("YOUR_PROJECT_ID") &&
        !SUPABASE_ANON_KEY.contains("YOUR_SUPABASE_ANON_KEY") &&
        SUPABASE_URL.startsWith("https://")
}

data class SharedAttachmentDto(
    val id: String = "",
    val name: String = "",
    @SerializedName("mime_type") val mimeType: String = "application/octet-stream",
    val size: Long = 0L,
    @SerializedName("remote_path") val remotePath: String? = null,
    @SerializedName("public_url") val publicUrl: String? = null
)

data class SharedClassNoteDto(
    val id: String? = null,
    @SerializedName("source_note_id") val sourceNoteId: String = "",
    @SerializedName("class_name") val className: String = "",
    @SerializedName("note_type") val noteType: String = "homework",
    val subject: String? = null,
    val subgroup: Int? = null,
    @SerializedName("note_date") val noteDate: String = "",
    @SerializedName("slot_type") val slotType: String = "lesson",
    @SerializedName("lesson_num") val lessonNum: Int? = null,
    val text: String = "",
    val attachments: List<SharedAttachmentDto>? = emptyList(),
    @SerializedName("author_name") val authorName: String? = null,
    @SerializedName("created_at") val createdAt: String? = null,
    @SerializedName("expires_at") val expiresAt: String? = null
)

data class MoodleAuthResponseDto(
    val token: String? = null,
    @SerializedName("class_name") val className: String? = null,
    @SerializedName("app_role") val appRole: String? = null,
    @SerializedName("full_name") val fullName: String? = null,
    @SerializedName("expires_at") val expiresAt: Long? = null,
    val error: String? = null
)

class ClassShareRepository(
    private val context: Context,
    private val preferencesRepository: PreferencesRepository,
    private val notesRepository: NotesRepository,
    private val yandexSyncService: YandexDiskSyncService
) {
    companion object {
        private const val PREFS_NAME = "class_share_prefs"
        private const val KEY_IMPORTED_IDS = "imported_shared_source_ids"
        private const val TTL_MILLIS = 21L * 24L * 60L * 60L * 1000L // 3 weeks
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private fun executeWithRetry(request: Request, maxAttempts: Int = 2): okhttp3.Response {
        var lastException: Exception? = null
        for (attempt in 1..maxAttempts) {
            try {
                return httpClient.newCall(request).execute()
            } catch (e: java.io.IOException) {
                lastException = e
                if (attempt == maxAttempts) throw e
                Thread.sleep(600L * attempt)
            }
        }
        throw lastException ?: IllegalStateException("Network error")
    }

    private val gson = Gson()
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun isoUtc(millis: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date(millis))
    }

    private fun getImportedIds(): Set<String> {
        return prefs.getStringSet(KEY_IMPORTED_IDS, emptySet()) ?: emptySet()
    }

    private fun markImportedIds(ids: Collection<String>) {
        if (ids.isEmpty()) return
        val updated = getImportedIds().toMutableSet()
        updated.addAll(ids)
        // Keep bounded to last 500 IDs
        val trimmed = if (updated.size > 500) updated.toList().takeLast(500).toSet() else updated
        prefs.edit().putStringSet(KEY_IMPORTED_IDS, trimmed).apply()
    }

    fun isMoodleAuthenticated(): Boolean {
        val jwt = preferencesRepository.moodleJwt
        val exp = preferencesRepository.moodleExpiresAt
        return !jwt.isNullOrBlank() && exp > System.currentTimeMillis()
    }

    fun getMoodleClassName(): String? = preferencesRepository.moodleClassName

    fun getMoodleRole(): String? = preferencesRepository.moodleRole

    fun getMoodleFullName(): String? = preferencesRepository.moodleFullName

    fun canShareToClass(targetClass: String): Boolean {
        if (!isMoodleAuthenticated()) return false
        if (preferencesRepository.moodleRole == "teacher") return true
        val lockedClass = preferencesRepository.moodleClassName
        return !lockedClass.isNullOrBlank() && lockedClass.equals(targetClass.trim(), ignoreCase = true)
    }

    suspend fun loginWithGosuslugi(fullName: String, className: String): Result<MoodleAuthResponseDto> =
        withContext(Dispatchers.IO) {
            try {
                val url = "${SupabaseConfig.SUPABASE_URL}/functions/v1/moodle-auth"
                val payload = mapOf(
                    "provider" to "gosuslugi",
                    "fullName" to fullName,
                    "className" to className
                )
                val req = Request.Builder()
                    .url(url)
                    .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                    .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                    .header("Content-Type", "application/json")
                    .post(gson.toJson(payload).toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string() ?: ""
                    if (!resp.isSuccessful) {
                        val errMsg = try {
                            gson.fromJson(raw, Map::class.java)["error"] as? String
                        } catch (_: Exception) { null }
                        return@withContext Result.failure(IllegalStateException(errMsg ?: "HTTP ${resp.code}"))
                    }
                    val dto = gson.fromJson(raw, MoodleAuthResponseDto::class.java)
                    preferencesRepository.moodleJwt = dto.token
                    preferencesRepository.moodleClassName = dto.className
                    preferencesRepository.moodleRole = dto.appRole
                    preferencesRepository.moodleFullName = dto.fullName
                    preferencesRepository.moodleExpiresAt = dto.expiresAt ?: Long.MAX_VALUE
                    Result.success(dto)
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    fun saveGosuslugiSession(fullName: String, className: String) {
        preferencesRepository.saveGosuslugiSession(fullName, className)
    }

    fun logoutMoodle() {
        preferencesRepository.clearMoodleSession()
    }

    suspend fun loginWithMoodle(username: String, password: String): Result<MoodleAuthResponseDto> =
        withContext(Dispatchers.IO) {
            if (!SupabaseConfig.isConfigured()) {
                return@withContext Result.failure(IllegalStateException("Supabase не настроен"))
            }
            val baseUrl = SupabaseConfig.SUPABASE_URL.trimEnd('/')
            val url = "$baseUrl/functions/v1/moodle-auth"
            val bodyJson = gson.toJson(mapOf("username" to username.trim(), "password" to password))
            try {
                val request = Request.Builder()
                    .url(url)
                    .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                    .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                    .header("Content-Type", "application/json")
                    .post(bodyJson.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()

                executeWithRetry(request).use { res ->
                    val raw = res.body?.string() ?: ""
                    val dto = try {
                        gson.fromJson(raw, MoodleAuthResponseDto::class.java)
                    } catch (_: Exception) {
                        null
                    }
                    if (!res.isSuccessful || dto?.token.isNullOrBlank()) {
                        val msg = dto?.error ?: "Ошибка входа в СДО (HTTP ${res.code})"
                        return@withContext Result.failure(IllegalStateException(msg))
                    }
                    preferencesRepository.moodleJwt = dto!!.token
                    preferencesRepository.moodleClassName = dto.className
                    preferencesRepository.moodleRole = dto.appRole ?: "student"
                    preferencesRepository.moodleFullName = dto.fullName
                    preferencesRepository.moodleExpiresAt = dto.expiresAt ?: Long.MAX_VALUE
                        ?: (System.currentTimeMillis() + 30L * 24 * 60 * 60 * 1000)
                    Result.success(dto)
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun shareNoteWithClass(note: ScheduleNote): Result<Unit> = withContext(Dispatchers.IO) {
        if (!SupabaseConfig.isConfigured()) {
            return@withContext Result.failure(
                IllegalStateException("База данных Supabase не настроена (укажите URL и ключ в SupabaseConfig.kt)")
            )
        }
        if (!yandexSyncService.isAuthorized()) {
            return@withContext Result.failure(
                IllegalStateException("Поделиться можно только при включённой синхронизации с Яндекс.Диском")
            )
        }
        if (!isMoodleAuthenticated()) {
            return@withContext Result.failure(
                IllegalStateException("Войдите через СДО (Moodle), чтобы отправлять записи классу")
            )
        }
        if (!canShareToClass(note.targetName)) {
            val locked = preferencesRepository.moodleClassName ?: "не определён"
            return@withContext Result.failure(
                IllegalStateException("Вы можете делиться ДЗ только со своим классом ($locked)")
            )
        }

        val prepResult = yandexSyncService.prepareNoteForClassShare(note)
        if (prepResult.isFailure) {
            return@withContext Result.failure(
                prepResult.exceptionOrNull() ?: IllegalStateException("Ошибка подготовки файлов")
            )
        }
        val (preparedNote, publicUrls) = prepResult.getOrThrow()

        val sharedAttachments = preparedNote.attachments.orEmpty().map { att ->
            SharedAttachmentDto(
                id = att.id,
                name = att.name,
                mimeType = att.mimeType,
                size = att.size,
                remotePath = att.remotePath,
                publicUrl = publicUrls[att.id]
            )
        }

        val now = System.currentTimeMillis()
        val payload = mapOf(
            "source_note_id" to preparedNote.id,
            "class_name" to preparedNote.targetName,
            "note_type" to if (preparedNote.type == NoteType.HOMEWORK) "homework" else "note",
            "subject" to preparedNote.subject,
            "subgroup" to preparedNote.subgroup,
            "note_date" to preparedNote.date,
            "slot_type" to when (preparedNote.slotType) {
                SlotType.BEFORE_LESSONS -> "before_lessons"
                SlotType.AFTER_LESSONS -> "after_lessons"
                SlotType.DAY_NOTE -> "day_note"
                SlotType.LESSON -> "lesson"
            },
            "lesson_num" to preparedNote.lessonNum,
            "text" to preparedNote.text,
            "attachments" to sharedAttachments,
            "author_name" to (preferencesRepository.moodleFullName?.takeIf { it.isNotBlank() } ?: yandexSyncService.getUserDisplayName()),
            "expires_at" to isoUtc(now + TTL_MILLIS)
        )

        val baseUrl = SupabaseConfig.SUPABASE_URL.trimEnd('/')
        val url = "$baseUrl/rest/v1/shared_notes?on_conflict=class_name,source_note_id"
        val bodyJson = gson.toJson(payload)
        val moodleJwt = preferencesRepository.moodleJwt!!
        val bearerToken = if (moodleJwt == "gosuslugi_verified" || moodleJwt.isBlank()) {
            SupabaseConfig.SUPABASE_ANON_KEY
        } else {
            moodleJwt
        }

        try {
            val request = Request.Builder()
                .url(url)
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer $bearerToken")
                .header("Content-Type", "application/json")
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .post(bodyJson.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()

            executeWithRetry(request).use { res ->
                if (!res.isSuccessful) {
                    val errText = res.body?.string()?.take(200) ?: ""
                    return@withContext Result.failure(
                        IllegalStateException("Ошибка публикации в БД (HTTP ${res.code}): $errText")
                    )
                }
            }
            markImportedIds(listOf(preparedNote.id))
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchNewNotesForClass(className: String): Result<List<SharedClassNoteDto>> = withContext(Dispatchers.IO) {
        if (!SupabaseConfig.isConfigured()) {
            return@withContext Result.failure(
                IllegalStateException("База данных Supabase не настроена (укажите URL и ключ в SupabaseConfig.kt)")
            )
        }
        val baseUrl = SupabaseConfig.SUPABASE_URL.trimEnd('/')
        val nowIso = isoUtc(System.currentTimeMillis())
        val url = "$baseUrl/rest/v1/shared_notes" +
            "?class_name=eq.${Uri.encode(className)}" +
            "&expires_at=gt.${Uri.encode(nowIso)}" +
            "&order=created_at.desc" +
            "&limit=100"

        try {
            val request = Request.Builder()
                .url(url)
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .get()
                .build()

            executeWithRetry(request).use { res ->
                if (!res.isSuccessful) {
                    val errText = res.body?.string()?.take(200) ?: ""
                    return@withContext Result.failure(
                        IllegalStateException("Ошибка загрузки из БД (HTTP ${res.code}): $errText")
                    )
                }
                val body = res.body?.string() ?: "[]"
                val listType = object : TypeToken<List<SharedClassNoteDto>>() {}.type
                val allRemote = gson.fromJson<List<SharedClassNoteDto>>(body, listType) ?: emptyList()

                val existingIds = notesRepository.getAllNotesIncludingDeleted()
                    .filter { !it.isDeleted }
                    .map { it.id }
                    .toSet()
                val importedIds = getImportedIds()

                val fresh = allRemote.filter { item ->
                    item.sourceNoteId.isNotBlank() &&
                        item.sourceNoteId !in existingIds &&
                        item.sourceNoteId !in importedIds
                }
                Result.success(fresh)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun importSharedNotes(items: List<SharedClassNoteDto>): Result<Int> = withContext(Dispatchers.IO) {
        if (items.isEmpty()) return@withContext Result.success(0)

        var importedCount = 0
        val newlyImportedIds = mutableListOf<String>()

        for (item in items) {
            val downloadedAttachments = mutableListOf<NoteAttachment>()
            for (att in item.attachments.orEmpty()) {
                val localAttId = att.id.ifBlank { UUID.randomUUID().toString() }
                var localUri: String? = null
                if (!att.publicUrl.isNullOrBlank()) {
                    val bytes = yandexSyncService.downloadPublicAttachmentBytes(att.publicUrl)
                    if (bytes != null) {
                        localUri = NoteFilesManager.saveImportedAttachmentBytes(
                            context = context,
                            attachmentId = localAttId,
                            fileName = att.name,
                            mimeType = att.mimeType,
                            bytes = bytes
                        )
                    }
                }
                downloadedAttachments.add(
                    NoteAttachment(
                        id = localAttId,
                        name = att.name,
                        mimeType = att.mimeType,
                        size = att.size,
                        remotePath = null, // Will be uploaded to user's personal Yandex Disk on sync
                        localUri = localUri,
                        createdAt = System.currentTimeMillis()
                    )
                )
            }

            val note = ScheduleNote(
                id = item.sourceNoteId.ifBlank { UUID.randomUUID().toString() },
                targetName = item.className,
                type = if (item.noteType == "note") NoteType.NOTE else NoteType.HOMEWORK,
                subject = item.subject,
                subgroup = item.subgroup,
                date = item.noteDate,
                slotType = when (item.slotType) {
                    "before_lessons" -> SlotType.BEFORE_LESSONS
                    "after_lessons" -> SlotType.AFTER_LESSONS
                    "day_note" -> SlotType.DAY_NOTE
                    else -> SlotType.LESSON
                },
                lessonNum = item.lessonNum,
                text = item.text,
                attachments = downloadedAttachments,
                isCompleted = false
            )
            notesRepository.updateNote(note)
            if (item.sourceNoteId.isNotBlank()) {
                newlyImportedIds.add(item.sourceNoteId)
            }
            importedCount++
        }

        markImportedIds(newlyImportedIds)

        // If personal Yandex Disk sync is enabled, sync so imported notes & cached files upload to personal disk
        if (yandexSyncService.isAuthorized()) {
            yandexSyncService.sync()
        }

        Result.success(importedCount)
    }
}
