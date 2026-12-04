package store.spacecallapp.app

import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

/** The storefront support bubble. Caller chooses which surfaces can show it. */
@Composable
internal fun SupportChatLauncher(ar: Boolean, open: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    SmallFloatingActionButton(onClick = open, modifier = modifier.size(48.dp), shape = CircleShape,
        containerColor = colors.primary, contentColor = colors.onPrimary) {
        Icon(painterResource(R.drawable.ic_store_chat), if (ar) "محادثة دعم العملاء" else "Customer support chat",
            Modifier.size(24.dp))
    }
}
