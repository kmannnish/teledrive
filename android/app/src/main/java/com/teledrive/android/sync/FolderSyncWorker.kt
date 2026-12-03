package com.teledrive.android.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.documentfile.provider.DocumentFile
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import com.teledrive.android.data.SupabaseRepo
import com.teledrive.android.telegram.TelegramService
import com.teledrive.android.telegram.TgAuthState
import kotlinx.coroutines.delay
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class FolderSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val syncPrefs = SyncPrefs(applicationContext)
        val initialFolders = syncPrefs.getFolders()
        if (initialFolders.isEmpty()) {
            syncPrefs.lastSyncStatus = "No folders selected for auto-sync"
            return Result.success()
        }

        val repo = SupabaseRepo(applicationContext)
        if (!repo.isSignedIn()) {
            syncPrefs.lastSyncStatus = "Paused: Sign in to TeleDrive first"
            return Result.failure()
        }
        repo.refreshSessionIfNeeded()

        val channelId = repo.channelId?.toLongOrNull()
        if (channelId == null) {
            syncPrefs.lastSyncStatus = "Paused: Connect Telegram channel first"
            return Result.failure()
        }

        val tg = TelegramService.getInstance(applicationContext)
        var waited = 0
        while (tg.authState.value != TgAuthState.Ready && waited < 15) {
            delay(1000)
            waited++
        }
        if (tg.authState.value != TgAuthState.Ready) {
            syncPrefs.lastSyncStatus = "Telegram not ready; will retry"
            return Result.retry()
        }

        ensureNotificationChannel()
        setForeground(createForegroundInfo("Scanning folders for new files...", 0, 0, indeterminate = true))

        // Ensure each synced phone folder has a matching TeleDrive folder with the same name
        val updatedFolders = initialFolders.map { mapping ->
            if (mapping.remoteFolderId != null) {
                mapping
            } else {
                val created = repo.findOrCreateFolder(mapping.displayName, null).getOrNull()
                if (created != null) mapping.copy(remoteFolderId = created.id) else mapping
            }
        }
        if (updatedFolders != initialFolders) {
            syncPrefs.saveFolders(updatedFolders)
        }

        // Collect all pending files first so we can show exact done / remaining counts
        val pendingQueue = mutableListOf<Pair<SyncFolderMapping, DocumentFile>>()
        for (mapping in updatedFolders) {
            val tree = DocumentFile.fromTreeUri(applicationContext, Uri.parse(mapping.treeUri)) ?: continue
            val children = tree.listFiles().filter { it.isFile && it.length() > 0L }
            for (doc in children) {
                val fileKey = "${doc.uri}|${doc.length()}|${doc.lastModified()}"
                if (!syncPrefs.isSynced(fileKey)) {
                    pendingQueue.add(mapping to doc)
                }
            }
        }

        val totalFiles = pendingQueue.size
        if (totalFiles == 0) {
            val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
            syncPrefs.lastSyncStatus = "Up to date (0 new files) at $timeStr"
            postSummaryNotification("TeleDrive Sync Complete", "All folders are already up to date.")
            return Result.success()
        }

        var uploadedCount = 0
        var failedCount = 0
        var lastError: String? = null

        pendingQueue.forEachIndexed { index, (mapping, doc) ->
            val name = doc.name ?: "file_${index + 1}"
            val size = doc.length()
            val mod = doc.lastModified()
            val fileKey = "${doc.uri}|$size|$mod"
            val remaining = totalFiles - index

            setForeground(
                createForegroundInfo(
                    text = "Uploading $name ($index/$totalFiles done • $remaining remaining)",
                    progress = index,
                    max = totalFiles,
                    indeterminate = false
                )
            )

            val safeName = name.replace(Regex("[/\\\\]"), "_")
            val tempFile = File(applicationContext.cacheDir, "sync_${System.currentTimeMillis()}_$safeName")
            try {
                val stream = applicationContext.contentResolver.openInputStream(doc.uri)
                    ?: throw IllegalStateException("Cannot read $name")
                stream.use { input ->
                    tempFile.outputStream().use { output -> input.copyTo(output) }
                }

                val caption = if (mapping.remoteFolderId != null) {
                    "folder:${mapping.remoteFolderId} | $name"
                } else {
                    name
                }
                val up = tg.uploadFile(channelId, tempFile, caption)
                if (up.isSuccess) {
                    val (msgId, remoteId) = up.getOrThrow()
                    val mime = doc.type ?: "application/octet-stream"
                    val ins = repo.insertFileRecord(
                        name = name,
                        sizeBytes = size,
                        mimeType = mime,
                        folderId = mapping.remoteFolderId,
                        telegramMsgId = msgId,
                        telegramFileId = remoteId
                    )
                    if (ins.isSuccess) {
                        syncPrefs.markSynced(fileKey)
                        uploadedCount++
                    } else {
                        failedCount++
                        lastError = ins.exceptionOrNull()?.message
                    }
                } else {
                    failedCount++
                    lastError = up.exceptionOrNull()?.message
                }
            } catch (e: Exception) {
                failedCount++
                lastError = e.message
            } finally {
                tempFile.delete()
            }
        }

        val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
        val summary = if (failedCount > 0) {
            val errSuffix = lastError?.let { " ($it)" } ?: ""
            "Synced $uploadedCount/$totalFiles file(s), $failedCount failed at $timeStr$errSuffix"
        } else {
            "Synced $uploadedCount/$totalFiles file(s) at $timeStr"
        }
        syncPrefs.lastSyncStatus = summary
        postSummaryNotification("TeleDrive Auto-Sync", summary)

        return if (failedCount > 0 && uploadedCount == 0) Result.retry() else Result.success()
    }

    private fun ensureNotificationChannel() {
        val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "TeleDrive Auto-Sync", NotificationManager.IMPORTANCE_LOW)
            )
        }
    }

    private fun createForegroundInfo(
        text: String,
        progress: Int,
        max: Int,
        indeterminate: Boolean
    ): ForegroundInfo {
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("TeleDrive Auto-Sync")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setProgress(max, progress, indeterminate)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(NOTIF_ID, notification)
        }
    }

    private fun postSummaryNotification(title: String, text: String) {
        val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .build()
        nm.notify(SUMMARY_NOTIF_ID, notification)
    }

    companion object {
        private const val CHANNEL_ID = "teledrive_sync"
        private const val NOTIF_ID = 4041
        private const val SUMMARY_NOTIF_ID = 4042
    }
}
