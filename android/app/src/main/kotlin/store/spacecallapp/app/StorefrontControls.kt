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

/** Spacing and typography roles shared by the Android storefront design. */
internal object StorefrontLayout {
    val gutter = 16.dp
    val inlineGap = 8.dp
    val sectionGap = 24.dp
    val minTouch = 48.dp
}

@Composable
internal fun StorefrontPrimaryAction(label: String, onClick: () -> Unit,
    modifier: Modifier = Modifier, enabled: Boolean = true, icon: Int? = null,
    trailingIcon: Boolean = false, compact: Boolean = false, busy: Boolean = false) {
    Button(onClick = onClick, enabled = enabled, shape = MaterialTheme.shapes.medium,
        modifier = modifier.heightIn(min = StorefrontLayout.minTouch),
        contentPadding = PaddingValues(horizontal = if (compact) 10.dp else StorefrontLayout.gutter,
            vertical = StorefrontLayout.inlineGap)) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.onPrimaryContainer)
            Spacer(Modifier.width(StorefrontLayout.inlineGap))
        } else if (icon != null && !trailingIcon) {
            Icon(painterResource(icon), null, Modifier.size(16.dp))
            Spacer(Modifier.width(StorefrontLayout.inlineGap))
        }
        Text(label, style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        if (!busy && icon != null && trailingIcon) {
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
                modifier = Modifier.size(48.dp).semantics {
                    contentDescription = if (ar) "خفّض الكمية" else "Decrease quantity"
                }) {
                Text("−", style = MaterialTheme.typography.titleMedium)
            }
            Text(quantity.toString(), Modifier.padding(horizontal = 2.dp), fontWeight = FontWeight.Bold)
            IconButton(onClick = increase, enabled = canIncrease,
                modifier = Modifier.size(48.dp).semantics {
                    contentDescription = if (ar) "زِد الكمية" else "Increase quantity"
                }) {
                Text("+", style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}
