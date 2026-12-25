import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:path_provider/path_provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';
import '../core/api_client.dart';
import '../core/config.dart';
import '../core/connectivity_banner.dart';
import '../core/i18n.dart';
import 'meal_screens.dart';

const kMaroon = Color(0xFF6B1426);
const kGold = Color(0xFFE7C268);
const kCream = Color(0xFFFAF4EA);

/// Reusable digital pass card displaying opaque QR (ZERO PII inside QR).
class DigitalPassView extends StatelessWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final String regUuid;
  final String registrationId;
  final String fullName;
  final String qrPayloadUrl;
  final String? capabilityToken;
  final bool mobileVerified;
  final bool attendancePending;
  final bool showVolunteerActions;
  final List<String> selectedMealCodes;
  final Map<String, int> selectedMealQuantities;
  final List<Map<String, dynamic>> mealTypes;

  const DigitalPassView({
    super.key,
    required this.locale,
    required this.api,
    required this.regUuid,
    required this.registrationId,
    required this.fullName,
    required this.qrPayloadUrl,
    this.capabilityToken,
    this.mobileVerified = false,
    this.attendancePending = false,
    this.showVolunteerActions = false,
    this.selectedMealCodes = const [],
    this.selectedMealQuantities = const {},
    this.mealTypes = const [],
  });

  Future<void> _sharePdf(BuildContext context) async {
    try {
      final bytes = await api.downloadBytes(
        '/registrations/$regUuid/id-card.pdf',
        query: capabilityToken != null ? {'token': capabilityToken} : null,
      );
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/$registrationId.pdf');
      await file.writeAsBytes(bytes, flush: true);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)], text: '$registrationId — Amrut Mahotsav 2026 Pass'));
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('PDF download failed: $e')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = locale;
    final catalog = mealTypes.isNotEmpty ? mealTypes : kFallbackMealTypes;
    final chosenMeals = catalog.where((m) => selectedMealCodes.contains(m['code'].toString())).toList();

    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('ડિજિટલ પાસ', 'Digital Entry Pass')),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Card(
          color: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24), side: const BorderSide(color: kGold, width: 1.5)),
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                const Text(AppConfig.legacyPeriod, style: TextStyle(color: kMaroon, fontWeight: FontWeight.bold, fontSize: 12)),
                const SizedBox(height: 6),
                Text(l.tr('અમૃત મહોત્સવ ૨૦૨૬', 'Amrut Mahotsav 2026'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: kMaroon)),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
                  decoration: BoxDecoration(color: const Color(0xFFF6EBD1), borderRadius: BorderRadius.circular(8), border: Border.all(color: kGold)),
                  child: Text(registrationId, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: kMaroon, letterSpacing: 1)),
                ),
                const SizedBox(height: 12),
                Text(fullName, textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFE5D5BC))),
                  child: QrImageView(data: qrPayloadUrl, version: QrVersions.auto, size: 220),
                ),
                const SizedBox(height: 12),
                if (attendancePending) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                    decoration: BoxDecoration(color: const Color(0xFFFFF3D1), borderRadius: BorderRadius.circular(18), border: Border.all(color: kGold)),
                    child: Text(
                      l.tr('હાજરી બાકી છે — ગેટ પર સ્વયંસેવકને બતાવો', 'Attendance Pending — Show to volunteer at gate'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: kMaroon),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                if (!showVolunteerActions && attendancePending) ...[
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF6EE7B7)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'ભોજન પાસ માટેની આપની નોંધણી સફળતાપૂર્વક કન્ફર્મ થઈ ગઈ છે.',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF064E3B)),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'કૃપા કરીને આ QR કોડ અથવા આપનો મોબાઇલ નંબર રજિસ્ટ્રેશન ડેસ્ક પર બતાવી આપના ભોજન પાસ તરત જ મેળવી લેશો.',
                          style: TextStyle(fontSize: 12, height: 1.4, color: Color(0xFF065F46)),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: const Color(0xFFFFFAF0), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFEADBC1))),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(l.tr('સાચવેલ ભોજન પાસ પસંદગી', 'Saved Meal Preferences'), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: kMaroon)),
                      const SizedBox(height: 4),
                      if (chosenMeals.isEmpty)
                        Text(l.tr('કોઈ ભોજન પસંદ કરેલ નથી.', 'No meals selected.'), style: const TextStyle(fontSize: 12, color: Colors.black54))
                      else
                        ...chosenMeals.map((m) => Text(
                              '• ${m['event_date'] == '2026-12-26' ? l.tr('26 ડિસે.', '26 Dec') : l.tr('27 ડિસે.', '27 Dec')} — ${l.isGu ? m['name_gu'] : m['name_en']} × ${selectedMealQuantities[m['code'].toString()] ?? 1}',
                              style: const TextStyle(fontSize: 12),
                            )),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                Text(
                  l.tr('૨૬ અને ૨૭ ડિસેમ્બર બંને દિવસ માન્ય', 'Valid on both 26 & 27 Dec 2026'),
                  style: const TextStyle(fontSize: 13, color: Colors.black54),
                ),
                const SizedBox(height: 6),
                Text(
                  mobileVerified
                      ? l.tr('ચકાસાયેલ મોબાઇલ', 'Verified contact')
                      : l.tr('મોબાઇલ ચકાસ્યા વિના (OTP બંધ)', 'Unverified mobile (OTP disabled)'),
                  style: const TextStyle(fontSize: 12, color: Colors.brown),
                ),
                const SizedBox(height: 18),
                if (showVolunteerActions) ...[
                  _VolunteerPassActions(
                    locale: l,
                    api: api,
                    regUuid: regUuid,
                    registrationId: registrationId,
                  ),
                  const SizedBox(height: 12),
                ],
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: kMaroon),
                    onPressed: () => _sharePdf(context),
                    icon: const Icon(Icons.picture_as_pdf),
                    label: Text(l.tr('આઈડી કાર્ડ PDF શેર / સેવ કરો', 'Save / Share ID Card PDF')),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Inline volunteer action on DigitalPassView right after assisted registration:
/// Opens the unified single Check-in + 6-Meal Pass Allocation & Auto-Issue screen.
class _VolunteerPassActions extends StatelessWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final String regUuid;
  final String registrationId;

  const _VolunteerPassActions({
    required this.locale,
    required this.api,
    required this.regUuid,
    required this.registrationId,
  });

  @override
  Widget build(BuildContext context) {
    final l = locale;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.green.shade50,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.green.shade300),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            l.tr('સ્વયંસેવક ઝડપી ક્રિયા', 'Volunteer Desk Action'),
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Colors.green.shade900),
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 50,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: Colors.green.shade700),
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => MealAllocationScreen(
                    locale: l,
                    api: api,
                    initialRegistrationId: registrationId,
                    resolveMethod: 'manual_flutter',
                  ),
                ),
              ),
              icon: const Icon(Icons.check_circle_outline),
              label: Text(
                l.tr('ચેક-ઇન અને ભોજન પાસ આપો →', 'Check-in & Issue Meal Passes →'),
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Simplified 5-field New Registration Form + 6 Meal Checkboxes (NO qty inputs, NO photo field!).
class RegistrationScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final bool isVolunteerMode;
  final String? initialMobile;

  const RegistrationScreen({
    super.key,
    required this.locale,
    required this.api,
    this.isVolunteerMode = false,
    this.initialMobile,
  });

  @override
  State<RegistrationScreen> createState() => _RegistrationScreenState();
}

