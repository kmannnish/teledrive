package com.teledrive.android.telegram

import android.content.Context
import android.os.Build
import com.teledrive.android.BuildConfig
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.drinkless.tdlib.Client
import org.drinkless.tdlib.TdApi
import java.io.File
import java.util.concurrent.ConcurrentHashMap

sealed class TgAuthState {
    data object Initializing : TgAuthState()
    data object WaitPhone : TgAuthState()
    data object WaitCode : TgAuthState()
    data object WaitPassword : TgAuthState()
    data object Ready : TgAuthState()
    data class Error(val message: String) : TgAuthState()
}

data class TgChannel(val id: Long, val title: String)

data class TgChannelMediaItem(
    val serverMsgId: Long,
    val fileName: String,
    val sizeBytes: Long,
    val mimeType: String
)

class TelegramService private constructor(private val appContext: Context) {
    private val _authState = MutableStateFlow<TgAuthState>(TgAuthState.Initializing)
    val authState: StateFlow<TgAuthState> = _authState

    private var client: Client? = null
    private val pendingSends = ConcurrentHashMap<Long, CompletableDeferred<Result<Pair<Long, String>>>>()

    init {
        initClient()
    }

    private fun initClient() {
        if (client != null) return
        Client.execute(TdApi.SetLogVerbosityLevel(1))
        client = Client.create(
            { obj -> handleUpdate(obj) },
            null,
            null
        )
    }

    private fun handleUpdate(obj: TdApi.Object) {
        when (obj) {
            is TdApi.UpdateAuthorizationState -> {
                when (obj.authorizationState) {
                    is TdApi.AuthorizationStateWaitTdlibParameters -> sendTdlibParams()
                    is TdApi.AuthorizationStateWaitPhoneNumber -> _authState.value = TgAuthState.WaitPhone
                    is TdApi.AuthorizationStateWaitCode -> _authState.value = TgAuthState.WaitCode
                    is TdApi.AuthorizationStateWaitPassword -> _authState.value = TgAuthState.WaitPassword
                    is TdApi.AuthorizationStateReady -> _authState.value = TgAuthState.Ready
                    is TdApi.AuthorizationStateClosed -> {
                        client = null
                        initClient()
                    }
                }
            }
            is TdApi.UpdateMessageSendSucceeded -> {
                val deferred = pendingSends.remove(obj.oldMessageId)
                val msg = obj.message
                val serverMsgId = if (msg.id >= 1_048_576L) msg.id shr 20 else msg.id
                val remoteId = extractRemoteFileId(msg) ?: serverMsgId.toString()
                deferred?.complete(Result.success(serverMsgId to remoteId))
            }
            is TdApi.UpdateMessageSendFailed -> {
                val deferred = pendingSends.remove(obj.oldMessageId)
                deferred?.complete(Result.failure(Exception(obj.error.message ?: "Telegram send failed")))
            }
        }
    }

    private fun extractRemoteFileId(msg: TdApi.Message): String? = when (val c = msg.content) {
        is TdApi.MessageDocument -> c.document.document.remote.id
        is TdApi.MessagePhoto -> c.photo.sizes.lastOrNull()?.photo?.remote?.id
        is TdApi.MessageVideo -> c.video.video.remote.id
        is TdApi.MessageAudio -> c.audio.audio.remote.id
        else -> null
    }

