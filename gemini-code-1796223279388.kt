package com.northdevstudio.santafeobd.ui.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.data.settings.AppSettings
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    appContainer: AppContainer,
    onBack: () -> Unit
) {
    val repo = appContainer.settingsRepository
    val scope = rememberCoroutineScope()
    val settings by repo.appSettingsFlow.collectAsState(initial = AppSettings())

    // Локальные поля ввода для блока АКПП
    var tcuHeader by remember { mutableStateOf(settings.tcuConfig.header) }
    var tcuPid by remember { mutableStateOf(settings.tcuConfig.pid) }
    var atfByteIdx by remember { mutableStateOf(settings.tcuConfig.atfByteIndex.toString()) }
    var atfOffset by remember { mutableStateOf(settings.tcuConfig.atfOffset.toString()) }
    var gearByteIdx by remember { mutableStateOf(settings.tcuConfig.gearByteIndex.toString()) }
    var useGearFallback by remember { mutableStateOf(settings.tcuConfig.useGearFallback) }

    // Локальные поля ввода для температурных порогов
    var coolantWarn by remember { mutableStateOf(settings.thresholds.coolantWarnMin.toString()) }
    var coolantDanger by remember { mutableStateOf(settings.thresholds.coolantDangerMin.toString()) }
    var atfWarn by remember { mutableStateOf(settings.thresholds.atfWarnMin.toString()) }
    var atfDanger by remember { mutableStateOf(settings.thresholds.atfDangerMin.toString()) }

    var statusMessage by remember { mutableStateOf<String?>(null) }

    // Синхронизируем поля при загрузке из DataStore или после сброса по умолчанию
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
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
                        text = "Настройки подключения и АКПП",
                        color = ObdPalette.TextPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold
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
                onClick = {
                    scope.launch {
                        repo.resetToDefaults()
                        statusMessage = "Настройки сброшены по умолчанию"
                    }
                },
                modifier = Modifier.height(56.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = ObdPalette.CardSurface,
                    contentColor = ObdPalette.WarnOrange
                ),
                border = BorderStroke(1.dp, ObdPalette.WarnOrange.copy(alpha = 0.5f))
            ) {
                Text("Сбросить по умолчанию", fontSize = 15.sp)
            }
        }

        // Двухколоночная область настроек со скроллом (на случай появления экранной клавиатуры)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Левая колонка: Источник данных + Скорость + Пороги
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                SettingsSectionCard(title = "ИСТОЧНИК ДАННЫХ И ПОРТ") {
                    Text(
                        text = "Режим работы",
                        color = ObdPalette.TextSecondary,
                        fontSize = 14.sp
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SelectableOptionButton(
                            label = "USB CH340",
                            selected = !settings.useMockMode,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                scope.launch {
                                    repo.setUseMockMode(false)
                                    statusMessage = "Выбран проводной адаптер USB CH340"
                                }
                            }
                        )
                        SelectableOptionButton(
                            label = "Эмулятор (Mock)",
                            selected = settings.useMockMode,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                scope.launch {
                                    repo.setUseMockMode(true)
                                    statusMessage = "Включён режим эмулятора"
                                }
                            }
                        )
                    }

                    Spacer(modifier = Modifier.height(6.dp))

                    Text(
                        text = "Скорость UART (бод)",
                        color = ObdPalette.TextSecondary,
                        fontSize = 14.sp
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SelectableOptionButton(
                            label = "38400",
                            selected = settings.baudRate == 38400,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                scope.launch {
                                    repo.setBaudRate(38400)
                                    statusMessage = "Скорость порта: 38400 бод"
                                }
                            }
                        )
                        SelectableOptionButton(
                            label = "115200",
                            selected = settings.baudRate == 115200,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                scope.launch {
                                    repo.setBaudRate(115200)
                                    statusMessage = "Скорость порта: 115200 бод"
                                }
                            }
                        )
                    }
                }

                SettingsSectionCard(title = "ПОРОГИ ПЕРЕГРЕВА (°C)") {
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
                            val cWarn = coolantWarn.toIntOrNull()
                            val cDanger = coolantDanger.toIntOrNull()
                            val aWarn = atfWarn.toIntOrNull()
                            val aDanger = atfDanger.toIntOrNull()

                            if (cWarn == null || cDanger == null || aWarn == null || aDanger == null) {
                                statusMessage = "Проверьте числовые значения порогов"
                                return@Button
                            }

                            scope.launch {
                                repo.updateThresholds(
                                    settings.thresholds.copy(
                                        coolantWarnMin = cWarn,
                                        coolantDangerMin = cDanger.coerceAtLeast(cWarn + 1),
                                        atfWarnMin = aWarn,
                                        atfDangerMin = aDanger.coerceAtLeast(aWarn + 1)
                                    )
                                )
                                statusMessage = "Пороги предупреждений сохранены"
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ObdPalette.AccentCyan,
                            contentColor = Color(0xFF061018)
                        )
                    ) {
                        Text("Сохранить пороги", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }

            // Правая колонка: Калибровка блока АКПП (7E1)
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                SettingsSectionCard(title = "КАЛИБРОВКА БЛОКА АКПП (HYUNDAI 6AT)") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        SettingInputField(
                            label = "Заголовок CAN (ATSH)",
                            value = tcuHeader,
                            onValueChange = { tcuHeader = it.uppercase().take(3) },
                            keyboardType = KeyboardType.Ascii,
                            modifier = Modifier.weight(1f)
                        )
                        SettingInputField(
                            label = "PID запроса (HEX)",
                            value = tcuPid,
                            onValueChange = { tcuPid = it.uppercase().take(6) },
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
                            checked = useGearFallback,
                            onCheckedChange = { useGearFallback = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color(0xFF061018),
                                checkedTrackColor = ObdPalette.AccentCyan
                            )
                        )
                    }

                    Button(
                        onClick = {
                            val headerClean = tcuHeader.trim().uppercase()
                            val pidClean = tcuPid.trim().uppercase()
                            val atfIdx = atfByteIdx.toIntOrNull()
                            val offset = atfOffset.toIntOrNull()
                            val gearIdx = gearByteIdx.toIntOrNull()

                            if (headerClean.length != 3 || pidClean.length < 4 ||
                                atfIdx == null || offset == null || gearIdx == null
                            ) {
                                statusMessage = "Проверьте формат заголовка (3 HEX), PID и индексов байтов"
                                return@Button
                            }

                            scope.launch {
                                repo.updateTcuConfig(
                                    TcuConfig(
                                        header = headerClean,
                                        pid = pidClean,
                                        atfByteIndex = atfIdx,
                                        atfOffset = offset,
                                        gearByteIndex = gearIdx,
                                        useGearFallback = useGearFallback
                                    )
                                )
                                statusMessage = "Конфиг АКПП ($headerClean / $pidClean) применён"
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ObdPalette.AccentCyan,
                            contentColor = Color(0xFF061018)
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
    title: String,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = ObdPalette.CardSurface,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.5.dp, ObdPalette.CardBorder)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = title,
                color = ObdPalette.TextSecondary,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 1.sp
            )
            content()
        }
    }
}

