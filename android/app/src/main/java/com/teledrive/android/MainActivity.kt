package com.teledrive.android

import android.Manifest
import android.app.TimePickerDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.OpenableColumns
import android.widget.MediaController
import android.widget.Toast
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.documentfile.provider.DocumentFile
import androidx.fragment.app.FragmentActivity
import com.teledrive.android.crypto.CryptoVault
import com.teledrive.android.data.DriveFile
import com.teledrive.android.data.DriveFolder
import com.teledrive.android.data.SupabaseRepo
import com.teledrive.android.sync.FolderPendingStats
import com.teledrive.android.sync.SyncFolderMapping
import com.teledrive.android.sync.SyncPrefs
import com.teledrive.android.sync.SyncProgressBus
import com.teledrive.android.sync.SyncProgressState
import com.teledrive.android.sync.SyncScheduleMode
import com.teledrive.android.telegram.TelegramService
import com.teledrive.android.telegram.TgAuthState
import com.teledrive.android.telegram.TgChannel
import com.teledrive.android.update.AppUpdateInfo
import com.teledrive.android.update.UpdateChecker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale

enum class DriveSection { RECENT, STARRED, DRIVE, TRASH, AUTOSYNC }

enum class SortOption(val label: String) {
    NAME_ASC("Name (A → Z)"),
    NAME_DESC("Name (Z → A)"),
    DATE_DESC("Newest first"),
    DATE_ASC("Oldest first"),
    SIZE_DESC("Largest first"),
    SIZE_ASC("Smallest first")
}

class MainActivity : FragmentActivity() {
    private val _sharedUris = MutableStateFlow<List<Uri>>(emptyList())
    private val _sharedText = MutableStateFlow<String?>(null)

