package ru.nstu.lyceum.schedule.utils

import android.content.Context
import android.content.Intent
import android.util.Base64
import com.google.gson.Gson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import ru.nstu.lyceum.schedule.data.local.NoteType
import ru.nstu.lyceum.schedule.data.local.ScheduleNote
import ru.nstu.lyceum.schedule.data.local.SlotType
import ru.nstu.lyceum.schedule.data.sync.SupabaseConfig
import java.util.concurrent.TimeUnit

data class SharedNotePayload(
    val t: String,
    val tp: String,
    val s: String? = null,
    val sg: Int? = null,
    val d: String,
    val st: String = "lesson",
    val ln: Int? = null,
    val txt: String
)

object ShareLinkHelper {
    private val gson = Gson()
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(2500, TimeUnit.MILLISECONDS)
        .writeTimeout(2500, TimeUnit.MILLISECONDS)
        .build()

    fun encode(note: ScheduleNote): String {
        val payload = SharedNotePayload(
            t = note.targetName,
            tp = if (note.type == NoteType.HOMEWORK) "homework" else "note",
            s = note.subject?.takeIf { it.isNotBlank() },
            sg = note.subgroup,
            d = note.date,
            st = when (note.slotType) {
                SlotType.BEFORE_LESSONS -> "before_lessons"
                SlotType.AFTER_LESSONS -> "after_lessons"
                SlotType.DAY_NOTE -> "day_note"
                SlotType.LESSON -> "lesson"
            },
            ln = note.lessonNum,
            txt = note.text
        )
        val json = gson.toJson(payload).toByteArray(Charsets.UTF_8)
        return Base64.encodeToString(json, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    fun decode(encoded: String): SharedNotePayload? {
        return try {
            val bytes = Base64.decode(encoded.trim(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            val json = String(bytes, Charsets.UTF_8)
            gson.fromJson(json, SharedNotePayload::class.java)
        } catch (_: Exception) {
            null
        }
    }

    private fun uuidToShort(uuid: String): String {
        val hex = uuid.replace("-", "")
        if (hex.length != 32) return uuid
        val bytes = ByteArray(16) { i -> hex.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun generateShortCode(): String {
        val chars = "abcdefghijklmnopqrstuvwxyz0123456789"
        return (1..6).map { chars.random() }.joinToString("")
    }

    fun buildShareText(note: ScheduleNote, shortId: String? = null, showSubgroup: Boolean = true): String {
        val code = shortId ?: encode(note)
        val url = "https://magmaxy.github.io/ScheduleXY/#/s/$code"
        val datePart = note.date.split("-").let {
            if (it.size == 3) "${it[2]}.${it[1]}" else note.date
        }
        val lessonPart = note.lessonNum?.let { ", $it ур." } ?: ""
        val header = if (note.type == NoteType.HOMEWORK) {
            val subj = note.subject?.takeIf { it.isNotBlank() } ?: "ДЗ"
            val sg = if (showSubgroup) note.subgroup?.let { " · $it гр." } ?: "" else ""
            "📚 $subj$sg ($datePart$lessonPart · ${note.targetName})"
        } else {
            val slotLabel = when (note.slotType) {
                SlotType.BEFORE_LESSONS -> "До уроков"
                SlotType.AFTER_LESSONS -> "После уроков"
                else -> note.lessonNum?.let { "$it ур." } ?: "Заметка"
            }
            "📝 $slotLabel ($datePart · ${note.targetName})"
        }
        return "$header\n${note.text}\n\n#ScheduleXY\n$url"
    }

    private suspend fun trySaveToSupabase(note: ScheduleNote): String? = withContext(Dispatchers.IO) {
        try {
            val noteTypeStr = if (note.type == NoteType.HOMEWORK) "homework" else "note"
            val slotTypeStr = when (note.slotType) {
                SlotType.BEFORE_LESSONS -> "before_lessons"
                SlotType.AFTER_LESSONS -> "after_lessons"
                SlotType.DAY_NOTE -> "day_note"
                SlotType.LESSON -> "lesson"
            }
            fun enc(v: String) = java.net.URLEncoder.encode(v, "UTF-8")
            val subjectFilter = if (!note.subject.isNullOrBlank()) "eq.${enc(note.subject)}" else "is.null"
            val subgroupFilter = if (note.subgroup != null) "eq.${note.subgroup}" else "is.null"
            val lessonNumFilter = if (note.lessonNum != null) "eq.${note.lessonNum}" else "is.null"
            val checkUrl = "${SupabaseConfig.SUPABASE_URL}/rest/v1/shared_notes" +
                "?class_name=eq.${enc(note.targetName)}" +
                "&note_type=eq.$noteTypeStr" +
                "&note_date=eq.${enc(note.date)}" +
                "&slot_type=eq.$slotTypeStr" +
                "&text=eq.${enc(note.text)}" +
                "&subject=$subjectFilter" +
                "&subgroup=$subgroupFilter" +
                "&lesson_num=$lessonNumFilter" +
                "&select=short_code,id&limit=1"
            val checkReq = Request.Builder()
                .url(checkUrl)
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .get()
                .build()
            httpClient.newCall(checkReq).execute().use { resp ->
                if (resp.isSuccessful) {
                    val raw = resp.body?.string()
                    if (!raw.isNullOrBlank()) {
                        val rows = gson.fromJson(raw, List::class.java)
                        val first = rows?.firstOrNull() as? Map<*, *>
                        val existingCode = (first?.get("short_code") ?: first?.get("id"))?.toString()
                        if (!existingCode.isNullOrBlank()) return@withContext existingCode
                    }
                }
            }

            val url = "${SupabaseConfig.SUPABASE_URL}/rest/v1/shared_notes?on_conflict=class_name,source_note_id"
            val payload = mapOf(
                "source_note_id" to note.id,
                "short_code" to generateShortCode(),
                "class_name" to note.targetName,
                "note_type" to noteTypeStr,
                "subject" to note.subject,
                "subgroup" to note.subgroup,
                "note_date" to note.date,
                "slot_type" to slotTypeStr,
                "lesson_num" to note.lessonNum,
                "text" to note.text,
                "attachments" to emptyList<Any>()
            )
            val req = Request.Builder()
                .url(url)
                .header("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                .header("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                .header("Content-Type", "application/json")
                .header("Prefer", "resolution=merge-duplicates,return=representation")
                .post(gson.toJson(payload).toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext null
                val raw = resp.body?.string() ?: return@withContext null
                val rows = gson.fromJson(raw, List::class.java)
                val first = rows?.firstOrNull() as? Map<*, *>
                (first?.get("short_code") ?: first?.get("id"))?.toString()
            }
        } catch (_: Exception) {
            null
        }
    }

    suspend fun resolveSharedNote(code: String): ScheduleNote? = withContext(Dispatchers.IO) {
        // 1. Try decoding directly as base64 SharedNotePayload
        val decoded = decode(code)
        if (decoded != null) {
            return@withContext ScheduleNote(
                targetName = decoded.t,
                date = decoded.d,
                type = if (decoded.tp == "homework" || decoded.tp == "HOMEWORK") NoteType.HOMEWORK else NoteType.NOTE,
                slotType = when (decoded.st) {
                    "before_lessons", "BEFORE_LESSONS" -> SlotType.BEFORE_LESSONS
                    "after_lessons", "AFTER_LESSONS" -> SlotType.AFTER_LESSONS
                    "lesson", "LESSON" -> SlotType.LESSON
                    else -> SlotType.LESSON
                },
                lessonNum = decoded.ln,
                subject = decoded.s,
                subgroup = decoded.sg,
                text = decoded.txt
            )
        }
        // 2. Otherwise try fetching from Supabase by short_code
        try {
            val url = "${SupabaseConfig.SUPABASE_URL}/rest/v1/shared_notes?short_code=eq.$code&select=*"
            val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                requestMethod = "GET"
                setRequestProperty("apikey", SupabaseConfig.SUPABASE_ANON_KEY)
                setRequestProperty("Authorization", "Bearer ${SupabaseConfig.SUPABASE_ANON_KEY}")
                connectTimeout = 5000
                readTimeout = 5000
            }
            if (conn.responseCode in 200..299) {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val arr = org.json.JSONArray(body)
                if (arr.length() > 0) {
                    val obj = arr.getJSONObject(0)
                    val noteTypeStr = obj.optString("note_type", "note")
                    val slotTypeStr = obj.optString("slot_type", "lesson")
                    return@withContext ScheduleNote(
                        targetName = obj.optString("class_name", ""),
                        date = obj.optString("note_date", ""),
                        type = if (noteTypeStr.equals("homework", ignoreCase = true)) NoteType.HOMEWORK else NoteType.NOTE,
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
                }
            }
        } catch (_: Exception) {
        }
        null
    }

    suspend fun shareNoteHybrid(context: Context, note: ScheduleNote, showSubgroup: Boolean = true) {
        val shortId = trySaveToSupabase(note)
        val text = buildShareText(note, shortId, showSubgroup)
        withContext(Dispatchers.Main) {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
            }
            val chooser = Intent.createChooser(sendIntent, "Поделиться через...")
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(chooser)
        }
    }
}
