package com.teledrive.android.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

enum class SyncScheduleMode(val label: String) {
    INTERVAL_15M("Every 15 minutes"),
    INTERVAL_1H("Every 1 hour"),
    INTERVAL_6H("Every 6 hours"),
    DAILY_TIME("Daily at chosen time")
}

data class SyncFolderMapping(
    val treeUri: String,
    val displayName: String,
    val remoteFolderId: String?
)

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
                        remoteFolderId = if (o.isNull("remoteFolderId")) null else o.optString("remoteFolderId")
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
                }
            )
        }
        prefs.edit().putString("sync_folders", arr.toString()).apply()
    }

    fun isSynced(fileKey: String): Boolean {
        val set = prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()
        return set.contains(fileKey)
    }

    fun markSynced(fileKey: String) {
        val current = (prefs.getStringSet("synced_keys", emptySet()) ?: emptySet()).toMutableSet()
        current.add(fileKey)
        prefs.edit().putStringSet("synced_keys", current).apply()
    }

    fun applySchedule(context: Context) {
        val wm = WorkManager.getInstance(context)
        if (!autoSyncEnabled || getFolders().isEmpty()) {
            wm.cancelUniqueWork(PERIODIC_WORK_NAME)
            return
        }

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresCharging(chargingOnly)
            .build()

        val (repeatMinutes, initialDelayMinutes) = when (scheduleMode) {
            SyncScheduleMode.INTERVAL_15M -> 15L to 0L
            SyncScheduleMode.INTERVAL_1H -> 60L to 0L
            SyncScheduleMode.INTERVAL_6H -> 360L to 0L
            SyncScheduleMode.DAILY_TIME -> 24L * 60L to computeDelayMinutes(dailyHour, dailyMinute)
        }

        val req = PeriodicWorkRequestBuilder<FolderSyncWorker>(repeatMinutes, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .setInitialDelay(initialDelayMinutes, TimeUnit.MINUTES)
            .build()

        wm.enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            req
        )
    }

    fun triggerSyncNow(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()
        val req = OneTimeWorkRequestBuilder<FolderSyncWorker>()
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            ONETIME_WORK_NAME,
            ExistingWorkPolicy.REPLACE,
            req
        )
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
    }
}
