import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'core/api_client.dart';
import 'core/config.dart';
import 'core/connectivity_banner.dart';
import 'core/i18n.dart';
import 'features/screens.dart';
import 'features/meal_screens.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const AmrutMahotsavApp());
}

class AmrutMahotsavApp extends StatefulWidget {
  const AmrutMahotsavApp({super.key});

  @override
  State<AmrutMahotsavApp> createState() => _AmrutMahotsavAppState();
}

class _AmrutMahotsavAppState extends State<AmrutMahotsavApp> {
  final AppLocaleController _locale = AppLocaleController();
  final ApiClient _api = ApiClient();

  @override
  void initState() {
    super.initState();
    _locale.load();
    _api.restoreSession().then((_) {
      if (mounted) setState(() {});
    });
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _locale,
      builder: (_, __) => MaterialApp(
        title: 'Amrut Mahotsav 2026',
        debugShowCheckedModeBanner: false,
        locale: Locale(_locale.isGu ? 'gu' : 'en'),
        supportedLocales: const [Locale('gu'), Locale('en')],
        localizationsDelegates: const [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        theme: ThemeData(
          useMaterial3: true,
          colorScheme: ColorScheme.fromSeed(seedColor: kMaroon, secondary: kGold),
          scaffoldBackgroundColor: kCream,
        ),
        home: OnboardingScreen(locale: _locale, api: _api),
      ),
    );
  }
}

class OnboardingScreen extends StatelessWidget {
  final AppLocaleController locale;
  final ApiClient api;

  const OnboardingScreen({super.key, required this.locale, required this.api});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: locale),
          Expanded(
            child: Container(
              width: double.infinity,
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [Color(0xFF4B0D1B), kMaroon, Color(0xFF8A2035)],
                ),
              ),
              padding: const EdgeInsets.all(24),
              child: SafeArea(
                child: Column(
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        SegmentedButton<AppLang>(
                          style: ButtonStyle(
                            backgroundColor: WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.selected) ? kGold : Colors.white24),
                            foregroundColor: WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.selected) ? const Color(0xFF3D0B16) : Colors.white),
                          ),
                          segments: const [
                            ButtonSegment(value: AppLang.gu, label: Text('ગુજરાતી')),
                            ButtonSegment(value: AppLang.en, label: Text('English')),
                          ],
                          selected: {locale.lang},
                          onSelectionChanged: (s) => locale.setLang(s.first),
                        ),
                      ],
                    ),
                    const Spacer(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                      decoration: BoxDecoration(color: kGold, borderRadius: BorderRadius.circular(20)),
                      child: const Text(AppConfig.legacyPeriod, style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF3D0B16))),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      locale.tr('અમૃત મહોત્સવ ૨૦૨૬', 'Amrut Mahotsav 2026'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 32, fontWeight: FontWeight.bold, color: Color(0xFFFFF8ED)),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      locale.tr('૨૬ અને ૨૭ ડિસેમ્બર ૨૦૨૬', '26 & 27 December 2026'),
                      style: const TextStyle(fontSize: 16, color: Color(0xFFF6EBD1)),
                    ),
                    const Spacer(),
                    SizedBox(
                      width: double.infinity,
                      height: 56,
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(backgroundColor: Colors.green.shade700, foregroundColor: Colors.white),
                        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => QuickMobileCheckInScreen(locale: locale, api: api, isVolunteerMode: false))),
                        icon: const Icon(Icons.qr_code_2),
                        label: Text(locale.tr('પૂર્વ-નોંધાયેલ QR પાસ મેળવો', 'Get QR Pass by Mobile'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      height: 56,
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(backgroundColor: kGold, foregroundColor: const Color(0xFF3D0B16)),
                        onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RegistrationScreen(locale: locale, api: api))),
                        icon: const Icon(Icons.person_add),
                        label: Text(locale.tr('વિદ્યાર્થી નોંધણી', 'Student Registration'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      height: 56,
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70)),
                        onPressed: () {
                          final target = api.session != null
                              ? VolunteerHomeScreen(locale: locale, api: api)
                              : VolunteerLoginScreen(locale: locale, api: api);
                          Navigator.push(context, MaterialPageRoute(builder: (_) => target));
                        },
                        icon: const Icon(Icons.badge),
                        label: Text(locale.tr('સ્વયંસેવક લોગિન (કાઉન્ટર)', 'Volunteer Counter Login'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class VolunteerLoginScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  const VolunteerLoginScreen({super.key, required this.locale, required this.api});

  @override
  State<VolunteerLoginScreen> createState() => _VolunteerLoginScreenState();
}

class _VolunteerLoginScreenState extends State<VolunteerLoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _busy = false;
  String? _err;

  Future<void> _login() async {
    setState(() { _busy = true; _err = null; });
    try {
      await widget.api.login(_emailCtrl.text.trim(), _passCtrl.text);
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => VolunteerHomeScreen(locale: widget.locale, api: widget.api)));
    } on ApiFailure catch (e) {
      setState(() => _err = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      appBar: AppBar(backgroundColor: kMaroon, foregroundColor: Colors.white, title: Text(l.tr('સ્વયંસેવક લોગિન', 'Volunteer Login'))),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            if (_err != null) Container(padding: const EdgeInsets.all(10), color: Colors.red.shade50, child: Text(_err!, style: const TextStyle(color: Colors.red))),
            const SizedBox(height: 12),
            TextField(controller: _emailCtrl, keyboardType: TextInputType.emailAddress, decoration: InputDecoration(labelText: 'Email', filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)))),
            const SizedBox(height: 12),
            TextField(controller: _passCtrl, obscureText: true, decoration: InputDecoration(labelText: 'Password', filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)))),
            const SizedBox(height: 20),
            SizedBox(
              width: double.infinity,
              height: 54,
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: kMaroon),
                onPressed: _busy ? null : _login,
                child: _busy ? const CircularProgressIndicator(color: Colors.white) : Text(l.tr('સાઇન ઇન કરો', 'Sign In')),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class VolunteerHomeScreen extends StatelessWidget {
  final AppLocaleController locale;
  final ApiClient api;
  const VolunteerHomeScreen({super.key, required this.locale, required this.api});

  @override
  Widget build(BuildContext context) {
    final l = locale;
    final s = api.session;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(s?.counterName ?? l.tr('કાઉન્ટર મોડ', 'Counter Mode')),
        actions: [
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await api.logout();
              if (context.mounted) Navigator.popUntil(context, (r) => r.isFirst);
            },
          ),
        ],
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text('${s?.fullName ?? ''} (${s?.role ?? ''})', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: kMaroon)),
                const SizedBox(height: 20),
                _bigButton(Icons.phone_android, l.tr('મોબાઇલ નંબરથી હાજરી (Excel)', 'Quick Mobile Check-in'), Colors.teal.shade700, () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => QuickMobileCheckInScreen(locale: l, api: api, isVolunteerMode: true)));
                }),
                const SizedBox(height: 14),
                _bigButton(Icons.qr_code_scanner, l.tr('QR સ્કેન / ચેક-ઇન', 'Scan QR / Check-in'), Colors.green.shade700, () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => QrCheckInScreen(locale: l, api: api)));
                }),
                const SizedBox(height: 14),
                _bigButton(Icons.restaurant_menu, l.tr('ભોજન પાસ સંખ્યા ફાળવણી', 'Meal Quantity Allocation'), const Color(0xFF9C5214), () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => MealAllocationScreen(locale: l, api: api)));
                }),
                const SizedBox(height: 14),
                _bigButton(Icons.storefront, l.tr('કાઉન્ટર પાસ વિતરણ', 'Counter Pass Distribution'), Colors.indigo.shade700, () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => CounterIssuanceScreen(locale: l, api: api)));
                }),
                const SizedBox(height: 14),
                _bigButton(Icons.search, l.tr('પહેલા શોધો / રીપ્રિન્ટ', 'Search Existing / Reprint'), const Color(0xFF8A5A10), () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => VolunteerSearchScreen(locale: l, api: api)));
                }),
                const SizedBox(height: 14),
                _bigButton(Icons.person_add_alt_1, l.tr('નવી કાઉન્ટર નોંધણી', 'New Assisted Registration'), kMaroon, () {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => RegistrationScreen(locale: l, api: api, isVolunteerMode: true)));
                }),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _bigButton(IconData icon, String label, Color color, VoidCallback onTap) {
    return SizedBox(
      height: 76,
      child: FilledButton.icon(
        style: FilledButton.styleFrom(backgroundColor: color, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
        onPressed: onTap,
        icon: Icon(icon, size: 28),
        label: Text(label, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
      ),
    );
  }
}

class VolunteerSearchScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  const VolunteerSearchScreen({super.key, required this.locale, required this.api});

  @override
  State<VolunteerSearchScreen> createState() => _VolunteerSearchScreenState();
}

