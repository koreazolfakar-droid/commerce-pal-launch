package store.spacecallapp.app

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Signed-in hub. Every available action stays within the native storefront. */
@Composable
internal fun CustomerProfileHome(ar: Boolean, email: String, profile: Result<CustomerProfileSummary?>?, busy: Boolean,
    onOrders: () -> Unit, onWishlist: () -> Unit, onAddresses: () -> Unit, onSupport: () -> Unit,
    onLanguage: () -> Unit, onTheme: () -> Unit, onSignOut: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    val details = profile?.getOrNull()
    var showDetails by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Surface(shape = CircleShape, color = colors.primaryContainer) {
            Icon(painterResource(R.drawable.ic_store_user), null, Modifier.padding(14.dp).size(28.dp), tint = colors.primary)
        }
        Column(Modifier.weight(1f)) {
            Text(details?.fullName?.takeIf(String::isNotBlank) ?: l("Space Call account", "حساب Space Call"),
                style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (email.isNotBlank()) Text(email, style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
    OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.fillMaxWidth()) {
            ProfileShortcut(l("My orders", "طلباتي"), R.drawable.ic_store_orders, onOrders, Modifier.weight(1f))
            ProfileShortcut(l("Wishlist", "المفضّلة"), R.drawable.ic_store_heart, onWishlist, Modifier.weight(1f))
            ProfileShortcut(l("Addresses", "العناوين"), R.drawable.ic_store_pin, onAddresses, Modifier.weight(1f))
        }
    }
    Text(l("Account", "الحساب"), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
    ProfileRow(l("Personal information", "المعلومات الشخصية"), R.drawable.ic_store_user) { showDetails = true }
    if (showDetails) AlertDialog(onDismissRequest = { showDetails = false },
        title = { Text(l("Personal information", "المعلومات الشخصية")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (profile == null) CircularProgressIndicator(Modifier.size(24.dp))
                else if (profile.isFailure) Text(l("Couldn't load profile information.", "تعذّر تحميل معلومات الملف الشخصي."))
                else {
                    Text(l("Name", "الاسم") + ": " + details?.fullName.orEmpty().ifBlank { "—" })
                    Text(l("Contact phone", "هاتف التواصل") + ": " + details?.contactPhone.orEmpty().ifBlank { "—" })
                    Text(l("Contact email", "بريد التواصل") + ": " + details?.contactEmail.orEmpty().ifBlank { "—" })
                    if (email.isNotBlank()) Text(l("Sign-in email", "بريد تسجيل الدخول") + ": " + email)
                }
            }
        }, confirmButton = { TextButton(onClick = { showDetails = false }) { Text(l("Done", "تم")) } })
    Text(l("Delivery address", "عنوان التوصيل"), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
    ProfileRow(l("Saved addresses", "العناوين المحفوظة"), R.drawable.ic_store_pin, onAddresses)
    Text(l("Preferences", "التفضيلات"), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
    ProfileRow(l("Language", "اللغة"), R.drawable.ic_store_user, onLanguage)
    ProfileRow(l("Appearance", "المظهر"), R.drawable.ic_store_moon, onTheme)
    Text(l("Help", "المساعدة"), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
    ProfileRow(l("Contact support", "محادثة الدعم"), R.drawable.ic_store_chat, onSupport)
    TextButton(onClick = onSignOut, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
        Text(l("Sign out", "تسجيل الخروج"), color = if (busy) colors.onSurfaceVariant else colors.error)
    }
}

@Composable
private fun ProfileShortcut(title: String, @DrawableRes icon: Int, onClick: () -> Unit, modifier: Modifier) {
    Surface(onClick = onClick, modifier = modifier.heightIn(min = 86.dp), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 5.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
            Icon(painterResource(icon), null, Modifier.size(21.dp), tint = MaterialTheme.colorScheme.primary)
            Text(title, style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun ProfileRow(title: String, @DrawableRes icon: Int, onClick: () -> Unit) {
    OutlinedCard(onClick = onClick, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(painterResource(icon), null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
            Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(16.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
