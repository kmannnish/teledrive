package com.teledrive.android.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.teledrive.android.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class AppUpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
    val whatsNew: List<String>
)

object UpdateChecker {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    suspend fun checkForUpdate(): Result<AppUpdateInfo?> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder()
                .url("${BuildConfig.UPDATE_CHECK_URL}?t=${System.currentTimeMillis()}")
                .get()
                .build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception("Update check failed (${resp.code})"))
                }
                val json = JSONObject(resp.body?.string().orEmpty())
                val remoteCode = json.optInt("versionCode", 0)
                val remoteName = json.optString("versionName", "")
                val apkUrl = json.optString("apkUrl", "")
                val notesArr = json.optJSONArray("whatsNew")
                val notes = buildList {
                    if (notesArr != null) {
                        for (i in 0 until notesArr.length()) {
                            add(notesArr.getString(i))
                        }
                    }
                }
                if (remoteCode > BuildConfig.VERSION_CODE && apkUrl.isNotBlank()) {
                    Result.success(AppUpdateInfo(remoteCode, remoteName, apkUrl, notes))
                } else {
                    Result.success(null)
                }
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Opens the APK download in the device browser (Chrome) so Android's trusted browser
     * handles downloading & upgrading without needing REQUEST_INSTALL_PACKAGES permission.
     */
    fun openDownloadInBrowser(context: Context, apkUrl: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
