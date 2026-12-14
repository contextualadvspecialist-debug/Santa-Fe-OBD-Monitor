package com.northdevstudio.santafeobd.domain.model

data class AlertThresholds(
    val coolantColdMax: Int = 59,
    val coolantWarnMin: Int = 103,
    val coolantDangerMin: Int = 108,
    val atfColdMax: Int = 39,
    val atfWarnMin: Int = 96,
    val atfDangerMin: Int = 106,
    val rpmRedline: Int = 5500
)
