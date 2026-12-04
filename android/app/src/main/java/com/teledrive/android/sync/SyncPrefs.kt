package com.teledrive.android.sync

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

enum class SyncScheduleMode(val label: String) {
    INSTANT("Instant (Real-Time on folder change)"),
    INTERVAL_15M("Every 15 minutes"),
    INTERVAL_1H("Every 1 hour"),
    INTERVAL_6H("Every 6 hours"),
    CUSTOM_MINUTES("Custom interval (minutes)"),
    DAILY_TIME("Daily at chosen time")
}

data class SyncFolderMapping(
    val treeUri: String,
    val displayName: String,
    val remoteFolderId: String?,
    val mirrorDeletions: Boolean = false,
    val autoDownload: Boolean = false
)

data class FolderPendingStats(
    val totalFiles: Int,
    val syncedFiles: Int,
    val pendingFiles: Int,
    val pendingBytes: Long
)

data class SyncedRecord(
    val fileKey: String,
    val treeUri: String,
    val fileId: String,
    val msgId: Long
)

data class SyncProgressState(
    val isSyncing: Boolean = false,
    val isManual: Boolean = false,
    val currentFile: String = "",
    val doneCount: Int = 0,
    val totalCount: Int = 0,
    val lastCompletedEpochMs: Long = 0L
) {
    val remainingCount: Int get() = (totalCount - doneCount).coerceAtLeast(0)
}

object SyncProgressBus {
    private val _state = MutableStateFlow(SyncProgressState())
    val state: StateFlow<SyncProgressState> = _state

    fun update(state: SyncProgressState) {
        _state.value = state
    }
}

class SyncPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("teledrive_sync", Context.MODE_PRIVATE)

    var autoSyncEnabled: Boolean
        get() = prefs.getBoolean("auto_sync_enabled", false)
        set(v) = prefs.edit().putBoolean("auto_sync_enabled", v).apply()

    var wifiOnly: Boolean
        get() = prefs.getBoolean("wifi_only", true)
        set(v) = prefs.edit().putBoolean("wifi_only", v).apply()

    var chargingOnly: Boolean
        get() = prefs.getBoolean("charging_only", false)
        set(v) = prefs.edit().putBoolean("charging_only", v).apply()

    var syncSubfolders: Boolean
        get() = prefs.getBoolean("sync_subfolders", true)
        set(v) = prefs.edit().putBoolean("sync_subfolders", v).apply()

    var scheduleMode: SyncScheduleMode
        get() = runCatching {
            SyncScheduleMode.valueOf(prefs.getString("schedule_mode", SyncScheduleMode.INTERVAL_1H.name)!!)
        }.getOrDefault(SyncScheduleMode.INTERVAL_1H)
        set(v) = prefs.edit().putString("schedule_mode", v.name).apply()

    var dailyHour: Int
        get() = prefs.getInt("daily_hour", 2)
        set(v) = prefs.edit().putInt("daily_hour", v.coerceIn(0, 23)).apply()

    var dailyMinute: Int
        get() = prefs.getInt("daily_minute", 0)
        set(v) = prefs.edit().putInt("daily_minute", v.coerceIn(0, 59)).apply()

    var customIntervalMinutes: Int
        get() = prefs.getInt("custom_interval_minutes", 30)
        set(v) = prefs.edit().putInt("custom_interval_minutes", v.coerceIn(15, 10080)).apply()

    var lastSyncStatus: String
        get() = prefs.getString("last_sync_status", "Never synced yet") ?: "Never synced yet"
        set(v) = prefs.edit().putString("last_sync_status", v).apply()

    fun getFolders(): List<SyncFolderMapping> {
        val raw = prefs.getString("sync_folders", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                add(
                    SyncFolderMapping(
                        treeUri = o.getString("treeUri"),
                        displayName = o.getString("displayName"),
                        remoteFolderId = if (o.isNull("remoteFolderId")) null else o.optString("remoteFolderId"),
                        mirrorDeletions = o.optBoolean("mirrorDeletions", false),
                        autoDownload = o.optBoolean("autoDownload", false)
                    )
                )
            }
        }
    }

    fun saveFolders(list: List<SyncFolderMapping>) {
        val arr = JSONArray()
        list.forEach { item ->
            arr.put(
                JSONObject().apply {
                    put("treeUri", item.treeUri)
                    put("displayName", item.displayName)
                    if (item.remoteFolderId != null) put("remoteFolderId", item.remoteFolderId)
                    else put("remoteFolderId", JSONObject.NULL)
                    put("mirrorDeletions", item.mirrorDeletions)
                    put("autoDownload", item.autoDownload)
                }
            )
        }
        prefs.edit().putString("sync_folders", arr.toString()).apply()
    }

    fun isSynced(fileKey: String): Boolean {
        val set = prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()
        return set.contains(fileKey)
    }

    fun countPendingForFolder(context: Context, mapping: SyncFolderMapping): FolderPendingStats {
        val tree = androidx.documentfile.provider.DocumentFile.fromTreeUri(context, android.net.Uri.parse(mapping.treeUri))
            ?: return FolderPendingStats(0, 0, 0, 0L)
        var total = 0
        var synced = 0
        var pending = 0
        var pendingBytes = 0L
        val includeSubs = syncSubfolders
        val syncedSet = prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()

        fun walk(dir: androidx.documentfile.provider.DocumentFile) {
            for (child in dir.listFiles()) {
                if (child.isDirectory) {
                    if (includeSubs) walk(child)
                } else if (child.isFile && child.length() > 0L) {
                    total++
                    val key = "${child.uri}|${child.length()}|${child.lastModified()}"
                    if (key in syncedSet) {
                        synced++
                    } else {
                        pending++
                        pendingBytes += child.length()
                    }
                }
            }
        }
        walk(tree)
        return FolderPendingStats(total, synced, pending, pendingBytes)
    }

    fun markSynced(fileKey: String) {
        val current = (prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()).toMutableSet()
        current.add(fileKey)
        prefs.edit().putStringSet("synced_keys", current).apply()
    }

    fun saveSyncedRecord(fileKey: String, treeUri: String, fileId: String, msgId: Long) {
        markSynced(fileKey)
        if (fileId.isBlank()) return
        val arr = runCatching { JSONArray(prefs.getString("synced_records_json", "[]") ?: "[]") }.getOrNull() ?: JSONArray()
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            if (o.optString("fileKey") != fileKey) out.put(o)
        }
        out.put(
            JSONObject().apply {
                put("fileKey", fileKey)
                put("treeUri", treeUri)
                put("fileId", fileId)
                put("msgId", msgId)
            }
        )
        prefs.edit().putString("synced_records_json", out.toString()).apply()
    }

    fun getSyncedRecords(): List<SyncedRecord> {
        val arr = runCatching { JSONArray(prefs.getString("synced_records_json", "[]") ?: "[]") }.getOrNull() ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                add(
                    SyncedRecord(
                        fileKey = o.getString("fileKey"),
                        treeUri = o.getString("treeUri"),
                        fileId = o.getString("fileId"),
                        msgId = o.optLong("msgId", 0L)
                    )
                )
            }
        }
    }

    fun removeSyncedKeys(keysToRemove: Set<String>) {
        if (keysToRemove.isEmpty()) return
        val current = (prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()).toMutableSet()
        current.removeAll(keysToRemove)
        val arr = runCatching { JSONArray(prefs.getString("synced_records_json", "[]") ?: "[]") }.getOrNull() ?: JSONArray()
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            if (o.optString("fileKey") !in keysToRemove) out.put(o)
        }
        prefs.edit()
            .putStringSet("synced_keys", current)
            .putString("synced_records_json", out.toString())
            .apply()
    }

    fun applySchedule(context: Context) {
        enqueuePeriodic(context, ExistingPeriodicWorkPolicy.UPDATE)
    }

    fun ensureScheduled(context: Context) {
        enqueuePeriodic(context, ExistingPeriodicWorkPolicy.KEEP)
    }

    private fun enqueuePeriodic(context: Context, policy: ExistingPeriodicWorkPolicy) {
        val wm = WorkManager.getInstance(context)
        val folders = getFolders()
        if (!autoSyncEnabled || folders.isEmpty()) {
            wm.cancelUniqueWork(PERIODIC_WORK_NAME)
            wm.cancelUniqueWork(INSTANT_TRIGGER_WORK_NAME)
            return
        }

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresCharging(chargingOnly)
            .build()

        val (repeatMinutes, initialDelayMinutes) = when (scheduleMode) {
            SyncScheduleMode.INSTANT -> 15L to 0L
            SyncScheduleMode.INTERVAL_15M -> 15L to 0L
            SyncScheduleMode.INTERVAL_1H -> 60L to 0L
            SyncScheduleMode.INTERVAL_6H -> 360L to 0L
            SyncScheduleMode.CUSTOM_MINUTES -> customIntervalMinutes.coerceAtLeast(15).toLong() to 0L
            SyncScheduleMode.DAILY_TIME -> 24L * 60L to computeDelayMinutes(dailyHour, dailyMinute)
        }

        val req = PeriodicWorkRequestBuilder<FolderSyncWorker>(repeatMinutes, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .setInitialDelay(initialDelayMinutes, TimeUnit.MINUTES)
            .setInputData(workDataOf("isManual" to false))
            .build()

        wm.enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            policy,
            req
        )

        if (scheduleMode == SyncScheduleMode.INSTANT) {
            enqueueInstantTrigger(context, folders)
        } else {
            wm.cancelUniqueWork(INSTANT_TRIGGER_WORK_NAME)
        }
    }

    fun enqueueInstantTrigger(context: Context, folders: List<SyncFolderMapping> = getFolders()) {
        val wm = WorkManager.getInstance(context)
        if (!autoSyncEnabled || scheduleMode != SyncScheduleMode.INSTANT || folders.isEmpty()) {
            wm.cancelUniqueWork(INSTANT_TRIGGER_WORK_NAME)
            return
        }
        val builder = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresCharging(chargingOnly)

        var addedUri = false
        for (f in folders) {
            runCatching {
                val treeUri = Uri.parse(f.treeUri)
                val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
                    treeUri,
                    DocumentsContract.getTreeDocumentId(treeUri)
                )
                builder.addContentUriTrigger(childrenUri, true)
                addedUri = true
            }
        }
        if (!addedUri) return

        val req = OneTimeWorkRequestBuilder<FolderSyncWorker>()
            .setConstraints(builder.build())
            .setInputData(workDataOf("isManual" to false, "isInstant" to true))
            .build()
        wm.enqueueUniqueWork(INSTANT_TRIGGER_WORK_NAME, ExistingWorkPolicy.REPLACE, req)
    }

    fun getScheduledStateLabel(context: Context): String {
        return runCatching {
            val infos = WorkManager.getInstance(context).getWorkInfosForUniqueWork(PERIODIC_WORK_NAME).get()
            if (infos.isEmpty()) "Not scheduled"
            else "Schedule: ${infos.first().state.name}"
        }.getOrDefault("Schedule: Unknown")
    }

    fun triggerSyncNow(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()
        val req = OneTimeWorkRequestBuilder<FolderSyncWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf("isManual" to true))
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            ONETIME_WORK_NAME,
            ExistingWorkPolicy.KEEP,
            req
        )
    }

    fun cancelSync(context: Context) {
        val wm = WorkManager.getInstance(context)
        wm.cancelUniqueWork(ONETIME_WORK_NAME)
        wm.cancelUniqueWork(PERIODIC_WORK_NAME)
        SyncProgressBus.update(SyncProgressState(isSyncing = false, lastCompletedEpochMs = System.currentTimeMillis()))
        if (autoSyncEnabled) {
            applySchedule(context)
        }
    }

    private fun computeDelayMinutes(hour: Int, minute: Int): Long {
        val now = Calendar.getInstance()
        val target = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (!after(now)) add(Calendar.DAY_OF_YEAR, 1)
        }
        val diffMs = target.timeInMillis - now.timeInMillis
        return TimeUnit.MILLISECONDS.toMinutes(diffMs).coerceAtLeast(1L)
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "teledrive_periodic_sync"
        private const val ONETIME_WORK_NAME = "teledrive_manual_sync"
        private const val INSTANT_TRIGGER_WORK_NAME = "teledrive_instant_sync"
    }
}
