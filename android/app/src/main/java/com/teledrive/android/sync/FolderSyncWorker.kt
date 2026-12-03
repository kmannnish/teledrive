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
        val folders = syncPrefs.getFolders()
        if (folders.isEmpty()) {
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
        // Give TDLib a moment to reach Ready on background wakeup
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
        setForeground(createForegroundInfo("Scanning folders for new files..."))

        var uploadedCount = 0
        var failedCount = 0

        for (mapping in folders) {
            val tree = DocumentFile.fromTreeUri(applicationContext, Uri.parse(mapping.treeUri)) ?: continue
            val children = tree.listFiles().filter { it.isFile && it.length() > 0L }

            for (doc in children) {
                val name = doc.name ?: continue
                val size = doc.length()
                val mod = doc.lastModified()
                val fileKey = "${doc.uri}|$size|$mod"
                if (syncPrefs.isSynced(fileKey)) continue

                setForeground(createForegroundInfo("Uploading $name..."))
                val tempFile = File(applicationContext.cacheDir, "sync_${System.currentTimeMillis()}_$name")
                try {
                    applicationContext.contentResolver.openInputStream(doc.uri)?.use { input ->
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
                        repo.insertFileRecord(
                            name = name,
                            sizeBytes = size,
                            mimeType = mime,
                            folderId = mapping.remoteFolderId,
                            telegramMsgId = msgId,
                            telegramFileId = remoteId
                        )
                        syncPrefs.markSynced(fileKey)
                        uploadedCount++
                    } else {
                        failedCount++
                    }
                } catch (_: Exception) {
                    failedCount++
                } finally {
                    tempFile.delete()
                }
            }
        }

        val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
        syncPrefs.lastSyncStatus = if (failedCount > 0) {
            "Synced $uploadedCount file(s), $failedCount failed at $timeStr"
        } else {
            "Synced $uploadedCount new file(s) at $timeStr"
        }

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

    private fun createForegroundInfo(text: String): ForegroundInfo {
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("TeleDrive Auto-Sync")
            .setContentText(text)
            .setOngoing(true)
            .build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(NOTIF_ID, notification)
        }
    }

    companion object {
        private const val CHANNEL_ID = "teledrive_sync"
        private const val NOTIF_ID = 4041
    }
}
