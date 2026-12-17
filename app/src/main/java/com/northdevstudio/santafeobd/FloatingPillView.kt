package com.northdevstudio.santafeobd

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import androidx.core.content.ContextCompat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt

class FloatingPillView(context: Context) : View(context) {
    private fun sp(value: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, resources.displayMetrics)

    private val backgroundDrawable = GradientDrawable()
    private val hoursPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(18f)
    }
    private val unitPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(12f)
    }
    private val limitPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(11.5f)
    }
    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        letterSpacing = 0.03f
        textSize = sp(11f)
    }
    private val tempValuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(18f)
    }
    private val mixValuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(16.5f)
    }
    private val mixUnitPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(11f)
    }
    private val dividerPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val alertLabelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        letterSpacing = 0.01f
        textSize = sp(15.5f)
    }
    private val alertTagPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        letterSpacing = 0.06f
        textSize = sp(10f)
    }
    private val bannerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        fontFeatureSettings = "tnum"
        textSize = sp(15.5f)
    }
    private val tagBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(61, 0, 0, 0)
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val oilIcon = ContextCompat.getDrawable(context, R.drawable.ic_pill_oil)?.mutate()
    private val warnIcon = ContextCompat.getDrawable(context, R.drawable.ic_pill_warn)?.mutate()
    private val critIcon = ContextCompat.getDrawable(context, R.drawable.ic_pill_crit)?.mutate()
    private val checkIcon = ContextCompat.getDrawable(context, R.drawable.ic_pill_check)?.mutate()
    private val rect = RectF()

    private var payload = FloatingPillPayload()
    private var pulseAnimator: ValueAnimator? = null
    private var pulseFactor = 0f
    private var bounceAnimator: ValueAnimator? = null
    private var bounceScale = 1f
    private var userScale = 1f
    private var baseContentWidth = 0
    private var baseContentHeight = 0
    private var currentStyle = "dark"
    private var primaryTextColor = COLOR_DARK_TEXT
    private var mutedTextColor = COLOR_DARK_TEXT

    private val minWidthPx = dp(168)
    private val heightPx = dp(48)
    private val paddingLeftPx = dp(12)
    private val paddingRightPx = dp(15)
    private val gapPx = dp(8)
    private val dotSizePx = dp(8)
    private val iconSizePx = dp(17)
    private val alertIconSizePx = dp(18)
    private val tagHeightPx = dp(20)
    private val tagPadPx = dp(7)
    private val trackInsetPx = dp(16)
    private val trackBottomPx = dp(4)
    private val trackHeightPx = dp(3)
    private val labelGapPx = dp(4)
    private val pairGapPx = dp(8)
    private val dividerWidthPx = dp(1).coerceAtLeast(1)
    private val dividerHeightPx = dp(18)

    init {
        background = backgroundDrawable
        elevation = dp(8).toFloat()
        contentDescription = "Плавающая пилюля моточасов"
        isClickable = true
        isFocusable = true
        configureTheme()
    }

    val scaleFactor: Float
        get() = userScale

    fun setUserScale(scale: Float) {
        val clamped = scale.coerceIn(MIN_SCALE, MAX_SCALE)
        if (abs(clamped - userScale) < 0.001f) return
        userScale = clamped
        updateCornerRadius()
        requestLayout()
        invalidate()
    }

    private val effectiveScale: Float
        get() = userScale * bounceScale

    private fun updateCornerRadius() {
        backgroundDrawable.cornerRadius = heightPx * effectiveScale / 2f
    }

    fun updatePayload(next: FloatingPillPayload) {
        if (next == payload) return
        val hadBanner = isReadyBanner()
        payload = next
        configureTheme()
        contentDescription = buildContentDescription()
        syncPulse()
        requestLayout()
        invalidate()
        if (!hadBanner && isReadyBanner() && visibility == View.VISIBLE) {
            playModeSwitchPulse()
        }
    }

    fun setVisiblePill(visible: Boolean) {
        if (!visible) {
            stopPulse()
            stopBounce()
            if (visibility != View.GONE) visibility = View.GONE
            return
        }
        if (visibility != View.VISIBLE) visibility = View.VISIBLE
        syncPulse()
    }

    fun stopPulse() {
        val animator = pulseAnimator
        pulseAnimator = null
        animator?.cancel()
        if (pulseFactor != 0f || animator != null) {
            pulseFactor = 0f
            configureTheme()
            invalidate()
        }
    }

    /** Brief scale impulse (0.94 -> 1.04 -> 1.0) confirming a long-press content-mode switch. */
    fun playModeSwitchPulse() {
        bounceAnimator?.cancel()
        bounceScale = 0.94f
        updateCornerRadius()
        requestLayout()
        invalidate()
        val animator = ValueAnimator.ofFloat(0.94f, 1.04f, 1f).apply {
            duration = BOUNCE_DURATION_MS
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { animation ->
                bounceScale = animation.animatedValue as Float
                updateCornerRadius()
                requestLayout()
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (bounceAnimator === animation) bounceAnimator = null
                    bounceScale = 1f
                    updateCornerRadius()
                    requestLayout()
                    invalidate()
                }
            })
        }
        bounceAnimator = animator
        animator.start()
    }

    private fun stopBounce() {
        val animator = bounceAnimator
        bounceAnimator = null
        animator?.cancel()
        if (bounceScale != 1f || animator != null) {
            bounceScale = 1f
            updateCornerRadius()
            requestLayout()
            invalidate()
        }
    }

    private fun activeAlertLevel(): String? {
        if (!payload.alertEscalationEnabled) return null
        return payload.alertLevel.takeIf { it == "warn" || it == "crit" }
    }

    private fun bannerText(): String = payload.infoBannerText.trim()

    private fun isReadyBanner(): Boolean =
        activeAlertLevel() == null && bannerText().isNotEmpty()

    private fun contentMode(): String = when (payload.contentMode) {
        "temps", "mix" -> payload.contentMode
        else -> "hours"
    }

    private fun effectiveCoolant(): Double? =
        if (payload.isEcuLive) payload.coolantTempC else null

    private fun effectiveAtf(): Double? =
        if (payload.isEcuLive) payload.atfTempC else null

    private fun formatTemp(celsius: Double?): String {
        if (celsius == null) return "\u2014"
        val rounded = celsius.roundToInt()
        return if (rounded < 0) "\u2212${abs(rounded)}°" else "$rounded°"
    }

    private fun tempDescription(celsius: Double?): String {
        if (celsius == null) return "нет данных"
        return "${celsius.roundToInt()} градусов"
    }

    private fun tempColor(celsius: Double?, isAtf: Boolean): Int {
        if (currentStyle == "accent") return payload.accentOnSolidHex
        if (celsius == null) return mutedTextColor
        val light = currentStyle == "light"
        if (celsius < COLD_ZONE_C) {
            return if (light) COLOR_COLD_LIGHT else COLOR_COLD_DARK
        }
        val hotThreshold = if (isAtf) ATF_HOT_ZONE_C else COOLANT_HOT_ZONE_C
        if (celsius >= hotThreshold) {
            return if (light) COLOR_HOT_LIGHT else COLOR_HOT_DARK
        }
        return if (light) COLOR_OK_LIGHT else COLOR_OK_DARK
    }

    private fun resourceDotColor(): Int = when {
        payload.resourceStatus == "crit" -> COLOR_CRIT_DOT
        payload.resourceStatus == "warn" -> COLOR_WARN_DOT
        payload.recording -> COLOR_OK_DARK
        else -> COLOR_IDLE_DOT
    }

    private fun liveDotColor(): Int {
        if (!payload.isEcuLive) return COLOR_IDLE_DOT
        val coolant = payload.coolantTempC
        val atf = payload.atfTempC
        if (coolant != null && coolant < COLD_ZONE_C) return COLOR_COLD_DARK
        if ((coolant != null && coolant >= COOLANT_HOT_ZONE_C) ||
            (atf != null && atf >= ATF_HOT_ZONE_C)
        ) {
            return COLOR_WARN_DOT
        }
        return COLOR_OK_DARK
    }

    private fun buildContentDescription(): String {
        val level = activeAlertLevel()
        if (level != null) {
            val label = alertLabelText(level)
            return if (level == "crit") "Критическая тревога: $label" else "Предупреждение: $label"
        }
        if (isReadyBanner()) return bannerText()
        val coolant = effectiveCoolant()
        val atf = effectiveAtf()
        return when (contentMode()) {
            "temps" ->
                "ОЖ ${tempDescription(coolant)}, АКПП ${tempDescription(atf)}"
            "mix" -> String.format(
                Locale.US,
                "Моточасы %.1f, ОЖ %s, АКПП %s",
                payload.hours,
                tempDescription(coolant),
                tempDescription(atf),
            )
            else -> String.format(
                Locale.US,
                "Моточасы %.1f из %.0f, %s",
                payload.hours,
                payload.limit,
                statusDescription(),
            )
        }
    }

    private fun alertLabelText(level: String): String {
        val raw = payload.alertLabel.trim()
        if (raw.isNotEmpty()) return raw
        return if (level == "crit") "КРИТИЧЕСКАЯ ТРЕВОГА" else "ВНИМАНИЕ"
    }

    private fun alertTagText(): String {
        val caption = payload.alertTabCaption.trim()
        if (caption.isEmpty()) return ""
        return "${caption.uppercase(Locale.getDefault())} ▸"
    }

    private fun statusDescription(): String = when {
        payload.resourceStatus == "crit" -> "ресурс выработан"
        payload.resourceStatus == "warn" -> "ресурс менее 15 процентов"
        payload.recording -> "учёт активен"
        else -> "учёт на паузе"
    }

    private fun syncPulse() {
        val shouldPulse = activeAlertLevel() == "crit" && visibility == View.VISIBLE && isAttachedToWindow
        if (!shouldPulse) {
            if (pulseAnimator != null) stopPulse()
            return
        }
        if (pulseAnimator?.isRunning == true) return
        val animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = PULSE_DURATION_MS
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            interpolator = AccelerateDecelerateInterpolator()
            addUpdateListener { animation ->
                pulseFactor = animation.animatedValue as Float
                applyAppearance()
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationCancel(animation: Animator) {
                    pulseFactor = 0f
                }
            })
        }
        pulseAnimator = animator
        animator.start()
    }

    private fun applyAppearance() {
        val level = activeAlertLevel()
        if (level != null) {
            val bgColor: Int
            val borderColor: Int
            val textColor: Int
            val icon: Drawable?
            when (level) {
                "crit" -> {
                    bgColor = Color.parseColor("#DC1E46")
                    val base = Color.parseColor("#FECDD3")
                    val alpha = (255f * (0.5f + 0.5f * pulseFactor)).roundToInt().coerceIn(0, 255)
                    borderColor = Color.argb(alpha, Color.red(base), Color.green(base), Color.blue(base))
                    textColor = Color.WHITE
                    icon = critIcon
                }
                else -> {
                    bgColor = Color.parseColor("#5C2806")
                    borderColor = Color.parseColor("#F59E0B")
                    textColor = Color.parseColor("#FEF3C7")
                    icon = warnIcon
                }
            }
            backgroundDrawable.apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = heightPx * effectiveScale / 2f
                setColor(bgColor)
                setStroke(dp(2), borderColor)
            }
            alertLabelPaint.color = textColor
            alertTagPaint.color = textColor
            icon?.setTint(textColor)
            return
        }

        if (isReadyBanner()) {
            backgroundDrawable.apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = heightPx * effectiveScale / 2f
                setColors(intArrayOf(COLOR_READY_BG_START, COLOR_READY_BG_END))
                setStroke(dp(2), COLOR_READY_BORDER)
            }
            currentStyle = "ready"
            primaryTextColor = Color.WHITE
            mutedTextColor = Color.WHITE
            bannerPaint.color = Color.WHITE
            checkIcon?.setTint(Color.WHITE)
            return
        }

        val style = when (payload.theme) {
            "dark", "light", "glass", "accent" -> payload.theme
            else -> if (payload.resolvedAppTheme == "light") "light" else "dark"
        }
        currentStyle = style

        val bgColor: Int
        val textColor: Int
        val borderColor: Int
        val iconColor: Int
        val trackColor: Int
        val borderWidthPx: Int

        when (style) {
            "light" -> {
                bgColor = Color.WHITE
                textColor = Color.parseColor("#0F172A")
                borderColor = Color.argb(41, 15, 23, 42)
                iconColor = payload.accentHex
                trackColor = Color.argb(31, 15, 23, 42)
                borderWidthPx = dp(1.5f).coerceAtLeast(1)
            }
            "glass" -> {
                bgColor = Color.parseColor("#BD0A0F1A")
                textColor = COLOR_DARK_TEXT
                borderColor = Color.parseColor("#3DFFFFFF")
                iconColor = payload.accentHex
                trackColor = Color.argb(61, 148, 163, 184)
                borderWidthPx = dp(1f).coerceAtLeast(1)
            }
            "accent" -> {
                bgColor = payload.accentHex
                textColor = payload.accentOnSolidHex
                borderColor = Color.argb(56, 255, 255, 255)
                iconColor = payload.accentOnSolidHex
                trackColor = Color.argb(56, 0, 0, 0)
                borderWidthPx = dp(1.5f).coerceAtLeast(1)
            }
            else -> {
                bgColor = Color.parseColor("#111827")
                textColor = COLOR_DARK_TEXT
                borderColor = Color.argb(87, 148, 163, 184)
                iconColor = payload.accentHex
                trackColor = Color.argb(61, 148, 163, 184)
                borderWidthPx = dp(1.5f).coerceAtLeast(1)
            }
        }

        primaryTextColor = textColor
        val muted = withAlpha(textColor, 0.68f)
        mutedTextColor = muted

        backgroundDrawable.apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = heightPx * effectiveScale / 2f
            setColor(bgColor)
            setStroke(borderWidthPx, borderColor)
        }
        hoursPaint.color = textColor
        unitPaint.color = textColor
        limitPaint.color = muted
        labelPaint.color = muted
        tempValuePaint.color = textColor
        mixValuePaint.color = textColor
        mixUnitPaint.color = withAlpha(textColor, 0.8f)
        dividerPaint.color = withAlpha(textColor, 0.22f)
        dotPaint.color = when (contentMode()) {
            "temps", "mix" -> liveDotColor()
            else -> resourceDotColor()
        }
        trackPaint.color = trackColor
        fillPaint.color = when {
            payload.resourceStatus == "crit" -> COLOR_CRIT_DOT
            payload.resourceStatus == "warn" -> COLOR_WARN_DOT
            style == "accent" -> payload.accentOnSolidHex
            payload.recording -> COLOR_OK_DARK
            else -> payload.accentHex
        }
        oilIcon?.setTint(iconColor)
    }

    private fun withAlpha(color: Int, factor: Float): Int =
        Color.argb(
            (Color.alpha(color) * factor).roundToInt().coerceIn(0, 255),
            Color.red(color),
            Color.green(color),
            Color.blue(color),
        )

    private fun configureTheme() = applyAppearance()

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        syncPulse()
    }

    override fun onDetachedFromWindow() {
        stopPulse()
        stopBounce()
        super.onDetachedFromWindow()
    }

    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        super.onVisibilityChanged(changedView, visibility)
        if (visibility == View.VISIBLE) {
            syncPulse()
        } else {
            stopPulse()
            stopBounce()
        }
    }

    private fun measureHoursWidth(): Float {
        val hoursText = formatHours()
        val unitText = "ч"
        val limitText = "/${formatLimit()}"
        return paddingLeftPx +
            dotSizePx +
            gapPx +
            iconSizePx +
            gapPx +
            hoursPaint.measureText(hoursText) +
            dp(2) +
            unitPaint.measureText(unitText) +
            gapPx +
            limitPaint.measureText(limitText) +
            paddingRightPx
    }

    private fun measureTempsWidth(): Float {
        val coolantText = formatTemp(effectiveCoolant())
        val atfText = formatTemp(effectiveAtf())
        return paddingLeftPx +
            dotSizePx +
            gapPx +
            labelPaint.measureText("ОЖ") +
            labelGapPx +
            tempValuePaint.measureText(coolantText) +
            pairGapPx +
            dividerWidthPx +
            pairGapPx +
            labelPaint.measureText("АКПП") +
            labelGapPx +
            tempValuePaint.measureText(atfText) +
            paddingRightPx
    }

    private fun measureMixWidth(): Float {
        val coolantText = formatTemp(effectiveCoolant())
        val atfText = formatTemp(effectiveAtf())
        return paddingLeftPx +
            dotSizePx +
            gapPx +
            mixValuePaint.measureText(formatHours()) +
            dp(1) +
            mixUnitPaint.measureText("ч") +
            pairGapPx +
            dividerWidthPx +
            pairGapPx +
            mixValuePaint.measureText(coolantText) +
            dp(2) +
            limitPaint.measureText("/") +
            dp(2) +
            mixValuePaint.measureText(atfText) +
            paddingRightPx
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val alertLevel = activeAlertLevel()
        val contentWidth = if (alertLevel != null) {
            val label = alertLabelText(alertLevel)
            val tag = alertTagText()
            paddingLeftPx +
                alertIconSizePx +
                gapPx +
                alertLabelPaint.measureText(label) +
                (if (tag.isNotEmpty()) gapPx + alertTagPaint.measureText(tag) + tagPadPx * 2 else 0f) +
                paddingRightPx
        } else if (isReadyBanner()) {
            paddingLeftPx +
                alertIconSizePx +
                gapPx +
                bannerPaint.measureText(bannerText()) +
                paddingRightPx
        } else {
            when (contentMode()) {
                "temps" -> measureTempsWidth()
                "mix" -> measureMixWidth()
                else -> measureHoursWidth()
            }
        }
        val desiredWidth = max(minWidthPx, ceil(contentWidth).toInt())
        baseContentWidth = desiredWidth
        baseContentHeight = heightPx
        val scaledWidth = ceil(desiredWidth * effectiveScale).toInt().coerceAtLeast(1)
        val scaledHeight = ceil(heightPx * effectiveScale).toInt().coerceAtLeast(1)
        setMeasuredDimension(
            resolveSize(scaledWidth, widthMeasureSpec),
            resolveSize(scaledHeight, heightMeasureSpec),
        )
    }

    private val contentWidthPx: Float
        get() = (if (baseContentWidth > 0) baseContentWidth else width).toFloat()

    private val contentHeightPx: Float
        get() = (if (baseContentHeight > 0) baseContentHeight else height).toFloat()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val scaled = effectiveScale != 1f
        if (scaled) {
            canvas.save()
            canvas.scale(effectiveScale, effectiveScale)
        }
        val alertLevel = activeAlertLevel()
        if (alertLevel != null) {
            drawAlert(canvas, alertLevel)
        } else if (isReadyBanner()) {
            drawReadyBanner(canvas)
        } else {
            when (contentMode()) {
                "temps" -> drawTemps(canvas)
                "mix" -> drawMix(canvas)
                else -> drawHours(canvas)
            }
        }
        if (scaled) {
            canvas.restore()
        }
    }

    private fun drawHours(canvas: Canvas) {
        val cy = contentHeightPx / 2f - dp(1)
        var x = paddingLeftPx.toFloat()

        canvas.drawCircle(x + dotSizePx / 2f, cy, dotSizePx / 2f, dotPaint)
        x += dotSizePx + gapPx

        val iconTop = cy - iconSizePx / 2f
        oilIcon?.let { icon ->
            icon.setBounds(x.roundToInt(), iconTop.roundToInt(), (x + iconSizePx).roundToInt(), (iconTop + iconSizePx).roundToInt())
            icon.draw(canvas)
        }
        x += iconSizePx + gapPx

        val baseline = cy - (hoursPaint.ascent() + hoursPaint.descent()) / 2f
        val hoursText = formatHours()
        canvas.drawText(hoursText, x, baseline, hoursPaint)
        x += hoursPaint.measureText(hoursText) + dp(2)

        canvas.drawText("ч", x, baseline, unitPaint)
        x += unitPaint.measureText("ч") + gapPx

        canvas.drawText("/${formatLimit()}", x, baseline, limitPaint)

        drawResourceTrack(canvas)
    }

    private fun drawTemps(canvas: Canvas) {
        val cy = contentHeightPx / 2f - dp(1)
        var x = paddingLeftPx.toFloat()

        canvas.drawCircle(x + dotSizePx / 2f, cy, dotSizePx / 2f, dotPaint)
        x += dotSizePx + gapPx

        val labelBaseline = cy - (labelPaint.ascent() + labelPaint.descent()) / 2f
        val valueBaseline = cy - (tempValuePaint.ascent() + tempValuePaint.descent()) / 2f

        canvas.drawText("ОЖ", x, labelBaseline, labelPaint)
        x += labelPaint.measureText("ОЖ") + labelGapPx
        val coolant = effectiveCoolant()
        val coolantText = formatTemp(coolant)
        tempValuePaint.color = tempColor(coolant, isAtf = false)
        canvas.drawText(coolantText, x, valueBaseline, tempValuePaint)
        x += tempValuePaint.measureText(coolantText) + pairGapPx

        drawDivider(canvas, x, cy)
        x += dividerWidthPx + pairGapPx

        canvas.drawText("АКПП", x, labelBaseline, labelPaint)
        x += labelPaint.measureText("АКПП") + labelGapPx
        val atf = effectiveAtf()
        val atfText = formatTemp(atf)
        tempValuePaint.color = tempColor(atf, isAtf = true)
        canvas.drawText(atfText, x, valueBaseline, tempValuePaint)
    }

    private fun drawMix(canvas: Canvas) {
        val cy = contentHeightPx / 2f - dp(1)
        var x = paddingLeftPx.toFloat()

        canvas.drawCircle(x + dotSizePx / 2f, cy, dotSizePx / 2f, dotPaint)
        x += dotSizePx + gapPx

        val valueBaseline = cy - (mixValuePaint.ascent() + mixValuePaint.descent()) / 2f
        val unitBaseline = cy - (mixUnitPaint.ascent() + mixUnitPaint.descent()) / 2f
        val slashBaseline = cy - (limitPaint.ascent() + limitPaint.descent()) / 2f

        val hoursText = formatHours()
        mixValuePaint.color = primaryTextColor
        canvas.drawText(hoursText, x, valueBaseline, mixValuePaint)
        x += mixValuePaint.measureText(hoursText) + dp(1)
        canvas.drawText("ч", x, unitBaseline, mixUnitPaint)
        x += mixUnitPaint.measureText("ч") + pairGapPx

        drawDivider(canvas, x, cy)
        x += dividerWidthPx + pairGapPx

        val coolant = effectiveCoolant()
        val coolantText = formatTemp(coolant)
        mixValuePaint.color = tempColor(coolant, isAtf = false)
        canvas.drawText(coolantText, x, valueBaseline, mixValuePaint)
        x += mixValuePaint.measureText(coolantText) + dp(2)

        canvas.drawText("/", x, slashBaseline, limitPaint)
        x += limitPaint.measureText("/") + dp(2)

        val atf = effectiveAtf()
        val atfText = formatTemp(atf)
        mixValuePaint.color = tempColor(atf, isAtf = true)
        canvas.drawText(atfText, x, valueBaseline, mixValuePaint)

        drawResourceTrack(canvas)
    }

    private fun drawDivider(canvas: Canvas, x: Float, cy: Float) {
        val half = dividerHeightPx / 2f
        rect.set(x, cy - half, x + dividerWidthPx, cy + half)
        canvas.drawRect(rect, dividerPaint)
    }

    private fun drawResourceTrack(canvas: Canvas) {
        val w = contentWidthPx
        val h = contentHeightPx
        val trackLeft = trackInsetPx.toFloat()
        val trackRight = w - trackInsetPx.toFloat()
        val trackTop = h - trackBottomPx - trackHeightPx
        val trackBottom = h - trackBottomPx.toFloat()
        val radius = trackHeightPx / 2f
        rect.set(trackLeft, trackTop.toFloat(), trackRight, trackBottom)
        canvas.drawRoundRect(rect, radius, radius, trackPaint)

        val ratio = (payload.hours / payload.limit).coerceIn(0.0, 1.0)
        val fillWidth = (trackRight - trackLeft) * ratio.toFloat()
        if (fillWidth > 0f) {
            rect.set(trackLeft, trackTop.toFloat(), trackLeft + fillWidth, trackBottom)
            canvas.drawRoundRect(rect, radius, radius, fillPaint)
        }
    }

    private fun drawAlert(canvas: Canvas, level: String) {
        val cy = contentHeightPx / 2f - dp(1)
        var x = paddingLeftPx.toFloat()

        val icon = if (level == "crit") critIcon else warnIcon
        val iconTop = cy - alertIconSizePx / 2f
        icon?.let { drawable ->
            drawable.setBounds(
                x.roundToInt(),
                iconTop.roundToInt(),
                (x + alertIconSizePx).roundToInt(),
                (iconTop + alertIconSizePx).roundToInt(),
            )
            drawable.draw(canvas)
        }
        x += alertIconSizePx + gapPx

        val label = alertLabelText(level)
        val baseline = cy - (alertLabelPaint.ascent() + alertLabelPaint.descent()) / 2f
        canvas.drawText(label, x, baseline, alertLabelPaint)
        x += alertLabelPaint.measureText(label)

        val tag = alertTagText()
        if (tag.isNotEmpty()) {
            x += gapPx
            val tagWidth = alertTagPaint.measureText(tag) + tagPadPx * 2f
            val tagTop = cy - tagHeightPx / 2f
            val tagBottom = cy + tagHeightPx / 2f
            rect.set(x, tagTop, x + tagWidth, tagBottom)
            val radius = tagHeightPx / 2f
            canvas.drawRoundRect(rect, radius, radius, tagBgPaint)
            val tagBaseline = cy - (alertTagPaint.ascent() + alertTagPaint.descent()) / 2f
            canvas.drawText(tag, x + tagPadPx, tagBaseline, alertTagPaint)
        }
    }

    private fun drawReadyBanner(canvas: Canvas) {
        val cy = contentHeightPx / 2f
        var x = paddingLeftPx.toFloat()

        checkIcon?.let { drawable ->
            val iconTop = cy - alertIconSizePx / 2f
            drawable.setBounds(
                x.roundToInt(),
                iconTop.roundToInt(),
                (x + alertIconSizePx).roundToInt(),
                (iconTop + alertIconSizePx).roundToInt(),
            )
            drawable.draw(canvas)
        }
        x += alertIconSizePx + gapPx

        val text = bannerText()
        val baseline = cy - (bannerPaint.ascent() + bannerPaint.descent()) / 2f
        canvas.drawText(text, x, baseline, bannerPaint)
    }

    private fun formatHours(): String = String.format(Locale.US, "%.1f", payload.hours)

    private fun formatLimit(): String {
        val rounded = payload.limit.roundToInt()
        return if (abs(payload.limit - rounded) < 0.05) {
            rounded.toString()
        } else {
            String.format(Locale.US, "%.1f", payload.limit)
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).roundToInt()

    private fun dp(value: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics).roundToInt()

    companion object {
        const val MIN_SCALE = 0.75f
        const val MAX_SCALE = 1.6f
        private const val PULSE_DURATION_MS = 1100L
        private const val BOUNCE_DURATION_MS = 260L
        private const val COLD_ZONE_C = 45.0
        private const val COOLANT_HOT_ZONE_C = 98.0
        private const val ATF_HOT_ZONE_C = 96.0

        private val COLOR_DARK_TEXT = Color.parseColor("#F8FAFC")
        private val COLOR_READY_BG_START = Color.parseColor("#065F46")
        private val COLOR_READY_BG_END = Color.parseColor("#059669")
        private val COLOR_READY_BORDER = Color.parseColor("#6EE7B7")
        private val COLOR_IDLE_DOT = Color.parseColor("#64748B")
        private val COLOR_CRIT_DOT = Color.parseColor("#F43F5E")
        private val COLOR_WARN_DOT = Color.parseColor("#F59E0B")
        private val COLOR_COLD_DARK = Color.parseColor("#38BDF8")
        private val COLOR_OK_DARK = Color.parseColor("#34D399")
        private val COLOR_HOT_DARK = Color.parseColor("#FB923C")
        private val COLOR_COLD_LIGHT = Color.parseColor("#0284C7")
        private val COLOR_OK_LIGHT = Color.parseColor("#059669")
        private val COLOR_HOT_LIGHT = Color.parseColor("#C2410C")
    }
}
