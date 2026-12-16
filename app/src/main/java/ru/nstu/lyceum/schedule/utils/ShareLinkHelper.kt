package ru.nstu.lyceum.schedule.utils

import android.content.Context
import android.content.Intent
import android.util.Base64
import com.google.gson.Gson
import ru.nstu.lyceum.schedule.data.local.NoteType
import ru.nstu.lyceum.schedule.data.local.ScheduleNote
import ru.nstu.lyceum.schedule.data.local.SlotType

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

    fun buildShareText(note: ScheduleNote): String {
        val code = encode(note)
        val url = "https://magmaxy.github.io/ScheduleXY/#/s/$code"
        val kind = if (note.type == NoteType.HOMEWORK) "📚 ДЗ" else "📝 Заметка"
        val subj = note.subject?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
        val datePart = note.date.split("-").let {
            if (it.size == 3) "${it[2]}.${it[1]}" else note.date
        }
        val lessonPart = note.lessonNum?.let { " · $it ур." } ?: ""
        val header = "$kind$subj (${note.targetName} · $datePart$lessonPart)"
        return "$header\n${note.text}\n➕ Добавить в ScheduleXY: $url"
    }

    fun shareNote(context: Context, note: ScheduleNote) {
        val text = buildShareText(note)
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        val chooser = Intent.createChooser(sendIntent, "Поделиться через...")
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
    }
}