class _VolunteerSearchScreenState extends State<VolunteerSearchScreen> {
  final _ctrl = TextEditingController();
  List<dynamic> _results = [];

  Future<void> _search() async {
    try {
      final list = await widget.api.get('/registrations/search', query: {'q': _ctrl.text.trim()}) as List;
      setState(() => _results = list);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      appBar: AppBar(backgroundColor: kMaroon, foregroundColor: Colors.white, title: Text(l.tr('નોંધણી શોધો', 'Search Registrations'))),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(child: TextField(controller: _ctrl, decoration: InputDecoration(hintText: l.tr('મોબાઇલ, નામ કે AM26-...', 'Mobile, name or AM26-...'), filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))))),
                const SizedBox(width: 8),
                SizedBox(height: 50, child: FilledButton(style: FilledButton.styleFrom(backgroundColor: kMaroon), onPressed: _search, child: const Icon(Icons.search))),
              ],
            ),
            const SizedBox(height: 12),
            Expanded(
              child: ListView.builder(
                itemCount: _results.length,
                itemBuilder: (_, i) {
                  final r = _results[i] as Map;
                  return Card(
                    child: ListTile(
                      title: Text(r['full_name'].toString(), style: const TextStyle(fontWeight: FontWeight.bold)),
                      subtitle: Text('${r['registration_id']} • ${r['mobile_e164']} • Batch ${r['last_study_year']}'),
                      trailing: const Icon(Icons.qr_code),
                      onTap: () async {
                        final conf = await widget.api.get('/registrations/${r['id']}/confirmation') as Map;
                        if (!context.mounted) return;
                        Navigator.push(context, MaterialPageRoute(builder: (_) => DigitalPassView(
                          locale: l,
                          api: widget.api,
                          regUuid: r['id'].toString(),
                          registrationId: conf['registrationId'].toString(),
                          fullName: conf['fullName'].toString(),
                          qrPayloadUrl: conf['qrPayloadUrl'].toString(),
                          mobileVerified: conf['mobileVerified'] == true,
                        )));
                      },
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
