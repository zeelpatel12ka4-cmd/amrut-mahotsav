class AppConfig {
  /// Supplied at build time via:
  /// flutter build apk --dart-define=API_BASE_URL=https://api.example.com/api/v1
  /// Zero Supabase keys are ever bundled into the Android APK (R2).
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:4000/api/v1', // Android Emulator -> host localhost:4000
  );
  static const String legacyPeriod = '1952 – 2026';
  static const String eventDay1 = '2026-12-26';
  static const String eventDay2 = '2026-12-27';
}
