package com.teledrive.android.data

import android.content.Context
import com.teledrive.android.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class UserProfile(
    val id: String,
    val email: String,
    val isActive: Boolean,
    val telegramChannelId: String?,
    val storageQuotaBytes: Long?,
    val expiresAt: String?
)

data class DriveFolder(
    val id: String,
    val parentId: String?,
    val name: String,
    val isStarred: Boolean,
    val isTrashed: Boolean,
    val createdAt: String
)

data class DriveFile(
    val id: String,
    val folderId: String?,
    val name: String,
    val sizeBytes: Long,
    val mimeType: String,
    val telegramMsgId: Long,
    val isStarred: Boolean,
    val isTrashed: Boolean,
    val createdAt: String
)

class SupabaseRepo(context: Context) {
    private val prefs = context.getSharedPreferences("teledrive_auth", Context.MODE_PRIVATE)
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val baseUrl = BuildConfig.SUPABASE_URL.trimEnd('/')
    private val anonKey = BuildConfig.SUPABASE_ANON_KEY
    private val refreshMutex = Mutex()

    var accessToken: String?
        get() = prefs.getString("access_token", null)
        private set(value) { prefs.edit().putString("access_token", value).apply() }

    var refreshToken: String?
        get() = prefs.getString("refresh_token", null)
        private set(value) { prefs.edit().putString("refresh_token", value).apply() }

    var userId: String?
        get() = prefs.getString("user_id", null)
        private set(value) { prefs.edit().putString("user_id", value).apply() }

    var userEmail: String?
        get() = prefs.getString("user_email", null)
        private set(value) { prefs.edit().putString("user_email", value).apply() }

    var channelId: String?
        get() = prefs.getString("channel_id", null)
        set(value) { prefs.edit().putString("channel_id", value).apply() }

    var storageQuotaBytes: Long?
        get() {
            val v = prefs.getLong("storage_quota_bytes", -1L)
            return if (v < 0L) null else v
        }
        set(value) { prefs.edit().putLong("storage_quota_bytes", value ?: -1L).apply() }

    var appDisplayName: String
        get() = prefs.getString("app_display_name", "TeleDrive") ?: "TeleDrive"
        set(value) { prefs.edit().putString("app_display_name", value.ifBlank { "TeleDrive" }).apply() }

    var biometricLockEnabled: Boolean
        get() = prefs.getBoolean("biometric_lock_enabled", false)
        set(value) { prefs.edit().putBoolean("biometric_lock_enabled", value).apply() }

    fun isSignedIn(): Boolean = !accessToken.isNullOrBlank() && !userId.isNullOrBlank()

    fun signOut() {
        val customName = appDisplayName
        prefs.edit().clear().putString("app_display_name", customName).apply()
    }

    private fun authHeaders(builder: Request.Builder): Request.Builder {
        builder.addHeader("apikey", anonKey)
        accessToken?.let { builder.addHeader("Authorization", "Bearer $it") }
        return builder
    }

    suspend fun signIn(email: String, password: String): Result<UserProfile> = withContext(Dispatchers.IO) {
        try {
            if (baseUrl.isBlank() || anonKey.isBlank()) {
                return@withContext Result.failure(IllegalStateException("Supabase config missing in BuildConfig."))
            }
            val body = JSONObject().apply {
                put("email", email.trim())
                put("password", password)
            }.toString().toRequestBody(jsonType)

            val req = Request.Builder()
                .url("$baseUrl/auth/v1/token?grant_type=password")
                .addHeader("apikey", anonKey)
                .post(body)
                .build()

            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val msg = runCatching { JSONObject(raw).optString("error_description") }.getOrNull()
                    return@withContext Result.failure(Exception(msg?.ifBlank { null } ?: "Sign in failed (${resp.code})"))
                }
                val json = JSONObject(raw)
                accessToken = json.getString("access_token")
                refreshToken = json.optString("refresh_token")
                val userObj = json.getJSONObject("user")
                userId = userObj.getString("id")
                userEmail = userObj.optString("email", email.trim())
            }

