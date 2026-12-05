package store.spacecallapp.app

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Signed-in hub. Every available action stays within the native storefront. */
@Composable
internal fun CustomerProfileHome(ar: Boolean, email: String, profile: Result<CustomerProfileSummary?>?, busy: Boolean,
    onProfileReload: () -> Unit,
    onProfileSave: suspend (CustomerProfileSummary?, CustomerProfileFields) -> Unit,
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
            Text(details?.fields?.fullName?.takeIf(String::isNotBlank) ?: l("Space Call account", "حساب Space Call"),
                style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (email.isNotBlank()) Text(email, style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
    OutlinedCard(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large) {
        Row(Modifier.fillMaxWidth()) {
            ProfileShortcut(l("My orders", "طلباتي"), R.drawable.ic_store_orders, onOrders, Modifier.weight(1f))
            ProfileShortcut(l("Wishlist", "المفضّلة"), R.drawable.ic_store_heart, onWishlist, Modifier.weight(1f))
            ProfileShortcut(l("Addresses", "العناوين"), R.drawable.ic_store_pin, onAddresses, Modifier.weight(1f))
        }
    }
    ProfileSectionTitle(l("Account", "الحساب"))
    ProfileRow(l("Personal information", "المعلومات الشخصية"), R.drawable.ic_store_user) { showDetails = true }
    if (showDetails) CustomerProfileEditor(ar, email, profile, onProfileReload, onProfileSave) {
        showDetails = false
    }
    ProfileSectionTitle(l("Preferences", "التفضيلات"))
    ProfileRow(l("Language", "اللغة"), R.drawable.ic_store_user, onLanguage)
    ProfileRow(l("Appearance", "المظهر"), R.drawable.ic_store_moon, onTheme)
    ProfileSectionTitle(l("Help", "المساعدة"))
    ProfileRow(l("Contact support", "محادثة الدعم"), R.drawable.ic_store_chat, onSupport)
    TextButton(onClick = onSignOut, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
        Text(l("Sign out", "تسجيل الخروج"), color = if (busy) colors.onSurfaceVariant else colors.error)
    }
}

@Composable
private fun CustomerProfileEditor(ar: Boolean, loginEmail: String, profile: Result<CustomerProfileSummary?>?,
    onReload: () -> Unit, onSave: suspend (CustomerProfileSummary?, CustomerProfileFields) -> Unit, onClose: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val old = profile?.getOrNull()
    val initial = old?.fields ?: CustomerProfileFields()
    var draft by remember(profile) { mutableStateOf(initial) }
    var sending by remember { mutableStateOf(false) }
    var conflict by remember(profile) { mutableStateOf(false) }
    var error by remember(profile) { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val changes = remember(draft, initial) { runCatching { draft.changesFrom(initial) } }
    fun dismiss() {
        if (sending) return
        if (conflict) onReload()
        onClose()
    }
    AlertDialog(onDismissRequest = ::dismiss,
        properties = DialogProperties(dismissOnClickOutside = !sending, dismissOnBackPress = !sending),
        title = { Text(l("Personal information", "المعلومات الشخصية")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                when {
                    profile == null -> StorefrontLoading(l("Loading your profile…", "جارٍ تحميل معلومات حسابك…"))
                    profile.isFailure -> Text(l("Couldn't load profile information.", "تعذّر تحميل معلومات الملف الشخصي."))
                    else -> {
                        Text(l("Update your contact details.", "حدّث معلومات التواصل الخاصة بك."))
                        OutlinedTextField(value = draft.fullName, onValueChange = {
                            if (it.length <= 120 || it.length < draft.fullName.length) draft = draft.copy(fullName = it)
                            error = ""
                        }, label = { Text(l("Name", "الاسم")) }, singleLine = true, enabled = !sending && !conflict,
                            modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = draft.phone, onValueChange = {
                            if (it.length <= 32 || it.length < draft.phone.length) draft = draft.copy(phone = it)
                            error = ""
                        }, label = { Text(l("Contact phone", "هاتف التواصل")) }, singleLine = true, enabled = !sending && !conflict,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = draft.email, onValueChange = {
                            if (it.length <= 200 || it.length < draft.email.length) draft = draft.copy(email = it)
                            error = ""
                        }, label = { Text(l("Contact email", "بريد التواصل")) }, singleLine = true, enabled = !sending && !conflict,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                        if (loginEmail.isNotBlank()) Text(l("Sign-in email", "بريد تسجيل الدخول") + ": " + loginEmail,
                            style = MaterialTheme.typography.bodySmall)
                        if (sending) LinearProgressIndicator(Modifier.fillMaxWidth())
                        if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        },
        dismissButton = { TextButton(onClick = ::dismiss, enabled = !sending) { Text(l("Cancel", "إلغاء")) } },
        confirmButton = {
            if (profile?.isFailure == true || conflict) {
                TextButton(onClick = onReload, enabled = !sending) { Text(l("Reload", "إعادة التحميل")) }
            } else {
                Button(enabled = profile?.isSuccess == true && draft != initial && !sending, onClick = {
                    if (sending) return@Button
                    if (changes.isFailure) {
                        error = l("Check the name, phone and email format.", "تأكد من صيغة الاسم ورقم الهاتف والبريد.")
                        return@Button
                    }
                    if (changes.getOrThrow().isEmpty()) { onClose(); return@Button }
                    sending = true
                    error = ""
                    scope.launch {
                        try {
                            onSave(old, draft)
                            onClose()
                        } catch (cancelled: CancellationException) { throw cancelled }
                        catch (failure: Exception) {
                            conflict = (failure as? StoreApiError)?.code == "profile_changed"
                            error = if (conflict) l("This profile changed elsewhere. Reload to see the latest details.",
                                "تغيّرت بيانات الحساب. أعِد التحميل لعرض آخر نسخة.")
                            else l("Couldn't confirm the save. Your edits are still here.",
                                "ما قدرنا نأكد الحفظ. تعديلاتك بعدها هون.")
                        } finally { sending = false }
                    }
                }) { Text(l("Save profile", "حفظ الملف الشخصي")) }
            }
        })
}

@Composable
private fun ProfileSectionTitle(title: String) {
    Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun ProfileShortcut(title: String, @DrawableRes icon: Int, onClick: () -> Unit, modifier: Modifier) {
    Surface(onClick = onClick, modifier = modifier.heightIn(min = 86.dp), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 5.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
                Icon(painterResource(icon), null, Modifier.padding(10.dp).size(20.dp),
                    tint = MaterialTheme.colorScheme.onPrimaryContainer)
            }
            Text(title, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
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
