package com.northdevstudio.santafeobd.ui.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdShapes
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing
import com.northdevstudio.santafeobd.ui.theme.ObdTypography
import java.util.Locale

@Composable
fun SettingsScreen(
    appContainer: AppContainer,
    onBack: () -> Unit,
    viewModel: SettingsViewModel = viewModel(
        factory = SettingsViewModel.Factory(appContainer.settingsRepository)
    )
) {
    val settings by viewModel.settings.collectAsState()
    val statusMessage by viewModel.statusMessage.collectAsState()

    var tcuHeader by remember { mutableStateOf(settings.tcuConfig.header) }
    var tcuPid by remember { mutableStateOf(settings.tcuConfig.pid) }
    var atfByteIdx by remember { mutableStateOf(settings.tcuConfig.atfByteIndex.toString()) }
    var atfOffset by remember { mutableStateOf(settings.tcuConfig.atfOffset.toString()) }
    var gearByteIdx by remember { mutableStateOf(settings.tcuConfig.gearByteIndex.toString()) }
    var useGearFallback by remember { mutableStateOf(settings.tcuConfig.useGearFallback) }

    var coolantWarn by remember { mutableStateOf(settings.thresholds.coolantWarnMin.toString()) }
    var coolantDanger by remember { mutableStateOf(settings.thresholds.coolantDangerMin.toString()) }
    var atfWarn by remember { mutableStateOf(settings.thresholds.atfWarnMin.toString()) }
    var atfDanger by remember { mutableStateOf(settings.thresholds.atfDangerMin.toString()) }

    LaunchedEffect(settings.tcuConfig, settings.thresholds) {
        tcuHeader = settings.tcuConfig.header
        tcuPid = settings.tcuConfig.pid
        atfByteIdx = settings.tcuConfig.atfByteIndex.toString()
        atfOffset = settings.tcuConfig.atfOffset.toString()
        gearByteIdx = settings.tcuConfig.gearByteIndex.toString()
        useGearFallback = settings.tcuConfig.useGearFallback

        coolantWarn = settings.thresholds.coolantWarnMin.toString()
        coolantDanger = settings.thresholds.coolantDangerMin.toString()
        atfWarn = settings.thresholds.atfWarnMin.toString()
        atfDanger = settings.thresholds.atfDangerMin.toString()
    }

    val imeVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .safeDrawingPadding()
            .imePadding()
            .padding(horizontal = ObdSpacing.Page, vertical = if (imeVisible) 0.dp else ObdSpacing.Page),
        verticalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
    ) {
        if (!imeVisible) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ObdSpacing.ControlMinHeight),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier.weight(1f).padding(end = ObdSpacing.Gutter),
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

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Настройки",
                            color = ObdPalette.TextPrimary,
                            style = ObdTypography.Material.titleMedium
                        )
                        Text(
                            text = "Подключение и АКПП",
                            color = ObdPalette.TextSecondary,
                            style = ObdTypography.Material.labelMedium
                        )
                        if (statusMessage != null) {
                            Text(
                                text = statusMessage!!,
                                color = ObdPalette.NormalGreen,
                                fontSize = 13.sp
                            )
                        }
                    }
                }

                FilledTonalButton(
                    onClick = { viewModel.resetToDefaults() },
                    modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
                    shape = ObdShapes.Pill,
                    elevation = null,
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = ObdPalette.CardSurface,
                        contentColor = ObdPalette.WarnOrange
                    ),
                    border = BorderStroke(1.dp, ObdPalette.WarnOrange.copy(alpha = 0.5f))
                ) {
                    Text("Сбросить настройки", style = ObdTypography.Material.labelLarge)
                }
            }

            HorizontalDivider(thickness = ObdSpacing.Hairline, color = ObdPalette.CardBorder)
        }

        // Two-column settings area
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Left column: Transport + Baud rate + Overheat thresholds
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                SettingsSectionCard(number = "01", title = "Подключение") {
                    Text(
                        text = "Режим работы",
                        color = ObdPalette.TextSecondary,
                        fontSize = 14.sp
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(ObdShapes.SegmentedGroup)
                            .background(ObdPalette.Background)
                            .selectableGroup()
                            .padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        SelectableOptionButton(
                            label = "USB CH340",
                            selected = !settings.useMockMode,
                            modifier = Modifier.weight(1f),
                            onClick = { viewModel.setUseMockMode(false) }
                        )
                        SelectableOptionButton(
                            label = "Эмулятор (Mock)",
                            selected = settings.useMockMode,
                            modifier = Modifier.weight(1f),
                            onClick = { viewModel.setUseMockMode(true) }
                        )
                    }

                    Spacer(modifier = Modifier.height(4.dp))

                    Text(
                        text = "Скорость UART (бод)",
                        color = ObdPalette.TextSecondary,
                        fontSize = 14.sp
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(ObdShapes.SegmentedGroup)
                            .background(ObdPalette.Background)
                            .selectableGroup()
                            .padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        SelectableOptionButton(
                            label = "38400",
                            selected = settings.baudRate == 38400,
                            modifier = Modifier.weight(1f),
                            onClick = { viewModel.setBaudRate(38400) }
                        )
                        SelectableOptionButton(
                            label = "115200",
                            selected = settings.baudRate == 115200,
                            modifier = Modifier.weight(1f),
                            onClick = { viewModel.setBaudRate(115200) }
                        )
                    }
                }

                SettingsSectionCard(number = "02", title = "Пороги перегрева · °C") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SettingInputField(
                            label = "ОЖ: Внимание",
                            value = coolantWarn,
                            onValueChange = { coolantWarn = it.filter { ch -> ch.isDigit() } },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                        SettingInputField(
                            label = "ОЖ: Перегрев",
                            value = coolantDanger,
                            onValueChange = { coolantDanger = it.filter { ch -> ch.isDigit() } },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SettingInputField(
                            label = "АКПП: Внимание",
                            value = atfWarn,
                            onValueChange = { atfWarn = it.filter { ch -> ch.isDigit() } },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                        SettingInputField(
                            label = "АКПП: Перегрев",
                            value = atfDanger,
                            onValueChange = { atfDanger = it.filter { ch -> ch.isDigit() } },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Button(
                        onClick = {
                            viewModel.saveThresholds(
                                coolantWarn = coolantWarn.toIntOrNull(),
                                coolantDanger = coolantDanger.toIntOrNull(),
                                atfWarn = atfWarn.toIntOrNull(),
                                atfDanger = atfDanger.toIntOrNull()
                            )
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ObdSpacing.ControlMinHeight),
                        shape = ObdShapes.Pill,
                        elevation = null,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ObdPalette.AccentCyan,
                            contentColor = ObdPalette.OnAccent
                        )
                    ) {
                        Text("Сохранить пороги", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }

            // Right column: Hyundai 6AT TCU Calibration
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                SettingsSectionCard(number = "03", title = "Калибровка АКПП · Hyundai 6AT") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SettingInputField(
                            label = "Заголовок CAN (ATSH)",
                            value = tcuHeader,
                            onValueChange = { tcuHeader = it.uppercase(Locale.US).take(3) },
                            keyboardType = KeyboardType.Ascii,
                            modifier = Modifier.weight(1f)
                        )
                        SettingInputField(
                            label = "PID запроса (HEX)",
                            value = tcuPid,
                            onValueChange = { tcuPid = it.uppercase(Locale.US).take(6) },
                            keyboardType = KeyboardType.Ascii,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SettingInputField(
                            label = "Индекс байта ATF",
                            value = atfByteIdx,
                            onValueChange = { atfByteIdx = it.filter { ch -> ch.isDigit() } },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                        SettingInputField(
                            label = "Смещение ATF (°C)",
                            value = atfOffset,
                            onValueChange = { input ->
                                atfOffset = input.filterIndexed { idx, ch ->
                                    ch.isDigit() || (ch == '-' && idx == 0)
                                }
                            },
                            keyboardType = KeyboardType.Number,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    SettingInputField(
                        label = "Индекс байта передачи (Gear)",
                        value = gearByteIdx,
                        onValueChange = { gearByteIdx = it.filter { ch -> ch.isDigit() } },
                        keyboardType = KeyboardType.Number,
                        modifier = Modifier.fillMaxWidth()
                    )

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Fallback-расчёт передачи по RPM/Speed",
                                color = ObdPalette.TextPrimary,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = "Если блок 7E1 не отвечает, передача 1–6 вычисляется по оборотам",
                                color = ObdPalette.TextSecondary,
                                fontSize = 12.sp
                            )
                        }
                        Switch(
                            modifier = Modifier.sizeIn(
                                minWidth = ObdSpacing.ControlMinHeight,
                                minHeight = ObdSpacing.ControlMinHeight
                            ),
                            checked = useGearFallback,
                            onCheckedChange = { useGearFallback = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = ObdPalette.OnAccent,
                                checkedTrackColor = ObdPalette.AccentCyan
                            )
                        )
                    }

                    Button(
                        onClick = {
                            viewModel.saveTcuConfig(
                                header = tcuHeader,
                                pid = tcuPid,
                                atfByteIndex = atfByteIdx.toIntOrNull(),
                                atfOffset = atfOffset.toIntOrNull(),
                                gearByteIndex = gearByteIdx.toIntOrNull(),
                                useGearFallback = useGearFallback
                            )
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ObdSpacing.ControlMinHeight),
                        shape = ObdShapes.Pill,
                        elevation = null,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ObdPalette.AccentCyan,
                            contentColor = ObdPalette.OnAccent
                        )
                    ) {
                        Text("Применить настройки АКПП", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsSectionCard(
    number: String,
    title: String,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = ObdPalette.CardSurface,
        shape = ObdShapes.Card,
        border = BorderStroke(ObdSpacing.Hairline, ObdPalette.CardBorder)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(ObdSpacing.Section),
            verticalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(number, color = ObdPalette.TextSecondary, style = ObdTypography.Mono, fontSize = 12.sp)
                Text(title, color = ObdPalette.TextPrimary, style = ObdTypography.Material.titleSmall)
            }
            HorizontalDivider(thickness = ObdSpacing.Hairline, color = ObdPalette.CardBorder)
            content()
        }
    }
}

@Composable
private fun SelectableOptionButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .heightIn(min = ObdSpacing.ControlMinHeight)
            .clip(ObdShapes.Segment)
            .background(if (selected) ObdPalette.CardSurface else Color.Transparent)
            .border(
                ObdSpacing.Hairline,
                if (selected) ObdPalette.AccentCyan else Color.Transparent,
                ObdShapes.Segment
            )
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = ObdSpacing.Compact, vertical = ObdSpacing.Compact),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            color = if (selected) ObdPalette.AccentCyan else ObdPalette.TextSecondary,
            style = if (label.all { it.isDigit() }) ObdTypography.Mono else ObdTypography.Material.labelLarge,
            fontSize = 15.sp
        )
    }
}

@Composable
private fun SettingInputField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    keyboardType: KeyboardType,
    modifier: Modifier = Modifier
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.heightIn(min = ObdSpacing.ControlMinHeight),
        singleLine = true,
        label = { Text(label, style = ObdTypography.Material.labelMedium) },
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        textStyle = ObdTypography.Mono.copy(color = ObdPalette.TextPrimary),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = ObdPalette.AccentCyan,
            unfocusedBorderColor = ObdPalette.CardBorder,
            focusedLabelColor = ObdPalette.AccentCyan,
            unfocusedLabelColor = ObdPalette.TextSecondary,
            focusedContainerColor = ObdPalette.Background,
            unfocusedContainerColor = ObdPalette.Background
        ),
        shape = ObdShapes.Input
    )
}