    private fun handleShareIntent(intent: Intent?) {
        if (intent == null) return
        when (intent.action) {
            Intent.ACTION_SEND -> {
                val uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                if (uri != null) {
                    _sharedUris.value = listOf(uri)
                } else {
                    val txt = intent.getStringExtra(Intent.EXTRA_TEXT)
                    if (!txt.isNullOrBlank()) _sharedText.value = txt
                }
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val uris = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                if (!uris.isNullOrEmpty()) {
                    _sharedUris.value = uris
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShareIntent(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleShareIntent(intent)
        val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                val trace = android.util.Log.getStackTraceString(throwable)
                getSharedPreferences("teledrive_crash", MODE_PRIVATE)
                    .edit()
                    .putString("last_crash", trace.take(3000))
                    .commit()
            }
            prevHandler?.uncaughtException(thread, throwable)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
        }
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Color(0xFF2563EB),
                    secondary = Color(0xFF0088CC)
                )
            ) {
                TeleDriveApp(
                    sharedUrisFlow = _sharedUris,
                    sharedTextFlow = _sharedText,
                    onClearShared = {
                        _sharedUris.value = emptyList()
                        _sharedText.value = null
                    }
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeleDriveApp(
    sharedUrisFlow: StateFlow<List<Uri>>,
    sharedTextFlow: StateFlow<String?>,
    onClearShared: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember { SupabaseRepo(context) }
    val tg = remember { TelegramService.getInstance(context) }
    val tgAuthState by tg.authState.collectAsState()
    val syncProgress by SyncProgressBus.state.collectAsState()

    var signedIn by remember { mutableStateOf(repo.isSignedIn()) }
    var channelId by remember { mutableStateOf(repo.channelId) }
    var appTitle by remember { mutableStateOf(repo.appDisplayName) }
    var totalUsedBytes by remember { mutableLongStateOf(0L) }
    var searchQuery by remember { mutableStateOf("") }
    var activeSection by remember { mutableStateOf(DriveSection.DRIVE) }

    var availableUpdate by remember { mutableStateOf<AppUpdateInfo?>(null) }
    var biometricLockEnabled by remember { mutableStateOf(repo.biometricLockEnabled) }
    var isUnlocked by remember { mutableStateOf(!repo.biometricLockEnabled) }
    var vaultPassword by remember { mutableStateOf("") }
    var showVaultDialog by remember { mutableStateOf(false) }
    var vaultInput by remember { mutableStateOf("") }
    var currentDrivePath by remember { mutableStateOf("My Drive") }

    var showProfileDialog by remember { mutableStateOf(false) }
    var currentChannelTitle by remember { mutableStateOf("Private Vault") }
    var showRenameChannelDialog by remember { mutableStateOf(false) }
    var channelNameInput by remember { mutableStateOf("") }
    var showRenameAppDialog by remember { mutableStateOf(false) }
    var appNameInput by remember { mutableStateOf(appTitle) }
    var showNewFabSheet by remember { mutableStateOf(false) }
    var triggerUploadFromFab by remember { mutableIntStateOf(0) }
    var triggerNewFolderFromFab by remember { mutableIntStateOf(0) }
    var triggerSendNoteFromFab by remember { mutableIntStateOf(0) }
    var syncingFromTelegram by remember { mutableStateOf(false) }
    var channelSyncTick by remember { mutableIntStateOf(0) }

    val crashPrefs = remember { context.getSharedPreferences("teledrive_crash", android.content.Context.MODE_PRIVATE) }
    var lastCrashLog by remember { mutableStateOf(crashPrefs.getString("last_crash", null)) }

    lastCrashLog?.let { trace ->
        AlertDialog(
            onDismissRequest = {
                crashPrefs.edit().remove("last_crash").apply()
                lastCrashLog = null
            },
            title = { Text("Previous Crash Log", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    trace,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 10.sp,
                    modifier = Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState())
                )
            },
            confirmButton = {
                Button(onClick = {
                    crashPrefs.edit().remove("last_crash").apply()
                    lastCrashLog = null
                }) { Text("Dismiss") }
            }
        )
    }

    val drawerState = rememberDrawerState(DrawerValue.Closed)

    fun refreshStorage() {
        scope.launch {
            totalUsedBytes = repo.getTotalUsedBytes()
        }
    }

    fun checkUpdates(showUpToDateToast: Boolean) {
        scope.launch {
            val res = UpdateChecker.checkForUpdate()
            res.onSuccess { info ->
                if (info != null) {
                    availableUpdate = info
                } else if (showUpToDateToast) {
                    Toast.makeText(context, "You are on the latest version (v${BuildConfig.VERSION_NAME})", Toast.LENGTH_SHORT).show()
                }
            }.onFailure {
                if (showUpToDateToast) {
                    Toast.makeText(context, "Could not check updates: ${it.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    LaunchedEffect(Unit) {
        runCatching { SyncPrefs(context).ensureScheduled(context) }
        checkUpdates(showUpToDateToast = false)
    }

    // In-app Instant Sync watcher: when Instant mode is selected and app is open, checks every 15s for new files
    LaunchedEffect(signedIn, channelId) {
        if (!signedIn || channelId.isNullOrBlank()) return@LaunchedEffect
        val sp = SyncPrefs(context)
        while (true) {
            kotlinx.coroutines.delay(15_000L)
            if (sp.autoSyncEnabled && sp.scheduleMode == SyncScheduleMode.INSTANT && !syncProgress.isSyncing) {
                val folders = sp.getFolders()
                val hasPending = withContext(Dispatchers.IO) {
                    folders.any { sp.countPendingForFolder(context, it).pendingFiles > 0 }
                }
                if (hasPending) {
                    sp.triggerSyncNow(context)
                }
            }
        }
    }

    LaunchedEffect(signedIn, channelId, syncProgress.lastCompletedEpochMs) {
        if (signedIn) {
            refreshStorage()
            channelId?.toLongOrNull()?.let { cid ->
                tg.getChannelTitle(cid).onSuccess { currentChannelTitle = it }
            }
        }
    }

    availableUpdate?.let { update ->
        AlertDialog(
            onDismissRequest = { availableUpdate = null },
            title = { Text("Update Available: v${update.versionName}", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Current: v${BuildConfig.VERSION_NAME} → New: v${update.versionName}",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.Gray
                    )
                    Text("What's New:", fontWeight = FontWeight.SemiBold)
                    update.whatsNew.forEach { note ->
                        Text("• $note", style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    UpdateChecker.openDownloadInBrowser(context, update.apkUrl)
                    availableUpdate = null
                }) {
                    Text("Download Update")
                }
            },
            dismissButton = {
                TextButton(onClick = { availableUpdate = null }) {
                    Text("Later")
                }
            }
        )
    }

    if (biometricLockEnabled && !isUnlocked) {
        BiometricLockScreen(
            appTitle = appTitle,
            onUnlocked = { isUnlocked = true }
        )
        return
    }

    if (!signedIn) {
        LoginScreen(repo = repo, appTitle = appTitle) {
            signedIn = true
            channelId = repo.channelId
        }
        return
    }

    if (tgAuthState != TgAuthState.Ready || channelId.isNullOrBlank()) {
        TelegramConnectScreen(
            repo = repo,
            tg = tg,
            authState = tgAuthState,
            onReady = { newChannelId -> channelId = newChannelId },
            onSignOut = {
                repo.signOut()
                signedIn = false
            }
        )
        return
    }

    val numericChannelId = channelId!!.toLong()

    val sharedUris by sharedUrisFlow.collectAsState()
    val sharedText by sharedTextFlow.collectAsState()
    var shareDestFolderId by remember { mutableStateOf<String?>(null) }
    var shareFoldersList by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var shareUploading by remember { mutableStateOf(false) }
    var shareMinimized by remember { mutableStateOf(false) }
    var shareNewFolderOpen by remember { mutableStateOf(false) }
    var shareNewFolderName by remember { mutableStateOf("") }
    var shareDoneCount by remember { mutableIntStateOf(0) }
    var shareTotalCount by remember { mutableIntStateOf(0) }
    var shareCurrentName by remember { mutableStateOf("") }
    var shareEtaText by remember { mutableStateOf("") }

    LaunchedEffect(sharedUris, sharedText) {
        if (sharedUris.isNotEmpty() || !sharedText.isNullOrBlank()) {
            shareMinimized = false
            shareNewFolderOpen = false
            shareNewFolderName = ""
            repo.listAllFolders().onSuccess { shareFoldersList = it }
        }
    }

    if ((sharedUris.isNotEmpty() || !sharedText.isNullOrBlank()) && !shareMinimized) {
        val treeNodes = remember(shareFoldersList) { buildFolderTreeNodes(shareFoldersList, emptySet()) }
        val selectedFolderLabel = remember(shareDestFolderId, shareFoldersList) {
            shareFoldersList.firstOrNull { it.id == shareDestFolderId }?.name ?: "My Drive (Root)"
        }
        AlertDialog(
            onDismissRequest = {
                if (shareUploading) shareMinimized = true else onClearShared()
            },
            title = {
                Text(
                    if (sharedUris.isNotEmpty()) "Save ${sharedUris.size} Shared File(s)"
                    else "Save Shared Note / Link",
                    fontWeight = FontWeight.Bold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!sharedText.isNullOrBlank()) {
                        Text(
                            sharedText!!,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.Gray
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Destination: $selectedFolderLabel", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        TextButton(
                            onClick = { shareNewFolderOpen = !shareNewFolderOpen },
                            enabled = !shareUploading,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Icon(Icons.Default.CreateNewFolder, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("New Folder", fontSize = 12.sp)
                        }
                    }

                    if (shareNewFolderOpen) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedTextField(
                                value = shareNewFolderName,
                                onValueChange = { shareNewFolderName = it },
                                label = { Text("Create inside $selectedFolderLabel") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            Button(
                                onClick = {
                                    val newName = shareNewFolderName.trim()
                                    if (newName.isBlank()) return@Button
                                    scope.launch {
                                        repo.createFolder(newName, shareDestFolderId).onSuccess { created ->
                                            shareFoldersList = shareFoldersList + created
                                            shareDestFolderId = created.id
                                            shareNewFolderName = ""
                                            shareNewFolderOpen = false
                                        }.onFailure {
                                            Toast.makeText(context, it.message ?: "Failed to create folder", Toast.LENGTH_SHORT).show()
                                        }
                                    }
                                },
                                contentPadding = PaddingValues(horizontal = 12.dp)
                            ) { Text("Add") }
                        }
                    }

                    LazyColumn(modifier = Modifier.heightIn(max = 200.dp)) {
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (shareDestFolderId == null) Color(0xFFDBEAFE) else Color.Transparent)
                                    .clickable { if (!shareUploading) shareDestFolderId = null }
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Home, contentDescription = null, tint = Color(0xFF2563EB), modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("My Drive (Root)", fontWeight = FontWeight.Medium)
                            }
                        }
                        items(treeNodes, key = { it.first.id }) { (f, depth) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (shareDestFolderId == f.id) Color(0xFFDBEAFE) else Color.Transparent)
                                    .clickable { if (!shareUploading) shareDestFolderId = f.id }
                                    .padding(start = (10 + depth * 16).dp, end = 10.dp, top = 8.dp, bottom = 8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (depth > 0) Text("└─ ", color = Color.Gray, fontSize = 12.sp)
                                Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(f.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }

                    if (shareUploading) {
                        val pct = if (shareTotalCount > 0) ((shareDoneCount * 100) / shareTotalCount) else 0
                        Text(
                            "Uploading $shareCurrentName ($shareDoneCount/$shareTotalCount • $pct%)${if (shareEtaText.isNotBlank()) " • $shareEtaText" else ""}",
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium,
                            color = Color(0xFF2563EB)
                        )
                        if (shareTotalCount > 0) {
                            LinearProgressIndicator(
                                progress = { (shareDoneCount.toFloat() / shareTotalCount.toFloat()).coerceIn(0f, 1f) },
                                modifier = Modifier.fillMaxWidth()
                            )
                        } else {
                            LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            },
            confirmButton = {
                if (shareUploading) {
                    Button(onClick = { shareMinimized = true }) {
                        Text("Minimize")
                    }
                } else {
                    Button(
                        onClick = {
                            shareUploading = true
                            shareDoneCount = 0
                            shareTotalCount = if (sharedUris.isNotEmpty()) sharedUris.size else 1
                            shareEtaText = "Calculating..."
                            val targetFolder = shareDestFolderId
                            val urisSnapshot = sharedUris.toList()
                            val textSnapshot = sharedText
                            scope.launch {
                                val nm = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                                if (nm.getNotificationChannel("teledrive_sync") == null) {
                                    nm.createNotificationChannel(
                                        android.app.NotificationChannel("teledrive_sync", "TeleDrive Sync", android.app.NotificationManager.IMPORTANCE_LOW)
                                    )
                                }
                                fun notifyProgress(text: String, done: Int, total: Int) {
                                    val notif = NotificationCompat.Builder(context, "teledrive_sync")
                                        .setSmallIcon(android.R.drawable.stat_sys_upload)
                                        .setContentTitle("Uploading Shared Files")
                                        .setContentText(text)
                                        .setProgress(total, done, total == 0)
                                        .setOnlyAlertOnce(true)
                                        .setOngoing(true)
                                        .build()
                                    nm.notify(4055, notif)
                                }

                                if (urisSnapshot.isNotEmpty()) {
                                    val startMs = System.currentTimeMillis()
                                    var done = 0
                                    for ((idx, uri) in urisSnapshot.withIndex()) {
                                        val origName = queryFileName(context, uri) ?: "shared_${System.currentTimeMillis()}"
                                        val origMime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                                        shareCurrentName = origName
                                        val elapsedSec = ((System.currentTimeMillis() - startMs) / 1000.0)
                                        val eta = if (idx > 0 && elapsedSec > 0.5) {
                                            val secPerFile = elapsedSec / idx
                                            val remSec = Math.round(secPerFile * (urisSnapshot.size - idx)).coerceAtLeast(1)
                                            if (remSec >= 60) "~${remSec / 60}m ${remSec % 60}s left" else "~${remSec}s left"
                                        } else "Starting..."
                                        shareEtaText = eta

                                        SyncProgressBus.update(
                                            SyncProgressState(
                                                isSyncing = true,
                                                isManual = true,
                                                currentFile = origName,
                                                doneCount = idx,
                                                totalCount = urisSnapshot.size,
                                                etaText = eta
                                            )
                                        )
                                        notifyProgress("$origName ($idx/${urisSnapshot.size}) • $eta", idx, urisSnapshot.size)

                                        val safeName = origName.replace(Regex("[/\\\\]"), "_")
                                        val rawTmp = File(context.cacheDir, "sh_${System.currentTimeMillis()}_$safeName")
                                        val encTmp = File(context.cacheDir, "sh_enc_${System.currentTimeMillis()}_$safeName.enc")
                                        try {
                                            context.contentResolver.openInputStream(uri)?.use { i -> rawTmp.outputStream().use { o -> i.copyTo(o) } }
                                            val useVault = vaultPassword.isNotBlank()
                                            val fileToSend = if (useVault) {
                                                withContext(Dispatchers.IO) { CryptoVault.encryptFile(rawTmp, encTmp, vaultPassword) }
                                                encTmp
                                            } else rawTmp
                                            val finalName = if (useVault) "$origName.enc" else origName
                                            val finalMime = if (useVault) "application/octet-stream" else origMime
                                            val caption = if (targetFolder != null) "folder:$targetFolder | $finalName" else finalName
                                            val up = tg.uploadFile(numericChannelId, fileToSend, caption).getOrThrow()
                                            repo.insertFileRecord(finalName, fileToSend.length(), finalMime, targetFolder, numericChannelId.toString(), listOf(up.first)).getOrThrow()
                                            done++
                                            shareDoneCount = done
                                        } catch (_: Exception) {
                                        } finally {
                                            rawTmp.delete()
                                            encTmp.delete()
                                        }
                                    }
                                    nm.cancel(4055)
                                    val doneNotif = NotificationCompat.Builder(context, "teledrive_sync")
                                        .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                                        .setContentTitle("TeleDrive Upload Complete")
                                        .setContentText("Saved $done/${urisSnapshot.size} shared file(s)")
                                        .setAutoCancel(true)
                                        .build()
                                    nm.notify(4056, doneNotif)
                                    Toast.makeText(context, "Saved $done shared file(s) to TeleDrive", Toast.LENGTH_LONG).show()
                                } else if (!textSnapshot.isNullOrBlank()) {
                                    tg.sendTextMessage(numericChannelId, textSnapshot).onSuccess { msgId ->
                                        val cleanTitle = textSnapshot.lines().first().take(40).replace(Regex("[/\\\\:*?\"<>|]"), "_").trim()
                                        repo.insertFileRecord("${cleanTitle.ifBlank { "Shared" }}.note.txt", textSnapshot.toByteArray().size.toLong(), "text/plain", targetFolder, numericChannelId.toString(), listOf(msgId))
                                        Toast.makeText(context, "Saved shared note to TeleDrive", Toast.LENGTH_SHORT).show()
                                    }
                                }
                                SyncProgressBus.update(SyncProgressState(isSyncing = false, lastCompletedEpochMs = System.currentTimeMillis()))
                                shareUploading = false
                                shareMinimized = false
                                channelSyncTick++
                                onClearShared()
                            }
                        }
                    ) {
                        Text("Save to TeleDrive")
                    }
                }
            },
            dismissButton = {
                if (!shareUploading) {
                    TextButton(onClick = { onClearShared() }) { Text("Cancel") }
                }
            }
        )
    }

    if (showRenameChannelDialog) {
        AlertDialog(
            onDismissRequest = { showRenameChannelDialog = false },
            title = { Text("Rename Telegram Channel", fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = channelNameInput,
                    onValueChange = { channelNameInput = it },
                    label = { Text("Channel Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    val name = channelNameInput.trim()
                    if (name.isBlank()) return@Button
                    showRenameChannelDialog = false
                    scope.launch {
                        tg.renameChannel(numericChannelId, name).onSuccess {
                            currentChannelTitle = name
                            Toast.makeText(context, "Channel renamed to $name", Toast.LENGTH_SHORT).show()
                        }.onFailure {
                            Toast.makeText(context, "Rename failed: ${it.message}", Toast.LENGTH_LONG).show()
                        }
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showRenameChannelDialog = false }) { Text("Cancel") } }
        )
    }

    if (showRenameAppDialog) {
        AlertDialog(
            onDismissRequest = { showRenameAppDialog = false },
            title = { Text("Rename App Header", fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = appNameInput,
                    onValueChange = { appNameInput = it },
                    label = { Text("Display Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    repo.appDisplayName = appNameInput.trim()
                    appTitle = repo.appDisplayName
                    showRenameAppDialog = false
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showRenameAppDialog = false }) { Text("Cancel") } }
        )
    }

    if (showVaultDialog) {
        AlertDialog(
            onDismissRequest = { showVaultDialog = false },
            title = { Text("AES-256 Zero-Knowledge Vault", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Files uploaded while Vault Mode is ON are encrypted on your device before reaching Telegram. Leave blank to turn OFF.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.Gray
                    )
                    OutlinedTextField(
                        value = vaultInput,
                        onValueChange = { vaultInput = it },
                        label = { Text("Vault Password") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    vaultPassword = vaultInput
                    showVaultDialog = false
                    Toast.makeText(
                        context,
                        if (vaultPassword.isNotBlank()) "Vault Encryption ON" else "Vault Encryption OFF",
                        Toast.LENGTH_SHORT
                    ).show()
                }) { Text("Apply") }
            },
            dismissButton = { TextButton(onClick = { showVaultDialog = false }) { Text("Cancel") } }
        )
    }

    if (showNewFabSheet) {
        ModalBottomSheet(onDismissRequest = { showNewFabSheet = false }) {
            Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp).padding(bottom = 24.dp)) {
                Text("Create or Upload", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "Uploading to: $currentDrivePath",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF2563EB)
                )
                Spacer(Modifier.height(12.dp))
                ListItem(
                    headlineContent = { Text("Upload File(s)") },
                    supportingContent = { Text("Saves into $currentDrivePath", style = MaterialTheme.typography.bodySmall, color = Color.Gray) },
                    leadingContent = { Icon(Icons.Default.UploadFile, null, tint = Color(0xFF2563EB)) },
                    modifier = Modifier.clickable {
                        showNewFabSheet = false
                        triggerUploadFromFab++
                    }
                )
                ListItem(
                    headlineContent = { Text("New Folder") },
                    supportingContent = { Text("Create inside $currentDrivePath", style = MaterialTheme.typography.bodySmall, color = Color.Gray) },
                    leadingContent = { Icon(Icons.Default.CreateNewFolder, null, tint = Color(0xFFF59E0B)) },
                    modifier = Modifier.clickable {
                        showNewFabSheet = false
                        triggerNewFolderFromFab++
                    }
                )
                ListItem(
                    headlineContent = { Text("Send Note / Text Label") },
                    supportingContent = { Text("Post a searchable text label in Telegram & $currentDrivePath", style = MaterialTheme.typography.bodySmall, color = Color.Gray) },
                    leadingContent = { Icon(Icons.Default.NoteAdd, null, tint = Color(0xFF059669)) },
                    modifier = Modifier.clickable {
                        showNewFabSheet = false
                        triggerSendNoteFromFab++
                    }
                )
            }
        }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(modifier = Modifier.width(290.dp)) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Default.Cloud, null, tint = Color(0xFF2563EB), modifier = Modifier.size(30.dp))
                        Text(appTitle, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    }
                    Spacer(Modifier.height(18.dp))
                    NavigationDrawerItem(
                        label = { Text("Recent") },
                        selected = activeSection == DriveSection.RECENT,
                        onClick = {
                            activeSection = DriveSection.RECENT
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(Icons.Default.Schedule, null) }
                    )
                    NavigationDrawerItem(
                        label = { Text("My Drive") },
                        selected = activeSection == DriveSection.DRIVE,
                        onClick = {
                            activeSection = DriveSection.DRIVE
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(Icons.Default.Folder, null) }
                    )
                    NavigationDrawerItem(
                        label = { Text("Starred") },
                        selected = activeSection == DriveSection.STARRED,
                        onClick = {
                            activeSection = DriveSection.STARRED
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(Icons.Default.Star, null) }
                    )
                    NavigationDrawerItem(
                        label = { Text("Trash") },
                        selected = activeSection == DriveSection.TRASH,
                        onClick = {
                            activeSection = DriveSection.TRASH
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(Icons.Default.Delete, null) }
                    )
                    NavigationDrawerItem(
                        label = { Text("Auto-Sync") },
                        selected = activeSection == DriveSection.AUTOSYNC,
                        onClick = {
                            activeSection = DriveSection.AUTOSYNC
                            scope.launch { drawerState.close() }
                        },
                        icon = { Icon(Icons.Default.Sync, null) }
                    )

                    HorizontalDivider(modifier = Modifier.padding(vertical = 14.dp))

                    val quota = repo.storageQuotaBytes
                    Text("Storage", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                    Spacer(Modifier.height(6.dp))
                    LinearProgressIndicator(
                        progress = {
                            if (quota != null && quota > 0L) (totalUsedBytes.toFloat() / quota.toFloat()).coerceIn(0.05f, 1f)
                            else 0.2f
                        },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp))
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (quota != null) "${formatBytes(totalUsedBytes)} of ${formatBytes(quota)} used"
                        else "${formatBytes(totalUsedBytes)} used (Unlimited)",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.Gray
                    )

                    Spacer(Modifier.height(16.dp))
                    OutlinedButton(
                        onClick = {
                            scope.launch { drawerState.close() }
                            checkUpdates(showUpToDateToast = true)
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.SystemUpdate, null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Check Updates (v${BuildConfig.VERSION_NAME})")
                    }
                }
            }
        }
    ) {
        Scaffold(
            topBar = {
                // Google Drive–style Pill Search Bar + Menu + Profile Avatar
                Surface(shadowElevation = 0.dp, color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.statusBarsPadding().padding(horizontal = 14.dp, vertical = 8.dp)) {
                        Surface(
                            shape = RoundedCornerShape(28.dp),
                            color = Color(0xFFF1F5F9),
                            modifier = Modifier.fillMaxWidth().height(50.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxSize().padding(horizontal = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(onClick = { scope.launch { drawerState.open() } }) {
                                    Icon(Icons.Default.Menu, contentDescription = "Menu")
                                }
                                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                                    if (searchQuery.isEmpty()) {
                                        Text("Search in $appTitle", color = Color.Gray, fontSize = 15.sp)
                                    }
                                    BasicTextField(
                                        value = searchQuery,
                                        onValueChange = { searchQuery = it },
                                        singleLine = true,
                                        textStyle = TextStyle(fontSize = 15.sp, color = Color(0xFF0F172A)),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(onClick = { searchQuery = "" }) {
                                        Icon(Icons.Default.Close, contentDescription = "Clear")
                                    }
                                }
                                Box(
                                    modifier = Modifier
                                        .padding(end = 6.dp)
                                        .size(34.dp)
                                        .clip(CircleShape)
                                        .background(Color(0xFF2563EB))
                                        .clickable { showProfileDialog = true },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        repo.userEmail?.firstOrNull()?.uppercase() ?: "T",
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp
                                    )
                                }
                            }
                        }
                    }
                }
            },
            floatingActionButton = {
                if (activeSection == DriveSection.DRIVE) {
                    FloatingActionButton(
                        onClick = { showNewFabSheet = true },
                        containerColor = Color(0xFF2563EB),
                        contentColor = Color.White,
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Icon(Icons.Default.Add, contentDescription = "New")
                    }
                }
            },
            bottomBar = {
                NavigationBar {
                    NavigationBarItem(
                        selected = activeSection == DriveSection.RECENT,
                        onClick = { activeSection = DriveSection.RECENT },
                        icon = { Icon(Icons.Default.Schedule, contentDescription = "Recent") },
                        label = { Text("Recent") }
                    )
                    NavigationBarItem(
                        selected = activeSection == DriveSection.STARRED,
                        onClick = { activeSection = DriveSection.STARRED },
                        icon = { Icon(Icons.Default.Star, contentDescription = "Starred") },
                        label = { Text("Starred") }
                    )
                    NavigationBarItem(
                        selected = activeSection == DriveSection.DRIVE || activeSection == DriveSection.TRASH,
                        onClick = { activeSection = DriveSection.DRIVE },
                        icon = { Icon(Icons.Default.Folder, contentDescription = "My Drive") },
                        label = { Text("My Drive") }
                    )
                    NavigationBarItem(
                        selected = activeSection == DriveSection.AUTOSYNC,
                        onClick = { activeSection = DriveSection.AUTOSYNC },
                        icon = { Icon(Icons.Default.Sync, contentDescription = "Auto Sync") },
                        label = { Text("Auto Sync") }
                    )
                }
            }
        ) { padding ->
            Box(modifier = Modifier.padding(padding).fillMaxSize()) {
                if (activeSection == DriveSection.AUTOSYNC) {
                    AutoSyncScreen(
                        repo = repo,
                        tg = tg,
                        channelId = numericChannelId,
                        appTitle = appTitle,
                        syncProgress = syncProgress,
                        onAppTitleChange = { newTitle ->
                            repo.appDisplayName = newTitle
                            appTitle = repo.appDisplayName
                        },
                        onSwitchChannel = {
                            scope.launch {
                                repo.updateTelegramChannel(null)
                                channelId = null
                            }
                        },
                        onCheckUpdates = { checkUpdates(showUpToDateToast = true) }
                    )
                } else {
                    DriveScreen(
                        repo = repo,
                        tg = tg,
                        channelId = numericChannelId,
                        section = activeSection,
                        searchQuery = searchQuery,
                        syncProgress = syncProgress,
                        triggerUpload = triggerUploadFromFab,
                        triggerNewFolder = triggerNewFolderFromFab,
                        triggerSendNote = triggerSendNoteFromFab,
                        onConsumeUpload = { triggerUploadFromFab = 0 },
                        onConsumeNewFolder = { triggerNewFolderFromFab = 0 },
                        onConsumeSendNote = { triggerSendNoteFromFab = 0 },
                        channelSyncTick = channelSyncTick,
                        vaultPassword = vaultPassword,
                        onPathChanged = { newPath -> currentDrivePath = newPath },
                        onStorageChanged = { refreshStorage() }
                    )
                }
            }
        }
    }

    // Google Drive–style Right Slide-Over Profile Panel (Close button sits in the exact top-right Profile position)
    AnimatedVisibility(
        visible = showProfileDialog,
        enter = fadeIn(),
        exit = fadeOut()
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.42f))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null
                ) { showProfileDialog = false }
        )
    }
    AnimatedVisibility(
        visible = showProfileDialog,
        enter = slideInHorizontally(initialOffsetX = { it }),
        exit = slideOutHorizontally(targetOffsetX = { it })
    ) {
        val email = repo.userEmail ?: "TeleDrive User"
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.CenterEnd) {
            Surface(
                modifier = Modifier
                    .fillMaxHeight()
                    .widthIn(max = 330.dp)
                    .fillMaxWidth(0.86f),
                shape = RoundedCornerShape(topStart = 24.dp, bottomStart = 24.dp),
                shadowElevation = 16.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .navigationBarsPadding()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 18.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    // Header with Close button in exact top-right Profile Avatar position
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.weight(1f)) {
                            Box(
                                modifier = Modifier.size(38.dp).clip(CircleShape).background(Color(0xFF2563EB)),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(email.firstOrNull()?.uppercase() ?: "T", color = Color.White, fontWeight = FontWeight.Bold)
                            }
                            Column {
                                Text(appTitle, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                                Text(email, style = MaterialTheme.typography.bodySmall, color = Color.Gray, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        IconButton(onClick = { showProfileDialog = false }) {
                            Icon(Icons.Default.Close, contentDescription = "Close Profile")
                        }
                    }

                    Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Storage Used", style = MaterialTheme.typography.labelMedium, color = Color.Gray)
                            Spacer(Modifier.height(4.dp))
                            val quota = repo.storageQuotaBytes
                            Text(
                                if (quota != null) "${formatBytes(totalUsedBytes)} / ${formatBytes(quota)}"
                                else "${formatBytes(totalUsedBytes)} • Unlimited",
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }

                    // Sync direct Telegram uploads into TeleDrive
                    Button(
                        onClick = {
                            if (syncingFromTelegram) return@Button
                            syncingFromTelegram = true
                            scope.launch {
                                val mediaRes = tg.fetchRecentChannelMedia(numericChannelId, 100)
                                mediaRes.onSuccess { items ->
                                    val known = repo.getAllKnownMessageIds()
                                    val missing = items.filter { !known.contains(it.serverMsgId) }
                                    var added = 0
                                    for (item in missing) {
                                        val ins = repo.insertFileRecord(
                                            name = item.fileName,
                                            sizeBytes = item.sizeBytes,
                                            mimeType = item.mimeType,
                                            folderId = null,
                                            channelIdStr = channelId.orEmpty(),
                                            telegramMsgIds = listOf(item.serverMsgId)
                                        )
                                        if (ins.isSuccess) added++
                                    }
                                    channelSyncTick++
                                    Toast.makeText(
                                        context,
                                        if (added > 0) "Synced $added file(s) from Telegram!" else "Already up to date with Telegram",
                                        Toast.LENGTH_LONG
                                    ).show()
                                }.onFailure {
                                    Toast.makeText(context, "Sync failed: ${it.message}", Toast.LENGTH_LONG).show()
                                }
                                syncingFromTelegram = false
                            }
                        },
                        enabled = !syncingFromTelegram,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.CloudSync, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(if (syncingFromTelegram) "Syncing from Telegram..." else "Sync from Telegram")
                    }

                    Card(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Telegram Vault", style = MaterialTheme.typography.labelMedium, color = Color.Gray)
                                    Text(currentChannelTitle, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Row {
                                    TextButton(onClick = {
                                        showProfileDialog = false
                                        channelNameInput = currentChannelTitle
                                        showRenameChannelDialog = true
                                    }) { Text("Rename") }
                                    TextButton(onClick = {
                                        showProfileDialog = false
                                        scope.launch {
                                            repo.updateTelegramChannel(null)
                                            repo.channelId = null
                                            channelId = null
                                        }
                                    }) { Text("Switch") }
                                }
                            }
                            HorizontalDivider()
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("App Name", style = MaterialTheme.typography.labelMedium, color = Color.Gray)
                                    Text(appTitle, fontWeight = FontWeight.Medium)
                                }
                                TextButton(onClick = {
                                    showProfileDialog = false
                                    appNameInput = appTitle
                                    showRenameAppDialog = true
                                }) { Text("Rename") }
                            }
                            HorizontalDivider()
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("AES-256 Vault Mode", style = MaterialTheme.typography.labelMedium, color = Color.Gray)
                                    Text(if (vaultPassword.isNotBlank()) "Unlocked (ON)" else "OFF", fontWeight = FontWeight.Medium, color = if (vaultPassword.isNotBlank()) Color(0xFF059669) else Color.Gray)
                                }
                                TextButton(onClick = {
                                    showProfileDialog = false
                                    vaultInput = vaultPassword
                                    showVaultDialog = true
                                }) { Text(if (vaultPassword.isNotBlank()) "Change" else "Set Key") }
                            }
                            HorizontalDivider()
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Biometric App Lock", style = MaterialTheme.typography.labelMedium, color = Color.Gray)
                                    Text("Fingerprint / Face unlock", style = MaterialTheme.typography.bodySmall)
                                }
                                Switch(
                                    checked = biometricLockEnabled,
                                    onCheckedChange = {
                                        biometricLockEnabled = it
                                        repo.biometricLockEnabled = it
                                    }
                                )
                            }
                            HorizontalDivider()
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("Version v${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                                TextButton(onClick = {
                                    showProfileDialog = false
                                    checkUpdates(showUpToDateToast = true)
                                }) { Text("Check Updates") }
                            }
                        }
                    }

                    Spacer(Modifier.weight(1f))

                    Button(
                        onClick = {
                            showProfileDialog = false
                            repo.signOut()
                            signedIn = false
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Default.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Sign Out")
                    }
                }
            }
        }
    }
}

