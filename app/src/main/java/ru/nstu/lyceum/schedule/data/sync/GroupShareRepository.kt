package ru.nstu.lyceum.schedule.data.sync

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import ru.nstu.lyceum.schedule.data.local.NoteType
import ru.nstu.lyceum.schedule.data.local.ScheduleNote
import ru.nstu.lyceum.schedule.data.local.SlotType
import java.util.concurrent.TimeUnit

class GroupShareRepository(context: Context) {
    private val prefs = context.getSharedPreferences("lyceum_group_prefs", Context.MODE_PRIVATE)
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    fun getSavedGroupCode(): String? = prefs.getString("group_code", null)

    fun setSavedGroupCode(code: String?) {
        if (code.isNullOrBlank()) {
            prefs.edit().remove("group_code").apply()
        } else {
            prefs.edit().putString("group_code", code.trim().uppercase()).apply()
        }
    }

    private fun generateCode(): String {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        return (1..6).map { chars.random() }.joinToString("")
    }

    suspend fun createGroup(name: String): String? = withContext(Dispatchers.IO) {
        val code = generateCode()
        try {
            val body = JSONObject().apply {
                put("code", code)
                put("name", name)
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder()
                .url("${SupabaseConfig.SUPABASE_URL}/rest/v1/note_groups")
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .header("Prefer", "return=minimal")
                .post(body)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    setSavedGroupCode(code)
                    return@withContext code
                }
            }
        } catch (_: Exception) {}
        null
    }

    suspend fun joinGroup(code: String): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        val clean = code.trim().uppercase()
        if (clean.isEmpty()) return@withContext false to "Введите код группы"
        try {
            val req = Request.Builder()
                .url("${SupabaseConfig.SUPABASE_URL}/rest/v1/note_groups?code=eq.$clean&select=code,name")
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext false to "Ошибка соединения"
                val arr = JSONArray(resp.body?.string() ?: "[]")
                if (arr.length() == 0) return@withContext false to "Группа с таким кодом не найдена"
                val name = arr.getJSONObject(0).optString("name", "")
                setSavedGroupCode(clean)
                return@withContext true to (if (name.isNotBlank()) "Подключено: $name" else "Подключено к группе $clean")
            }
        } catch (_: Exception) {
            false to "Ошибка сети"
        }
    }

    suspend fun fetchNewGroupNotes(groupCode: String, localNoteIds: Set<String>): List<ScheduleNote> = withContext(Dispatchers.IO) {
        val imported = prefs.getStringSet("imported_ids", emptySet()) ?: emptySet()
        try {
            val req = Request.Builder()
                .url("${SupabaseConfig.SUPABASE_URL}/rest/v1/group_notes?group_code=eq.${groupCode.trim().uppercase()}&select=*&order=created_at.desc&limit=50")
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext emptyList()
                val arr = JSONArray(resp.body?.string() ?: "[]")
                val result = mutableListOf<ScheduleNote>()
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    val srcId = obj.optString("source_note_id", "")
                    if (srcId.isBlank() || imported.contains(srcId) || localNoteIds.contains(srcId)) continue
                    val noteTypeStr = obj.optString("note_type", "homework")
                    val slotTypeStr = obj.optString("slot_type", "lesson")
                    result.add(
                        ScheduleNote(
                            id = srcId,
                            targetName = obj.optString("class_name", ""),
                            date = obj.optString("note_date", ""),
                            type = if (noteTypeStr.equals("homework", true)) NoteType.HOMEWORK else NoteType.NOTE,
                            slotType = when (slotTypeStr.lowercase()) {
                                "before_lessons" -> SlotType.BEFORE_LESSONS
                                "after_lessons" -> SlotType.AFTER_LESSONS
                                "day_note" -> SlotType.DAY_NOTE
                                else -> SlotType.LESSON
                            },
                            lessonNum = if (obj.isNull("lesson_num")) null else obj.optInt("lesson_num"),
                            subject = obj.optString("subject", "").takeIf { it.isNotBlank() },
                            subgroup = if (obj.isNull("subgroup")) null else obj.optInt("subgroup"),
                            text = obj.optString("text", "")
                        )
                    )
                }
                result
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun shareNoteToGroup(groupCode: String, note: ScheduleNote): Boolean = withContext(Dispatchers.IO) {
        val clean = groupCode.trim().uppercase()
        if (clean.isEmpty()) return@withContext false
        try {
            val body = JSONObject().apply {
                put("group_code", clean)
                put("source_note_id", note.id)
                put("class_name", note.targetName)
                put("note_type", if (note.type == NoteType.HOMEWORK) "homework" else "note")
                put("subject", note.subject ?: JSONObject.NULL)
                put("subgroup", note.subgroup ?: JSONObject.NULL)
                put("note_date", note.date)
                put("slot_type", when (note.slotType) {
                    SlotType.BEFORE_LESSONS -> "before_lessons"
                    SlotType.AFTER_LESSONS -> "after_lessons"
                    SlotType.DAY_NOTE -> "day_note"
                    SlotType.LESSON -> "lesson"
                })
                put("lesson_num", note.lessonNum ?: JSONObject.NULL)
                put("text", note.text)
            }.toString().toRequestBody("application/json".toMediaType())
            val req = Request.Builder()
                .url("${SupabaseConfig.SUPABASE_URL}/rest/v1/group_notes?on_conflict=group_code,source_note_id")
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .post(body)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                resp.isSuccessful
            }
        } catch (_: Exception) {
            false
        }
    }

    fun markImported(ids: Collection<String>) {
        if (ids.isEmpty()) return
        val cur = (prefs.getStringSet("imported_ids", emptySet()) ?: emptySet()).toMutableSet()
        cur.addAll(ids)
        prefs.edit().putStringSet("imported_ids", cur.toList().takeLast(500).toSet()).apply()
    }
}
