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
        val isManual = inputData.getBoolean("isManual", false)
        val modeLabel = if (isManual) "Manual sync" else "Auto sync"
        val syncPrefs = SyncPrefs(applicationContext)
        val initialFolders = syncPrefs.getFolders()

        if (initialFolders.isEmpty()) {
            syncPrefs.lastSyncStatus = "$modeLabel: No folders selected"
            return Result.success()
        }

        val repo = SupabaseRepo(applicationContext)
        if (!repo.isSignedIn()) {
            syncPrefs.lastSyncStatus = "$modeLabel paused: Sign in first"
            return Result.failure()
        }
        repo.refreshSessionIfNeeded()

        val channelIdStr = repo.channelId
        val channelId = channelIdStr?.toLongOrNull()
        if (channelIdStr == null || channelId == null) {
            syncPrefs.lastSyncStatus = "$modeLabel paused: Connect Telegram channel"
            return Result.failure()
        }

        ensureNotificationChannel()
        trySetForeground("Starting TeleDrive sync...", 0, 0, indeterminate = true)

        val tg = TelegramService.getInstance(applicationContext)
        var waited = 0
        while (tg.authState.value != TgAuthState.Ready && waited < 25) {
            delay(1000)
            waited++
        }
        if (tg.authState.value != TgAuthState.Ready) {
            syncPrefs.lastSyncStatus = "$modeLabel: Telegram connecting, try again"
            return Result.failure()
        }

        SyncProgressBus.update(
            SyncProgressState(isSyncing = true, isManual = isManual, currentFile = "Scanning folders...", doneCount = 0, totalCount = 0)
        )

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

        val pendingQueue = mutableListOf<Triple<String?, String, DocumentFile>>()
        val currentLocalKeys = mutableSetOf<String>()
        val mirroredTreeUris = updatedFolders.filter { it.mirrorDeletions }.map { it.treeUri }.toSet()

        suspend fun collectDir(dir: DocumentFile, remoteParentId: String?, treeUri: String) {
            for (child in dir.listFiles()) {
                if (isStopped) return
                if (child.isDirectory) {
                    if (syncPrefs.syncSubfolders) {
                        val subName = child.name ?: continue
                        val subRemoteId = repo.findOrCreateFolder(subName, remoteParentId).getOrNull()?.id ?: remoteParentId
                        collectDir(child, subRemoteId, treeUri)
                    }
                } else if (child.isFile && child.length() > 0L) {
                    val fileKey = "${child.uri}|${child.length()}|${child.lastModified()}"
                    currentLocalKeys.add(fileKey)
                    if (!syncPrefs.isSynced(fileKey)) {
                        pendingQueue.add(Triple(remoteParentId, treeUri, child))
                    }
                }
            }
        }

        for (mapping in updatedFolders) {
            if (isStopped) break
            val tree = DocumentFile.fromTreeUri(applicationContext, Uri.parse(mapping.treeUri)) ?: continue
            collectDir(tree, mapping.remoteFolderId, mapping.treeUri)
        }

        val totalFiles = pendingQueue.size
        var uploadedCount = 0
        var failedCount = 0
        var deletedCount = 0
        var downloadedCount = 0
        var lastError: String? = null

        pendingQueue.forEachIndexed { index, (targetFolderId, treeUri, doc) ->
            if (isStopped) return@forEachIndexed
            val name = doc.name ?: "file_${index + 1}"
            val size = doc.length()
            val mod = doc.lastModified()
            val fileKey = "${doc.uri}|$size|$mod"
            val remaining = totalFiles - index

            SyncProgressBus.update(
                SyncProgressState(
                    isSyncing = true,
                    isManual = isManual,
                    currentFile = name,
                    doneCount = index,
                    totalCount = totalFiles
                )
            )
            trySetForeground(
                text = "Uploading $name ($index/$totalFiles done • $remaining remaining)",
                progress = index,
                max = totalFiles,
                indeterminate = false
            )

            val safeName = name.replace(Regex("[/\\\\]"), "_")
            val tempFile = File(applicationContext.cacheDir, "sync_${System.currentTimeMillis()}_$safeName")
            try {
                val stream = applicationContext.contentResolver.openInputStream(doc.uri)
                    ?: throw IllegalStateException("Cannot read $name")
                stream.use { input ->
                    tempFile.outputStream().use { output -> input.copyTo(output) }
                }

                val caption = if (targetFolderId != null) {
                    "folder:$targetFolderId | $name"
                } else {
                    name
                }
                val up = tg.uploadFile(channelId, tempFile, caption)
                if (up.isSuccess) {
                    val (serverMsgId, _) = up.getOrThrow()
                    val mime = doc.type ?: "application/octet-stream"
                    val ins = repo.insertFileRecord(
                        name = name,
                        sizeBytes = size,
                        mimeType = mime,
                        folderId = targetFolderId,
                        channelIdStr = channelIdStr,
                        telegramMsgIds = listOf(serverMsgId)
                    )
                    if (ins.isSuccess) {
                        syncPrefs.saveSyncedRecord(fileKey, treeUri, ins.getOrThrow(), serverMsgId)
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

        // Optional per-folder Mirror Local Deletions (only for folders with Mirror ON)
        if (mirroredTreeUris.isNotEmpty() && !isStopped) {
            val stale = syncPrefs.getSyncedRecords().filter {
                it.treeUri in mirroredTreeUris && it.fileKey !in currentLocalKeys
            }
            if (stale.isNotEmpty()) {
                val msgIds = stale.map { it.msgId }.filter { it > 0L }
                if (msgIds.isNotEmpty()) tg.deleteMessages(channelId, msgIds)
                val removedKeys = mutableSetOf<String>()
                for (rec in stale) {
                    if (repo.deleteForeverFile(rec.fileId).isSuccess) {
                        removedKeys.add(rec.fileKey)
                        deletedCount++
                    }
                }
                syncPrefs.removeSyncedKeys(removedKeys)
            }
        }

        // Optional per-folder Cloud -> Phone Auto-Download
        for (mapping in updatedFolders.filter { it.autoDownload && it.remoteFolderId != null }) {
            if (isStopped) break
            val tree = DocumentFile.fromTreeUri(applicationContext, Uri.parse(mapping.treeUri)) ?: continue
            val existingNames = tree.listFiles().mapNotNull { it.name }.toSet()
            val remoteFiles = repo.listFiles(mapping.remoteFolderId).getOrNull() ?: continue
            for (rf in remoteFiles) {
                if (isStopped) break
                if (rf.name in existingNames || rf.telegramMsgId <= 0L) continue
                trySetForeground("Downloading ${rf.name} to ${mapping.displayName}...", 0, 0, indeterminate = true)
                val dl = tg.downloadMessageFile(channelId, rf.telegramMsgId)
                if (dl.isSuccess) {
                    val srcFile = dl.getOrThrow()
                    val createdDoc = tree.createFile(rf.mimeType.ifBlank { "application/octet-stream" }, rf.name)
                    if (createdDoc != null) {
                        applicationContext.contentResolver.openOutputStream(createdDoc.uri)?.use { out ->
                            srcFile.inputStream().use { inp -> inp.copyTo(out) }
                        }
                        val newKey = "${createdDoc.uri}|${createdDoc.length()}|${createdDoc.lastModified()}"
                        syncPrefs.saveSyncedRecord(newKey, mapping.treeUri, rf.id, rf.telegramMsgId)
                        downloadedCount++
                    }
                }
            }
        }

        val doneTimeStr = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault()).format(Date())
        val delNote = if (deletedCount > 0) ", $deletedCount deleted" else ""
        val dlNote = if (downloadedCount > 0) ", $downloadedCount downloaded" else ""
        val summary = when {
            totalFiles == 0 && deletedCount == 0 && downloadedCount == 0 -> "$modeLabel: Up to date ($doneTimeStr)"
            failedCount > 0 -> {
                val errSuffix = lastError?.let { " ($it)" } ?: ""
                "$modeLabel: $uploadedCount/$totalFiles synced$dlNote$delNote, $failedCount failed ($doneTimeStr)$errSuffix"
            }
            else -> "$modeLabel: $uploadedCount/$totalFiles synced$dlNote$delNote ($doneTimeStr)"
        }
        syncPrefs.lastSyncStatus = summary
        SyncProgressBus.update(
            SyncProgressState(
                isSyncing = false,
                isManual = isManual,
                doneCount = uploadedCount,
                totalCount = totalFiles,
                lastCompletedEpochMs = System.currentTimeMillis()
            )
        )
        val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_ID)

        if (syncPrefs.autoSyncEnabled && syncPrefs.scheduleMode == SyncScheduleMode.INSTANT) {
            syncPrefs.enqueueInstantTrigger(applicationContext, updatedFolders)
        }

        return Result.success()
    }

    private fun ensureNotificationChannel() {
        val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "TeleDrive Auto-Sync", NotificationManager.IMPORTANCE_LOW)
            )
        }
    }

    private suspend fun trySetForeground(
        text: String,
        progress: Int,
        max: Int,
        indeterminate: Boolean
    ) {
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("TeleDrive Sync")
            .setContentText(text)
            .setProgress(max, progress, indeterminate)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .build()
        try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ForegroundInfo(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                ForegroundInfo(NOTIF_ID, notification)
            }
            setForeground(info)
        } catch (_: Exception) {
            // Android 14+ blocks starting a dataSync foreground service from background WorkManager;
            // post a regular progress notification instead so the sync continues without crashing.
            val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID, notification)
        }
    }

    companion object {
        private const val CHANNEL_ID = "teledrive_sync"
        private const val NOTIF_ID = 4041
    }
}
