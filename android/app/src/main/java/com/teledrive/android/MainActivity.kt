package com.teledrive.android

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.documentfile.provider.DocumentFile
import com.teledrive.android.data.DriveFile
import com.teledrive.android.data.DriveFolder
import com.teledrive.android.data.SupabaseRepo
import com.teledrive.android.sync.SyncFolderMapping
import com.teledrive.android.sync.SyncPrefs
import com.teledrive.android.sync.SyncScheduleMode
import com.teledrive.android.telegram.TelegramService
import com.teledrive.android.telegram.TgAuthState
import com.teledrive.android.telegram.TgChannel
import com.teledrive.android.update.AppUpdateInfo
import com.teledrive.android.update.UpdateChecker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
                TeleDriveApp()
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeleDriveApp() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember { SupabaseRepo(context) }
    val tg = remember { TelegramService.getInstance(context) }
    val tgAuthState by tg.authState.collectAsState()

    var signedIn by remember { mutableStateOf(repo.isSignedIn()) }
    var channelId by remember { mutableStateOf(repo.channelId) }
    var appTitle by remember { mutableStateOf(repo.appDisplayName) }
    var availableUpdate by remember { mutableStateOf<AppUpdateInfo?>(null) }
    var downloadingUpdate by remember { mutableStateOf(false) }
    var downloadProgress by remember { mutableIntStateOf(0) }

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
        checkUpdates(showUpToDateToast = false)
    }

    availableUpdate?.let { update ->
        AlertDialog(
            onDismissRequest = { if (!downloadingUpdate) availableUpdate = null },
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
                    if (downloadingUpdate) {
                        Spacer(Modifier.height(6.dp))
                        LinearProgressIndicator(
                            progress = { downloadProgress / 100f },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Text("Downloading update... $downloadProgress%", style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        downloadingUpdate = true
                        downloadProgress = 0
                        scope.launch {
                            val res = UpdateChecker.downloadAndInstall(context, update.apkUrl) { pct ->
                                downloadProgress = pct
                            }
                            downloadingUpdate = false
                            if (res.isFailure) {
                                Toast.makeText(context, "Update failed: ${res.exceptionOrNull()?.message}", Toast.LENGTH_LONG).show()
                            } else {
                                availableUpdate = null
                            }
                        }
                    },
                    enabled = !downloadingUpdate
                ) {
                    Text(if (downloadingUpdate) "Downloading..." else "Update Now")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { availableUpdate = null },
                    enabled = !downloadingUpdate
                ) {
                    Text("Later")
                }
            }
        )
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

    var selectedTab by remember { mutableIntStateOf(0) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(appTitle, fontWeight = FontWeight.Bold) },
                actions = {
                    IconButton(onClick = { checkUpdates(showUpToDateToast = true) }) {
                        Icon(Icons.Default.SystemUpdate, contentDescription = "Check for updates")
                    }
                    IconButton(onClick = {
                        repo.signOut()
                        signedIn = false
                    }) {
                        Icon(Icons.Default.Logout, contentDescription = "Sign out")
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.Default.Cloud, contentDescription = "Drive") },
                    label = { Text("My Drive") }
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Default.Sync, contentDescription = "Auto-Sync") },
                    label = { Text("Auto-Sync") }
                )
            }
        }
    ) { padding ->
        Box(modifier = Modifier.padding(padding).fillMaxSize()) {
            if (selectedTab == 0) {
                DriveScreen(repo = repo, tg = tg, channelId = channelId!!.toLong())
            } else {
                AutoSyncScreen(
                    repo = repo,
                    tg = tg,
                    channelId = channelId!!.toLong(),
                    appTitle = appTitle,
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

    if (showForgotDialog) {
        AlertDialog(
            onDismissRequest = { showForgotDialog = false },
            title = { Text("Reset Password", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Enter your account email and we will send you a password reset link.", style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(
                        value = resetEmail,
                        onValueChange = { resetEmail = it },
                        label = { Text("Email") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val target = resetEmail.trim()
                        if (target.isBlank()) return@Button
                        showForgotDialog = false
                        scope.launch {
                            val res = repo.sendPasswordReset(target)
                            if (res.isSuccess) {
                                notice = "Password reset link sent to $target"
                                error = null
                            } else {
                                Toast.makeText(context, res.exceptionOrNull()?.message ?: "Failed to send reset link", Toast.LENGTH_LONG).show()
                            }
                        }
                    }
                ) { Text("Send Link") }
            },
            dismissButton = {
                TextButton(onClick = { showForgotDialog = false }) { Text("Cancel") }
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
        if (file.mimeType.startsWith("image/")) {
            val f = tg.downloadThumbnailFile(channelId, file.telegramMsgId)
            if (f != null && f.exists()) {
                val decoded = withContext(Dispatchers.IO) {
                    BitmapFactory.decodeFile(f.absolutePath)?.asImageBitmap()
                }
                bitmap = decoded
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

@Composable
fun DriveScreen(repo: SupabaseRepo, tg: TelegramService, channelId: Long) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var folderStack by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    val currentFolderId = folderStack.lastOrNull()?.first
    val currentTitle = folderStack.lastOrNull()?.second ?: "My Drive"

    var folders by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var files by remember { mutableStateOf<List<DriveFile>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var uploading by remember { mutableStateOf(false) }
    var isGridView by remember { mutableStateOf(true) }

    // Dialog states for advanced folder/file actions
    var showCreateFolderDialog by remember { mutableStateOf(false) }
    var newFolderName by remember { mutableStateOf("") }
    var renameTarget by remember { mutableStateOf<Triple<Boolean, String, String>?>(null) } // (isFolder, id, currentName)
    var renameInput by remember { mutableStateOf("") }
    var moveTarget by remember { mutableStateOf<Triple<Boolean, String, String>?>(null) } // (isFolder, id, name)
    var allFoldersForMove by remember { mutableStateOf<List<DriveFolder>>(emptyList()) }
    var detailsTarget by remember { mutableStateOf<Pair<String, List<Pair<String, String>>>?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            repo.listFolders(currentFolderId).onSuccess { folders = it }
            repo.listFiles(currentFolderId).onSuccess { files = it }
            loading = false
        }
    }

    LaunchedEffect(currentFolderId) { reload() }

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
            dismissButton = {
                TextButton(onClick = { showCreateFolderDialog = false }) { Text("Cancel") }
            }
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
            dismissButton = {
                TextButton(onClick = { renameTarget = null }) { Text("Cancel") }
            }
        )
    }

    moveTarget?.let { (isFolder, id, name) ->
        AlertDialog(
            onDismissRequest = { moveTarget = null },
            title = { Text("Move \"$name\"", fontWeight = FontWeight.Bold) },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 280.dp)) {
                    item {
                        ListItem(
                            headlineContent = { Text("My Drive (Root)", fontWeight = FontWeight.Medium) },
                            leadingContent = { Icon(Icons.Default.Home, contentDescription = null) },
                            modifier = Modifier.clickable {
                                moveTarget = null
                                scope.launch {
                                    val res = if (isFolder) repo.moveFolder(id, null) else repo.moveFile(id, null)
                                    res.onSuccess { reload() }
                                }
                            }
                        )
                    }
                    items(allFoldersForMove.filter { it.id != id }) { dest ->
                        ListItem(
                            headlineContent = { Text(dest.name) },
                            leadingContent = { Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B)) },
                            modifier = Modifier.clickable {
                                moveTarget = null
                                scope.launch {
                                    val res = if (isFolder) repo.moveFolder(id, dest.id) else repo.moveFile(id, dest.id)
                                    res.onSuccess { reload() }
                                }
                            }
                        )
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { moveTarget = null }) { Text("Cancel") } }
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

    val pickFilesLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            uploading = true
            var done = 0
            var failMsg: String? = null
            for (uri in uris) {
                val name = queryFileName(context, uri) ?: "upload_${System.currentTimeMillis()}"
                val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                val safeName = name.replace(Regex("[/\\\\]"), "_")
                val tmp = File(context.cacheDir, "up_${System.currentTimeMillis()}_$safeName")
                try {
                    context.contentResolver.openInputStream(uri)?.use { i -> tmp.outputStream().use { o -> i.copyTo(o) } }
                    val size = tmp.length()
                    val caption = if (currentFolderId != null) "folder:$currentFolderId | $name" else name
                    val up = tg.uploadFile(channelId, tmp, caption).getOrThrow()
                    repo.insertFileRecord(name, size, mime, currentFolderId, up.first, up.second).getOrThrow()
                    done++
                } catch (e: Exception) {
                    failMsg = e.message
                } finally {
                    tmp.delete()
                }
            }
            uploading = false
            val msg = if (failMsg != null && done == 0) "Upload failed: $failMsg" else "Uploaded $done file(s)"
            Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
            reload()
        }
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
                val dest = File(downloadsDir, file.name)
                src.copyTo(dest, overwrite = true)
                Toast.makeText(context, "Saved to Downloads/TeleDrive/${file.name}", Toast.LENGTH_LONG).show()
            }.onFailure {
                Toast.makeText(context, "Download failed: ${it.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                if (folderStack.isNotEmpty()) {
                    IconButton(onClick = { folderStack = folderStack.dropLast(1) }) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Back")
                    }
                }
                Text(
                    currentTitle,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { isGridView = !isGridView }) {
                    Icon(
                        if (isGridView) Icons.Default.ViewList else Icons.Default.GridView,
                        contentDescription = "Toggle View"
                    )
                }
                IconButton(onClick = { showCreateFolderDialog = true }) {
                    Icon(Icons.Default.CreateNewFolder, contentDescription = "New Folder")
                }
                IconButton(onClick = { reload() }) {
                    Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                }
                Button(
                    onClick = { pickFilesLauncher.launch(arrayOf("*/*")) },
                    enabled = !uploading,
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                ) {
                    Icon(Icons.Default.Upload, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (uploading) "..." else "Upload", style = MaterialTheme.typography.labelMedium)
                }
            }
        }

        Spacer(Modifier.height(10.dp))

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (folders.isEmpty() && files.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("This folder is empty. Tap Upload or create a folder.", color = Color.Gray)
            }
        } else if (isGridView) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 152.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(folders, key = { "f_${it.id}" }) { folder ->
                    var menuOpen by remember { mutableStateOf(false) }
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable {
                            folderStack = folderStack + (folder.id to folder.name)
                        },
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp).fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B))
                                Spacer(Modifier.width(8.dp))
                                Text(folder.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Box {
                                IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Options", modifier = Modifier.size(18.dp))
                                }
                                FolderMenu(
                                    expanded = menuOpen,
                                    onDismiss = { menuOpen = false },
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
                                    onDelete = {
                                        scope.launch { repo.trashFolder(folder.id).onSuccess { reload() } }
                                    },
                                    onDetails = {
                                        detailsTarget = folder.name to listOf("Type" to "Folder", "Created" to folder.createdAt.take(10))
                                    }
                                )
                            }
                        }
                    }
                }

                items(files, key = { "file_${it.id}" }) { file ->
                    var menuOpen by remember { mutableStateOf(false) }
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { downloadFile(file) },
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
                                    FileMenu(
                                        expanded = menuOpen,
                                        onDismiss = { menuOpen = false },
                                        onDownload = { downloadFile(file) },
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
                                        onDelete = {
                                            scope.launch { repo.trashFile(file.id).onSuccess { reload() } }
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
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(folders, key = { "lf_${it.id}" }) { folder ->
                    var menuOpen by remember { mutableStateOf(false) }
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable {
                            folderStack = folderStack + (folder.id to folder.name)
                        },
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp).fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B))
                                Spacer(Modifier.width(12.dp))
                                Text(folder.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Box {
                                IconButton(onClick = { menuOpen = true }) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Options")
                                }
                                FolderMenu(
                                    expanded = menuOpen,
                                    onDismiss = { menuOpen = false },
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
                                    onDelete = {
                                        scope.launch { repo.trashFolder(folder.id).onSuccess { reload() } }
                                    },
                                    onDetails = {
                                        detailsTarget = folder.name to listOf("Type" to "Folder", "Created" to folder.createdAt.take(10))
                                    }
                                )
                            }
                        }
                    }
                }
                items(files, key = { "lfile_${it.id}" }) { file ->
                    var menuOpen by remember { mutableStateOf(false) }
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { downloadFile(file) },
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
                                FileMenu(
                                    expanded = menuOpen,
                                    onDismiss = { menuOpen = false },
                                    onDownload = { downloadFile(file) },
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
                                    onDelete = {
                                        scope.launch { repo.trashFile(file.id).onSuccess { reload() } }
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
private fun FolderMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    onRename: () -> Unit,
    onMove: () -> Unit,
    onDelete: () -> Unit,
    onDetails: () -> Unit
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        DropdownMenuItem(text = { Text("Rename") }, leadingIcon = { Icon(Icons.Default.Edit, null) }, onClick = { onDismiss(); onRename() })
        DropdownMenuItem(text = { Text("Move") }, leadingIcon = { Icon(Icons.Default.DriveFileMove, null) }, onClick = { onDismiss(); onMove() })
        DropdownMenuItem(text = { Text("Details") }, leadingIcon = { Icon(Icons.Default.Info, null) }, onClick = { onDismiss(); onDetails() })
        DropdownMenuItem(text = { Text("Delete", color = Color.Red) }, leadingIcon = { Icon(Icons.Default.Delete, null, tint = Color.Red) }, onClick = { onDismiss(); onDelete() })
    }
}

@Composable
private fun FileMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    onDownload: () -> Unit,
    onRename: () -> Unit,
    onMove: () -> Unit,
    onDelete: () -> Unit,
    onDetails: () -> Unit
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        DropdownMenuItem(text = { Text("Download") }, leadingIcon = { Icon(Icons.Default.Download, null) }, onClick = { onDismiss(); onDownload() })
        DropdownMenuItem(text = { Text("Rename") }, leadingIcon = { Icon(Icons.Default.Edit, null) }, onClick = { onDismiss(); onRename() })
        DropdownMenuItem(text = { Text("Move") }, leadingIcon = { Icon(Icons.Default.DriveFileMove, null) }, onClick = { onDismiss(); onMove() })
        DropdownMenuItem(text = { Text("Details") }, leadingIcon = { Icon(Icons.Default.Info, null) }, onClick = { onDismiss(); onDetails() })
        DropdownMenuItem(text = { Text("Delete", color = Color.Red) }, leadingIcon = { Icon(Icons.Default.Delete, null, tint = Color.Red) }, onClick = { onDismiss(); onDelete() })
    }
}

