# Space Call app shell has no app-specific reflection.
# Android Browser Helper publishes its own consumer ProGuard/R8 rules.
# Keep this file intentionally minimal so R8 can remove unused code.

# Keep Credential Manager's Play services provider for Android 13 and older.
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