@Composable
fun LoginScreen(repo: SupabaseRepo, appTitle: String, onSuccess: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var showForgotDialog by remember { mutableStateOf(false) }
    var resetEmail by remember { mutableStateOf("") }
    var resetUseOtp by remember { mutableStateOf(true) }
    var otpToken by remember { mutableStateOf("") }
    var otpCode by remember { mutableStateOf("") }
    var oldPassInput by remember { mutableStateOf("") }
    var newPassInput by remember { mutableStateOf("") }
    var resetBusy by remember { mutableStateOf(false) }
    var resetErr by remember { mutableStateOf<String?>(null) }

    if (showForgotDialog) {
        AlertDialog(
            onDismissRequest = { if (!resetBusy) showForgotDialog = false },
            title = { Text("Reset Password", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { resetUseOtp = true; resetErr = null },
                            modifier = Modifier.weight(1f),
                            colors = if (resetUseOtp) ButtonDefaults.outlinedButtonColors(containerColor = Color(0xFFDBEAFE), contentColor = Color(0xFF1D4ED8)) else ButtonDefaults.outlinedButtonColors()
                        ) { Text("Email OTP", fontSize = 12.sp) }
                        OutlinedButton(
                            onClick = { resetUseOtp = false; resetErr = null },
                            modifier = Modifier.weight(1f),
                            colors = if (!resetUseOtp) ButtonDefaults.outlinedButtonColors(containerColor = Color(0xFFDBEAFE), contentColor = Color(0xFF1D4ED8)) else ButtonDefaults.outlinedButtonColors()
                        ) { Text("Old Password", fontSize = 12.sp) }
                    }

                    OutlinedTextField(
                        value = resetEmail,
                        onValueChange = { resetEmail = it },
                        label = { Text("Account Email") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    if (resetUseOtp) {
                        if (otpToken.isBlank()) {
                            Button(
                                onClick = {
                                    if (resetEmail.isBlank()) { resetErr = "Enter your email."; return@Button }
                                    resetBusy = true; resetErr = null
                                    scope.launch {
                                        val res = repo.sendPasswordResetOtp(resetEmail)
                                        resetBusy = false
                                        res.onSuccess { tok -> otpToken = tok }
                                            .onFailure { resetErr = it.message }
                                    }
                                },
                                enabled = !resetBusy,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(if (resetBusy) "Sending OTP..." else "Send 6-Digit OTP")
                            }
                        } else {
                            Text("6-digit OTP sent to $resetEmail", color = Color(0xFF059669), style = MaterialTheme.typography.bodySmall)
                            OutlinedTextField(
                                value = otpCode,
                                onValueChange = { otpCode = it },
                                label = { Text("6-Digit OTP") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = newPassInput,
                                onValueChange = { newPassInput = it },
                                label = { Text("New Password (min 6 chars)") },
                                singleLine = true,
                                visualTransformation = PasswordVisualTransformation(),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    } else {
                        OutlinedTextField(
                            value = oldPassInput,
                            onValueChange = { oldPassInput = it },
                            label = { Text("Previous / Current Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = newPassInput,
                            onValueChange = { newPassInput = it },
                            label = { Text("New Password (min 6 chars)") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    resetErr?.let {
                        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                if (!resetUseOtp || otpToken.isNotBlank()) {
                    Button(
                        onClick = {
                            resetBusy = true; resetErr = null
                            scope.launch {
                                val res = if (resetUseOtp) {
                                    repo.verifyPasswordResetOtp(resetEmail, otpCode, newPassInput, otpToken)
                                } else {
                                    repo.changePasswordWithOld(resetEmail, oldPassInput, newPassInput)
                                }
                                resetBusy = false
                                res.onSuccess {
                                    showForgotDialog = false
                                    email = resetEmail.trim()
                                    otpToken = ""; otpCode = ""; oldPassInput = ""; newPassInput = ""
                                    notice = "Password updated! Sign in with your new password."
                                    error = null
                                }.onFailure { resetErr = it.message ?: "Reset failed" }
                            }
                        },
                        enabled = !resetBusy
                    ) { Text(if (resetBusy) "Saving..." else "Update Password") }
                }
            },
            dismissButton = {
                TextButton(onClick = { if (!resetBusy) showForgotDialog = false }) { Text("Cancel") }
            }
        )
    }

    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(Icons.Default.Cloud, contentDescription = null, tint = Color(0xFF2563EB), modifier = Modifier.size(52.dp))
            Spacer(Modifier.height(12.dp))
            Text("$appTitle Android", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text("Sign in with your TeleDrive account", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
            Spacer(Modifier.height(24.dp))

            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = {
                    resetEmail = email
                    showForgotDialog = true
                }) {
                    Text("Forgot / Reset Password?")
                }
            }
            notice?.let {
                Spacer(Modifier.height(6.dp))
                Text(it, color = Color(0xFF059669), style = MaterialTheme.typography.bodySmall)
            }
            error?.let {
                Spacer(Modifier.height(6.dp))
                Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = {
                    loading = true
                    error = null
                    notice = null
                    scope.launch {
                        val res = repo.signIn(email, password)
                        loading = false
                        if (res.isSuccess) onSuccess() else error = res.exceptionOrNull()?.message ?: "Sign in failed"
                    }
                },
                enabled = !loading && email.isNotBlank() && password.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(12.dp)
            ) {
                if (loading) CircularProgressIndicator(modifier = Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                else Text("Sign In")
            }
        }
    }
}

@Composable
fun TelegramConnectScreen(
    repo: SupabaseRepo,
    tg: TelegramService,
    authState: TgAuthState,
    onReady: (String) -> Unit,
    onSignOut: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var input by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var channels by remember { mutableStateOf<List<TgChannel>>(emptyList()) }
    var newChannelTitle by remember { mutableStateOf("TeleDrive Vault") }

    LaunchedEffect(authState) {
        if (authState == TgAuthState.Ready) {
            tg.listChannels().onSuccess { channels = it }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("Connect Telegram", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))

        when (authState) {
            TgAuthState.Initializing -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(12.dp))
                    Text("Initializing Telegram TDLib...")
                }
            }
            TgAuthState.WaitPhone, TgAuthState.WaitCode, TgAuthState.WaitPassword -> {
                val label = when (authState) {
                    TgAuthState.WaitPhone -> "Phone Number (e.g. +919876543210)"
                    TgAuthState.WaitCode -> "Telegram OTP Code"
                    else -> "2FA Cloud Password"
                }
                OutlinedTextField(
                    value = input,
                    onValueChange = { input = it },
                    label = { Text(label) },
                    singleLine = true,
                    visualTransformation = if (authState == TgAuthState.WaitPassword) PasswordVisualTransformation() else VisualTransformation.None,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = {
                        busy = true
                        error = null
                        scope.launch {
                            val res = when (authState) {
                                TgAuthState.WaitPhone -> tg.sendPhoneNumber(input)
                                TgAuthState.WaitCode -> tg.checkCode(input)
                                else -> tg.checkPassword(input)
                            }
                            busy = false
                            input = ""
                            if (res.isFailure) error = res.exceptionOrNull()?.message
                        }
                    },
                    enabled = !busy && input.isNotBlank(),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (busy) "Please wait..." else "Continue")
                }
            }
            TgAuthState.Ready -> {
                Text("Select or create your private vault channel:", style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(12.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = newChannelTitle,
                        onValueChange = { newChannelTitle = it },
                        label = { Text("New Vault Name") },
                        modifier = Modifier.weight(1f),
                        singleLine = true
                    )
                    Button(
                        onClick = {
                            busy = true
                            scope.launch {
                                tg.createPrivateChannel(newChannelTitle).onSuccess { ch ->
                                    repo.updateTelegramChannel(ch.id.toString()).onSuccess {
                                        onReady(ch.id.toString())
                                    }
                                }.onFailure { error = it.message }
                                busy = false
                            }
                        },
                        enabled = !busy
                    ) { Text("Create") }
                }
                Spacer(Modifier.height(12.dp))
                LazyColumn(modifier = Modifier.heightIn(max = 260.dp)) {
                    items(channels) { ch ->
                        Card(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp).clickable {
                                scope.launch {
                                    repo.updateTelegramChannel(ch.id.toString()).onSuccess {
                                        onReady(ch.id.toString())
                                    }
                                }
                            }
                        ) {
                            Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Default.FolderSpecial, contentDescription = null, tint = Color(0xFF2563EB))
                                Spacer(Modifier.width(12.dp))
                                Text(ch.title, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
            }
            is TgAuthState.Error -> {
                Text(authState.message, color = MaterialTheme.colorScheme.error)
            }
        }

        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(16.dp))
        TextButton(onClick = onSignOut) { Text("Sign out of TeleDrive") }
    }
}

@Composable
fun FileThumbnail(
    file: DriveFile,
    tg: TelegramService,
    channelId: Long,
    modifier: Modifier = Modifier
) {
    var bitmap by remember(file.id) { mutableStateOf<ImageBitmap?>(null) }

    LaunchedEffect(file.id) {
        if (file.mimeType.startsWith("image/") && file.telegramMsgId > 0L) {
            val f = tg.downloadThumbnailFile(channelId, file.telegramMsgId)
            if (f != null && f.exists()) {
                bitmap = withContext(Dispatchers.IO) {
                    BitmapFactory.decodeFile(f.absolutePath)?.asImageBitmap()
                }
            }
        }
    }

    if (bitmap != null) {
        Image(
            bitmap = bitmap!!,
            contentDescription = file.name,
            contentScale = ContentScale.Crop,
            modifier = modifier
        )
    } else {
        Box(
            modifier = modifier.background(Color(0xFFEFF6FF)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                when {
                    file.mimeType.startsWith("image/") -> Icons.Default.Image
                    file.mimeType.startsWith("video/") -> Icons.Default.Movie
                    file.mimeType.startsWith("audio/") -> Icons.Default.AudioFile
                    else -> Icons.Default.InsertDriveFile
                },
                contentDescription = null,
                tint = Color(0xFF2563EB),
                modifier = Modifier.size(32.dp)
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun DriveScreen(
    repo: SupabaseRepo,
    tg: TelegramService,
    channelId: Long,
    section: DriveSection,
    searchQuery: String,
    syncProgress: SyncProgressState,
    triggerUpload: Int,
    triggerNewFolder: Int,
    triggerSendNote: Int,
    onConsumeUpload: () -> Unit,
    onConsumeNewFolder: () -> Unit,
    onConsumeSendNote: () -> Unit,
    channelSyncTick: Int,
    vaultPassword: String,
    onPathChanged: (String) -> Unit,
    onStorageChanged: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var folderStack by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    val currentFolderId = if (section == DriveSection.DRIVE) folderStack.lastOrNull()?.first else null
    val fullPathLabel = remember(section, folderStack) {
        if (section == DriveSection.DRIVE) {
            if (folderStack.isEmpty()) "My Drive" else "My Drive / " + folderStack.joinToString(" / ") { it.second }
        } else {
            when (section) {
                DriveSection.RECENT -> "Recent"
                DriveSection.STARRED -> "Starred"
                DriveSection.TRASH -> "Trash"
                else -> "My Drive"
            }
        }
    }
    LaunchedEffect(fullPathLabel) { onPathChanged(fullPathLabel) }

    var folders by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var files by remember { mutableStateOf<List<DriveFile>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var uploading by remember { mutableStateOf(false) }
    var uploadCancelled by remember { mutableStateOf(false) }
    var isGridView by remember { mutableStateOf(true) }
    var sortOption by remember { mutableStateOf(SortOption.DATE_DESC) }
    var showSortMenu by remember { mutableStateOf(false) }
    var previewFile by remember { mutableStateOf<DriveFile?>(null) }

    var showCreateFolderDialog by remember { mutableStateOf(false) }
    var newFolderName by remember { mutableStateOf("") }
    var showSendNoteDialog by remember { mutableStateOf(false) }
    var noteTextInput by remember { mutableStateOf("") }
    var renameTarget by remember { mutableStateOf<Triple<Boolean, String, String>?>(null) }
    var renameInput by remember { mutableStateOf("") }
    var moveTarget by remember { mutableStateOf<Triple<Boolean, String, String>?>(null) }
    var bulkMoveActive by remember { mutableStateOf(false) }
    var allFoldersForMove by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var detailsTarget by remember { mutableStateOf<Pair<String, List<Pair<String, String>>>?>(null) }
    var selectedFolderIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var selectedFileIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    val isSelecting = selectedFolderIds.isNotEmpty() || selectedFileIds.isNotEmpty()

    fun clearSelection() {
        selectedFolderIds = emptySet()
        selectedFileIds = emptySet()
    }

    fun toggleFolderSelect(id: String) {
        selectedFolderIds = if (id in selectedFolderIds) selectedFolderIds - id else selectedFolderIds + id
    }

    fun toggleFileSelect(id: String) {
        selectedFileIds = if (id in selectedFileIds) selectedFileIds - id else selectedFileIds + id
    }

    fun reload() {
        scope.launch {
            loading = true
            loadError = null
            when (section) {
                DriveSection.RECENT -> {
                    folders = emptyList()
                    repo.listRecentFiles(50)
                        .onSuccess { files = it }
                        .onFailure { loadError = it.message }
                }
                DriveSection.DRIVE -> {
                    val fRes = repo.listFolders(currentFolderId)
                    val fiRes = repo.listFiles(currentFolderId)
                    fRes.onSuccess { folders = it }.onFailure { loadError = it.message }
                    fiRes.onSuccess { files = it }.onFailure { if (loadError == null) loadError = it.message }
                }
                DriveSection.STARRED -> {
                    repo.listStarredFolders().onSuccess { folders = it }.onFailure { loadError = it.message }
                    repo.listStarredFiles().onSuccess { files = it }.onFailure { if (loadError == null) loadError = it.message }
                }
                DriveSection.TRASH -> {
                    repo.listTrashedFolders().onSuccess { folders = it }.onFailure { loadError = it.message }
                    repo.listTrashedFiles().onSuccess { files = it }.onFailure { if (loadError == null) loadError = it.message }
                }
                DriveSection.AUTOSYNC -> Unit
            }
            loading = false
            onStorageChanged()
        }
    }

    LaunchedEffect(section, currentFolderId, syncProgress.lastCompletedEpochMs, channelSyncTick) {
        clearSelection()
        reload()
    }

    val pickFilesLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            uploading = true
            uploadCancelled = false
            var done = 0
            var failMsg: String? = null
            for (uri in uris) {
                if (uploadCancelled) break
                val origName = queryFileName(context, uri) ?: "upload_${System.currentTimeMillis()}"
                val origMime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                val safeName = origName.replace(Regex("[/\\\\]"), "_")
                val rawTmp = File(context.cacheDir, "up_${System.currentTimeMillis()}_$safeName")
                val encTmp = File(context.cacheDir, "up_enc_${System.currentTimeMillis()}_$safeName.enc")
                try {
                    context.contentResolver.openInputStream(uri)?.use { i -> rawTmp.outputStream().use { o -> i.copyTo(o) } }
                    val useVault = vaultPassword.isNotBlank()
                    val fileToSend = if (useVault) {
                        withContext(Dispatchers.IO) { CryptoVault.encryptFile(rawTmp, encTmp, vaultPassword) }
                        encTmp
                    } else rawTmp
                    val finalName = if (useVault) "$origName.enc" else origName
                    val finalMime = if (useVault) "application/octet-stream" else origMime
                    val size = fileToSend.length()
                    val caption = if (currentFolderId != null) "folder:$currentFolderId | $finalName" else finalName
                    val up = tg.uploadFile(channelId, fileToSend, caption).getOrThrow()
                    repo.insertFileRecord(finalName, size, finalMime, currentFolderId, channelId.toString(), listOf(up.first)).getOrThrow()
                    done++
                } catch (e: Exception) {
                    failMsg = e.message
                } finally {
                    rawTmp.delete()
                    encTmp.delete()
                }
            }
            uploading = false
            val msg = when {
                uploadCancelled -> "Upload cancelled ($done uploaded)"
                failMsg != null && done == 0 -> "Upload failed: $failMsg"
                else -> "Uploaded $done file(s)"
            }
            Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
            reload()
        }
    }

    LaunchedEffect(triggerUpload) {
        if (triggerUpload > 0) {
            onConsumeUpload()
            kotlinx.coroutines.delay(150)
            runCatching { pickFilesLauncher.launch(arrayOf("*/*")) }
                .onFailure { Toast.makeText(context, "Cannot open file picker: ${it.message}", Toast.LENGTH_LONG).show() }
        }
    }
    LaunchedEffect(triggerNewFolder) {
        if (triggerNewFolder > 0) {
            onConsumeNewFolder()
            showCreateFolderDialog = true
        }
    }
    LaunchedEffect(triggerSendNote) {
        if (triggerSendNote > 0) {
            onConsumeSendNote()
            showSendNoteDialog = true
        }
    }

    if (showSendNoteDialog) {
        AlertDialog(
            onDismissRequest = { showSendNoteDialog = false },
            title = { Text("Send Note / Text Label", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Posts a text label to your Telegram channel and saves it in $fullPathLabel so you can easily find your uploaded media.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.Gray
                    )
                    OutlinedTextField(
                        value = noteTextInput,
                        onValueChange = { noteTextInput = it },
                        label = { Text("Note or Batch Title") },
                        minLines = 2,
                        maxLines = 5,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    val txt = noteTextInput.trim()
                    if (txt.isBlank()) return@Button
                    showSendNoteDialog = false
                    noteTextInput = ""
                    scope.launch {
                        val captionText = if (currentFolderId != null) "[$fullPathLabel]\n$txt" else txt
                        tg.sendTextMessage(channelId, captionText).onSuccess { msgId ->
                            val cleanTitle = txt.lines().first().take(40).replace(Regex("[/\\\\:*?\"<>|]"), "_").trim()
                            val fileName = "${cleanTitle.ifBlank { "Note" }}.note.txt"
                            repo.insertFileRecord(
                                name = fileName,
                                sizeBytes = txt.toByteArray().size.toLong(),
                                mimeType = "text/plain",
                                folderId = currentFolderId,
                                channelIdStr = channelId.toString(),
                                telegramMsgIds = listOf(msgId)
                            ).onSuccess {
                                Toast.makeText(context, "Note sent & saved", Toast.LENGTH_SHORT).show()
                                reload()
                            }
                        }.onFailure {
                            Toast.makeText(context, "Failed to send note: ${it.message}", Toast.LENGTH_LONG).show()
                        }
                    }
                }) { Text("Send") }
            },
            dismissButton = { TextButton(onClick = { showSendNoteDialog = false }) { Text("Cancel") } }
        )
    }

    if (showCreateFolderDialog) {
        AlertDialog(
            onDismissRequest = { showCreateFolderDialog = false },
            title = { Text("New Folder", fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = newFolderName,
                    onValueChange = { newFolderName = it },
                    label = { Text("Folder Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    val name = newFolderName.trim()
                    if (name.isBlank()) return@Button
                    showCreateFolderDialog = false
                    newFolderName = ""
                    scope.launch {
                        repo.createFolder(name, currentFolderId).onSuccess { reload() }
                            .onFailure { Toast.makeText(context, it.message, Toast.LENGTH_SHORT).show() }
                    }
                }) { Text("Create") }
            },
            dismissButton = { TextButton(onClick = { showCreateFolderDialog = false }) { Text("Cancel") } }
        )
    }

    renameTarget?.let { (isFolder, id, _) ->
        AlertDialog(
            onDismissRequest = { renameTarget = null },
            title = { Text(if (isFolder) "Rename Folder" else "Rename File", fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = renameInput,
                    onValueChange = { renameInput = it },
                    label = { Text("New Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(onClick = {
                    val updated = renameInput.trim()
                    if (updated.isBlank()) return@Button
                    renameTarget = null
                    scope.launch {
                        val res = if (isFolder) repo.renameFolder(id, updated) else repo.renameFile(id, updated)
                        res.onSuccess { reload() }
                            .onFailure { Toast.makeText(context, it.message, Toast.LENGTH_SHORT).show() }
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { renameTarget = null }) { Text("Cancel") } }
        )
    }

    if (moveTarget != null || bulkMoveActive) {
        val excludedIds = buildSet {
            moveTarget?.let { (isFolder, id, _) -> if (isFolder) add(id) }
            if (bulkMoveActive) addAll(selectedFolderIds)
        }
        val treeNodes = remember(allFoldersForMove, excludedIds) {
            buildFolderTreeNodes(allFoldersForMove, excludedIds)
        }
        val moveTitle = if (bulkMoveActive) {
            "Move ${selectedFolderIds.size + selectedFileIds.size} item(s)"
        } else {
            "Move \"${moveTarget!!.third}\""
        }

        fun executeMove(destFolderId: String?) {
            val single = moveTarget
            val isBulk = bulkMoveActive
            val fIds = selectedFolderIds.toList()
            val fileIds = selectedFileIds.toList()
            moveTarget = null
            bulkMoveActive = false
            scope.launch {
                if (isBulk) {
                    fIds.forEach { repo.moveFolder(it, destFolderId) }
                    fileIds.forEach { repo.moveFile(it, destFolderId) }
                    clearSelection()
                    Toast.makeText(context, "Moved ${fIds.size + fileIds.size} item(s)", Toast.LENGTH_SHORT).show()
                } else if (single != null) {
                    if (single.first) repo.moveFolder(single.second, destFolderId)
                    else repo.moveFile(single.second, destFolderId)
                }
                reload()
            }
        }

        AlertDialog(
            onDismissRequest = {
                moveTarget = null
                bulkMoveActive = false
            },
            title = { Text(moveTitle, fontWeight = FontWeight.Bold) },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 320.dp)) {
                    item {
                        ListItem(
                            headlineContent = { Text("My Drive (Root)", fontWeight = FontWeight.SemiBold) },
                            leadingContent = { Icon(Icons.Default.Home, contentDescription = null, tint = Color(0xFF2563EB)) },
                            modifier = Modifier.clickable { executeMove(null) }
                        )
                    }
                    items(treeNodes, key = { it.first.id }) { (dest, depth) ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { executeMove(dest.id) }
                                .padding(start = (12 + depth * 18).dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (depth > 0) {
                                Text("└─ ", color = Color.Gray, fontSize = 13.sp)
                            }
                            Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(dest.name, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = if (depth == 0) FontWeight.Medium else FontWeight.Normal)
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = {
                    moveTarget = null
                    bulkMoveActive = false
                }) { Text("Cancel") }
            }
        )
    }

    detailsTarget?.let { (title, rows) ->
        AlertDialog(
            onDismissRequest = { detailsTarget = null },
            title = { Text(title, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    rows.forEach { (k, v) ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(k, color = Color.Gray, style = MaterialTheme.typography.bodySmall)
                            Text(v, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { detailsTarget = null }) { Text("Close") } }
        )
    }

    fun downloadFile(file: DriveFile) {
        scope.launch {
            Toast.makeText(context, "Downloading ${file.name}...", Toast.LENGTH_SHORT).show()
            val res = tg.downloadMessageFile(channelId, file.telegramMsgId)
            res.onSuccess { src ->
                val downloadsDir = File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                    "TeleDrive"
                ).apply { mkdirs() }
                if (file.name.endsWith(".enc", ignoreCase = true) && vaultPassword.isNotBlank()) {
                    val outName = file.name.removeSuffix(".enc")
                    val dest = File(downloadsDir, outName)
                    runCatching {
                        withContext(Dispatchers.IO) { CryptoVault.decryptFile(src, dest, vaultPassword) }
                        Toast.makeText(context, "Decrypted & saved to Downloads/TeleDrive/$outName", Toast.LENGTH_LONG).show()
                    }.onFailure {
                        Toast.makeText(context, "Decrypt failed: ${it.message}", Toast.LENGTH_LONG).show()
                    }
                } else {
                    val dest = File(downloadsDir, file.name)
                    src.copyTo(dest, overwrite = true)
                    Toast.makeText(context, "Saved to Downloads/TeleDrive/${file.name}", Toast.LENGTH_LONG).show()
                }
            }.onFailure {
                Toast.makeText(context, "Download failed: ${it.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    previewFile?.let { target ->
        InAppPreviewDialog(
            file = target,
            tg = tg,
            channelId = channelId,
            vaultPassword = vaultPassword,
            onDownload = { downloadFile(target) },
            onDismiss = { previewFile = null }
        )
    }

    val filteredFolders = remember(folders, searchQuery, sortOption) {
        val base = if (searchQuery.isBlank()) folders else folders.filter { it.name.contains(searchQuery.trim(), ignoreCase = true) }
        when (sortOption) {
            SortOption.NAME_ASC -> base.sortedBy { it.name.lowercase() }
            SortOption.NAME_DESC -> base.sortedByDescending { it.name.lowercase() }
            SortOption.DATE_ASC -> base.sortedBy { it.createdAt }
            else -> base.sortedByDescending { it.createdAt }
        }
    }
    val filteredFiles = remember(files, searchQuery, sortOption) {
        val base = if (searchQuery.isBlank()) files else files.filter { it.name.contains(searchQuery.trim(), ignoreCase = true) }
        when (sortOption) {
            SortOption.NAME_ASC -> base.sortedBy { it.name.lowercase() }
            SortOption.NAME_DESC -> base.sortedByDescending { it.name.lowercase() }
            SortOption.DATE_ASC -> base.sortedBy { it.createdAt }
            SortOption.DATE_DESC -> base.sortedByDescending { it.createdAt }
            SortOption.SIZE_DESC -> base.sortedByDescending { it.sizeBytes }
            SortOption.SIZE_ASC -> base.sortedBy { it.sizeBytes }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp)) {
        // Live Sync Progress Banner inside My Drive Top Bar (with Cancel button)
        if (syncProgress.isSyncing) {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFFEFF6FF)),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            Text(
                                if (syncProgress.totalCount > 0)
                                    "${syncProgress.currentFile} • ${syncProgress.doneCount}/${syncProgress.totalCount}${if (syncProgress.etaText.isNotBlank()) " • ${syncProgress.etaText}" else " (${syncProgress.remainingCount} left)"}"
                                else syncProgress.currentFile,
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        TextButton(
                            onClick = { SyncPrefs(context).cancelSync(context) },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Text("Cancel", color = Color(0xFFDC2626), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    if (syncProgress.totalCount > 0) {
                        LinearProgressIndicator(
                            progress = { (syncProgress.doneCount.toFloat() / syncProgress.totalCount.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(3.dp))
                        )
                    } else {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(3.dp)))
                    }
                }
            }
        }

        if (uploading) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                LinearProgressIndicator(modifier = Modifier.weight(1f))
                TextButton(onClick = { uploadCancelled = true }) {
                    Text("Cancel", color = Color(0xFFDC2626), style = MaterialTheme.typography.labelSmall)
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Scrollable Clickable Breadcrumb Path
            if (section == DriveSection.DRIVE) {
                LazyRow(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    item {
                        Text(
                            "My Drive",
                            fontWeight = if (folderStack.isEmpty()) FontWeight.Bold else FontWeight.Medium,
                            color = if (folderStack.isEmpty()) Color(0xFF0F172A) else Color(0xFF2563EB),
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { folderStack = emptyList() }
                                .padding(horizontal = 4.dp, vertical = 6.dp)
                        )
                    }
                    itemsIndexed(folderStack) { idx, (_, name) ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(" › ", color = Color.Gray, fontWeight = FontWeight.Bold)
                            val isLast = idx == folderStack.lastIndex
                            Text(
                                name,
                                fontWeight = if (isLast) FontWeight.Bold else FontWeight.Medium,
                                color = if (isLast) Color(0xFF0F172A) else Color(0xFF2563EB),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable { folderStack = folderStack.take(idx + 1) }
                                    .padding(horizontal = 4.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            } else {
                Text(
                    when (section) {
                        DriveSection.RECENT -> "Recent"
                        DriveSection.STARRED -> "Starred"
                        DriveSection.TRASH -> "Trash"
                        else -> "My Drive"
                    },
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (section == DriveSection.TRASH && (filteredFolders.isNotEmpty() || filteredFiles.isNotEmpty())) {
                    TextButton(onClick = {
                        scope.launch {
                            val msgIds = filteredFiles.map { it.telegramMsgId }.filter { it > 0L }
                            if (msgIds.isNotEmpty()) tg.deleteMessages(channelId, msgIds)
                            filteredFolders.forEach { repo.deleteForeverFolder(it.id) }
                            filteredFiles.forEach { repo.deleteForeverFile(it.id) }
                            Toast.makeText(context, "Trash emptied", Toast.LENGTH_SHORT).show()
                            reload()
                        }
                    }) {
                        Text("Empty", color = Color(0xFFDC2626), style = MaterialTheme.typography.labelMedium)
                    }
                }
                Box {
                    IconButton(onClick = { showSortMenu = true }) {
                        Icon(Icons.Default.Sort, contentDescription = "Sort")
                    }
                    DropdownMenu(expanded = showSortMenu, onDismissRequest = { showSortMenu = false }) {
                        SortOption.entries.forEach { opt ->
                            DropdownMenuItem(
                                text = { Text(opt.label, fontWeight = if (sortOption == opt) FontWeight.Bold else FontWeight.Normal) },
                                onClick = { sortOption = opt; showSortMenu = false }
                            )
                        }
                    }
                }
                IconButton(onClick = {
                    if (isSelecting) clearSelection()
                    else {
                        selectedFolderIds = filteredFolders.map { it.id }.toSet()
                        selectedFileIds = filteredFiles.map { it.id }.toSet()
                    }
                }) {
                    Icon(Icons.Default.Checklist, contentDescription = "Select items", tint = if (isSelecting) Color(0xFF2563EB) else LocalContentColor.current)
                }
                IconButton(onClick = { isGridView = !isGridView }) {
                    Icon(
                        if (isGridView) Icons.Default.ViewList else Icons.Default.GridView,
                        contentDescription = "Toggle View"
                    )
                }
            }
        }

        // Bulk Action Bar when items are selected
        if (isSelecting) {
            Surface(
                color = Color(0xFFDBEAFE),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { clearSelection() }, modifier = Modifier.size(34.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Clear selection", modifier = Modifier.size(18.dp))
                        }
                        Text(
                            "${selectedFolderIds.size + selectedFileIds.size} selected",
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (section != DriveSection.TRASH) {
                            if (selectedFileIds.isNotEmpty()) {
                                IconButton(
                                    onClick = {
                                        val targets = files.filter { it.id in selectedFileIds }
                                        clearSelection()
                                        scope.launch {
                                            Toast.makeText(context, "Downloading ${targets.size} file(s)...", Toast.LENGTH_SHORT).show()
                                            var ok = 0
                                            val downloadsDir = File(
                                                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                                                "TeleDrive"
                                            ).apply { mkdirs() }
                                            for (f in targets) {
                                                tg.downloadMessageFile(channelId, f.telegramMsgId).onSuccess { src ->
                                                    src.copyTo(File(downloadsDir, f.name), overwrite = true)
                                                    ok++
                                                }
                                            }
                                            Toast.makeText(context, "Downloaded $ok/${targets.size} file(s) to Downloads/TeleDrive", Toast.LENGTH_LONG).show()
                                        }
                                    },
                                    modifier = Modifier.size(36.dp)
                                ) { Icon(Icons.Default.Download, contentDescription = "Download selected", modifier = Modifier.size(19.dp)) }
                            }
                            IconButton(
                                onClick = {
                                    val fIds = selectedFolderIds.toList()
                                    val fiIds = selectedFileIds.toList()
                                    clearSelection()
                                    scope.launch {
                                        fIds.forEach { repo.starFolder(it, true) }
                                        fiIds.forEach { repo.starFile(it, true) }
                                        reload()
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) { Icon(Icons.Default.Star, contentDescription = "Star selected", modifier = Modifier.size(19.dp)) }
                            IconButton(
                                onClick = {
                                    scope.launch {
                                        repo.listAllFolders().onSuccess { allFoldersForMove = it }
                                        bulkMoveActive = true
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) { Icon(Icons.Default.DriveFileMove, contentDescription = "Move selected", modifier = Modifier.size(19.dp)) }
                            IconButton(
                                onClick = {
                                    val fIds = selectedFolderIds.toList()
                                    val fiIds = selectedFileIds.toList()
                                    clearSelection()
                                    scope.launch {
                                        fIds.forEach { repo.trashFolder(it, true) }
                                        fiIds.forEach { repo.trashFile(it, true) }
                                        reload()
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) { Icon(Icons.Default.Delete, contentDescription = "Delete selected", tint = Color(0xFFDC2626), modifier = Modifier.size(19.dp)) }
                        } else {
                            IconButton(
                                onClick = {
                                    val fIds = selectedFolderIds.toList()
                                    val fiIds = selectedFileIds.toList()
                                    clearSelection()
                                    scope.launch {
                                        fIds.forEach { repo.trashFolder(it, false) }
                                        fiIds.forEach { repo.trashFile(it, false) }
                                        reload()
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) { Icon(Icons.Default.RestoreFromTrash, contentDescription = "Restore selected", modifier = Modifier.size(19.dp)) }
                            IconButton(
                                onClick = {
                                    val fIds = selectedFolderIds.toList()
                                    val fiIds = selectedFileIds.toList()
                                    val msgIds = files.filter { it.id in fiIds }.map { it.telegramMsgId }.filter { it > 0L }
                                    clearSelection()
                                    scope.launch {
                                        if (msgIds.isNotEmpty()) tg.deleteMessages(channelId, msgIds)
                                        fIds.forEach { repo.deleteForeverFolder(it) }
                                        fiIds.forEach { repo.deleteForeverFile(it) }
                                        reload()
                                    }
                                },
                                modifier = Modifier.size(36.dp)
                            ) { Icon(Icons.Default.DeleteForever, contentDescription = "Delete forever", tint = Color(0xFFDC2626), modifier = Modifier.size(19.dp)) }
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(6.dp))

        if (loadError != null) {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
            ) {
                Row(
                    modifier = Modifier.padding(12.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        loadError!!,
                        color = Color(0xFF991B1B),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f)
                    )
                    TextButton(onClick = { reload() }) { Text("Retry") }
                }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (filteredFolders.isEmpty() && filteredFiles.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    when (section) {
                        DriveSection.TRASH -> "Trash is empty."
                        DriveSection.STARRED -> "No starred items yet."
                        else -> "This folder is empty. Tap + to upload or create a folder."
                    },
                    color = Color.Gray
                )
            }
        } else if (isGridView) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 152.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 84.dp)
            ) {
                items(filteredFolders, key = { "f_${it.id}" }) { folder ->
                    var menuOpen by remember { mutableStateOf(false) }
                    val isSelected = folder.id in selectedFolderIds
                    Card(
                        border = if (isSelected) BorderStroke(2.dp, Color(0xFF2563EB)) else null,
                        modifier = Modifier
                            .fillMaxWidth()
                            .combinedClickable(
                                onClick = {
                                    if (isSelecting) toggleFolderSelect(folder.id)
                                    else if (section == DriveSection.DRIVE) folderStack = folderStack + (folder.id to folder.name)
                                },
                                onLongClick = { toggleFolderSelect(folder.id) }
                            ),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp).fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(
                                    if (isSelected) Icons.Default.CheckCircle else Icons.Default.Folder,
                                    contentDescription = null,
                                    tint = if (isSelected) Color(0xFF2563EB) else Color(0xFFF59E0B)
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(folder.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Box {
                                IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Options", modifier = Modifier.size(18.dp))
                                }
                                ItemActionMenu(
                                    expanded = menuOpen,
                                    isFolder = true,
                                    isStarred = folder.isStarred,
                                    isTrash = section == DriveSection.TRASH,
                                    onDismiss = { menuOpen = false },
                                    onDownload = null,
                                    onStarToggle = {
                                        scope.launch { repo.starFolder(folder.id, !folder.isStarred).onSuccess { reload() } }
                                    },
                                    onRename = {
                                        renameInput = folder.name
                                        renameTarget = Triple(true, folder.id, folder.name)
                                    },
                                    onMove = {
                                        scope.launch {
                                            repo.listAllFolders().onSuccess { allFoldersForMove = it }
                                            moveTarget = Triple(true, folder.id, folder.name)
                                        }
                                    },
                                    onTrashOrRestore = {
                                        scope.launch { repo.trashFolder(folder.id, section != DriveSection.TRASH).onSuccess { reload() } }
                                    },
                                    onDeleteForever = {
                                        scope.launch { repo.deleteForeverFolder(folder.id).onSuccess { reload() } }
                                    },
                                    onDetails = {
                                        detailsTarget = folder.name to listOf("Type" to "Folder", "Created" to folder.createdAt.take(10))
                                    }
                                )
                            }
                        }
                    }
                }

                items(filteredFiles, key = { "file_${it.id}" }) { file ->
                    var menuOpen by remember { mutableStateOf(false) }
                    val isSelected = file.id in selectedFileIds
                    Card(
                        border = if (isSelected) BorderStroke(2.dp, Color(0xFF2563EB)) else null,
                        modifier = Modifier
                            .fillMaxWidth()
                            .combinedClickable(
                                onClick = {
                                    if (isSelecting) toggleFileSelect(file.id)
                                    else previewFile = file
                                },
                                onLongClick = { toggleFileSelect(file.id) }
                            ),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Column {
                            FileThumbnail(
                                file = file,
                                tg = tg,
                                channelId = channelId,
                                modifier = Modifier.fillMaxWidth().height(110.dp).clip(RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp))
                            )
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp).fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(file.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
                                    Text(formatBytes(file.sizeBytes), style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                                }
                                Box {
                                    IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(28.dp)) {
                                        Icon(Icons.Default.MoreVert, contentDescription = "Options", modifier = Modifier.size(18.dp))
                                    }
                                    ItemActionMenu(
                                        expanded = menuOpen,
                                        isFolder = false,
                                        isStarred = file.isStarred,
                                        isTrash = section == DriveSection.TRASH,
                                        onDismiss = { menuOpen = false },
                                        onDownload = { downloadFile(file) },
                                        onStarToggle = {
                                            scope.launch { repo.starFile(file.id, !file.isStarred).onSuccess { reload() } }
                                        },
                                        onRename = {
                                            renameInput = file.name
                                            renameTarget = Triple(false, file.id, file.name)
                                        },
                                        onMove = {
                                            scope.launch {
                                                repo.listAllFolders().onSuccess { allFoldersForMove = it }
                                                moveTarget = Triple(false, file.id, file.name)
                                            }
                                        },
                                        onTrashOrRestore = {
                                            scope.launch { repo.trashFile(file.id, section != DriveSection.TRASH).onSuccess { reload() } }
                                        },
                                        onDeleteForever = {
                                            scope.launch {
                                                if (file.telegramMsgId > 0L) tg.deleteMessages(channelId, listOf(file.telegramMsgId))
                                                repo.deleteForeverFile(file.id).onSuccess { reload() }
                                            }
                                        },
                                        onDetails = {
                                            detailsTarget = file.name to listOf(
                                                "Size" to formatBytes(file.sizeBytes),
                                                "Type" to file.mimeType,
                                                "Uploaded" to file.createdAt.take(10)
                                            )
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 84.dp)
            ) {
                items(filteredFolders, key = { "lf_${it.id}" }) { folder ->
                    var menuOpen by remember { mutableStateOf(false) }
                    val isSelected = folder.id in selectedFolderIds
                    Card(
                        border = if (isSelected) BorderStroke(2.dp, Color(0xFF2563EB)) else null,
                        modifier = Modifier
                            .fillMaxWidth()
                            .combinedClickable(
                                onClick = {
                                    if (isSelecting) toggleFolderSelect(folder.id)
                                    else if (section == DriveSection.DRIVE) folderStack = folderStack + (folder.id to folder.name)
                                },
                                onLongClick = { toggleFolderSelect(folder.id) }
                            ),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp).fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(
                                    if (isSelected) Icons.Default.CheckCircle else Icons.Default.Folder,
                                    contentDescription = null,
                                    tint = if (isSelected) Color(0xFF2563EB) else Color(0xFFF59E0B)
                                )
                                Spacer(Modifier.width(12.dp))
                                Text(folder.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Box {
                                IconButton(onClick = { menuOpen = true }) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Options")
                                }
                                ItemActionMenu(
                                    expanded = menuOpen,
                                    isFolder = true,
                                    isStarred = folder.isStarred,
                                    isTrash = section == DriveSection.TRASH,
                                    onDismiss = { menuOpen = false },
                                    onDownload = null,
                                    onStarToggle = {
                                        scope.launch { repo.starFolder(folder.id, !folder.isStarred).onSuccess { reload() } }
                                    },
                                    onRename = {
                                        renameInput = folder.name
                                        renameTarget = Triple(true, folder.id, folder.name)
                                    },
                                    onMove = {
                                        scope.launch {
                                            repo.listAllFolders().onSuccess { allFoldersForMove = it }
                                            moveTarget = Triple(true, folder.id, folder.name)
                                        }
                                    },
                                    onTrashOrRestore = {
                                        scope.launch { repo.trashFolder(folder.id, section != DriveSection.TRASH).onSuccess { reload() } }
                                    },
                                    onDeleteForever = {
                                        scope.launch { repo.deleteForeverFolder(folder.id).onSuccess { reload() } }
                                    },
                                    onDetails = {
                                        detailsTarget = folder.name to listOf("Type" to "Folder", "Created" to folder.createdAt.take(10))
                                    }
                                )
                            }
                        }
                    }
                }

                items(filteredFiles, key = { "lfile_${it.id}" }) { file ->
                    var menuOpen by remember { mutableStateOf(false) }
                    val isSelected = file.id in selectedFileIds
                    Card(
                        border = if (isSelected) BorderStroke(2.dp, Color(0xFF2563EB)) else null,
                        modifier = Modifier
                            .fillMaxWidth()
                            .combinedClickable(
                                onClick = {
                                    if (isSelecting) toggleFileSelect(file.id)
                                    else previewFile = file
                                },
                                onLongClick = { toggleFileSelect(file.id) }
                            ),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp).fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                FileThumbnail(
                                    file = file,
                                    tg = tg,
                                    channelId = channelId,
                                    modifier = Modifier.size(44.dp).clip(RoundedCornerShape(8.dp))
                                )
                                Spacer(Modifier.width(12.dp))
                                Column {
                                    Text(file.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(formatBytes(file.sizeBytes), style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                                }
                            }
                            Box {
                                IconButton(onClick = { menuOpen = true }) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Options")
                                }
                                ItemActionMenu(
                                    expanded = menuOpen,
                                    isFolder = false,
                                    isStarred = file.isStarred,
                                    isTrash = section == DriveSection.TRASH,
                                    onDismiss = { menuOpen = false },
                                    onDownload = { downloadFile(file) },
                                    onStarToggle = {
                                        scope.launch { repo.starFile(file.id, !file.isStarred).onSuccess { reload() } }
                                    },
                                    onRename = {
                                        renameInput = file.name
                                        renameTarget = Triple(false, file.id, file.name)
                                    },
                                    onMove = {
                                        scope.launch {
                                            repo.listAllFolders().onSuccess { allFoldersForMove = it }
                                            moveTarget = Triple(false, file.id, file.name)
                                        }
                                    },
                                    onTrashOrRestore = {
                                        scope.launch { repo.trashFile(file.id, section != DriveSection.TRASH).onSuccess { reload() } }
                                    },
                                    onDeleteForever = {
                                        scope.launch { repo.deleteForeverFile(file.id).onSuccess { reload() } }
                                    },
                                    onDetails = {
                                        detailsTarget = file.name to listOf(
                                            "Size" to formatBytes(file.sizeBytes),
                                            "Type" to file.mimeType,
                                            "Uploaded" to file.createdAt.take(10)
                                        )
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ItemActionMenu(
    expanded: Boolean,
    isFolder: Boolean,
    isStarred: Boolean,
    isTrash: Boolean,
    onDismiss: () -> Unit,
    onDownload: (() -> Unit)?,
    onStarToggle: () -> Unit,
    onRename: () -> Unit,
    onMove: () -> Unit,
    onTrashOrRestore: () -> Unit,
    onDeleteForever: () -> Unit,
    onDetails: () -> Unit
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        if (!isTrash) {
            if (!isFolder && onDownload != null) {
                DropdownMenuItem(text = { Text("Download") }, leadingIcon = { Icon(Icons.Default.Download, null) }, onClick = { onDismiss(); onDownload() })
            }
            DropdownMenuItem(
                text = { Text(if (isStarred) "Remove Star" else "Add to Starred") },
                leadingIcon = { Icon(Icons.Default.Star, null, tint = if (isStarred) Color(0xFFF59E0B) else LocalContentColor.current) },
                onClick = { onDismiss(); onStarToggle() }
            )
            DropdownMenuItem(text = { Text("Rename") }, leadingIcon = { Icon(Icons.Default.Edit, null) }, onClick = { onDismiss(); onRename() })
            DropdownMenuItem(text = { Text("Move") }, leadingIcon = { Icon(Icons.Default.DriveFileMove, null) }, onClick = { onDismiss(); onMove() })
            DropdownMenuItem(text = { Text("Details") }, leadingIcon = { Icon(Icons.Default.Info, null) }, onClick = { onDismiss(); onDetails() })
            DropdownMenuItem(text = { Text("Move to Trash", color = Color.Red) }, leadingIcon = { Icon(Icons.Default.Delete, null, tint = Color.Red) }, onClick = { onDismiss(); onTrashOrRestore() })
        } else {
            DropdownMenuItem(text = { Text("Restore") }, leadingIcon = { Icon(Icons.Default.RestoreFromTrash, null) }, onClick = { onDismiss(); onTrashOrRestore() })
            DropdownMenuItem(text = { Text("Delete Forever", color = Color.Red) }, leadingIcon = { Icon(Icons.Default.DeleteForever, null, tint = Color.Red) }, onClick = { onDismiss(); onDeleteForever() })
        }
    }
}

@Composable
fun AutoSyncScreen(
    repo: SupabaseRepo,
    tg: TelegramService,
    channelId: Long,
    appTitle: String,
    syncProgress: SyncProgressState,
    onAppTitleChange: (String) -> Unit,
    onSwitchChannel: () -> Unit,
    onCheckUpdates: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val syncPrefs = remember { SyncPrefs(context) }

    var enabled by remember { mutableStateOf(syncPrefs.autoSyncEnabled) }
    var wifiOnly by remember { mutableStateOf(syncPrefs.wifiOnly) }
    var chargingOnly by remember { mutableStateOf(syncPrefs.chargingOnly) }
    var syncSubfolders by remember { mutableStateOf(syncPrefs.syncSubfolders) }
    var scheduleMode by remember { mutableStateOf(syncPrefs.scheduleMode) }
    var dailyHour by remember { mutableIntStateOf(syncPrefs.dailyHour) }
    var dailyMinute by remember { mutableIntStateOf(syncPrefs.dailyMinute) }
    var customMinutesInput by remember { mutableStateOf(syncPrefs.customIntervalMinutes.toString()) }
    var folders by remember { mutableStateOf(syncPrefs.getFolders()) }
    var lastStatus by remember { mutableStateOf(syncPrefs.lastSyncStatus) }
    var folderStatsMap by remember { mutableStateOf<Map<String, FolderPendingStats>>(emptyMap()) }
    var schedLabel by remember { mutableStateOf("Schedule: Checking...") }
    var refreshTick by remember { mutableIntStateOf(0) }

    LaunchedEffect(folders, syncSubfolders, syncProgress.lastCompletedEpochMs, refreshTick, enabled, wifiOnly, chargingOnly, scheduleMode, dailyHour, dailyMinute) {
        lastStatus = syncPrefs.lastSyncStatus
        val (computed, sched) = withContext(Dispatchers.IO) {
            val map = folders.associate { it.treeUri to syncPrefs.countPendingForFolder(context, it) }
            val label = syncPrefs.getScheduledStateLabel(context)
            map to label
        }
        folderStatsMap = computed
        schedLabel = sched
    }

    val folderPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        runCatching { context.contentResolver.takePersistableUriPermission(uri, flags) }
            .onFailure {
                runCatching { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            }
        val doc = DocumentFile.fromTreeUri(context, uri)
        val name = doc?.name ?: uri.lastPathSegment ?: "Phone Folder"
        scope.launch {
            val remote = repo.findOrCreateFolder(name, null).getOrNull()
            val updated = folders.filterNot { it.treeUri == uri.toString() } + SyncFolderMapping(
                treeUri = uri.toString(),
                displayName = name,
                remoteFolderId = remote?.id
            )
            folders = updated
            syncPrefs.saveFolders(updated)
            syncPrefs.applySchedule(context)
            Toast.makeText(context, "Synced folder \"$name\" linked to Drive/$name", Toast.LENGTH_SHORT).show()
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(16.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Background Auto-Sync", fontWeight = FontWeight.Bold)
                        Text("Automatically upload new files from selected folders", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                    }
                    Switch(
                        checked = enabled,
                        onCheckedChange = {
                            enabled = it
                            syncPrefs.autoSyncEnabled = it
                            syncPrefs.applySchedule(context)
                        }
                    )
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Network & Power Rules", fontWeight = FontWeight.Bold)
                    Text("Upload Network", fontWeight = FontWeight.Medium)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                wifiOnly = true
                                syncPrefs.wifiOnly = true
                                syncPrefs.applySchedule(context)
                            },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(10.dp),
                            colors = if (wifiOnly) ButtonDefaults.outlinedButtonColors(containerColor = Color(0xFFDBEAFE), contentColor = Color(0xFF1D4ED8)) else ButtonDefaults.outlinedButtonColors()
                        ) {
                            Text("Wi-Fi Only", fontWeight = if (wifiOnly) FontWeight.Bold else FontWeight.Normal)
                        }
                        OutlinedButton(
                            onClick = {
                                wifiOnly = false
                                syncPrefs.wifiOnly = false
                                syncPrefs.applySchedule(context)
                            },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(10.dp),
                            colors = if (!wifiOnly) ButtonDefaults.outlinedButtonColors(containerColor = Color(0xFFDBEAFE), contentColor = Color(0xFF1D4ED8)) else ButtonDefaults.outlinedButtonColors()
                        ) {
                            Text("Wi-Fi + Data", fontWeight = if (!wifiOnly) FontWeight.Bold else FontWeight.Normal)
                        }
                    }
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Only While Charging", fontWeight = FontWeight.Medium)
                            Text("Pause auto-sync when on battery", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        }
                        Switch(
                            checked = chargingOnly,
                            onCheckedChange = {
                                chargingOnly = it
                                syncPrefs.chargingOnly = it
                                syncPrefs.applySchedule(context)
                            }
                        )
                    }
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Sync Subfolders", fontWeight = FontWeight.Medium)
                            Text("Preserve nested subfolders in TeleDrive", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        }
                        Switch(
                            checked = syncSubfolders,
                            onCheckedChange = {
                                syncSubfolders = it
                                syncPrefs.syncSubfolders = it
                            }
                        )
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Sync Schedule & Time", fontWeight = FontWeight.Bold)
                    SyncScheduleMode.entries.forEach { mode ->
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable {
                                scheduleMode = mode
                                syncPrefs.scheduleMode = mode
                                syncPrefs.applySchedule(context)
                            },
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(
                                selected = scheduleMode == mode,
                                onClick = {
                                    scheduleMode = mode
                                    syncPrefs.scheduleMode = mode
                                    syncPrefs.applySchedule(context)
                                }
                            )
                            Text(mode.label)
                        }
                    }

                    if (scheduleMode == SyncScheduleMode.CUSTOM_MINUTES) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedTextField(
                                value = customMinutesInput,
                                onValueChange = { txt -> customMinutesInput = txt.filter { it.isDigit() } },
                                label = { Text("Minutes (min 15)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f)
                            )
                            Button(onClick = {
                                val mins = (customMinutesInput.toIntOrNull() ?: 30).coerceIn(15, 10080)
                                customMinutesInput = mins.toString()
                                syncPrefs.customIntervalMinutes = mins
                                syncPrefs.applySchedule(context)
                                Toast.makeText(context, "Sync interval set to every $mins min", Toast.LENGTH_SHORT).show()
                            }) {
                                Text("Apply")
                            }
                        }
                    }

                    if (scheduleMode == SyncScheduleMode.DAILY_TIME) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Daily Sync Time:", fontWeight = FontWeight.Medium)
                            OutlinedButton(onClick = {
                                TimePickerDialog(
                                    context,
                                    { _, h, m ->
                                        dailyHour = h
                                        dailyMinute = m
                                        syncPrefs.dailyHour = h
                                        syncPrefs.dailyMinute = m
                                        syncPrefs.applySchedule(context)
                                    },
                                    dailyHour,
                                    dailyMinute,
                                    false
                                ).show()
                            }) {
                                Icon(Icons.Default.Schedule, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(String.format(Locale.getDefault(), "%02d:%02d", dailyHour, dailyMinute))
                            }
                        }
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Synced Phone Folders", fontWeight = FontWeight.Bold)
                        Button(
                            onClick = {
                                runCatching { folderPicker.launch(null) }
                                    .onFailure { Toast.makeText(context, "Cannot open folder picker: ${it.message}", Toast.LENGTH_LONG).show() }
                            },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Default.CreateNewFolder, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Add Folder")
                        }
                    }
                    if (folders.isEmpty()) {
                        Text("No phone folders added yet (e.g., Camera, Documents).", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                    } else {
                        folders.forEach { folder ->
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (folder.mirrorDeletions) Color(0xFFFEF2F2) else Color(0xFFF8FAFC),
                                border = BorderStroke(
                                    1.dp,
                                    if (folder.mirrorDeletions) Color(0xFFFECACA) else Color(0xFFE2E8F0)
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                            Icon(
                                                Icons.Default.Folder,
                                                contentDescription = null,
                                                tint = if (folder.mirrorDeletions) Color(0xFFDC2626) else Color(0xFFF59E0B)
                                            )
                                            Spacer(Modifier.width(8.dp))
                                            Column {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    Text(folder.displayName, fontWeight = FontWeight.SemiBold)
                                                    Surface(
                                                        shape = RoundedCornerShape(6.dp),
                                                        color = if (folder.mirrorDeletions) Color(0xFFFEE2E2) else Color(0xFFDBEAFE)
                                                    ) {
                                                        Text(
                                                            if (folder.mirrorDeletions) "Mirror (2-Way)" else "1-Way Backup",
                                                            fontSize = 10.sp,
                                                            fontWeight = FontWeight.Bold,
                                                            color = if (folder.mirrorDeletions) Color(0xFFB91C1C) else Color(0xFF1D4ED8),
                                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                                        )
                                                    }
                                                    if (folder.autoDownload) {
                                                        Surface(
                                                            shape = RoundedCornerShape(6.dp),
                                                            color = Color(0xFFD1FAE5)
                                                        ) {
                                                            Text(
                                                                "Auto-DL",
                                                                fontSize = 10.sp,
                                                                fontWeight = FontWeight.Bold,
                                                                color = Color(0xFF047857),
                                                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                                            )
                                                        }
                                                    }
                                                }
                                                val st = folderStatsMap[folder.treeUri]
                                                val statText = if (st == null) {
                                                    "Scanning..."
                                                } else if (st.pendingFiles > 0) {
                                                    "${st.syncedFiles} synced • ${st.pendingFiles} pending (${formatBytes(st.pendingBytes)})"
                                                } else {
                                                    "All ${st.totalFiles} file(s) synced ✓"
                                                }
                                                Text(
                                                    "Drive/${folder.displayName} • $statText",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = if (st != null && st.pendingFiles > 0) Color(0xFF2563EB) else Color.Gray
                                                )
                                            }
                                        }
                                        IconButton(onClick = {
                                            val updated = folders.filterNot { it.treeUri == folder.treeUri }
                                            folders = updated
                                            syncPrefs.saveFolders(updated)
                                            syncPrefs.applySchedule(context)
                                        }) {
                                            Icon(Icons.Default.Delete, contentDescription = "Remove")
                                        }
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            if (folder.mirrorDeletions) "Deletes on phone also delete from Telegram & Drive"
                                            else "Safe backup: deleted phone files stay in Cloud",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (folder.mirrorDeletions) Color(0xFFB91C1C) else Color.Gray,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Switch(
                                            checked = folder.mirrorDeletions,
                                            onCheckedChange = { isMirror ->
                                                val updated = folders.map {
                                                    if (it.treeUri == folder.treeUri) it.copy(mirrorDeletions = isMirror) else it
                                                }
                                                folders = updated
                                                syncPrefs.saveFolders(updated)
                                            }
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            if (folder.autoDownload) "Auto-Download ON: new cloud files save to phone"
                                            else "Auto-Download OFF: cloud files stay online only",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (folder.autoDownload) Color(0xFF047857) else Color.Gray,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Switch(
                                            checked = folder.autoDownload,
                                            onCheckedChange = { isAutoDl ->
                                                val updated = folders.map {
                                                    if (it.treeUri == folder.treeUri) it.copy(autoDownload = isAutoDl) else it
                                                }
                                                folders = updated
                                                syncPrefs.saveFolders(updated)
                                            }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Last Sync Status", fontWeight = FontWeight.Bold)
                    if (syncProgress.isSyncing) {
                        Text(
                            if (syncProgress.totalCount > 0)
                                "Syncing ${syncProgress.currentFile} (${syncProgress.doneCount}/${syncProgress.totalCount} done • ${syncProgress.remainingCount} left)"
                            else syncProgress.currentFile,
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF2563EB),
                            fontWeight = FontWeight.Medium
                        )
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    } else {
                        val totalPending = folderStatsMap.values.sumOf { it.pendingFiles }
                        val totalPendingBytes = folderStatsMap.values.sumOf { it.pendingBytes }
                        Text(
                            if (totalPending > 0) "$totalPending new file(s) remaining (${formatBytes(totalPendingBytes)})"
                            else "All folders synced ✓",
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.SemiBold,
                            color = if (totalPending > 0) Color(0xFF2563EB) else Color(0xFF059669)
                        )
                        Text(lastStatus, style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        Text(schedLabel, style = MaterialTheme.typography.labelSmall, color = Color.Gray)
                        if (wifiOnly || chargingOnly) {
                            val hints = buildList {
                                if (wifiOnly) add("Wi-Fi Only is ON")
                                if (chargingOnly) add("Only While Charging is ON")
                            }.joinToString(" • ")
                            Text(
                                "Constraint active: $hints",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFFD97706)
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = {
                                syncPrefs.triggerSyncNow(context)
                                Toast.makeText(context, "Sync started — watch progress in My Drive", Toast.LENGTH_SHORT).show()
                            },
                            enabled = !syncProgress.isSyncing,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (syncProgress.isSyncing) "Syncing..." else "Sync Now")
                        }
                        if (syncProgress.isSyncing) {
                            OutlinedButton(
                                onClick = { syncPrefs.cancelSync(context) },
                                shape = RoundedCornerShape(10.dp)
                            ) {
                                Text("Cancel", color = Color(0xFFDC2626))
                            }
                        } else {
                            OutlinedButton(
                                onClick = { refreshTick++ },
                                shape = RoundedCornerShape(10.dp)
                            ) {
                                Text("Refresh")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun BiometricLockScreen(appTitle: String, onUnlocked: () -> Unit) {
    val context = LocalContext.current
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun promptAuth() {
        val activity = context as? FragmentActivity ?: run { onUnlocked(); return }
        val manager = BiometricManager.from(activity)
        val canAuth = manager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            onUnlocked()
            return
        }
        val prompt = BiometricPrompt(
            activity,
            ContextCompat.getMainExecutor(activity),
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    onUnlocked()
                }
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    errorMsg = errString.toString()
                }
            }
        )
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock $appTitle")
            .setSubtitle("Verify your fingerprint or device PIN to access your private drive")
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
            )
            .build()
        prompt.authenticate(info)
    }

    LaunchedEffect(Unit) { promptAuth() }

    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(Icons.Default.Fingerprint, contentDescription = null, tint = Color(0xFF2563EB), modifier = Modifier.size(64.dp))
            Spacer(Modifier.height(14.dp))
            Text("$appTitle Locked", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            errorMsg?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            }
            Spacer(Modifier.height(18.dp))
            Button(onClick = { promptAuth() }, shape = RoundedCornerShape(12.dp)) {
                Text("Unlock Now")
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InAppPreviewDialog(
    file: DriveFile,
    tg: TelegramService,
    channelId: Long,
    vaultPassword: String,
    onDownload: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var loading by remember { mutableStateOf(true) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var readyFile by remember { mutableStateOf<File?>(null) }
    var imageBitmap by remember { mutableStateOf<ImageBitmap?>(null) }
    var textContent by remember { mutableStateOf<String?>(null) }

    val displayName = remember(file.name) {
        if (file.name.endsWith(".enc", ignoreCase = true)) file.name.removeSuffix(".enc") else file.name
    }
    val lower = displayName.lowercase()
    val isImage = file.mimeType.startsWith("image/") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp") || lower.endsWith(".gif")
    val isVideo = file.mimeType.startsWith("video/") || lower.endsWith(".mp4") || lower.endsWith(".mkv") || lower.endsWith(".webm")
    val isAudio = file.mimeType.startsWith("audio/") || lower.endsWith(".mp3") || lower.endsWith(".wav") || lower.endsWith(".m4a")
    val isText = file.mimeType.startsWith("text/") || lower.endsWith(".txt") || lower.endsWith(".json") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".log") || lower.endsWith(".xml")

    LaunchedEffect(file.id) {
        loading = true
        errorMsg = null
        val dl = tg.downloadMessageFile(channelId, file.telegramMsgId)
        dl.onSuccess { raw ->
            try {
                val usable = if (file.name.endsWith(".enc", ignoreCase = true)) {
                    if (vaultPassword.isBlank()) throw IllegalStateException("Encrypted file — set Vault Password in Profile to preview.")
                    val dec = File(context.cacheDir, "prev_${System.currentTimeMillis()}_$displayName")
                    withContext(Dispatchers.IO) { CryptoVault.decryptFile(raw, dec, vaultPassword) }
                    dec
                } else raw

                readyFile = usable
                if (isImage) {
                    imageBitmap = withContext(Dispatchers.IO) {
                        BitmapFactory.decodeFile(usable.absolutePath)?.asImageBitmap()
                    }
                } else if (isText && usable.length() < 512_000L) {
                    textContent = withContext(Dispatchers.IO) { usable.readText() }
                }
            } catch (e: Exception) {
                errorMsg = e.message
            }
        }.onFailure {
            errorMsg = it.message
        }
        loading = false
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text(displayName, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    navigationIcon = {
                        IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = "Close") }
                    },
                    actions = {
                        IconButton(onClick = onDownload) { Icon(Icons.Default.Download, contentDescription = "Download") }
                    }
                )
            }
        ) { pad ->
            Box(
                modifier = Modifier.padding(pad).fillMaxSize().background(Color(0xFF0F172A)),
                contentAlignment = Alignment.Center
            ) {
                when {
                    loading -> CircularProgressIndicator(color = Color.White)
                    errorMsg != null -> Text(errorMsg!!, color = Color(0xFFFCA5A5), modifier = Modifier.padding(24.dp))
                    isImage && imageBitmap != null -> {
                        var scale by remember { mutableFloatStateOf(1f) }
                        var offsetX by remember { mutableFloatStateOf(0f) }
                        var offsetY by remember { mutableFloatStateOf(0f) }
                        Image(
                            bitmap = imageBitmap!!,
                            contentDescription = displayName,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .fillMaxSize()
                                .pointerInput(Unit) {
                                    detectTransformGestures { _, pan, zoom, _ ->
                                        scale = (scale * zoom).coerceIn(1f, 5f)
                                        if (scale > 1f) {
                                            offsetX += pan.x
                                            offsetY += pan.y
                                        } else {
                                            offsetX = 0f
                                            offsetY = 0f
                                        }
                                    }
                                }
                                .graphicsLayer(
                                    scaleX = scale,
                                    scaleY = scale,
                                    translationX = offsetX,
                                    translationY = offsetY
                                )
                        )
                    }
                    (isVideo || isAudio) && readyFile != null -> {
                        AndroidView(
                            factory = { ctx ->
                                VideoView(ctx).apply {
                                    val ctrl = MediaController(ctx)
                                    ctrl.setAnchorView(this)
                                    setMediaController(ctrl)
                                    setVideoPath(readyFile!!.absolutePath)
                                    setOnPreparedListener { start() }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().heightIn(min = 240.dp, max = 480.dp)
                        )
                    }
                    textContent != null -> {
                        Surface(color = Color.White, modifier = Modifier.fillMaxSize()) {
                            Text(
                                textContent!!,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp,
                                modifier = Modifier.verticalScroll(rememberScrollState()).padding(16.dp)
                            )
                        }
                    }
                    readyFile != null -> {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Icon(Icons.Default.InsertDriveFile, contentDescription = null, tint = Color.White, modifier = Modifier.size(56.dp))
                            Text(displayName, color = Color.White, fontWeight = FontWeight.Bold)
                            Text(formatBytes(file.sizeBytes), color = Color.LightGray, style = MaterialTheme.typography.bodySmall)
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(onClick = {
                                    runCatching {
                                        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", readyFile!!)
                                        val intent = Intent(Intent.ACTION_VIEW).apply {
                                            setDataAndType(uri, file.mimeType)
                                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        }
                                        context.startActivity(intent)
                                    }.onFailure {
                                        Toast.makeText(context, "No app found to open this file", Toast.LENGTH_SHORT).show()
                                    }
                                }) { Text("Open with App") }
                                OutlinedButton(onClick = onDownload) { Text("Save", color = Color.White) }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun buildFolderTreeNodes(
    allFolders: List<DriveFolder>,
    excludedIds: Set<String>
): List<Pair<DriveFolder, Int>> {
    val byParent = allFolders.groupBy { it.parentId }
    val out = mutableListOf<Pair<DriveFolder, Int>>()
    fun walk(parentId: String?, depth: Int) {
        val children = byParent[parentId].orEmpty().sortedBy { it.name.lowercase() }
        for (child in children) {
            if (child.id in excludedIds) continue
            out.add(child to depth)
            walk(child.id, depth + 1)
        }
    }
    walk(null, 0)
    return out
}

private fun queryFileName(context: android.content.Context, uri: Uri): String? {
    context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
        val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (idx >= 0 && cursor.moveToFirst()) return cursor.getString(idx)
    }
    return null
}

private fun formatBytes(bytes: Long): String {
    if (bytes < 1024) return "$bytes B"
    val kb = bytes / 1024.0
    if (kb < 1024) return String.format(Locale.getDefault(), "%.1f KB", kb)
    val mb = kb / 1024.0
    if (mb < 1024) return String.format(Locale.getDefault(), "%.1f MB", mb)
    return String.format(Locale.getDefault(), "%.2f GB", mb / 1024.0)
}
