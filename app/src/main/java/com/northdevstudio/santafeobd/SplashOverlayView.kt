package com.northdevstudio.santafeobd

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Fullscreen native preload overlay rendering the 1280x720 Santa Fe OBD Monitor artwork
 * plus a row of 8 large circular progress dots below the title, tinted with the app's
 * active accent theme and driven by real WebView + React startup milestones.
 */
class SplashOverlayView(
    context: Context,
    initialAccentTheme: String,
    private val onFadeOutStart: () -> Unit = {},
    private val onDismissed: () -> Unit,
) : View(context) {

    private val tracker = StartupProgressTracker(SystemClock.uptimeMillis())
    private val artBitmap: Bitmap? = runCatching {
        val opts = BitmapFactory.Options().apply { inScaled = false }
        BitmapFactory.decodeResource(resources, R.drawable.splash_screen_art, opts)
    }.getOrNull()
    // Art is pre-scaled once per size so per-frame onDraw blits it 1:1 without resampling.
    private var scaledArtBitmap: Bitmap? = null
    private var scaledArtForWidth: Float = 0f
    private var scaledArtForHeight: Float = 0f

    private val artRect = RectF()
    private val socketFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = SOCKET_FILL_ARGB
    }
    private val socketStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = SOCKET_STROKE_ARGB
    }
    private val dotFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val dotHighlightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private var accentColor: Int = SplashAccentPalette.resolveAccentArgb(initialAccentTheme)
    private var displayProgress: Float = 0f
    private var dotRadiusPx: Float = BASE_DOT_RADIUS_PX
    private var dotStepPx: Float = BASE_DOT_STEP_PX
    private var dotCenterYPx: Float = 0f
    private var glowRadiusPx: Float = BASE_DOT_RADIUS_PX * GLOW_RADIUS_MULTIPLIER
    private var glowShader: RadialGradient? = null
    private var dismissing: Boolean = false
    private var running: Boolean = false

    private val frameTick = object : Runnable {
        override fun run() {
            if (!running || dismissing) return
            val snapshot = tracker.advance(SystemClock.uptimeMillis())
            if (abs(snapshot.displayProgress - displayProgress) > 0.0005f) {
                displayProgress = snapshot.displayProgress
                invalidate()
            }
            if (snapshot.shouldDismiss) {
                beginFadeOut()
                return
            }
            postOnAnimation(this)
        }
    }

    init {
        setBackgroundColor(SplashAccentPalette.SPLASH_BACKGROUND_ARGB)
        isClickable = true
        isFocusable = false
    }

    fun setAccentTheme(themeId: String?) {
        val next = SplashAccentPalette.resolveAccentArgb(themeId)
        if (next == accentColor) return
        accentColor = next
        rebuildGlowShader()
        invalidate()
    }

    fun onWebViewProgress(percent: Int) {
        tracker.onWebViewProgress(percent)
    }

    fun onPageFinished() {
        tracker.onPageFinished(SystemClock.uptimeMillis())
    }

    fun onAppReady() {
        tracker.onAppReady(SystemClock.uptimeMillis())
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!dismissing && !running) {
            running = true
            postOnAnimation(frameTick)
        }
    }

    override fun onDetachedFromWindow() {
        running = false
        removeCallbacks(frameTick)
        animate().cancel()
        releaseScaledArt()
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w <= 0 || h <= 0) return

        val artW = artBitmap?.width?.toFloat() ?: DESIGN_WIDTH_PX
        val artH = artBitmap?.height?.toFloat() ?: DESIGN_HEIGHT_PX
        val scale = minOf(w.toFloat() / artW, h.toFloat() / artH)
        val drawW = artW * scale
        val drawH = artH * scale
        val left = (w - drawW) * 0.5f
        val top = (h - drawH) * 0.5f
        artRect.set(left, top, left + drawW, top + drawH)
        prepareScaledArt(drawW, drawH, left, top)

        val designScale = drawW / DESIGN_WIDTH_PX
        dotRadiusPx = BASE_DOT_RADIUS_PX * designScale
        dotStepPx = BASE_DOT_STEP_PX * designScale
        dotCenterYPx = artRect.top + artRect.height() * DOT_ROW_Y_RATIO
        socketStrokePaint.strokeWidth = (1.5f * designScale).coerceAtLeast(1f)
        glowRadiusPx = dotRadiusPx * GLOW_RADIUS_MULTIPLIER
        rebuildGlowShader()
    }

    private fun prepareScaledArt(drawW: Float, drawH: Float, left: Float, top: Float) {
        if (drawW == scaledArtForWidth && drawH == scaledArtForHeight && scaledArtBitmap != null) return
        val source = artBitmap ?: return
        val targetW = drawW.roundToInt().coerceAtLeast(1)
        val targetH = drawH.roundToInt().coerceAtLeast(1)
        val scaled = runCatching {
            Bitmap.createScaledBitmap(source, targetW, targetH, true)
        }.getOrNull() ?: return
        releaseScaledArt()
        scaledArtBitmap = scaled
        scaledArtForWidth = drawW
        scaledArtForHeight = drawH
        artRect.set(left, top, left + targetW.toFloat(), top + targetH.toFloat())
    }

    private fun releaseScaledArt() {
        val scaled = scaledArtBitmap ?: return
        scaledArtBitmap = null
        scaledArtForWidth = 0f
        scaledArtForHeight = 0f
        if (!scaled.isRecycled && scaled !== artBitmap) {
            scaled.recycle()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val art = scaledArtBitmap ?: artBitmap
        if (art != null && !art.isRecycled) {
            if (art === scaledArtBitmap) {
                canvas.drawBitmap(art, artRect.left, artRect.top, null)
            } else {
                canvas.drawBitmap(art, null, artRect, null)
            }
        }

        val count = StartupProgressTracker.DOT_COUNT
        val totalSpan = (count - 1) * dotStepPx
        val startX = artRect.centerX() - totalSpan * 0.5f
        val cy = dotCenterYPx
        val accentR = Color.red(accentColor)
        val accentG = Color.green(accentColor)
        val accentB = Color.blue(accentColor)

        for (i in 0 until count) {
            val cx = startX + i * dotStepPx
            val intensity = StartupProgressTracker.dotIntensity(displayProgress, i, count)

            // Recessed unlit socket so the full 8-dot track is crisp from frame 0
            canvas.drawCircle(cx, cy, dotRadiusPx, socketFillPaint)
            canvas.drawCircle(cx, cy, dotRadiusPx, socketStrokePaint)

            if (intensity > 0.01f) {
                // Preallocated radial glow translated per dot (no per-frame allocations)
                glowShader?.let { shader ->
                    glowPaint.shader = shader
                    glowPaint.alpha = (intensity * 255f).roundToInt().coerceIn(0, 255)
                    canvas.save()
                    canvas.translate(cx, cy)
                    canvas.drawCircle(0f, 0f, glowRadiusPx, glowPaint)
                    canvas.restore()
                }

                // Subtle swell while a dot ignites, then settles at full crisp diameter
                val ignitePulse = 4f * intensity * (1f - intensity)
                val radius = dotRadiusPx * (0.94f + 0.06f * intensity + 0.08f * ignitePulse)

                dotFillPaint.color = blendArgb(SOCKET_FILL_ARGB, accentColor, intensity)
                canvas.drawCircle(cx, cy, radius, dotFillPaint)

                // Soft backlit specular core matching instrument-cluster LEDs
                val coreR = (accentR + (255 - accentR) * 0.62f).roundToInt().coerceIn(0, 255)
                val coreG = (accentG + (255 - accentG) * 0.62f).roundToInt().coerceIn(0, 255)
                val coreB = (accentB + (255 - accentB) * 0.62f).roundToInt().coerceIn(0, 255)
                dotHighlightPaint.color = Color.argb(
                    (intensity * 135f).roundToInt().coerceIn(0, 255),
                    coreR,
                    coreG,
                    coreB,
                )
                canvas.drawCircle(
                    cx,
                    cy - radius * 0.18f,
                    radius * 0.46f,
                    dotHighlightPaint,
                )
            }
        }
    }

    private fun rebuildGlowShader() {
        val radius = glowRadiusPx.coerceAtLeast(1f)
        val r = Color.red(accentColor)
        val g = Color.green(accentColor)
        val b = Color.blue(accentColor)
        glowShader = RadialGradient(
            0f,
            0f,
            radius,
            intArrayOf(
                Color.argb(120, r, g, b),
                Color.argb(38, r, g, b),
                Color.argb(0, r, g, b),
            ),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP,
        )
    }

    private fun beginFadeOut() {
        if (dismissing) return
        dismissing = true
        running = false
        isClickable = false
        removeCallbacks(frameTick)
        onFadeOutStart()
        animate()
            .alpha(0f)
            .setDuration(FADE_OUT_DURATION_MS)
            .withEndAction {
                (parent as? ViewGroup)?.removeView(this)
                onDismissed()
            }
            .start()
    }

    private fun blendArgb(fromColor: Int, toColor: Int, fraction: Float): Int {
        val t = fraction.coerceIn(0f, 1f)
        val a = (Color.alpha(fromColor) + (Color.alpha(toColor) - Color.alpha(fromColor)) * t).roundToInt()
        val r = (Color.red(fromColor) + (Color.red(toColor) - Color.red(fromColor)) * t).roundToInt()
        val g = (Color.green(fromColor) + (Color.green(toColor) - Color.green(fromColor)) * t).roundToInt()
        val b = (Color.blue(fromColor) + (Color.blue(toColor) - Color.blue(fromColor)) * t).roundToInt()
        return Color.argb(a, r, g, b)
    }

    companion object {
        private const val DESIGN_WIDTH_PX = 1280f
        private const val DESIGN_HEIGHT_PX = 720f
        // Title ends at Y=365px in 720px artwork; 0.614 => Y=442px (clean ~66px gap below text)
        private const val DOT_ROW_Y_RATIO = 0.614f
        // Large, cabin-legible dots: 22px diameter with 22px clear gap (44px center pitch)
        private const val BASE_DOT_RADIUS_PX = 11f
        private const val BASE_DOT_STEP_PX = 44f
        private const val GLOW_RADIUS_MULTIPLIER = 2.25f
        private const val SOCKET_FILL_ARGB = 0xFF22293A.toInt()
        private const val SOCKET_STROKE_ARGB = 0xFF334059.toInt()
        private const val FADE_OUT_DURATION_MS = 280L
    }
}