            val profile = fetchProfile().getOrThrow()
            if (!profile.isActive) {
                signOut()
                return@withContext Result.failure(Exception("Account is suspended or inactive."))
            }
            channelId = profile.telegramChannelId
            storageQuotaBytes = profile.storageQuotaBytes
            Result.success(profile)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private val apiResetUrl = BuildConfig.UPDATE_CHECK_URL.substringBeforeLast("/") + "/api/auth/reset-password"

    suspend fun sendPasswordResetOtp(email: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("action", "send_otp")
                put("email", email.trim())
            }.toString().toRequestBody(jsonType)
            val req = Request.Builder().url(apiResetUrl).post(body).build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull()
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception(json?.optString("error")?.ifBlank { null } ?: "Failed (${resp.code})"))
                }
                Result.success(json?.optString("otpToken").orEmpty())
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun verifyPasswordResetOtp(
        email: String,
        otp: String,
        newPassword: String,
        otpToken: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("action", "verify_otp")
                put("email", email.trim())
                put("otp", otp.trim())
                put("newPassword", newPassword)
                put("otpToken", otpToken)
            }.toString().toRequestBody(jsonType)
            val req = Request.Builder().url(apiResetUrl).post(body).build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull()
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception(json?.optString("error")?.ifBlank { null } ?: "Failed (${resp.code})"))
                }
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun changePasswordWithOld(
        email: String,
        oldPassword: String,
        newPassword: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("action", "change_with_old")
                put("email", email.trim())
                put("oldPassword", oldPassword)
                put("newPassword", newPassword)
            }.toString().toRequestBody(jsonType)
            val req = Request.Builder().url(apiResetUrl).post(body).build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull()
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception(json?.optString("error")?.ifBlank { null } ?: "Failed (${resp.code})"))
                }
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun refreshSessionIfNeeded(): Boolean = withContext(Dispatchers.IO) {
        refreshMutex.withLock {
            val rt = refreshToken ?: return@withContext false
            try {
                val body = JSONObject().put("refresh_token", rt).toString().toRequestBody(jsonType)
                val req = Request.Builder()
                    .url("$baseUrl/auth/v1/token?grant_type=refresh_token")
                    .addHeader("apikey", anonKey)
                    .post(body)
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@withContext false
                    val json = JSONObject(resp.body?.string().orEmpty())
                    accessToken = json.getString("access_token")
                    refreshToken = json.optString("refresh_token", rt)
                    true
                }
            } catch (_: Exception) {
                false
            }
        }
    }

    /**
     * Executes an authenticated Supabase REST call and automatically refreshes the JWT
     * once if Supabase returns HTTP 401 (expired 1-hour access token).
     */
    private suspend fun executeWithAuth(buildReq: () -> Request): Response {
        val firstResp = client.newCall(buildReq()).execute()
        if (firstResp.code == 401) {
            firstResp.close()
            if (refreshSessionIfNeeded()) {
                return client.newCall(buildReq()).execute()
            }
        }
        return firstResp
    }

    suspend fun fetchProfile(): Result<UserProfile> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/profiles?id=eq.$uid&select=*")).get().build()
            }.use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception("Profile fetch failed (${resp.code})"))
                }
                val arr = JSONArray(raw)
                if (arr.length() == 0) return@withContext Result.failure(Exception("Profile not found"))
                val obj = arr.getJSONObject(0)
                val ch = if (obj.isNull("telegram_channel_id")) null else obj.optString("telegram_channel_id")
                val quota = if (obj.isNull("storage_quota_bytes")) null else obj.optLong("storage_quota_bytes")
                channelId = ch
                storageQuotaBytes = quota
                Result.success(
                    UserProfile(
                        id = obj.getString("id"),
                        email = obj.optString("email", userEmail.orEmpty()),
                        isActive = obj.optBoolean("is_active", true),
                        telegramChannelId = ch,
                        storageQuotaBytes = quota,
                        expiresAt = if (obj.isNull("expires_at")) null else obj.optString("expires_at")
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getTotalUsedBytes(): Long = withContext(Dispatchers.IO) {
        val uid = userId ?: return@withContext 0L
        try {
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/files?user_id=eq.$uid&select=size_bytes")).get().build()
            }.use { resp ->
                if (!resp.isSuccessful) return@withContext 0L
                val arr = JSONArray(resp.body?.string().orEmpty())
                var sum = 0L
                for (i in 0 until arr.length()) {
                    sum += arr.getJSONObject(i).optLong("size_bytes", 0L)
                }
                sum
            }
        } catch (_: Exception) {
            0L
        }
    }

    suspend fun updateTelegramChannel(newChannelId: String?): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            val body = JSONObject().apply {
                if (newChannelId != null) put("telegram_channel_id", newChannelId)
                else put("telegram_channel_id", JSONObject.NULL)
            }.toString().toRequestBody(jsonType)
            executeWithAuth {
                authHeaders(
                    Request.Builder()
                        .url("$baseUrl/rest/v1/profiles?id=eq.$uid")
                        .addHeader("Prefer", "return=minimal")
                ).patch(body).build()
            }.use { resp ->
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Failed to save channel (${resp.code})"))
                channelId = newChannelId
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun listFolders(parentId: String?): Result<List<DriveFolder>> {
        val parentFilter = if (parentId == null) "parent_id=is.null" else "parent_id=eq.$parentId"
        return queryFolders("$parentFilter&is_trashed=eq.false&order=name.asc")
    }

    suspend fun listStarredFolders(): Result<List<DriveFolder>> {
        val ids = prefs.getStringSet("starred_folder_ids", emptySet()) ?: emptySet()
        return listAllFolders().map { list -> list.filter { it.id in ids }.map { it.copy(isStarred = true) } }
    }

    suspend fun listTrashedFolders(): Result<List<DriveFolder>> =
        queryFolders("is_trashed=eq.true&order=name.asc")

    suspend fun listAllFolders(): Result<List<DriveFolder>> =
        queryFolders("is_trashed=eq.false&order=name.asc")

    private suspend fun queryFolders(filter: String): Result<List<DriveFolder>> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/folders?user_id=eq.$uid&$filter")).get().build()
            }.use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Folders error (${resp.code})"))
                Result.success(parseFolders(raw))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun parseFolders(raw: String): List<DriveFolder> {
        val arr = JSONArray(raw)
        val localStarred = prefs.getStringSet("starred_folder_ids", emptySet()) ?: emptySet()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val id = o.getString("id")
                add(
                    DriveFolder(
                        id = id,
                        parentId = if (o.isNull("parent_id")) null else o.optString("parent_id"),
                        name = o.getString("name"),
                        isStarred = o.optBoolean("is_starred", false) || id in localStarred,
                        isTrashed = o.optBoolean("is_trashed", false),
                        createdAt = o.optString("created_at")
                    )
                )
            }
        }
    }

    suspend fun findOrCreateFolder(name: String, parentId: String?): Result<DriveFolder> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            val parentFilter = if (parentId == null) "parent_id=is.null" else "parent_id=eq.$parentId"
            val encodedName = URLEncoder.encode(name.trim(), "UTF-8")
            executeWithAuth {
                authHeaders(
                    Request.Builder().url("$baseUrl/rest/v1/folders?user_id=eq.$uid&$parentFilter&name=eq.$encodedName&is_trashed=eq.false&limit=1")
                ).get().build()
            }.use { resp ->
                if (resp.isSuccessful) {
                    val existing = parseFolders(resp.body?.string().orEmpty())
                    if (existing.isNotEmpty()) return@withContext Result.success(existing.first())
                }
            }
            createFolder(name, parentId)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createFolder(name: String, parentId: String?): Result<DriveFolder> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            val body = JSONObject().apply {
                put("user_id", uid)
                put("name", name.trim())
                if (parentId != null) put("parent_id", parentId) else put("parent_id", JSONObject.NULL)
                put("is_trashed", false)
            }.toString().toRequestBody(jsonType)

            executeWithAuth {
                authHeaders(
                    Request.Builder()
                        .url("$baseUrl/rest/v1/folders")
                        .addHeader("Prefer", "return=representation")
                ).post(body).build()
            }.use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Create folder error (${resp.code})"))
                Result.success(parseFolders(raw).first())
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun renameFolder(folderId: String, newName: String): Result<Unit> =
        patchTable("folders", folderId, JSONObject().put("name", newName.trim()))

    suspend fun moveFolder(folderId: String, newParentId: String?): Result<Unit> =
        patchTable("folders", folderId, JSONObject().apply {
            if (newParentId != null) put("parent_id", newParentId) else put("parent_id", JSONObject.NULL)
        })

    suspend fun starFolder(folderId: String, starred: Boolean): Result<Unit> {
        val set = (prefs.getStringSet("starred_folder_ids", emptySet()) ?: emptySet()).toMutableSet()
        if (starred) set.add(folderId) else set.remove(folderId)
        prefs.edit().putStringSet("starred_folder_ids", set).apply()
        return Result.success(Unit)
    }

    suspend fun trashFolder(folderId: String, trashed: Boolean = true): Result<Unit> =
        patchTable("folders", folderId, JSONObject().put("is_trashed", trashed))

    suspend fun deleteForeverFolder(folderId: String): Result<Unit> =
        deleteRow("folders", folderId)

    suspend fun renameFile(fileId: String, newName: String): Result<Unit> =
        patchTable("files", fileId, JSONObject().put("name", newName.trim()))

    suspend fun moveFile(fileId: String, newFolderId: String?): Result<Unit> =
        patchTable("files", fileId, JSONObject().apply {
            if (newFolderId != null) put("folder_id", newFolderId) else put("folder_id", JSONObject.NULL)
        })

    suspend fun starFile(fileId: String, starred: Boolean): Result<Unit> {
        val set = (prefs.getStringSet("starred_file_ids", emptySet()) ?: emptySet()).toMutableSet()
        if (starred) set.add(fileId) else set.remove(fileId)
        prefs.edit().putStringSet("starred_file_ids", set).apply()
        return Result.success(Unit)
    }

    suspend fun trashFile(fileId: String, trashed: Boolean = true): Result<Unit> =
        patchTable("files", fileId, JSONObject().put("is_trashed", trashed))

    suspend fun deleteForeverFile(fileId: String): Result<Unit> =
        deleteRow("files", fileId)

    private suspend fun patchTable(table: String, id: String, payload: JSONObject): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val reqBody = payload.toString().toRequestBody(jsonType)
            executeWithAuth {
                authHeaders(
                    Request.Builder()
                        .url("$baseUrl/rest/v1/$table?id=eq.$id")
                        .addHeader("Prefer", "return=minimal")
                ).patch(reqBody).build()
            }.use { resp ->
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Update $table failed (${resp.code})"))
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private suspend fun deleteRow(table: String, id: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/$table?id=eq.$id")).delete().build()
            }.use { resp ->
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Delete $table failed (${resp.code})"))
                Result.success(Unit)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun listFiles(folderId: String?): Result<List<DriveFile>> {
        val folderFilter = if (folderId == null) "folder_id=is.null" else "folder_id=eq.$folderId"
        return queryFiles("$folderFilter&is_trashed=eq.false&order=created_at.desc")
    }

    suspend fun listRecentFiles(limit: Int = 50): Result<List<DriveFile>> =
        queryFiles("is_trashed=eq.false&order=created_at.desc&limit=$limit")

    suspend fun listStarredFiles(): Result<List<DriveFile>> {
        val ids = prefs.getStringSet("starred_file_ids", emptySet()) ?: emptySet()
        return queryFiles("is_trashed=eq.false&order=created_at.desc&limit=200").map { list ->
            list.filter { it.id in ids }.map { it.copy(isStarred = true) }
        }
    }

    suspend fun listTrashedFiles(): Result<List<DriveFile>> =
        queryFiles("is_trashed=eq.true&order=created_at.desc")

    suspend fun getAllKnownMessageIds(): Set<Long> = withContext(Dispatchers.IO) {
        val uid = userId ?: return@withContext emptySet()
        try {
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/files?user_id=eq.$uid&select=telegram_message_ids")).get().build()
            }.use { resp ->
                if (!resp.isSuccessful) return@withContext emptySet()
                val arr = JSONArray(resp.body?.string().orEmpty())
                val ids = mutableSetOf<Long>()
                for (i in 0 until arr.length()) {
                    val msgArr = arr.getJSONObject(i).optJSONArray("telegram_message_ids") ?: continue
                    for (j in 0 until msgArr.length()) {
                        ids.add(msgArr.optLong(j, 0L))
                    }
                }
                ids
            }
        } catch (_: Exception) {
            emptySet()
        }
    }

    private suspend fun queryFiles(filter: String): Result<List<DriveFile>> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            executeWithAuth {
                authHeaders(Request.Builder().url("$baseUrl/rest/v1/files?user_id=eq.$uid&$filter")).get().build()
            }.use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) return@withContext Result.failure(Exception("Files error (${resp.code})"))
                val arr = JSONArray(raw)
                val localStarred = prefs.getStringSet("starred_file_ids", emptySet()) ?: emptySet()
                val out = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.getJSONObject(i)
                        val id = o.getString("id")
                        val msgIdsArr = o.optJSONArray("telegram_message_ids")
                        val firstMsgId = if (msgIdsArr != null && msgIdsArr.length() > 0) {
                            msgIdsArr.optLong(0, 0L)
                        } else {
                            o.optLong("telegram_msg_id", 0L)
                        }
                        add(
                            DriveFile(
                                id = id,
                                folderId = if (o.isNull("folder_id")) null else o.optString("folder_id"),
                                name = o.getString("name"),
                                sizeBytes = o.optLong("size_bytes", 0L),
                                mimeType = o.optString("mime_type", "application/octet-stream"),
                                telegramMsgId = firstMsgId,
                                isStarred = o.optBoolean("is_starred", false) || id in localStarred,
                                isTrashed = o.optBoolean("is_trashed", false),
                                createdAt = o.optString("created_at")
                            )
                        )
                    }
                }
                Result.success(out)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Matches the exact Supabase `files` schema used by the TeleDrive web app:
     * user_id, folder_id, name, size_bytes, mime_type, telegram_channel_id, telegram_message_ids, is_trashed, is_starred
     */
    suspend fun insertFileRecord(
        name: String,
        sizeBytes: Long,
        mimeType: String,
        folderId: String?,
        channelIdStr: String,
        telegramMsgIds: List<Long>
    ): Result<String> = withContext(Dispatchers.IO) {
        try {
            val uid = userId ?: return@withContext Result.failure(Exception("Not signed in"))
            val body = JSONObject().apply {
                put("user_id", uid)
                if (folderId != null) put("folder_id", folderId) else put("folder_id", JSONObject.NULL)
                put("name", name)
                put("size_bytes", sizeBytes)
                put("mime_type", mimeType)
                put("telegram_channel_id", channelIdStr)
                put("telegram_message_ids", JSONArray(telegramMsgIds))
                put("is_trashed", false)
            }.toString().toRequestBody(jsonType)

            executeWithAuth {
                authHeaders(
                    Request.Builder()
                        .url("$baseUrl/rest/v1/files")
                        .addHeader("Prefer", "return=representation")
                ).post(body).build()
            }.use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception("Index save error (${resp.code}): $raw"))
                }
                val insertedId = runCatching { JSONArray(raw).getJSONObject(0).getString("id") }.getOrDefault("")
                Result.success(insertedId)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