    private fun sendTdlibParams() {
        val dbDir = File(appContext.filesDir, "tdlib").apply { mkdirs() }
        val filesDir = File(appContext.filesDir, "tdlib_files").apply { mkdirs() }
        val params = TdApi.SetTdlibParameters().apply {
            useTestDc = false
            databaseDirectory = dbDir.absolutePath
            filesDirectory = filesDir.absolutePath
            databaseEncryptionKey = ByteArray(0)
            useFileDatabase = true
            useChatInfoDatabase = true
            useMessageDatabase = true
            useSecretChats = false
            apiId = BuildConfig.TELEGRAM_API_ID
            apiHash = BuildConfig.TELEGRAM_API_HASH
            systemLanguageCode = "en"
            deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}"
            systemVersion = "Android ${Build.VERSION.RELEASE}"
            applicationVersion = BuildConfig.VERSION_NAME
        }
        client?.send(params) { res ->
            if (res is TdApi.Error) {
                _authState.value = TgAuthState.Error(res.message)
            }
        }
    }

    private suspend fun <T : TdApi.Object> sendAwait(fn: TdApi.Function<T>): Result<T> =
        withContext(Dispatchers.IO) {
            val c = client ?: return@withContext Result.failure(IllegalStateException("TDLib not initialized"))
            val deferred = CompletableDeferred<Result<T>>()
            c.send(fn) { result ->
                when (result) {
                    is TdApi.Error -> deferred.complete(Result.failure(Exception(result.message)))
                    else -> {
                        @Suppress("UNCHECKED_CAST")
                        deferred.complete(Result.success(result as T))
                    }
                }
            }
            deferred.await()
        }

    /**
     * Converts positive GramJS channel IDs (e.g. 2345678901) to TDLib channel chatIds (-1002345678901)
     * and ensures TDLib has loaded the chat in its local cache.
     */
    suspend fun resolveChatId(rawChannelId: Long): Result<Long> = withContext(Dispatchers.IO) {
        val candidates = if (rawChannelId > 0L) {
            listOf("-100$rawChannelId".toLong(), rawChannelId)
        } else {
            listOf(rawChannelId)
        }

        for (cid in candidates) {
            val res = sendAwait(TdApi.GetChat(cid))
            if (res.isSuccess) return@withContext Result.success(cid)
        }

        // Fallback: load chat list then retry GetChat
        sendAwait(TdApi.LoadChats(TdApi.ChatListMain(), 100))
        for (cid in candidates) {
            val res = sendAwait(TdApi.GetChat(cid))
            if (res.isSuccess) return@withContext Result.success(cid)
        }

        Result.failure(Exception("Channel $rawChannelId not found in your Telegram account"))
    }

    suspend fun getChannelTitle(rawChannelId: Long): Result<String> = withContext(Dispatchers.IO) {
        val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
        sendAwait(TdApi.GetChat(chatId)).map { it.title }
    }

    suspend fun renameChannel(rawChannelId: Long, newTitle: String): Result<Unit> = withContext(Dispatchers.IO) {
        val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
        sendAwait(TdApi.SetChatTitle(chatId, newTitle.trim())).map { }
    }

    suspend fun deleteMessages(rawChannelId: Long, serverMsgIds: List<Long>): Result<Unit> = withContext(Dispatchers.IO) {
        if (serverMsgIds.isEmpty()) return@withContext Result.success(Unit)
        val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
        val tdIds = serverMsgIds.filter { it > 0L }.map { toTdlibMessageId(it) }.toLongArray()
        if (tdIds.isEmpty()) return@withContext Result.success(Unit)
        sendAwait(TdApi.DeleteMessages(chatId, tdIds, true)).map { }
    }

    suspend fun sendTextMessage(rawChannelId: Long, text: String): Result<Long> = withContext(Dispatchers.IO) {
        val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
        val inputText = TdApi.InputMessageText(TdApi.FormattedText(text, null), null, false)
        val pendingMsg = sendAwait(TdApi.SendMessage(chatId, null, null, null, null, inputText))
            .getOrElse { return@withContext Result.failure(it) }
        val deferred = CompletableDeferred<Result<Pair<Long, String>>>()
        pendingSends[pendingMsg.id] = deferred
        val finalRes = withTimeoutOrNull(30_000L) { deferred.await() } ?: run {
            pendingSends.remove(pendingMsg.id)
            Result.failure(Exception("Send text timed out"))
        }
        finalRes.map { it.first }
    }

    suspend fun sendPhoneNumber(phone: String): Result<Unit> =
        sendAwait(TdApi.SetAuthenticationPhoneNumber(phone.trim(), null)).map { }

    suspend fun checkCode(code: String): Result<Unit> =
        sendAwait(TdApi.CheckAuthenticationCode(code.trim())).map { }

    suspend fun checkPassword(password: String): Result<Unit> =
        sendAwait(TdApi.CheckAuthenticationPassword(password)).map { }

    suspend fun listChannels(): Result<List<TgChannel>> = withContext(Dispatchers.IO) {
        sendAwait(TdApi.LoadChats(TdApi.ChatListMain(), 100))
        val chatsRes = sendAwait(TdApi.GetChats(TdApi.ChatListMain(), 100))
        if (chatsRes.isFailure) return@withContext Result.failure(chatsRes.exceptionOrNull()!!)
        val chatIds = chatsRes.getOrThrow().chatIds
        val channels = mutableListOf<TgChannel>()
        for (cid in chatIds) {
            val chat = sendAwait(TdApi.GetChat(cid)).getOrNull() ?: continue
            if (chat.type is TdApi.ChatTypeSupergroup) {
                val sg = (chat.type as TdApi.ChatTypeSupergroup)
                if (sg.isChannel) {
                    channels.add(TgChannel(chat.id, chat.title))
                }
            }
        }
        Result.success(channels)
    }

    suspend fun createPrivateChannel(title: String): Result<TgChannel> = withContext(Dispatchers.IO) {
        val fn = TdApi.CreateNewSupergroupChat(
            title.trim().ifBlank { "TeleDrive Vault" },
            false,
            true,
            "Private TeleDrive Cloud Storage",
            null,
            0,
            false
        )
        sendAwait(fn).map { chat -> TgChannel(chat.id, chat.title) }
    }

    suspend fun uploadFile(
        rawChannelId: Long,
        localFile: File,
        caption: String
    ): Result<Pair<Long, String>> = withContext(Dispatchers.IO) {
        val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
        val inputDoc = TdApi.InputMessageDocument().apply {
            document = TdApi.InputFileLocal(localFile.absolutePath)
            this.caption = TdApi.FormattedText(caption, null)
            disableContentTypeDetection = false
        }
        val pendingMsg = sendAwait(
            TdApi.SendMessage(chatId, null, null, null, null, inputDoc)
        ).getOrElse { return@withContext Result.failure(it) }

        val deferred = CompletableDeferred<Result<Pair<Long, String>>>()
        pendingSends[pendingMsg.id] = deferred

        val finalResult = withTimeoutOrNull(10 * 60 * 1000L) {
            deferred.await()
        } ?: run {
            pendingSends.remove(pendingMsg.id)
            Result.failure(Exception("Upload timed out"))
        }
        finalResult
    }

    private fun toTdlibMessageId(storedMsgId: Long): Long =
        if (storedMsgId in 1L..1_048_575L) storedMsgId shl 20 else storedMsgId

    suspend fun downloadMessageFile(rawChannelId: Long, messageId: Long): Result<File> =
        withContext(Dispatchers.IO) {
            val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
            val tdMsgId = toTdlibMessageId(messageId)
            val msg = sendAwait(TdApi.GetMessage(chatId, tdMsgId)).getOrElse {
                return@withContext Result.failure(it)
            }
            if (msg.content is TdApi.MessageText) {
                val txt = (msg.content as TdApi.MessageText).text.text
                val noteFile = File(appContext.cacheDir, "note_$messageId.txt")
                noteFile.writeText(txt)
                return@withContext Result.success(noteFile)
            }
            val fileId = when (val c = msg.content) {
                is TdApi.MessageDocument -> c.document.document.id
                is TdApi.MessagePhoto -> c.photo.sizes.lastOrNull()?.photo?.id
                is TdApi.MessageVideo -> c.video.video.id
                is TdApi.MessageAudio -> c.audio.audio.id
                else -> null
            } ?: return@withContext Result.failure(Exception("Unsupported message attachment"))

            val downloaded = sendAwait(TdApi.DownloadFile(fileId, 1, 0L, 0L, true)).getOrElse {
                return@withContext Result.failure(it)
            }
            val path = downloaded.local.path
            if (path.isNullOrBlank()) {
                Result.failure(Exception("Download path empty"))
            } else {
                Result.success(File(path))
            }
        }

    suspend fun downloadThumbnailFile(rawChannelId: Long, messageId: Long): File? =
        withContext(Dispatchers.IO) {
            val chatId = resolveChatId(rawChannelId).getOrNull() ?: return@withContext null
            val tdMsgId = toTdlibMessageId(messageId)
            val msg = sendAwait(TdApi.GetMessage(chatId, tdMsgId)).getOrNull() ?: return@withContext null
            val thumbFileId = when (val c = msg.content) {
                is TdApi.MessageDocument -> c.document.thumbnail?.file?.id ?: c.document.document.id
                is TdApi.MessagePhoto -> c.photo.sizes.firstOrNull()?.photo?.id
                is TdApi.MessageVideo -> c.video.thumbnail?.file?.id
                else -> null
            } ?: return@withContext null

            val downloaded = sendAwait(TdApi.DownloadFile(thumbFileId, 1, 0L, 0L, true)).getOrNull()
                ?: return@withContext null
            val path = downloaded.local.path
            if (path.isNullOrBlank()) null else File(path)
        }

    suspend fun fetchRecentChannelMedia(rawChannelId: Long, limit: Int = 100): Result<List<TgChannelMediaItem>> =
        withContext(Dispatchers.IO) {
            val chatId = resolveChatId(rawChannelId).getOrElse { return@withContext Result.failure(it) }
            val items = mutableListOf<TgChannelMediaItem>()
            var fromMessageId = 0L
            while (items.size < limit) {
                val res = sendAwait(TdApi.GetChatHistory(chatId, fromMessageId, 0, 50, false))
                if (res.isFailure) {
                    if (items.isEmpty()) return@withContext Result.failure(res.exceptionOrNull()!!)
                    break
                }
                val messages = res.getOrThrow().messages
                if (messages.isEmpty()) break
                for (msg in messages) {
                    val serverId = if (msg.id >= 1_048_576L) msg.id shr 20 else msg.id
                    val extracted: Triple<String, Long, String>? = when (val c = msg.content) {
                        is TdApi.MessageDocument -> Triple(
                            c.document.fileName.ifBlank { "document_$serverId" },
                            c.document.document.size,
                            c.document.mimeType.ifBlank { "application/octet-stream" }
                        )
                        is TdApi.MessagePhoto -> {
                            val largest = c.photo.sizes.lastOrNull()?.photo
                            Triple("photo_$serverId.jpg", largest?.size ?: 0L, "image/jpeg")
                        }
                        is TdApi.MessageVideo -> Triple(
                            c.video.fileName.ifBlank { "video_$serverId.mp4" },
                            c.video.video.size,
                            c.video.mimeType.ifBlank { "video/mp4" }
                        )
                        is TdApi.MessageAudio -> Triple(
                            c.audio.fileName.ifBlank { "audio_$serverId.mp3" },
                            c.audio.audio.size,
                            c.audio.mimeType.ifBlank { "audio/mpeg" }
                        )
                        else -> null
                    }
                    if (extracted != null) {
                        items.add(TgChannelMediaItem(serverId, extracted.first, extracted.second, extracted.third))
                    }
                }
                val lastId = messages.last().id
                if (lastId == fromMessageId) break
                fromMessageId = lastId
                if (messages.size < 50) break
            }
            Result.success(items)
        }

    companion object {
        @Volatile
        private var INSTANCE: TelegramService? = null

        fun getInstance(context: Context): TelegramService =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: TelegramService(context.applicationContext).also { INSTANCE = it }
            }
    }
}
