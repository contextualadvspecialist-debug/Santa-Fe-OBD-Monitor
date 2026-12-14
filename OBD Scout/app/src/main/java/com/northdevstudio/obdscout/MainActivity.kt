package com.northdevstudio.obdscout

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import com.northdevstudio.obdscout.data.obd.Elm327Client
import com.northdevstudio.obdscout.data.transport.UsbCh340Transport
import com.northdevstudio.obdscout.scanner.EcuScoutEngine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

class MainActivity : ComponentActivity() {

    private lateinit var engine: EcuScoutEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT)
        )

        val transport = UsbCh340Transport(applicationContext)
        val elmClient = Elm327Client { transport }
        engine = EcuScoutEngine(transport, elmClient)

        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Color(0xFF06B6D4),
                    background = Color(0xFF0B0E14),
                    surface = Color(0xFF141923)
                )
            ) {
                ScoutScreen(engine = engine)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onDestroy() {
        if (::engine.isInitialized) {
            engine.release()
        }
        super.onDestroy()
    }
}

@Composable
private fun ScoutScreen(engine: EcuScoutEngine) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val state by engine.state.collectAsState()

    var runningJob by remember { mutableStateOf<Job?>(null) }
    var runningKind by remember { mutableStateOf("") }
    var sharingReport by remember { mutableStateOf(false) }
    var selectedTab by remember { mutableIntStateOf(0) }
    var seriesEnabled by remember { mutableStateOf(false) }
    val logListState = rememberLazyListState()
    val seriesMarkers = remember(state.snapshots) { EcuScoutEngine.findStateMarkers(state.snapshots) }

    LaunchedEffect(state.logLines.size, selectedTab) {
        if (selectedTab == 0 && state.logLines.isNotEmpty()) {
            logListState.animateScrollToItem(state.logLines.lastIndex)
        }
    }

    val bg = Color(0xFF0B0E14)
    val card = Color(0xFF141923)
    val border = Color(0xFF232B3A)
    val cyan = Color(0xFF06B6D4)
    val green = Color(0xFF22C55E)
    val red = Color(0xFFEF4444)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(bg)
            .safeDrawingPadding()
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = card,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, border)
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "OBD Scout · Santa Fe DM",
                        modifier = Modifier
                            .weight(1f)
                            .padding(end = 10.dp),
                        color = Color(0xFFF3F6FC),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val indicatorColor = when {
                        state.isConnected -> green
                        state.usbAttached -> Color(0xFFF59E0B)
                        else -> red
                    }
                    val indicatorDescription = when {
                        state.isConnected -> "ELM327 подключён"
                        state.usbAttached -> "Кабель подключён, ELM327 ещё не отвечает"
                        else -> "USB отключён"
                    }
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(indicatorColor.copy(alpha = 0.22f))
                            .semantics { contentDescription = indicatorDescription },
                        contentAlignment = Alignment.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .size(11.dp)
                                .clip(CircleShape)
                                .background(indicatorColor)
                        )
                    }
                }
                Text(
                    text = state.statusText,
                    color = Color(0xFF8B97AD),
                    fontSize = 13.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (state.isBusy) {
                    LinearProgressIndicator(
                        progress = { state.progress.coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth(),
                        color = cyan,
                        trackColor = border
                    )
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Button(
                enabled = runningKind == "scan" || (runningKind.isEmpty() && !state.isBusy),
                onClick = {
                    if (runningKind == "scan") {
                        runningJob?.cancel()
                    } else {
                        runningKind = "scan"
                        runningJob = scope.launch {
                            try {
                                engine.runFullScan()
                            } finally {
                                runningJob = null
                                runningKind = ""
                            }
                        }
                    }
                },
                modifier = Modifier
                    .weight(1.45f)
                    .height(52.dp),
                shape = RoundedCornerShape(14.dp),
                contentPadding = PaddingValues(horizontal = 12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (runningKind == "scan") red else cyan,
                    contentColor = if (runningKind == "scan") Color.White else Color(0xFF061018),
                    disabledContainerColor = card,
                    disabledContentColor = Color(0xFF8B97AD).copy(alpha = 0.5f)
                )
            ) {
                Text(
                    text = if (runningKind == "scan") "Остановить" else "Полный скан 7E0/7E1",
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            FilledTonalButton(
                enabled = !sharingReport,
                onClick = {
                    if (sharingReport) return@FilledTonalButton
                    sharingReport = true
                    val samples = state.tripSamples
                    scope.launch {
                        try {
                            val payload = withContext(Dispatchers.IO) {
                                Triple(
                                    engine.buildTextReport(),
                                    EcuScoutEngine.buildTripCsv(samples).takeIf { samples.isNotEmpty() },
                                    engine.buildSessionJson()
                                )
                            }
                            shareReport(context, payload.first, payload.second, payload.third)
                        } finally {
                            sharingReport = false
                        }
                    }
                },
                modifier = Modifier
                    .weight(0.85f)
                    .height(52.dp),
                shape = RoundedCornerShape(14.dp),
                contentPadding = PaddingValues(horizontal = 10.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = card,
                    contentColor = cyan
                ),
                border = BorderStroke(1.dp, cyan.copy(alpha = 0.5f))
            ) {
                Text(
                    text = "Share",
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 14.sp,
                    maxLines = 1
                )
            }
        }

        FilledTonalButton(
            enabled = runningKind == "trip" || (runningKind.isEmpty() && !state.isBusy),
            onClick = {
                if (runningKind == "trip") {
                    runningJob?.cancel()
                } else {
                    runningKind = "trip"
                    runningJob = scope.launch {
                        try {
                            engine.runTripLog()
                        } finally {
                            runningJob = null
                            runningKind = ""
                        }
                    }
                }
            },
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            shape = RoundedCornerShape(14.dp),
            contentPadding = PaddingValues(horizontal = 12.dp),
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = if (runningKind == "trip") red else green.copy(alpha = 0.16f),
                contentColor = if (runningKind == "trip") Color.White else green,
                disabledContainerColor = card.copy(alpha = 0.5f),
                disabledContentColor = Color(0xFF8B97AD).copy(alpha = 0.5f)
            ),
            border = BorderStroke(1.dp, if (runningKind == "trip") red else green.copy(alpha = 0.6f))
        ) {
            Text(
                text = if (runningKind == "trip") {
                    "Стоп лога (${state.tripSamples.size})"
                } else {
                    "Лог поездки · до остановки"
                },
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "СНИМКИ (вручную / авто по передаче):",
                modifier = Modifier.weight(1f),
                color = Color(0xFF8B97AD),
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold
            )
            FilledTonalButton(
                enabled = runningKind == "auto" || (runningKind.isEmpty() && !state.isBusy),
                onClick = {
                    if (runningKind == "auto") {
                        runningJob?.cancel()
                    } else {
                        runningKind = "auto"
                        runningJob = scope.launch {
                            try {
                                engine.runAutoSnapshots()
                            } finally {
                                runningJob = null
                                runningKind = ""
                            }
                        }
                    }
                },
                modifier = Modifier.height(30.dp),
                shape = RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 10.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = if (runningKind == "auto") red else green.copy(alpha = 0.16f),
                    contentColor = if (runningKind == "auto") Color.White else green,
                    disabledContainerColor = card.copy(alpha = 0.5f),
                    disabledContentColor = Color(0xFF8B97AD).copy(alpha = 0.5f)
                ),
                border = BorderStroke(1.dp, if (runningKind == "auto") red else green.copy(alpha = 0.6f))
            ) {
                Text(
                    text = if (runningKind == "auto") "Стоп авто" else "Авто",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1
                )
            }
            FilledTonalButton(
                enabled = !state.isBusy && runningKind.isEmpty(),
                onClick = { seriesEnabled = !seriesEnabled },
                modifier = Modifier.height(30.dp),
                shape = RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 10.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = if (seriesEnabled) cyan.copy(alpha = 0.18f) else card,
                    contentColor = if (seriesEnabled) cyan else Color(0xFF8B97AD),
                    disabledContainerColor = card.copy(alpha = 0.5f),
                    disabledContentColor = Color(0xFF8B97AD).copy(alpha = 0.5f)
                ),
                border = BorderStroke(1.dp, if (seriesEnabled) cyan else border)
            ) {
                Text("×3 серия", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            val diffRows = listOf(
                listOf("P", "R", "N", "D"),
                listOf("Холодный", "Прогретый")
            )
            diffRows.forEach { rowLabels ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    rowLabels.forEach { label ->
                        FilledTonalButton(
                            enabled = !state.isBusy && runningKind.isEmpty(),
                            onClick = {
                                runningKind = "snapshot"
                                runningJob = scope.launch {
                                    try {
                                        if (seriesEnabled) {
                                            engine.captureSnapshotSeries(label)
                                        } else {
                                            engine.captureDiffSnapshot(label)
                                        }
                                    } finally {
                                        runningJob = null
                                        runningKind = ""
                                    }
                                }
                            },
                            modifier = Modifier
                                .weight(1f)
                                .height(44.dp),
                            shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp),
                            colors = ButtonDefaults.filledTonalButtonColors(
                                containerColor = card,
                                contentColor = Color(0xFFF3F6FC),
                                disabledContainerColor = card.copy(alpha = 0.5f),
                                disabledContentColor = Color(0xFF8B97AD).copy(alpha = 0.5f)
                            ),
                            border = BorderStroke(1.dp, border)
                        ) {
                            Text(
                                text = label,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                0 to "Лог (${state.logLines.size})",
                1 to "Diff (${state.diffComparisons.size})"
            ).forEach { (idx, title) ->
                val selected = selectedTab == idx
                FilledTonalButton(
                    onClick = { selectedTab = idx },
                    modifier = Modifier
                        .weight(1f)
                        .height(42.dp),
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = if (selected) cyan.copy(alpha = 0.18f) else card,
                        contentColor = if (selected) cyan else Color(0xFF8B97AD)
                    ),
                    border = BorderStroke(1.dp, if (selected) cyan else border)
                ) {
                    Text(title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            }

            FilledTonalButton(
                enabled = !state.isBusy,
                onClick = { engine.clearResults() },
                modifier = Modifier.height(42.dp),
                shape = RoundedCornerShape(10.dp),
                contentPadding = PaddingValues(horizontal = 14.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = card,
                    contentColor = Color(0xFF8B97AD)
                ),
                border = BorderStroke(1.dp, border)
            ) {
                Text("Сброс", fontSize = 13.sp, maxLines = 1)
            }
        }

        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            color = Color(0xFF070A0F),
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, border)
        ) {
            if (selectedTab == 0) {
                if (state.logLines.isEmpty()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(14.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "Подключите ELM327 CH340T по USB-OTG и нажмите «Полный скан 7E0/7E1».",
                            color = Color(0xFF8B97AD),
                            fontSize = 13.sp
                        )
                    }
                } else {
                    LazyColumn(
                        state = logListState,
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        items(state.logLines) { line ->
                            val color = when {
                                line.contains("Ошибка") -> red
                                line.contains("DIFF") || line.contains("[7E") || line.contains("7E0:") ||
                                    line.contains("7E1:") || line.contains("МАРКЕРЫ") -> green
                                line.contains("===") || line.contains("---") -> cyan
                                else -> Color(0xFFD5DCE8)
                            }
                            Text(
                                text = line,
                                color = color,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp,
                                lineHeight = 16.sp
                            )
                        }
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (seriesMarkers.isNotEmpty()) {
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(
                                    text = "СТАБИЛЬНЫЕ МАРКЕРЫ СЕРИЙ",
                                    color = cyan,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                seriesMarkers.forEach { marker ->
                                    Text(
                                        text = "  ${EcuScoutEngine.formatStateMarker(marker)}",
                                        color = green,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp,
                                        lineHeight = 16.sp
                                    )
                                }
                            }
                        }
                    }
                    if (state.diffComparisons.isEmpty()) {
                        item {
                            Text(
                                text = "Сделайте минимум два снимка (например, P -> R -> N -> D), чтобы увидеть изменившиеся байты.",
                                color = Color(0xFF8B97AD),
                                fontSize = 13.sp
                            )
                        }
                    } else {
                        items(state.diffComparisons) { cmp ->
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(
                                    text = "${cmp.fromLabel}  ->  ${cmp.toLabel}",
                                    color = cyan,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                if (cmp.changes.isEmpty()) {
                                    Text(
                                        text = "  (без изменений)",
                                        color = Color(0xFF8B97AD),
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp
                                    )
                                } else {
                                    cmp.changes.forEach { ch ->
                                        Text(
                                            text = "  ${EcuScoutEngine.formatByteChange(ch)}",
                                            color = green,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 12.sp,
                                            lineHeight = 16.sp
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private suspend fun shareReport(
    context: Context,
    reportText: String,
    tripCsv: String? = null,
    sessionJson: String? = null
) {
    val files = try {
        withContext(Dispatchers.IO) {
            val reportsDir = File(context.cacheDir, "reports").apply { mkdirs() }
            val stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss", Locale.US))
            val reportFile = File(reportsDir, "santafe_scout_$stamp.txt")
            reportFile.writeText(reportText, Charsets.UTF_8)

            val written = mutableListOf(reportFile)
            if (tripCsv != null) {
                val tripFile = File(reportsDir, "santafe_trip_$stamp.csv")
                tripFile.writeText(tripCsv, Charsets.UTF_8)
                written.add(tripFile)
            }
            if (sessionJson != null) {
                val jsonFile = File(reportsDir, "santafe_session_$stamp.json")
                jsonFile.writeText(sessionJson, Charsets.UTF_8)
                written.add(jsonFile)
            }
            written
        }
    } catch (e: CancellationException) {
        throw e
    } catch (err: Exception) {
        Toast.makeText(
            context,
            "Не удалось сохранить отчёт: ${err.message}",
            Toast.LENGTH_LONG
        ).show()
        return
    }

    runCatching {
        val uris = files.map {
            FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", it)
        }
        val clip = ClipData.newRawUri("OBD Scout Report", uris.first())
        uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }

        val intent = if (uris.size == 1) {
            Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, "OBD Scout Report — Hyundai Santa Fe III")
                putExtra(Intent.EXTRA_STREAM, uris.first())
            }
        } else {
            Intent(Intent.ACTION_SEND_MULTIPLE).apply {
                type = "*/*"
                putExtra(Intent.EXTRA_SUBJECT, "OBD Scout Report + trip CSV + session JSON — Hyundai Santa Fe III")
                putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
            }
        }
        intent.clipData = clip
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

        context.startActivity(Intent.createChooser(intent, "Отправить отчёт OBD Scout"))
    }.onFailure { err ->
        Toast.makeText(
            context,
            "Не удалось отправить отчёт: ${err.message}",
            Toast.LENGTH_LONG
        ).show()
    }
}