@Composable
fun AutoSyncScreen(
    repo: SupabaseRepo,
    tg: TelegramService,
    channelId: Long,
    appTitle: String,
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
    var scheduleMode by remember { mutableStateOf(syncPrefs.scheduleMode) }
    var dailyHour by remember { mutableIntStateOf(syncPrefs.dailyHour) }
    var dailyMinute by remember { mutableIntStateOf(syncPrefs.dailyMinute) }
    var folders by remember { mutableStateOf(syncPrefs.getFolders()) }
    var lastStatus by remember { mutableStateOf(syncPrefs.lastSyncStatus) }

    var currentChannelTitle by remember { mutableStateOf("Private Vault") }
    var showRenameChannelDialog by remember { mutableStateOf(false) }
    var channelNameInput by remember { mutableStateOf("") }
    var showRenameAppDialog by remember { mutableStateOf(false) }
    var appNameInput by remember { mutableStateOf(appTitle) }

    LaunchedEffect(channelId) {
        tg.getChannelTitle(channelId).onSuccess { currentChannelTitle = it }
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
                        tg.renameChannel(channelId, name).onSuccess {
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
                    onAppTitleChange(appNameInput.trim())
                    showRenameAppDialog = false
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showRenameAppDialog = false }) { Text("Cancel") } }
        )
    }

    val folderPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION
        runCatching { context.contentResolver.takePersistableUriPermission(uri, flags) }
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
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(if (wifiOnly) "Wi-Fi Only" else "Wi-Fi + Mobile Data", fontWeight = FontWeight.Medium)
                            Text("Save mobile data or allow cellular uploads", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        }
                        Switch(
                            checked = wifiOnly,
                            onCheckedChange = {
                                wifiOnly = it
                                syncPrefs.wifiOnly = it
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

                    if (scheduleMode == SyncScheduleMode.DAILY_TIME) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Daily Sync Time:", fontWeight = FontWeight.Medium)
                            OutlinedButton(onClick = {
                                dailyHour = (dailyHour + 1) % 24
                                syncPrefs.dailyHour = dailyHour
                                syncPrefs.applySchedule(context)
                            }) {
                                Text(String.format(Locale.getDefault(), "%02d hr", dailyHour))
                            }
                            OutlinedButton(onClick = {
                                dailyMinute = (dailyMinute + 15) % 60
                                syncPrefs.dailyMinute = dailyMinute
                                syncPrefs.applySchedule(context)
                            }) {
                                Text(String.format(Locale.getDefault(), "%02d min", dailyMinute))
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
                        Button(onClick = { folderPicker.launch(null) }, shape = RoundedCornerShape(10.dp)) {
                            Icon(Icons.Default.CreateNewFolder, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Add Folder")
                        }
                    }
                    if (folders.isEmpty()) {
                        Text("No phone folders added yet (e.g., Camera, Documents).", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                    } else {
                        folders.forEach { folder ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                    Icon(Icons.Default.Folder, contentDescription = null, tint = Color(0xFFF59E0B))
                                    Spacer(Modifier.width(8.dp))
                                    Column {
                                        Text(folder.displayName, fontWeight = FontWeight.Medium)
                                        Text("Uploads to Drive/${folder.displayName}", style = MaterialTheme.typography.labelSmall, color = Color.Gray)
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
                        }
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Sync Status", fontWeight = FontWeight.Bold)
                    Text(lastStatus, style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = {
                                syncPrefs.triggerSyncNow(context)
                                lastStatus = "Sync started in notification bar..."
                                Toast.makeText(context, "Sync started — check notification bar", Toast.LENGTH_SHORT).show()
                            },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Sync Now")
                        }
                        OutlinedButton(
                            onClick = { lastStatus = syncPrefs.lastSyncStatus },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("Refresh")
                        }
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Vault & App Settings", fontWeight = FontWeight.Bold)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Telegram Channel", fontWeight = FontWeight.Medium)
                            Text(currentChannelTitle, style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(onClick = {
                                channelNameInput = currentChannelTitle
                                showRenameChannelDialog = true
                            }) { Text("Rename") }
                            OutlinedButton(onClick = onSwitchChannel) { Text("Switch") }
                        }
                    }
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("App Name", fontWeight = FontWeight.Medium)
                            Text(appTitle, style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                        }
                        OutlinedButton(onClick = {
                            appNameInput = appTitle
                            showRenameAppDialog = true
                        }) { Text("Rename") }
                    }
                }
            }
        }

        item {
            Card(shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(16.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("App Version", fontWeight = FontWeight.Bold)
                        Text("v${BuildConfig.VERSION_NAME} (Code ${BuildConfig.VERSION_CODE})", style = MaterialTheme.typography.bodySmall, color = Color.Gray)
                    }
                    OutlinedButton(onClick = onCheckUpdates, shape = RoundedCornerShape(10.dp)) {
                        Text("Check Updates")
                    }
                }
            }
        }
    }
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
