package store.spacecallapp.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun GuestSignInSheet(ar: Boolean, enabled: Boolean, busy: Boolean, notice: String,
    onClose: () -> Unit, onGoogle: () -> Unit, onBrowserGoogle: (() -> Unit)? = null,
    onCopyDiagnostics: (() -> Unit)? = null, fromSupport: Boolean = false) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val title = if (fromSupport) l("Sign in to contact support", "سجّل الدخول للتواصل مع الدعم")
        else l("Welcome to Space Call", "مرحبًا بك في Space Call")
    val explanation = if (fromSupport) l(
        "Sign in to message the Space Call support team.",
        "سجّل الدخول لتراسل فريق دعم Space Call.",
    ) else l("Sign in to save your details and follow your orders more easily.",
        "سجّل دخولك لحفظ معلوماتك ومتابعة طلباتك بسهولة.")
    val colors = MaterialTheme.colorScheme
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || !busy })
    ModalBottomSheet(onDismissRequest = { if (!busy) onClose() }, sheetState = sheet,
        containerColor = colors.background, scrimColor = Color.Black.copy(alpha = .76f),
        shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
        tonalElevation = 0.dp,
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = !busy),
        dragHandle = {
            Box(Modifier.padding(top = 10.dp).size(48.dp, 6.dp)
                .background(colors.surfaceVariant, RoundedCornerShape(6.dp)))
        }) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
            .padding(start = StorefrontLayout.gutter, end = StorefrontLayout.gutter, bottom = StorefrontLayout.sectionGap),
            verticalArrangement = Arrangement.spacedBy(StorefrontLayout.gutter)) {
            Box(Modifier.fillMaxWidth().heightIn(min = 70.dp)) {
                Box(Modifier.align(Alignment.BottomStart).size(48.dp)
                    .background(colors.primary.copy(alpha = .10f), RoundedCornerShape(17.dp)),
                    contentAlignment = Alignment.Center) {
                    Icon(painterResource(if (fromSupport) R.drawable.ic_store_chat else R.drawable.ic_store_user),
                        null, Modifier.size(24.dp), tint = colors.primary)
                }
                IconButton(enabled = !busy, onClick = onClose, modifier = Modifier.align(Alignment.TopEnd)) {
                    Icon(painterResource(R.drawable.ic_store_close), l("Close sign-in", "إغلاق تسجيل الدخول"),
                        Modifier.size(18.dp))
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
                Text(explanation, style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
            }
            OutlinedButton(enabled = enabled && !busy, onClick = onGoogle,
                modifier = Modifier.fillMaxWidth().heightIn(min = StorefrontLayout.minTouch),
                shape = MaterialTheme.shapes.medium, colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = colors.surface, contentColor = colors.onSurface)) {
                Image(painterResource(R.drawable.ic_store_google), null, Modifier.size(16.dp))
                Spacer(Modifier.width(12.dp))
                Text(l("Continue with Google", "المتابعة عبر Google"), fontWeight = FontWeight.SemiBold)
            }
            if (onBrowserGoogle != null) {
                TextButton(onClick = onBrowserGoogle, enabled = !busy,
                    modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Text(l("Sign in with Google in browser", "الدخول بحساب Google عبر المتصفح"))
                }
            }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (notice.isNotBlank()) Text(notice, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            if (!busy && onCopyDiagnostics != null) {
                TextButton(onClick = onCopyDiagnostics) {
                    Text(l("Copy sign-in diagnostics", "نسخ تشخيص تسجيل الدخول"))
                }
            }
            Row(Modifier.align(Alignment.CenterHorizontally).padding(top = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(painterResource(R.drawable.ic_store_lock), null, Modifier.size(15.dp), tint = colors.primary)
                Text(l("Secure passwordless sign-in", "تسجيل دخول آمن بدون كلمة مرور"),
                    fontSize = 11.sp, color = colors.onSurfaceVariant)
            }
        }
    }
}
