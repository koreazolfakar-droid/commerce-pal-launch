package store.spacecallapp.app

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val StorefrontShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@OptIn(ExperimentalTextApi::class)
@Composable
internal fun SpaceCallTheme(arabic: Boolean, dark: Boolean, brandColor: String = "", content: @Composable () -> Unit) {
    val typography = remember(arabic) {
        val id = if (arabic) R.font.cairo_storefront else R.font.plus_jakarta_storefront
        val family = FontFamily(listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold,
            FontWeight.Bold, FontWeight.ExtraBold, FontWeight.Black).map { weight ->
            Font(id, weight = weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))
        })
        val base = Typography()
        val type = base.copy(
            displayLarge = base.displayLarge.copy(fontFamily = family),
            displayMedium = base.displayMedium.copy(fontFamily = family),
            displaySmall = base.displaySmall.copy(fontFamily = family),
            headlineLarge = base.headlineLarge.copy(fontFamily = family),
            headlineMedium = base.headlineMedium.copy(fontFamily = family),
            titleMedium = base.titleMedium.copy(fontFamily = family),
            titleSmall = base.titleSmall.copy(fontFamily = family),
            headlineSmall = base.headlineSmall.copy(fontFamily = family, fontSize = StorefrontTypography.SCREEN_TITLE_SP.sp,
                lineHeight = if (arabic) 34.sp else 32.sp, fontWeight = FontWeight.Bold),
            titleLarge = base.titleLarge.copy(fontFamily = family, fontSize = StorefrontTypography.SECTION_TITLE_SP.sp,
                lineHeight = if (arabic) 30.sp else 26.sp),
            bodyLarge = base.bodyLarge.copy(fontFamily = family, fontSize = StorefrontTypography.BODY_SP.sp,
                lineHeight = if (arabic) 26.sp else 24.sp),
            bodyMedium = base.bodyMedium.copy(fontFamily = family, fontSize = StorefrontTypography.CARD_TITLE_SP.sp,
                lineHeight = if (arabic) 22.sp else 20.sp),
            bodySmall = base.bodySmall.copy(fontFamily = family, fontSize = StorefrontTypography.DETAIL_SP.sp,
                lineHeight = if (arabic) 19.sp else 17.sp),
            labelLarge = base.labelLarge.copy(fontFamily = family),
            labelMedium = base.labelMedium.copy(fontFamily = family),
            labelSmall = base.labelSmall.copy(fontFamily = family, fontSize = 11.sp, lineHeight = if (arabic) 17.sp else 15.sp),
        )
        if (arabic) {
            val fontPadding = PlatformTextStyle(includeFontPadding = true)
            type.copy(
                headlineSmall = type.headlineSmall.copy(platformStyle = fontPadding),
                titleLarge = type.titleLarge.copy(platformStyle = fontPadding),
                titleMedium = type.titleMedium.copy(platformStyle = fontPadding),
                titleSmall = type.titleSmall.copy(platformStyle = fontPadding),
                bodyLarge = type.bodyLarge.copy(platformStyle = fontPadding),
                bodyMedium = type.bodyMedium.copy(platformStyle = fontPadding),
                bodySmall = type.bodySmall.copy(platformStyle = fontPadding),
                labelLarge = type.labelLarge.copy(platformStyle = fontPadding),
                labelMedium = type.labelMedium.copy(platformStyle = fontPadding),
                labelSmall = type.labelSmall.copy(platformStyle = fontPadding),
            )
        } else type
    }
    val t = StorefrontColors
    val chrome by StoreBottomNavState.config.collectAsStateWithLifecycle()
    val accent = brandColor.ifBlank { chrome.brandColor }
    val brand = remember(accent, dark) { StorefrontBrand.colors(accent, dark) }
    val colors = remember(brand, dark) {
        if (dark) darkColorScheme(
            primary = brand?.first ?: Color(t.darkPrimary), onPrimary = brand?.second ?: Color(t.darkOnPrimary),
            background = Color(t.darkBackground), onBackground = Color(t.darkText),
            surface = Color(t.darkSurface), onSurface = Color(t.darkText),
            surfaceVariant = Color(t.darkSurfaceVariant), onSurfaceVariant = Color(t.darkMuted),
            outline = Color(t.darkBorder), outlineVariant = Color(t.darkBorder),
            primaryContainer = Color(t.darkAccent), onPrimaryContainer = Color(t.darkPrimary),
            tertiary = Color(t.darkSuccess), onTertiary = Color(t.darkOnSuccess),
            error = Color(t.darkError), onError = Color(t.darkOnError),
        ) else lightColorScheme(
            primary = brand?.first ?: Color(t.lightPrimary), onPrimary = brand?.second ?: Color(t.lightOnPrimary),
            background = Color(t.lightBackground), onBackground = Color(t.lightText),
            surface = Color(t.lightSurface), onSurface = Color(t.lightText),
            surfaceVariant = Color(t.lightSurfaceVariant), onSurfaceVariant = Color(t.lightMuted),
            outline = Color(t.lightBorder), outlineVariant = Color(t.lightBorder),
            primaryContainer = Color(t.lightAccent), onPrimaryContainer = Color(t.lightPrimary),
            tertiary = Color(0xff087844), onTertiary = Color(t.lightOnSuccess),
            error = Color(t.lightError), onError = Color(t.lightOnError),
        )
    }
    MaterialTheme(colorScheme = colors, typography = typography, shapes = StorefrontShapes, content = content)
}
