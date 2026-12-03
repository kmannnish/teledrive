package com.teledrive.android.telegram

import android.content.Context
import android.os.Build
import com.teledrive.android.BuildConfig
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import org.drinkless.tdlib.Client
import org.drinkless.tdlib.TdApi
import java.io.File

sealed class TgAuthState {
    data object Initializing : TgAuthState()
    data object WaitPhone : TgAuthState()
    data object WaitCode : TgAuthState()
    data object WaitPassword : TgAuthState()
    data object Ready : TgAuthState()
    data class Error(val message: String) : TgAuthState()
}

data class TgChannel(val id: Long, val title: String)

class TelegramService private constructor(private val appContext: Context) {
    private val _authState = MutableStateFlow<TgAuthState>(TgAuthState.Initializing)
    val authState: StateFlow<TgAuthState> = _authState

    private var client: Client? = null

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
        if (obj is TdApi.UpdateAuthorizationState) {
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

    suspend fun sendPhoneNumber(phone: String): Result<Unit> =
        sendAwait(TdApi.SetAuthenticationPhoneNumber(phone.trim(), null)).map { }

    suspend fun checkCode(code: String): Result<Unit> =
        sendAwait(TdApi.CheckAuthenticationCode(code.trim())).map { }

    suspend fun checkPassword(password: String): Result<Unit> =
        sendAwait(TdApi.CheckAuthenticationPassword(password)).map { }

    suspend fun listChannels(): Result<List<TgChannel>> = withContext(Dispatchers.IO) {
        val chatsRes = sendAwait(TdApi.GetChats(TdApi.ChatListMain(), 50))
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
        chatId: Long,
        localFile: File,
        caption: String
    ): Result<Pair<Long, String>> = withContext(Dispatchers.IO) {
        val inputDoc = TdApi.InputMessageDocument().apply {
            document = TdApi.InputFileLocal(localFile.absolutePath)
            this.caption = TdApi.FormattedText(caption, null)
            disableContentTypeDetection = false
        }
        val res = sendAwait(
            TdApi.SendMessage(chatId, null, null, null, null, inputDoc)
        )
        res.map { msg ->
            val remoteId = (msg.content as? TdApi.MessageDocument)?.document?.document?.remote?.id ?: msg.id.toString()
            msg.id to remoteId
        }
    }

    suspend fun downloadMessageFile(chatId: Long, messageId: Long): Result<File> =
        withContext(Dispatchers.IO) {
            val msg = sendAwait(TdApi.GetMessage(chatId, messageId)).getOrElse {
                return@withContext Result.failure(it)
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

    companion object {
        @Volatile
        private var INSTANCE: TelegramService? = null

        fun getInstance(context: Context): TelegramService =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: TelegramService(context.applicationContext).also { INSTANCE = it }
            }
    }
}
