package store.spacecallapp.app

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel

/** Survives screen recreation without writing reports or login material to storage. */
internal class SignInDiagnosticsModel : ViewModel() {
    var last by mutableStateOf<GoogleSignInTrace?>(null)
        private set

    fun begin() = GoogleSignInTrace(System.currentTimeMillis() / 1000L, SystemClock::elapsedRealtime)
        .also { last = it }

    fun clear() { last = null }
}
