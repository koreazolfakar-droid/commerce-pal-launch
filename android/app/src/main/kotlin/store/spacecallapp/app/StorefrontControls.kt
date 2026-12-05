package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** Spacing shared by Compose and Android Views. */
internal object StorefrontLayout {
    const val GUTTER_DP = 16
    const val INLINE_GAP_DP = 8
    const val MIN_TOUCH_DP = 48

    val gutter = GUTTER_DP.dp
    val inlineGap = INLINE_GAP_DP.dp
    val sectionGap = 24.dp
    val minTouch = MIN_TOUCH_DP.dp
}

/** Font sizes in sp so both UI toolkits follow Android font scaling. */
internal object StorefrontTypography {
    const val SCREEN_TITLE_SP = 24
    const val SECTION_TITLE_SP = 20
    const val BODY_SP = 16
    const val CARD_TITLE_SP = 14
    const val DETAIL_SP = 12
    const val PRICE_SP = 16
}

@Composable
internal fun StorefrontPrimaryAction(label: String, onClick: () -> Unit,
    modifier: Modifier = Modifier, enabled: Boolean = true, icon: Int? = null,
    trailingIcon: Boolean = false, compact: Boolean = false) {
    Button(onClick = onClick, enabled = enabled, shape = MaterialTheme.shapes.medium,
        modifier = modifier.heightIn(min = StorefrontLayout.minTouch),
        contentPadding = PaddingValues(horizontal = if (compact) 10.dp else StorefrontLayout.gutter,
            vertical = StorefrontLayout.inlineGap)) {
        if (icon != null && !trailingIcon) {
            Icon(painterResource(icon), null, Modifier.size(16.dp))
            Spacer(Modifier.width(StorefrontLayout.inlineGap))
        }
        Text(label, style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        if (icon != null && trailingIcon) {
            Spacer(Modifier.width(StorefrontLayout.inlineGap))
            Icon(painterResource(icon), null, Modifier.size(16.dp))
        }
    }
}

@Composable
internal fun StorefrontActionPanel(content: @Composable ColumnScope.() -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth(), color = colors.surface) {
        Column {
            HorizontalDivider(color = colors.outlineVariant)
            Column(Modifier.fillMaxWidth().padding(horizontal = StorefrontLayout.gutter, vertical = StorefrontLayout.inlineGap),
                verticalArrangement = Arrangement.spacedBy(6.dp), content = content)
        }
    }
}

@Composable
internal fun StorefrontQuantity(quantity: Int, ar: Boolean, canDecrease: Boolean, canIncrease: Boolean,
    decrease: () -> Unit, increase: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = MaterialTheme.shapes.medium, color = colors.surfaceVariant,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = decrease, enabled = canDecrease,
                modifier = Modifier.size(StorefrontLayout.minTouch).semantics {
                    contentDescription = if (ar) "خفّض الكمية" else "Decrease quantity"
                }) {
                Text("−", style = MaterialTheme.typography.titleMedium)
            }
            Text(quantity.toString(), Modifier.padding(horizontal = 2.dp), fontWeight = FontWeight.Bold)
            IconButton(onClick = increase, enabled = canIncrease,
                modifier = Modifier.size(StorefrontLayout.minTouch).semantics {
                    contentDescription = if (ar) "زِد الكمية" else "Increase quantity"
                }) {
                Text("+", style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}