@Composable
private fun SelectableOptionButton(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    FilledTonalButton(
        onClick = onClick,
        modifier = modifier.height(54.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = if (selected) ObdPalette.AccentCyan.copy(alpha = 0.2f) else ObdPalette.Background,
            contentColor = if (selected) ObdPalette.AccentCyan else ObdPalette.TextSecondary
        ),
        border = BorderStroke(
            width = if (selected) 2.dp else 1.dp,
            color = if (selected) ObdPalette.AccentCyan else ObdPalette.CardBorder
        )
    ) {
        Text(
            text = label,
            fontSize = 15.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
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
        modifier = modifier,
        singleLine = true,
        label = { Text(label, fontSize = 13.sp) },
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        textStyle = TextStyle(
            fontFamily = FontFamily.Monospace,
            fontSize = 16.sp,
            color = ObdPalette.TextPrimary,
            fontWeight = FontWeight.SemiBold
        ),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = ObdPalette.AccentCyan,
            unfocusedBorderColor = ObdPalette.CardBorder,
            focusedLabelColor = ObdPalette.AccentCyan,
            unfocusedLabelColor = ObdPalette.TextSecondary,
            focusedContainerColor = ObdPalette.Background,
            unfocusedContainerColor = ObdPalette.Background
        ),
        shape = RoundedCornerShape(12.dp)
    )
}