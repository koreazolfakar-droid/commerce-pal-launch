package store.spacecallapp.app

import androidx.compose.ui.graphics.Color
import kotlin.math.pow
import kotlin.math.roundToInt

/** Mirrors src/lib/brandColor.ts for the optional public CMS accent. */
internal object StorefrontBrand {
    private val rgbHex = Regex("#[0-9a-fA-F]{6}")

    fun normalize(value: Any?): String? =
        (value as? String)?.trim()?.takeIf(rgbHex::matches)?.lowercase()

    fun colors(value: String, dark: Boolean): Pair<Color, Color>? {
        val rgb = (normalize(value) ?: return null).drop(1).chunked(2).map { it.toInt(16) }
        val target = if (dark) 255 else 0
        val background = luminance(List(3) { if (dark) 55 else 245 })
        for (step in 0..100) {
            val adjusted = rgb.map { (it + (target - it) * (step / 100.0)).roundToInt() }
            val level = luminance(adjusted)
            if (contrast(level, background) < 4.5) continue
            val foreground = if (contrast(level, 1.0) >= contrast(level, 0.0)) Color.White else Color.Black
            return Color(adjusted[0], adjusted[1], adjusted[2]) to foreground
        }
        return if (dark) Color.White to Color.Black else Color.Black to Color.White
    }

    private fun luminance(rgb: List<Int>): Double {
        val linear = rgb.map {
            val value = it / 255.0
            if (value <= .04045) value / 12.92 else ((value + .055) / 1.055).pow(2.4)
        }
        return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722
    }

    private fun contrast(a: Double, b: Double) = (maxOf(a, b) + .05) / (minOf(a, b) + .05)
}
