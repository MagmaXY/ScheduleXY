package ru.nstu.lyceum.schedule.data.local

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

object NoteFilesManager {

    private const val INTERNAL_DIR = "note_files"
    private const val PUBLIC_SUBFOLDER = "ScheduleXY"

    private fun getInternalDir(context: Context): File {
        val dir = File(context.filesDir, INTERNAL_DIR)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun getInternalFile(context: Context, attachmentId: String): File {
        return File(getInternalDir(context), attachmentId)
    }

    suspend fun openOrDownloadAttachment(
        context: Context,
        attachment: NoteAttachment,
        remoteBytesFetcher: (suspend (String) -> ByteArray?)? = null
    ): Pair<Boolean, String?> {
        val internalFile = getInternalFile(context, attachment.id)
        if (!internalFile.exists() || internalFile.length() == 0L) {
            val (saved, msg) = saveAttachmentToPublicFolder(context, attachment, remoteBytesFetcher)
            if (!saved || !internalFile.exists()) {
                return false to msg
            }
        }

        return withContext(Dispatchers.Main) {
            try {
                val uri = FileProvider.getUriForFile(
                    context,
                    "${context.packageName}.fileprovider",
                    internalFile
                )
                val mime = attachment.mimeType.ifBlank { guessMimeType(attachment.name) }
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, mime)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                true to null
            } catch (_: Exception) {
                false to "Нет приложения для открытия файла"
            }
        }
    }

    fun formatFileSize(bytes: Long): String {
        if (bytes <= 0L) return "0 Б"
        if (bytes < 1024L) return "$bytes Б"
        if (bytes < 1024L * 1024L) return String.format(java.util.Locale.US, "%.1f КБ", bytes / 1024.0)
        return String.format(java.util.Locale.US, "%.1f МБ", bytes / (1024.0 * 1024.0))
    }

    suspend fun importFromPickedUri(context: Context, sourceUri: Uri): NoteAttachment? = withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        var displayName = "file_${System.currentTimeMillis()}"
        var size = 0L

        resolver.query(sourceUri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                    displayName = cursor.getString(nameIdx)
                }
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                    size = cursor.getLong(sizeIdx)
                }
            }
        }

        val mimeType = resolver.getType(sourceUri) ?: guessMimeType(displayName)
        val bytes = resolver.openInputStream(sourceUri)?.use { it.readBytes() } ?: return@withContext null
        if (size <= 0L) size = bytes.size.toLong()

        val id = UUID.randomUUID().toString()
        getInternalFile(context, id).writeBytes(bytes)

        // Automatically place a copy in the dedicated local folder (Pictures/ScheduleXY or Download/ScheduleXY)
        val publicUri = saveBytesToPublicFolder(context, bytes, displayName, mimeType)

        // Best-effort move: delete original document if provider supports it
        try {
            if (DocumentsContract.isDocumentUri(context, sourceUri)) {
                DocumentsContract.deleteDocument(resolver, sourceUri)
            }
        } catch (_: Exception) {
            // Some providers don't allow deleting source; copy is safely stored
        }

        NoteAttachment(
            id = id,
            name = displayName,
            mimeType = mimeType,
            size = size,
            localUri = publicUri?.toString(),
            createdAt = System.currentTimeMillis()
        )
    }

    suspend fun saveAttachmentToPublicFolder(
        context: Context,
        attachment: NoteAttachment,
        remoteBytesFetcher: (suspend (String) -> ByteArray?)? = null
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        val internalFile = getInternalFile(context, attachment.id)
        var bytes: ByteArray? = if (internalFile.exists()) internalFile.readBytes() else null

        if (bytes == null && !attachment.localUri.isNullOrBlank()) {
            try {
                bytes = context.contentResolver.openInputStream(Uri.parse(attachment.localUri))?.use { it.readBytes() }
            } catch (_: Exception) {}
        }

        if (bytes == null && !attachment.remotePath.isNullOrBlank() && remoteBytesFetcher != null) {
            bytes = remoteBytesFetcher(attachment.remotePath)
            if (bytes != null) {
                internalFile.writeBytes(bytes)
            }
        }

        if (bytes == null) {
            return@withContext false to "Файл не найден (войдите в Яндекс.Диск для загрузки)"
        }

        val savedUri = saveBytesToPublicFolder(context, bytes, attachment.name, attachment.mimeType)
        if (savedUri != null) {
            val folderLabel = if (attachment.mimeType.startsWith("image/")) {
                "Pictures/$PUBLIC_SUBFOLDER"
            } else {
                "Download/$PUBLIC_SUBFOLDER"
            }
            true to "Сохранено в $folderLabel"
        } else {
            false to "Не удалось сохранить файл"
        }
    }

    private fun saveBytesToPublicFolder(
        context: Context,
        bytes: ByteArray,
        fileName: String,
        mimeType: String
    ): Uri? {
        val isImage = mimeType.startsWith("image/", ignoreCase = true) ||
            fileName.lowercase().let {
                it.endsWith(".jpg") || it.endsWith(".jpeg") || it.endsWith(".png") || it.endsWith(".webp") || it.endsWith(".gif")
            }

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val collection = if (isImage) {
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI
            } else {
                MediaStore.Downloads.EXTERNAL_CONTENT_URI
            }
            val relPath = if (isImage) {
                "${Environment.DIRECTORY_PICTURES}/$PUBLIC_SUBFOLDER"
            } else {
                "${Environment.DIRECTORY_DOWNLOADS}/$PUBLIC_SUBFOLDER"
            }

            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relPath)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val uri = resolver.insert(collection, values) ?: return null
            try {
                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                }
                values.clear()
                values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                uri
            } catch (_: Exception) {
                try {
                    resolver.delete(uri, null, null)
                } catch (_: Exception) {}
                null
            }
        } else {
            try {
                val baseDir = Environment.getExternalStoragePublicDirectory(
                    if (isImage) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS
                )
                val targetDir = File(baseDir, PUBLIC_SUBFOLDER)
                if (!targetDir.exists()) targetDir.mkdirs()
                val outFile = File(targetDir, fileName)
                outFile.writeBytes(bytes)
                MediaScannerConnection.scanFile(context, arrayOf(outFile.absolutePath), arrayOf(mimeType), null)
                Uri.fromFile(outFile)
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun guessMimeType(name: String): String {
        return when (name.substringAfterLast('.', "").lowercase()) {
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "pdf" -> "application/pdf"
            "doc" -> "application/msword"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "txt" -> "text/plain"
            else -> "application/octet-stream"
        }
    }
}
