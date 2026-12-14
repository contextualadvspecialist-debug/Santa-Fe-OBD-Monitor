package com.northdevstudio.santafeobd.ui.terminal

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.domain.model.LogDirection
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdShapes
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing
import com.northdevstudio.santafeobd.ui.theme.ObdTypography
import java.util.Locale

private val CYRILLIC_TEXT = Regex("\\p{IsCyrillic}+")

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
    onBack: () -> Unit,
    viewModel: TerminalViewModel = viewModel(
        factory = TerminalViewModel.Factory(
            elmClient = appContainer.elmClient,
            pollingController = appContainer.pollingController
        )
    )
) {
    val context = LocalContext.current
    val listState = rememberLazyListState()
    val logLines by viewModel.logLines.collectAsState()
    val saveStatus by viewModel.saveStatus.collectAsState()
    var commandInput by remember { mutableStateOf("") }

    DisposableEffect(Unit) {
        viewModel.onScreenEntered()
        onDispose {
            viewModel.onScreenExited()
        }
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .safeDrawingPadding()
            .imePadding()
            .padding(ObdSpacing.Page)
    ) {
        val compactInput = maxHeight < 220.dp && WindowInsets.ime.getBottom(LocalDensity.current) > 0

        LaunchedEffect(logLines.size, compactInput) {
            if (!compactInput && logLines.isNotEmpty()) {
                listState.animateScrollToItem(logLines.lastIndex)
            }
        }

        Column(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = if (compactInput) Arrangement.Bottom else Arrangement.spacedBy(ObdSpacing.Compact)
        ) {
            if (!compactInput) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = ObdSpacing.ControlMinHeight),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
                    ) {
                        FilledTonalButton(
                            onClick = onBack,
                            modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                            shape = ObdShapes.Pill,
                            elevation = null,
                            colors = ButtonDefaults.filledTonalButtonColors(
                                containerColor = ObdPalette.CardSurface,
                                contentColor = ObdPalette.TextPrimary
                            ),
                            border = BorderStroke(1.dp, ObdPalette.CardBorder)
                        ) {
                            Text("Назад", fontSize = 16.sp)
                        }

                        Column(modifier = Modifier.weight(1f).padding(end = ObdSpacing.Gutter)) {
                            Text(
                                text = "OBD-терминал",
                                color = ObdPalette.TextPrimary,
                                style = ObdTypography.Material.titleMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "Опрос на паузе",
                                color = ObdPalette.TextSecondary,
                                style = ObdTypography.Material.labelMedium
                            )
                            if (saveStatus != null) {
                                Text(
                                    text = saveStatus!!,
                                    color = ObdPalette.NormalGreen,
                                    style = ObdTypography.Material.labelMedium
                                )
                            }
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FilledTonalButton(
                            onClick = { viewModel.clearLogs() },
                            modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                            shape = ObdShapes.Pill,
                            elevation = null,
                            colors = ButtonDefaults.filledTonalButtonColors(
                                containerColor = ObdPalette.CardSurface,
                                contentColor = ObdPalette.TextPrimary
                            ),
                            border = BorderStroke(1.dp, ObdPalette.CardBorder)
                        ) {
                            Text("Очистить", fontSize = 15.sp)
                        }

                        FilledTonalButton(
                            onClick = { viewModel.saveLogsToDownloads(context) },
                            modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                            shape = ObdShapes.Pill,
                            elevation = null,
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

                HorizontalDivider(thickness = ObdSpacing.Hairline, color = ObdPalette.CardBorder)

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    QUICK_COMMANDS.forEach { preset ->
                        FilledTonalButton(
                            onClick = { viewModel.sendCommand(preset) },
                            modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                            shape = ObdShapes.Pill,
                            elevation = null,
                            colors = ButtonDefaults.filledTonalButtonColors(
                                containerColor = ObdPalette.CardSurface,
                                contentColor = ObdPalette.AccentCyan
                            ),
                            border = BorderStroke(1.dp, ObdPalette.CardBorder)
                        ) {
                            Text(text = preset, style = ObdTypography.Mono, fontSize = 15.sp)
                        }
                    }
                }

                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    color = ObdPalette.CardSurface,
                    shape = ObdShapes.Card,
                    border = BorderStroke(1.dp, ObdPalette.CardBorder)
                ) {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = ObdSpacing.Gutter, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Журнал обмена", color = ObdPalette.TextSecondary, style = ObdTypography.Material.labelMedium)
                            Text("TX / RX", color = ObdPalette.TextSecondary, style = ObdTypography.Mono, fontSize = 12.sp)
                        }
                        HorizontalDivider(thickness = ObdSpacing.Hairline, color = ObdPalette.CardBorder)
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxWidth().weight(1f),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(ObdSpacing.Gutter),
                            verticalArrangement = Arrangement.spacedBy(ObdSpacing.Compact)
                        ) {
                            items(logLines, key = { it.id }, contentType = { "log" }) { line ->
                                val prefixColor = when (line.direction) {
                                    LogDirection.TX -> ObdPalette.AccentCyan
                                    LogDirection.RX -> ObdPalette.NormalGreen
                                    LogDirection.INFO -> ObdPalette.WarnOrange
                                    LogDirection.ERROR -> ObdPalette.DangerRed
                                }
                                val logText = remember(line) {
                                    buildAnnotatedString {
                                        val raw = "${line.timeLabel}  ${line.direction.name}  ${line.rawText}"
                                        append(raw)
                                        // DM Mono has no Cyrillic: retain Manrope for localized log messages.
                                        CYRILLIC_TEXT.findAll(raw).forEach { match ->
                                            addStyle(
                                                SpanStyle(fontFamily = ObdTypography.Manrope),
                                                match.range.first,
                                                match.range.last + 1
                                            )
                                        }
                                    }
                                }
                                Column {
                                    Text(
                                        text = logText,
                                        color = prefixColor,
                                        style = ObdTypography.Mono,
                                        fontSize = 14.sp
                                    )
                                    if (line.decodedBytes != null) {
                                        Text(
                                            text = "   BYTES: ${line.decodedBytes}",
                                            color = ObdPalette.TextPrimary,
                                            style = ObdTypography.Mono,
                                            fontSize = 14.sp
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = commandInput,
                    onValueChange = { commandInput = it.uppercase(Locale.US) },
                    modifier = Modifier.weight(1f).heightIn(min = ObdSpacing.ControlMinHeight),
                    singleLine = true,
                    placeholder = {
                        Text(
                            "Команда ELM / OBD (например, ATSH 7E1 или 2102)",
                            color = ObdPalette.TextSecondary,
                            style = ObdTypography.Material.bodyLarge
                        )
                    },
                    textStyle = ObdTypography.Mono.copy(color = ObdPalette.TextPrimary),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = ObdPalette.AccentCyan,
                        unfocusedBorderColor = ObdPalette.CardBorder,
                        focusedContainerColor = ObdPalette.CardSurface,
                        unfocusedContainerColor = ObdPalette.CardSurface
                    ),
                    shape = ObdShapes.Input
                )
                Spacer(modifier = Modifier.width(10.dp))
                Button(
                    onClick = {
                        viewModel.sendCommand(commandInput)
                        commandInput = ""
                    },
                    modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                    shape = ObdShapes.Pill,
                    elevation = null,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = ObdPalette.AccentCyan,
                        contentColor = ObdPalette.OnAccent
                    )
                ) {
                    Text("Отправить", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
