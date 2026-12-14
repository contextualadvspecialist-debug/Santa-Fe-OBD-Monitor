package com.northdevstudio.santafeobd.ui.terminal

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.northdevstudio.santafeobd.data.obd.Elm327Client
import com.northdevstudio.santafeobd.data.obd.PollingController
import com.northdevstudio.santafeobd.domain.model.LogDirection
import com.northdevstudio.santafeobd.domain.model.TerminalLogEntry
import com.northdevstudio.santafeobd.domain.parser.IsoTpAssembler
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class FormattedTerminalLine(
    val id: Long,
    val timeLabel: String,
    val direction: LogDirection,
    val rawText: String,
    val decodedBytes: String?
)

class TerminalViewModel(
    private val elmClient: Elm327Client,
    private val pollingController: PollingController
) : ViewModel() {

    companion object {
        private const val MAX_LOG_LINES = 400
    }

    private val timeFormat = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)
    private var nextId = 1L

    private val _logLines = MutableStateFlow<List<FormattedTerminalLine>>(emptyList())
    val logLines: StateFlow<List<FormattedTerminalLine>> = _logLines.asStateFlow()

    private val _saveStatus = MutableStateFlow<String?>(null)
    val saveStatus: StateFlow<String?> = _saveStatus.asStateFlow()

    init {
        viewModelScope.launch {
            elmClient.logs.collect { entry: TerminalLogEntry ->
                val decoded = entry.decodedBytes ?: if (entry.direction == LogDirection.RX) {
                    IsoTpAssembler.assemble(entry.rawText)
                        ?.takeIf { it.isNotEmpty() }
                        ?.let { IsoTpAssembler.formatIndexedBytes(it) }
                } else {
                    null
                }

                val formatted = FormattedTerminalLine(
                    id = nextId++,
                    timeLabel = timeFormat.format(Date(entry.timestampMs)),
                    direction = entry.direction,
                    rawText = entry.rawText,
                    decodedBytes = decoded
                )

                _logLines.update { current ->
                    val next = current + formatted
                    if (next.size > MAX_LOG_LINES) next.drop(next.size - MAX_LOG_LINES) else next
                }
            }
        }
    }

    fun onScreenEntered() {
        pollingController.pausePolling()
    }

    fun onScreenExited() {
        pollingController.resumePolling()
    }

    fun sendCommand(command: String) {
        val trimmed = command.trim()
        if (trimmed.isEmpty()) return
        viewModelScope.launch {
            elmClient.sendCommand(trimmed)
        }
    }

    fun clearLogs() {
        _logLines.value = emptyList()
        _saveStatus.value = null
    }

    fun saveLogsToDownloads(context: Context) {
        val snapshot = _logLines.value
        if (snapshot.isEmpty()) {
            _saveStatus.value = "Лог пуст — нечего сохранять"
            return
        }
        viewModelScope.launch {
            val result = writeLogFile(context.applicationContext, snapshot)
            _saveStatus.value = result.fold(
                onSuccess = { fileName -> "Сохранено в Downloads/$fileName" },
                onFailure = { err -> "Ошибка сохранения: ${err.message}" }
            )
        }
    }

    override fun onCleared() {
        pollingController.resumePolling()
        super.onCleared()
    }

    private suspend fun writeLogFile(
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

    class Factory(
        private val elmClient: Elm327Client,
        private val pollingController: PollingController
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return TerminalViewModel(elmClient, pollingController) as T
        }
    }
}
