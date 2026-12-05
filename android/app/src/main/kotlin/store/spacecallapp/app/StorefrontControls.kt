package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun StorefrontActionPanel(content: @Composable ColumnScope.() -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth(), color = colors.surface) {
        Column {
            HorizontalDivider(color = colors.outlineVariant)
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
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
