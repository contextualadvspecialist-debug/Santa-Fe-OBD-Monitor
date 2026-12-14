package com.northdevstudio.santafeobd.ui.terminal

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.data.obd.LogDirection
import com.northdevstudio.santafeobd.data.obd.TerminalLogEntry
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.domain.parser.IsoTpAssembler
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private data class FormattedTerminalLine(
    val id: Long,
    val timeLabel: String,
    val direction: LogDirection,
    val rawText: String,
    val decodedBytes: String?
)

private val QUICK_COMMANDS = listOf(
    "ATZ",
    "ATSH 7E0",
    "ATSH 7E1",
    "0105",
    "2101",
    "2102",
    "2105",
    "2106"
)

@Composable
fun TerminalScreen(
    appContainer: AppContainer,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    val timeFormat = remember { SimpleDateFormat("HH:mm:ss.SSS", Locale.US) }

    val logLines = remember { mutableStateListOf<FormattedTerminalLine>() }
    var nextId by remember { mutableStateOf(1L) }
    var commandInput by remember { mutableStateOf("") }
    var saveStatus by remember { mutableStateOf<String?>(null) }

    // Останавливаем фоновый опрос при входе и возобновляем при выходе
    DisposableEffect(Unit) {
        appContainer.pollingController.pausePolling()
        onDispose {
            appContainer.pollingController.resumePolling()
        }
    }

    // Подписка на сырой поток команд TX/RX из Elm327Client
    LaunchedEffect(Unit) {
        appContainer.elmClient.logs.collect { entry: TerminalLogEntry ->
            val decoded = if (entry.direction == LogDirection.RX) {
                IsoTpAssembler.assemble(entry.rawText)?.let { payload ->
                    if (payload.isNotEmpty()) IsoTpAssembler.formatIndexedBytes(payload) else null
                }
            } else {
                null
            }

            logLines.add(
                FormattedTerminalLine(
                    id = nextId++,
                    timeLabel = timeFormat.format(Date(entry.timestampMs)),
                    direction = entry.direction,
                    rawText = entry.rawText,
                    decodedBytes = decoded
                )
            )
            if (logLines.size > 400) {
                logLines.removeAt(0)
            }
            if (logLines.isNotEmpty()) {
                listState.animateScrollToItem(logLines.lastIndex)
            }
        }
    }

    fun sendCmd(cmd: String) {
        val trimmed = cmd.trim()
        if (trimmed.isEmpty()) return
        scope.launch {
            appContainer.elmClient.sendRawCommand(trimmed)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Верхняя панель
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                FilledTonalButton(
                    onClick = onBack,
                    modifier = Modifier.height(56.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = ObdPalette.CardSurface,
                        contentColor = ObdPalette.TextPrimary
                    ),
                    border = BorderStroke(1.dp, ObdPalette.CardBorder)
                ) {
                    Text("Назад", fontSize = 16.sp)
                }

                Column {
                    Text(
                        text = "OBD-терминал (опрос на паузе)",
                        color = ObdPalette.TextPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (saveStatus != null) {
                        Text(
                            text = saveStatus!!,
                            color = ObdPalette.NormalGreen,
                            fontSize = 13.sp
                        )
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilledTonalButton(
                    onClick = {
                        logLines.clear()
                        saveStatus = null
                    },
                    modifier = Modifier.height(56.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = ObdPalette.CardSurface,
                        contentColor = ObdPalette.TextPrimary
                    ),
                    border = BorderStroke(1.dp, ObdPalette.CardBorder)
                ) {
                    Text("Очистить", fontSize = 15.sp)
                }

                FilledTonalButton(
                    onClick = {
                        scope.launch {
                            val snapshot = logLines.toList()
                            val result = saveLogToDownloads(context, snapshot)
                            saveStatus = result.fold(
                                onSuccess = { fileName -> "Сохранено в Downloads/$fileName" },
                                onFailure = { err -> "Ошибка сохранения: ${err.message}" }
                            )
                        }
                    },
                    modifier = Modifier.height(56.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = ObdPalette.CardSurface,
                        contentColor = ObdPalette.AccentCyan
                    ),
                    border = BorderStroke(1.dp, ObdPalette.AccentCyan.copy(alpha = 0.5f))
                ) {
                    Text("Сохранить лог", fontSize = 15.sp)
                }
            }
        }

        // Быстрые пресеты для калибровки 7E1
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            QUICK_COMMANDS.forEach { preset ->
                FilledTonalButton(
                    onClick = { sendCmd(preset) },
                    modifier = Modifier.height(48.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = ObdPalette.CardSurface,
                        contentColor = ObdPalette.AccentCyan
                    ),
                    border = BorderStroke(1.dp, ObdPalette.CardBorder)
                ) {
                    Text(
                        text = preset,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp
                    )
                }
            }
        }

        // Лог TX/RX с индексацией байтов
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            color = Color(0xFF070A0F),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, ObdPalette.CardBorder)
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(logLines, key = { it.id }) { line ->
                    val prefixColor = when (line.direction) {
                        LogDirection.TX -> ObdPalette.AccentCyan
                        LogDirection.RX -> ObdPalette.NormalGreen
                        LogDirection.INFO -> ObdPalette.WarnOrange
                        LogDirection.ERROR -> ObdPalette.DangerRed
                    }
                    Column {
                        Text(
                            text = "${line.timeLabel}  ${line.direction.name}  ${line.rawText}",
                            color = prefixColor,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 14.sp
                        )
                        if (line.decodedBytes != null) {
                            Text(
                                text = "   BYTES: ${line.decodedBytes}",
                                color = ObdPalette.TextPrimary,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }

        // Поле ручного ввода команды
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = commandInput,
                onValueChange = { commandInput = it.uppercase() },
                modifier = Modifier.weight(1f),
                singleLine = true,
                placeholder = {
                    Text(
                        "Команда ELM / OBD (например, ATSH 7E1 или 2102)",
                        color = ObdPalette.TextSecondary
                    )
                },
                textStyle = androidx.compose.ui.text.TextStyle(
                    fontFamily = FontFamily.Monospace,
                    fontSize = 16.sp,
                    color = ObdPalette.TextPrimary
                ),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = ObdPalette.AccentCyan,
                    unfocusedBorderColor = ObdPalette.CardBorder,
                    focusedContainerColor = ObdPalette.CardSurface,
                    unfocusedContainerColor = ObdPalette.CardSurface
                ),
                shape = RoundedCornerShape(14.dp)
            )
            Spacer(modifier = Modifier.width(10.dp))
            Button(
                onClick = {
                    sendCmd(commandInput)
                    commandInput = ""
                },
                modifier = Modifier.height(56.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = ObdPalette.AccentCyan,
                    contentColor = Color(0xFF061018)
                )
            ) {
                Text("Отправить", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

private suspend fun saveLogToDownloads(
    context: Context,
    lines: List<FormattedTerminalLine>
): Result<String> = withContext(Dispatchers.IO) {
    runCatching {
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val fileName = "santafe_obd_$stamp.txt"
        val body = buildString {
            lines.forEach { line ->
                appendLine("${line.timeLabel} [${line.direction.name}] ${line.rawText}")
                if (line.decodedBytes != null) {
                    appendLine("    BYTES: ${line.decodedBytes}")
                }
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, "text/plain")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: error("Не удалось создать файл в MediaStore.Downloads")
            resolver.openOutputStream(uri)?.use { out ->
                out.write(body.toByteArray(Charsets.UTF_8))
            } ?: error("Не удалось открыть поток записи")
        } else {
            val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                ?: context.filesDir
            File(dir, fileName).writeText(body, Charsets.UTF_8)
        }
        fileName
    }
}