class _RegistrationScreenState extends State<RegistrationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _firstNameCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _yearCtrl = TextEditingController();
  final _schoolOtherCtrl = TextEditingController();
  final _currentAddressCtrl = TextEditingController();
  final _occupationCtrl = TextEditingController();

  List<Map<String, dynamic>> _schools = [];
  List<Map<String, dynamic>> _mealTypes = kFallbackMealTypes;
  String? _selectedSchoolId;
  Set<String> _selectedMealCodes = {};
  Map<String, int> _mealQuantities = {};
  int _maxQtyPerMeal = 10;
  bool _busy = false;
  bool _isOnline = true;
  String? _error;
  late final String _idemKey = 'fl-${DateTime.now().microsecondsSinceEpoch}';

  @override
  void initState() {
    super.initState();
    if (widget.initialMobile != null && widget.initialMobile!.trim().isNotEmpty) {
      _mobileCtrl.text = widget.initialMobile!.trim();
    }
    _loadConfig();
  }

  @override
  void dispose() {
    _firstNameCtrl.dispose();
    _mobileCtrl.dispose();
    _yearCtrl.dispose();
    _schoolOtherCtrl.dispose();
    _currentAddressCtrl.dispose();
    _occupationCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadConfig() async {
    try {
      final cfg = await widget.api.get('/config/public') as Map;
      final list = (cfg['schools'] as List? ?? []).cast<Map<String, dynamic>>();
      final meals = (cfg['mealTypes'] as List? ?? []).cast<Map<String, dynamic>>();
      final mCfg = cfg['mealConfig'] as Map?;
      final maxQ = (mCfg?['maxQtyPerMeal'] as num?)?.toInt();
      if (mounted) {
        setState(() {
          _schools = list;
          if (meals.isNotEmpty) _mealTypes = meals;
          if (maxQ != null && maxQ >= 1 && maxQ <= 100) _maxQtyPerMeal = maxQ;
        });
      }
    } catch (_) {}
  }

  Future<void> _submit({bool confirmDistinct = false}) async {
    if (!_isOnline) {
      setState(() => _error = widget.locale.tr('ઇન્ટરનેટ નથી. કનેક્ટ થયા પછી સબમિટ કરો.', 'No internet connection.'));
      return;
    }
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final yearRaw = _yearCtrl.text.trim();
    final int? parsedYear = yearRaw.isEmpty ? null : int.tryParse(yearRaw);
    if (yearRaw.isNotEmpty && (parsedYear == null || parsedYear < 1930 || parsedYear > 2026)) {
      setState(() => _error = widget.locale.tr('વર્ષ ૧૯૩૦ થી ૨૦૨૬ વચ્ચે દાખલ કરો અથવા ખાલી રાખો.', 'Year must be 1930–2026 or blank.'));
      return;
    }

    setState(() { _busy = true; _error = null; });
    try {
      final isOtherSchool = _selectedSchoolId == 'OTHER';
      final schoolOtherTrim = _schoolOtherCtrl.text.trim();
      final occTrim = _occupationCtrl.text.trim();
      final data = await widget.api.post(
        '/registrations',
        {
          'fullName': _firstNameCtrl.text.trim(),
          'mobile': _mobileCtrl.text.trim(),
          'schoolId': isOtherSchool ? null : _selectedSchoolId,
          'schoolOtherText': isOtherSchool ? schoolOtherTrim : null,
          'lastStudyYear': parsedYear,
          'currentAddress': _currentAddressCtrl.text.trim(),
          'occupation': occTrim.isEmpty ? null : occTrim,
          'selectedMealCodes': _selectedMealCodes.toList(),
          'mealSelections': _selectedMealCodes
              .map((code) => {'mealCode': code, 'quantity': (_mealQuantities[code] ?? 1).clamp(1, _maxQtyPerMeal)})
              .toList(),
          'channel': 'flutter',
          'confirmDistinctFromDuplicate': confirmDistinct,
        },
        idempotencyKey: confirmDistinct ? '$_idemKey-distinct' : _idemKey,
      ) as Map;

      if (!mounted) return;
      final savedMeals = (data['selectedMealCodes'] as List? ?? _selectedMealCodes.toList()).map((e) => e.toString()).toList();
      final resQtysRaw = (data['selectedMealQuantities'] as Map?) ?? _mealQuantities;
      final savedQtys = <String, int>{};
      for (final c in savedMeals) {
        final q = (resQtysRaw[c] as num?)?.toInt() ?? (_mealQuantities[c] ?? 1);
        savedQtys[c] = q < 1 ? 1 : q;
      }
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => DigitalPassView(
            locale: widget.locale,
            api: widget.api,
            regUuid: data['id'].toString(),
            registrationId: data['registrationId'].toString(),
            fullName: _firstNameCtrl.text.trim(),
            qrPayloadUrl: data['qrPayloadUrl'].toString(),
            capabilityToken: data['capabilityToken']?.toString(),
            mobileVerified: data['mobileVerified'] == true,
            attendancePending: !widget.isVolunteerMode,
            showVolunteerActions: widget.isVolunteerMode,
            selectedMealCodes: savedMeals,
            selectedMealQuantities: savedQtys,
            mealTypes: _mealTypes,
          ),
        ),
      );
    } on ApiFailure catch (e) {
      if (e.code == 'POSSIBLE_DUPLICATE_FOUND' && mounted) {
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(widget.locale.tr('સંભવિત સમાન નોંધણી', 'Possible Duplicate')),
            content: Text(widget.locale.isGu ? (e.messageGu ?? e.message) : e.message),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(widget.locale.tr('રદ કરો', 'Cancel'))),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: kMaroon),
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(widget.locale.tr('અલગ વ્યક્તિ છે — આગળ વધો', 'Different Person')),
              ),
            ],
          ),
        );
        if (ok == true) {
          await _submit(confirmDistinct: true);
          return;
        }
      } else {
        setState(() => _error = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  InputDecoration _dec(String label, {bool req = false, String? hint}) => InputDecoration(
        labelText: req ? '$label *' : label,
        hintText: hint,
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
      );

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(widget.isVolunteerMode ? l.tr('કાઉન્ટર નોંધણી', 'Volunteer Registration') : l.tr('નવી નોંધણી', 'New Registration')),
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l, onStatusChanged: (v) => setState(() => _isOnline = v)),
          Expanded(
            child: Form(
              key: _formKey,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: const Color(0xFFFFF8E6), borderRadius: BorderRadius.circular(12), border: Border.all(color: kGold)),
                    child: Text(
                      l.tr('આ નવી ઇવેન્ટ નોંધણી છે. ફોટોગ્રાફ જરૂરી નથી.', 'This creates a NEW event registration. No photo required.'),
                      style: const TextStyle(fontSize: 12, color: Color(0xFF4A2B0D)),
                    ),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Container(padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: Colors.red.shade50, borderRadius: BorderRadius.circular(12)), child: Text(_error!, style: TextStyle(color: Colors.red.shade900))),
                  ],
                  const SizedBox(height: 14),
                  TextFormField(
                    controller: _firstNameCtrl,
                    decoration: _dec(l.firstName, req: true, hint: l.tr('દા.ત. રમેશ / Ramesh', 'e.g. Ramesh')),
                    validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _mobileCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: _dec(l.mobile, req: true, hint: '+91 98765 43210'),
                    validator: (v) => (v == null || v.trim().length < 6) ? 'Required' : null,
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedSchoolId,
                    decoration: _dec(l.school, req: true),
                    items: [
                      ..._schools.map((s) => DropdownMenuItem(value: s['id'].toString(), child: Text(l.isGu ? s['name_gu'].toString() : s['name_en'].toString(), overflow: TextOverflow.ellipsis))),
                      DropdownMenuItem(value: 'OTHER', child: Text(l.tr('અન્ય (Other)', 'Other / અન્ય'), overflow: TextOverflow.ellipsis)),
                    ],
                    onChanged: (v) => setState(() {
                      _selectedSchoolId = v;
                      if (v != 'OTHER') _schoolOtherCtrl.clear();
                    }),
                    validator: (v) => v == null ? 'Required' : null,
                  ),
                  if (_selectedSchoolId == 'OTHER') ...[
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _schoolOtherCtrl,
                      decoration: _dec(
                        l.tr('તમારી શાળાનું નામ', 'Enter Your School Name'),
                        req: true,
                        hint: l.tr('શાળા / સંસ્થાનું પૂરું નામ લખો', 'Type full school / institute name'),
                      ),
                      validator: (v) => (_selectedSchoolId == 'OTHER' && (v == null || v.trim().length < 2)) ? 'Required' : null,
                    ),
                  ],
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _yearCtrl,
                    keyboardType: TextInputType.number,
                    decoration: _dec(l.lastStudyYear, req: false, hint: '2005'),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _currentAddressCtrl,
                    maxLines: 2,
                    decoration: _dec(l.currentAddress, req: true, hint: l.tr('ઘર નં., સોસાયટી, વિસ્તાર, ગામ/શહેર', 'House no., society, area, village/city')),
                    validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _occupationCtrl,
                    decoration: _dec(l.occupation, req: false, hint: l.tr('દા.ત. શિક્ષક, વ્યવસાય, નોકરી', 'e.g. Teacher, Business, Job')),
                  ),
                  const SizedBox(height: 14),
                  MealSelectionCheckboxes(
                    locale: l,
                    mealTypes: _mealTypes,
                    selectedCodes: _selectedMealCodes,
                    onChanged: (next) => setState(() => _selectedMealCodes = next),
                    quantities: _mealQuantities,
                    onQuantitiesChanged: (next) => setState(() => _mealQuantities = next),
                    maxQty: _maxQtyPerMeal,
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    height: 54,
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: kMaroon, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                      onPressed: _busy ? null : () => _submit(),
                      child: _busy
                          ? const CircularProgressIndicator(color: Colors.white)
                          : Text(l.tr('નોંધણી સબમિટ કરો', 'Submit Registration'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// High-speed native CameraX QR Check-in Scanner for Volunteers (TRD §4.1 & §12).
class QrCheckInScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;

  const QrCheckInScreen({super.key, required this.locale, required this.api});

  @override
  State<QrCheckInScreen> createState() => _QrCheckInScreenState();
}

class _QrCheckInScreenState extends State<QrCheckInScreen> {
  final _manualCtrl = TextEditingController();
  bool _isOnline = true;
  bool _resolving = false;
  String _resolveMethod = 'qr_flutter';
  Map<String, dynamic>? _resolved;
  String? _statusMsg;
  Color _statusColor = Colors.transparent;

  Future<void> _resolve({String? qrToken, String? regId}) async {
    if (_resolving || !_isOnline) return;
    setState(() {
      _resolving = true;
      _statusMsg = null;
      _resolved = null;
      _resolveMethod = qrToken != null ? 'qr_flutter' : 'manual_flutter';
    });
    try {
      final data = await widget.api.post('/check-ins/resolve', {
        if (qrToken != null) 'qrToken': qrToken,
        if (regId != null) 'registrationId': regId,
      }) as Map;
      HapticFeedback.selectionClick();
      if (mounted) setState(() => _resolved = Map<String, dynamic>.from(data));
    } on ApiFailure catch (e) {
      HapticFeedback.heavyImpact();
      setState(() {
        _statusColor = Colors.red.shade700;
        _statusMsg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message;
      });
    } finally {
      if (mounted) setState(() => _resolving = false);
    }
  }

  Future<void> _checkIn(String method) async {
    if (_resolved == null || !_isOnline) return;
    try {
      await widget.api.post('/check-ins', {
        'registrationUuid': _resolved!['registrationUuid'],
        'eventDate': _resolved!['activeEventDate'],
        'method': method,
      });
      HapticFeedback.mediumImpact();
      setState(() {
        _statusColor = Colors.green.shade700;
        _statusMsg = widget.locale.tr(
          'હાજરી સફળતાપૂર્વક નોંધાઈ: ${_resolved!['registrationId']}',
          'Checked in: ${_resolved!['registrationId']}',
        );
        _resolved = {..._resolved!, 'alreadyCheckedInToday': true};
      });
    } on ApiFailure catch (e) {
      HapticFeedback.heavyImpact();
      setState(() {
        _statusColor = e.code == 'ALREADY_CHECKED_IN' ? Colors.amber.shade800 : Colors.red.shade700;
        _statusMsg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('QR ચેક-ઇન સ્કેનર', 'QR Check-in Scanner')),
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l, onStatusChanged: (v) => setState(() => _isOnline = v)),
          if (_statusMsg != null)
            Container(
              width: double.infinity,
              color: _statusColor,
              padding: const EdgeInsets.all(14),
              child: Text(_statusMsg!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
            ),
          Expanded(
            flex: 3,
            child: _resolved == null
                ? MobileScanner(
                    onDetect: (capture) {
                      final raw = capture.barcodes.firstOrNull?.rawValue;
                      if (raw != null && raw.isNotEmpty) _resolve(qrToken: raw);
                    },
                  )
                : Padding(
                    padding: const EdgeInsets.all(18),
                    child: Card(
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: kGold, width: 2)),
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text(_resolved!['registrationId'].toString(), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: kMaroon)),
                            const SizedBox(height: 8),
                            Text(_resolved!['fullName'].toString(), textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
                            const SizedBox(height: 6),
                            Text('${_resolved!['schoolNameGu']} • Batch ${_resolved!['lastStudyYear'] ?? '—'}', textAlign: TextAlign.center),
                            const SizedBox(height: 10),
                            Text('Active Date: ${_resolved!['activeEventDate']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                            const SizedBox(height: 16),
                            SizedBox(
                              width: double.infinity,
                              height: 52,
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                  backgroundColor: _resolved!['alreadyCheckedInToday'] == true ? Colors.amber.shade800 : Colors.green.shade700,
                                ),
                                onPressed: (!_isOnline || _resolved!['alreadyCheckedInToday'] == true) ? null : () => _checkIn(_resolveMethod),
                                child: Text(
                                  _resolved!['alreadyCheckedInToday'] == true
                                      ? l.tr('આજે પહેલેથી હાજરી નોંધાઈ ગઈ છે', 'Already Checked In Today')
                                      : _resolveMethod == 'manual_flutter'
                                          ? l.tr('મેન્યુઅલ હાજરી મંજૂર કરો', 'Confirm Manual Check-in')
                                          : l.tr('હાજરી નોંધો (Confirm)', 'Confirm Check-in'),
                                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                            SizedBox(
                              width: double.infinity,
                              height: 46,
                              child: OutlinedButton.icon(
                                onPressed: () => Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) => MealAllocationScreen(
                                      locale: l,
                                      api: widget.api,
                                      initialRegistrationId: _resolved!['registrationId'].toString(),
                                    ),
                                  ),
                                ),
                                icon: const Icon(Icons.restaurant_menu, color: kMaroon),
                                label: Text(l.tr('ભોજન પાસ સંખ્યા ફાળવો', 'Allocate Meal Passes'), style: const TextStyle(color: kMaroon, fontWeight: FontWeight.bold)),
                              ),
                            ),
                            TextButton(onPressed: () => setState(() => _resolved = null), child: Text(l.tr('ફરી સ્કેન કરો', 'Scan Next'))),
                          ],
                        ),
                      ),
                    ),
                  ),
          ),
          Container(
            padding: const EdgeInsets.all(14),
            color: Colors.white,
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _manualCtrl,
                    decoration: InputDecoration(
                      labelText: l.tr('મેન્યુઅલ ચેક-ઇન (AM26-...)', 'Manual Check-in ID'),
                      hintText: 'AM26-000001',
                      isDense: true,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                SizedBox(
                  height: 48,
                  child: FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: kMaroon),
                    onPressed: _isOnline ? () => _resolve(regId: _manualCtrl.text.trim()) : null,
                    child: Text(l.tr('શોધો', 'Lookup')),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Pre-registered alumni Quick Mobile Lookup:
/// - Student mode: MUST explicitly select person -> opens PreRegMealSelectionScreen -> saves meals -> shows QR.
/// - Volunteer mode: approves attendance check-in immediately in 1 tap.
class QuickMobileCheckInScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final bool isVolunteerMode;

  const QuickMobileCheckInScreen({
    super.key,
    required this.locale,
    required this.api,
    this.isVolunteerMode = false,
  });

  @override
  State<QuickMobileCheckInScreen> createState() => _QuickMobileCheckInScreenState();
}

class _QuickMobileCheckInScreenState extends State<QuickMobileCheckInScreen> {
  final _mobileCtrl = TextEditingController();
  bool _isOnline = true;
  bool _searching = false;
  bool _searched = false;
  String? _busyId;
  String _activeDate = '';
  List<Map<String, dynamic>> _mealTypes = kFallbackMealTypes;
  List<Map<String, dynamic>> _matches = [];
  String? _error;

  Future<void> _lookup() async {
    final mob = _mobileCtrl.text.trim();
    if (mob.length < 6 || !_isOnline) return;
    setState(() { _searching = true; _error = null; _searched = false; });
    try {
      final data = await widget.api.post('/quick-checkin/lookup', {'mobile': mob}) as Map;
      final list = (data['matches'] as List? ?? []).cast<Map<String, dynamic>>();
      final meals = (data['mealTypes'] as List? ?? []).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() {
        _activeDate = (data['activeEventDate'] ?? '').toString();
        if (meals.isNotEmpty) _mealTypes = meals;
        _matches = list;
        _searched = true;
      });
      if (list.isEmpty && !widget.isVolunteerMode && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              widget.locale.tr(
                'આ નંબર નોંધાયેલ નથી — નવી નોંધણી પેજ ખુલી રહ્યું છે...',
                'Not registered yet — opening registration form...',
              ),
            ),
          ),
        );
        await Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => RegistrationScreen(
              locale: widget.locale,
              api: widget.api,
              initialMobile: mob,
            ),
          ),
        );
      }
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() {
          _matches = [];
          _searched = true;
          _error = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message;
        });
      }
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _handleAction(Map<String, dynamic> m) async {
    if (!_isOnline) return;
    if (!widget.isVolunteerMode) {
      // Public self-service flow: explicit attendee selection -> Meal Selection BEFORE final QR!
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => PreRegMealSelectionScreen(
            locale: widget.locale,
            api: widget.api,
            match: m,
            mealTypes: _mealTypes,
            activeDate: _activeDate,
          ),
        ),
      );
      return;
    }

    // Volunteer mode: open unified Check-in + All 6 Editable Meal Passes screen!
    final isReg = m['kind'] == 'registered' && m['registrationId'] != null;
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => MealAllocationScreen(
          locale: widget.locale,
          api: widget.api,
          initialRegistrationId: isReg ? m['registrationId'].toString() : null,
          preRegisteredMatch: isReg ? null : m,
          mealTypes: _mealTypes,
          resolveMethod: 'volunteer_mobile_checkin',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(
          widget.isVolunteerMode
              ? l.tr('સ્વયંસેવક ચેક-ઇન (મોબાઇલ)', 'Volunteer Mobile Check-in')
              : l.tr('નોંધાયેલ છો? / QR પાસ', 'Registered? / Get QR Pass'),
        ),
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l, onStatusChanged: (v) => setState(() => _isOnline = v)),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  widget.isVolunteerMode
                      ? l.tr(
                          'પૂર્વ-નોંધાયેલ ભૂતપૂર્વ વિદ્યાર્થીઓ માટે: મોબાઇલ નંબર દાખલ કરી હાજરી મંજૂર કરો.',
                          'For pre-registered alumni: search by mobile and approve check-in at the counter.',
                        )
                      : l.tr(
                          'મોબાઇલ નંબર દાખલ કરી તમારું નામ પસંદ કરો → ભોજન પાસ પસંદ કરો → QR પાસ મેળવો.',
                          'Enter your mobile number, choose your name, select meals, then get your QR pass.',
                        ),
                  style: const TextStyle(fontSize: 13, color: Colors.black87),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _mobileCtrl,
                        keyboardType: TextInputType.phone,
                        decoration: InputDecoration(
                          labelText: l.mobile,
                          hintText: '9876543210',
                          filled: true,
                          fillColor: Colors.white,
                          prefixIcon: const Icon(Icons.phone, color: kMaroon),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    SizedBox(
                      height: 54,
                      child: FilledButton(
                        style: FilledButton.styleFrom(backgroundColor: kMaroon),
                        onPressed: (_searching || !_isOnline) ? null : _lookup,
                        child: Text(_searching ? '...' : l.tr('ચેક ઇન', 'Check In')),
                      ),
                    ),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: Colors.red.shade50, borderRadius: BorderRadius.circular(12)),
                    child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
                  ),
                ],
                if (_searched && _matches.isEmpty && _error == null) ...[
                  const SizedBox(height: 20),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        children: [
                          Text(
                            l.tr('આ મોબાઇલ નંબર માટે કોઈ નામ મળ્યું નથી.', 'No pre-registered record found for this mobile.'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 12),
                          FilledButton.icon(
                            style: FilledButton.styleFrom(backgroundColor: kMaroon),
                            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RegistrationScreen(locale: l, api: widget.api))),
                            icon: const Icon(Icons.person_add),
                            label: Text(l.tr('નવી નોંધણી કરો', 'New Registration')),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (_matches.length > 1) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: const Color(0xFFFFF8E6), borderRadius: BorderRadius.circular(12), border: Border.all(color: kGold)),
                    child: Text(
                      l.tr(
                        'આ નંબર પર ${_matches.length} નામો મળ્યા છે (પરિવારના સભ્યો). સાચું નામ પસંદ કરો.',
                        '${_matches.length} records share this mobile number. Please select the correct person.',
                      ),
                      style: const TextStyle(fontSize: 12, color: Color(0xFF4A2B0D)),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                ..._matches.map((m) {
                  final already = m['checkedIn'] == true || m['alreadyCheckedInToday'] == true;
                  final isBusy = _busyId == m['id'].toString();
                  final isReg = m['kind'] == 'registered';
                  return Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: Color(0xFFEADBC1))),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(child: Text(m['fullName'].toString(), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold))),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(color: isReg ? Colors.blue.shade50 : const Color(0xFFF6EBD1), borderRadius: BorderRadius.circular(12)),
                                child: Text(
                                  isReg ? m['registrationId'].toString() : l.tr('પૂર્વ-નોંધાયેલ', 'Pre-reg'),
                                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: isReg ? Colors.blue.shade900 : kMaroon),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${(l.isGu ? m['schoolNameGu'] : m['schoolNameEn']) ?? '—'} • Batch ${m['lastStudyYear'] ?? '—'} • ${m['maskedMobile'] ?? ''}',
                            style: const TextStyle(fontSize: 12, color: Colors.black54),
                          ),
                          const SizedBox(height: 10),
                          SizedBox(
                            width: double.infinity,
                            height: 46,
                            child: FilledButton.icon(
                              style: FilledButton.styleFrom(
                                backgroundColor: widget.isVolunteerMode ? Colors.green.shade700 : kMaroon,
                              ),
                              onPressed: (isBusy || !_isOnline) ? null : () => _handleAction(m),
                              icon: Icon(widget.isVolunteerMode ? Icons.check_circle_outline : Icons.restaurant_menu),
                              label: Text(
                                widget.isVolunteerMode
                                    ? (already
                                        ? l.tr('ભોજન પાસ ઉમેરો / અપડેટ કરો →', 'Edit / Add Meal Passes →')
                                        : l.tr('ચેક-ઇન અને ભોજન પાસ ખોલો →', 'Open Check-in & Meal Passes →'))
                                    : l.tr('પસંદ કરો અને ભોજન પાસ પસંદ કરો →', 'Select & Choose Meals →'),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
