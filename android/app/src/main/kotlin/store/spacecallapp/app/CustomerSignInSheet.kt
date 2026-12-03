package store.spacecallapp.app

import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class SignInStep { Methods, Phone, Code }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CustomerSignInSheet(
    activity: ComponentActivity, ar: Boolean, api: AndroidCustomerAuth, credentials: CredentialManager,
    finish: () -> Unit, onSignIn: (CustomerAppSession) -> Unit,
) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID
    val googleEnabled = AndroidAuthPolicy.configured(clientId)
    var step by remember { mutableStateOf(SignInStep.Methods) }
    var phoneInput by remember { mutableStateOf("") }
    var verifiedPhone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var resendDeadline by remember { mutableLongStateOf(0L) }
    var secondsLeft by remember { mutableIntStateOf(0) }
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = {
        it != SheetValue.Hidden || !busy
    })
    LaunchedEffect(resendDeadline) {
        while (true) {
            secondsLeft = ((resendDeadline - SystemClock.elapsedRealtime() + 999) / 1000).coerceAtLeast(0).toInt()
            if (secondsLeft == 0) break
            delay(250)
        }
    }
    val genericError = l("We could not complete that action. Please try again.", "تعذر إكمال العملية الآن. حاول مجددًا.")
    fun authenticate(operation: suspend () -> Unit) {
        if (busy) return
        busy = true
        message = ""
        scope.launch {
            try {
                operation()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: GetCredentialCancellationException) {
                message = l("Google sign-in was cancelled.", "تم إلغاء تسجيل الدخول عبر Google.")
            } catch (_: NoCredentialException) {
                message = l("No Google account is available on this device.", "لا يوجد حساب Google متاح على هذا الجهاز.")
            } catch (_: GetCredentialProviderConfigurationException) {
                message = l("Google Play services could not open sign-in.", "تعذّر فتح تسجيل الدخول عبر خدمات Google Play.")
            } catch (_: GetCredentialUnsupportedException) {
                message = l("Google sign-in is unavailable on this device.", "تسجيل الدخول عبر Google غير متاح على هذا الجهاز.")
            } catch (error: StoreApiError) {
                message = when (error.code) {
                    "phone_disabled", "phone_provider_disabled" ->
                        l("SMS sign-in is currently unavailable.", "تسجيل الدخول عبر SMS غير متاح حاليًا.")
                    "captcha_failed" -> l("SMS requires an additional security check. Use Google sign-in.",
                        "يتطلّب SMS تحققًا أمنيًا إضافيًا. سجّل الدخول عبر Google.")
                    "otp_expired" -> l("This code is invalid or expired.", "رمز التحقق غير صحيح أو انتهت صلاحيته.")
                    "rate_limited", "over_sms_send_rate_limit", "over_request_rate_limit" ->
                        l("Too many attempts. Try again shortly.", "محاولات كثيرة. حاول مجددًا بعد قليل.")
                    else -> genericError
                }
            } catch (_: Exception) {
                message = genericError
            } finally {
                busy = false
            }
        }
    }

    fun sendCode(input: String) {
        val phone = AndroidAuthPolicy.phone(input)
        if (phone == null) {
            message = l("Enter a valid phone number with country code.", "أدخل رقم هاتف صحيحًا مع رمز الدولة.")
            return
        }
        if (phone == verifiedPhone && SystemClock.elapsedRealtime() < resendDeadline) {
            step = SignInStep.Code
            return
        }
        authenticate {
            withContext(Dispatchers.IO) { api.sendPhoneCode(phone) }
            verifiedPhone = phone
            code = ""
            resendDeadline = SystemClock.elapsedRealtime() + 60_000L
            secondsLeft = 60
            step = SignInStep.Code
            message = l("Verification code sent.", "تم إرسال رمز التحقق.")
        }
    }

    ModalBottomSheet(onDismissRequest = { if (!busy) finish() }, sheetState = sheet,
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp), containerColor = colors.background,
        scrimColor = androidx.compose.ui.graphics.Color.Black.copy(alpha = .8f),
        tonalElevation = 0.dp, dragHandle = {
            Box(Modifier.padding(top = 10.dp).size(48.dp, 6.dp).background(colors.surfaceVariant, RoundedCornerShape(6.dp)))
        }
    ) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (step == SignInStep.Methods) {
                    Box(Modifier.size(48.dp).background(colors.primary.copy(alpha = .10f), RoundedCornerShape(16.dp)),
                        contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_store_user), null, Modifier.size(24.dp), tint = colors.primary)
                    }
                } else {
                    TextButton(enabled = !busy, onClick = {
                        message = ""
                        code = ""
                        step = if (step == SignInStep.Code) SignInStep.Phone else SignInStep.Methods
                    }, contentPadding = PaddingValues()) { Text(l("Back", "رجوع")) }
                }
                Spacer(Modifier.weight(1f))
                IconButton(enabled = !busy, onClick = finish) {
                    Icon(painterResource(R.drawable.ic_store_close), l("Close", "إغلاق"), Modifier.size(18.dp))
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val title = when (step) {
                    SignInStep.Methods -> l("Welcome to Space Call", "مرحبًا بك في Space Call")
                    SignInStep.Phone -> l("Enter your phone number", "أدخل رقم هاتفك")
                    SignInStep.Code -> l("Enter verification code", "أدخل رمز التحقق")
                }
                val description = when (step) {
                    SignInStep.Methods -> l("Sign in to save your details and follow your orders more easily.",
                        "سجّل دخولك لحفظ معلوماتك ومتابعة طلباتك بسهولة.")
                    SignInStep.Phone -> l("We will send a one-time code. No password needed.",
                        "سنرسل رمز تحقق لمرة واحدة. لا تحتاج إلى كلمة مرور.")
                    SignInStep.Code -> l("Enter the 6-digit code we sent to $verifiedPhone",
                        "أدخل الرمز المكوّن من 6 أرقام الذي أرسلناه إلى $verifiedPhone")
                }
                Text(title, style = MaterialTheme.typography.headlineSmall)
                Text(description, fontSize = 14.sp, lineHeight = 24.sp, color = colors.onSurfaceVariant)
            }

            val shape = RoundedCornerShape(16.dp)
            when (step) {
                SignInStep.Methods -> {
                    OutlinedButton(enabled = googleEnabled && !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        shape = shape, colors = ButtonDefaults.outlinedButtonColors(containerColor = colors.surface), onClick = {
                            authenticate {
                                val nonce = AndroidAuthPolicy.newNonce()
                                val option = GetSignInWithGoogleOption.Builder(clientId)
                                    .setNonce(AndroidAuthPolicy.hashNonce(nonce)).build()
                                val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                                val result = credentials.getCredential(context = activity, request = request).credential
                                if (result !is CustomCredential || result.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                    throw StoreApiError("invalid_google_credential")
                                }
                                val idToken = GoogleIdTokenCredential.createFrom(result.data).idToken
                                val verified = withContext(Dispatchers.IO) { api.signIn(idToken, nonce) }
                                onSignIn(verified)
                            }
                        }) {
                        Image(painterResource(R.drawable.ic_store_google), null, Modifier.size(20.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(l("Continue with Google", "المتابعة عبر Google"), fontWeight = FontWeight.Bold)
                    }
                    if (!googleEnabled) Text(l("Google sign-in is unavailable in this build.", "تسجيل الدخول عبر Google غير متاح في هذا الإصدار."),
                        color = colors.onSurfaceVariant, fontSize = 12.sp)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        HorizontalDivider(Modifier.weight(1f))
                        Text(l("or", "أو"), fontSize = 12.sp, color = colors.onSurfaceVariant)
                        HorizontalDivider(Modifier.weight(1f))
                    }
                    SignInButton(l("Continue with phone", "تسجيل الدخول برقم الهاتف"), !busy, R.drawable.ic_store_phone) {
                        message = ""
                        step = SignInStep.Phone
                    }
                }
                SignInStep.Phone -> {
                    OutlinedTextField(value = phoneInput, onValueChange = { phoneInput = it.take(32) }, enabled = !busy,
                        label = { Text(l("Phone number", "رقم الهاتف")) }, placeholder = { Text("70 123 456") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth(),
                        singleLine = true, shape = shape)
                    SignInButton(l("Send verification code", "إرسال رمز التحقق"), !busy && phoneInput.isNotBlank()) {
                        sendCode(phoneInput)
                    }
                }
                SignInStep.Code -> {
                    OutlinedTextField(value = code, onValueChange = { code = AndroidAuthPolicy.asciiDigits(it).take(6) },
                        enabled = !busy, label = { Text(l("Verification code", "رمز التحقق")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth(), singleLine = true, shape = shape)
                    SignInButton(l("Verify code", "تأكيد الرمز"), !busy && code.length == 6) {
                        authenticate {
                            val verified = withContext(Dispatchers.IO) { api.verifyPhoneCode(verifiedPhone, code) }
                            onSignIn(verified)
                        }
                    }
                    TextButton(enabled = !busy && secondsLeft == 0, onClick = { sendCode(verifiedPhone) }) {
                        Text(if (secondsLeft == 0) l("Resend code", "إعادة إرسال الرمز")
                            else l("Resend in ${secondsLeft}s", "إعادة الإرسال بعد $secondsLeft ث"))
                    }
                }
            }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (message.isNotEmpty()) {
                Text(message, Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }
                    .background(colors.surfaceVariant, RoundedCornerShape(12.dp)).padding(10.dp),
                    color = colors.onSurface, style = MaterialTheme.typography.bodyMedium)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(R.drawable.ic_store_lock), null, Modifier.size(13.dp), tint = colors.onSurfaceVariant)
                Text(l("Secure passwordless sign-in", "تسجيل دخول آمن بدون كلمة مرور"),
                    fontSize = 11.sp, color = colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun SignInButton(text: String, enabled: Boolean, @DrawableRes icon: Int? = null, onClick: () -> Unit) {
    Button(enabled = enabled, onClick = onClick, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        shape = RoundedCornerShape(16.dp)) {
        if (icon != null) {
            Icon(painterResource(icon), null, Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, fontWeight = FontWeight.Bold)
    }
}
