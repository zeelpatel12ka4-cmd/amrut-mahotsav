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
    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(locale.tr('ડિજિટલ પાસ', 'Digital Entry Pass')),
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
                Text(locale.tr('અમૃત મહોત્સવ ૨૦૨૬', 'Amrut Mahotsav 2026'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: kMaroon)),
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
                      locale.tr('હાજરી બાકી છે — ગેટ પર સ્વયંસેવકને બતાવો', 'Attendance Pending — Show to volunteer at gate'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: kMaroon),
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
                Text(
                  locale.tr('૨૬ અને ૨૭ ડિસેમ્બર બંને દિવસ માન્ય', 'Valid on both 26 & 27 Dec 2026'),
                  style: const TextStyle(fontSize: 13, color: Colors.black54),
                ),
                const SizedBox(height: 6),
                Text(
                  mobileVerified
                      ? locale.tr('ચકાસાયેલ મોબાઇલ', 'Verified contact')
                      : locale.tr('મોબાઇલ ચકાસ્યા વિના (OTP બંધ)', 'Unverified mobile (OTP disabled)'),
                  style: const TextStyle(fontSize: 12, color: Colors.brown),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: kMaroon),
                    onPressed: () => _sharePdf(context),
                    icon: const Icon(Icons.picture_as_pdf),
                    label: Text(locale.tr('આઈડી કાર્ડ PDF શેર / સેવ કરો', 'Save / Share ID Card PDF')),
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

/// Shared 13-field bilingual registration form (Student self-reg & Volunteer counter-assisted).
/// Explicitly NO photograph field (PRD §3.2 / TRD §1.1).
class RegistrationScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final bool isVolunteerMode;

  const RegistrationScreen({
    super.key,
    required this.locale,
    required this.api,
    this.isVolunteerMode = false,
  });

  @override
  State<RegistrationScreen> createState() => _RegistrationScreenState();
}

class _RegistrationScreenState extends State<RegistrationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _schoolOtherCtrl = TextEditingController();
  final _yearCtrl = TextEditingController();
  final _waCtrl = TextEditingController();
  final _birthPlaceCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _addrCtrl = TextEditingController();
  final _yobCtrl = TextEditingController();
  final _qualCtrl = TextEditingController();
  final _occCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();

  List<Map<String, dynamic>> _schools = [];
  String? _selectedSchoolId;
  bool _waSame = true;
  bool _busy = false;
  bool _refBusy = false;
  bool _isOnline = true;
  String? _error;
  String? _matchedAlumniId;
  List<Map<String, dynamic>> _refMatches = [];
  late final String _idemKey = 'fl-${DateTime.now().microsecondsSinceEpoch}';

  Future<void> _lookupReference() async {
    final mob = _mobileCtrl.text.trim();
    if (mob.length < 6 || !_isOnline) return;
    setState(() { _refBusy = true; _error = null; });
    try {
      final data = await widget.api.post('/reference/lookup', {
        'mobile': mob,
        if (_nameCtrl.text.trim().isNotEmpty) 'fullName': _nameCtrl.text.trim(),
      }) as Map;
      final list = (data['matches'] as List? ?? []).cast<Map<String, dynamic>>();
      if (mounted) setState(() => _refMatches = list);
    } on ApiFailure catch (e) {
      if (mounted) setState(() => _error = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message);
    } finally {
      if (mounted) setState(() => _refBusy = false);
    }
  }

  void _applyPrefill(Map<String, dynamic> m) {
    setState(() {
      if ((m['fullName'] ?? '').toString().isNotEmpty) _nameCtrl.text = m['fullName'].toString();
      if (m['schoolId'] != null) {
        _selectedSchoolId = m['schoolId'].toString();
      } else if ((m['schoolRaw'] ?? '').toString().isNotEmpty) {
        _selectedSchoolId = 'OTHER';
        _schoolOtherCtrl.text = m['schoolRaw'].toString();
      }
      if (m['lastStudyYear'] != null) _yearCtrl.text = m['lastStudyYear'].toString();
      if (m['yearOfBirth'] != null) _yobCtrl.text = m['yearOfBirth'].toString();
      if (m['birthPlace'] != null) _birthPlaceCtrl.text = m['birthPlace'].toString();
      if (m['currentCity'] != null) _cityCtrl.text = m['currentCity'].toString();
      if (m['qualification'] != null) _qualCtrl.text = m['qualification'].toString();
      if (m['occupation'] != null) _occCtrl.text = m['occupation'].toString();
      _matchedAlumniId = m['alumniId']?.toString();
      _refMatches = [];
    });
  }

  @override
  void initState() {
    super.initState();
    _loadSchools();
  }

  Future<void> _loadSchools() async {
    try {
      final cfg = await widget.api.get('/config/public') as Map;
      final list = (cfg['schools'] as List? ?? []).cast<Map<String, dynamic>>();
      if (mounted) setState(() => _schools = list);
    } catch (_) {}
  }

  Future<void> _submit({bool confirmDistinct = false}) async {
    if (!_isOnline) {
      setState(() => _error = widget.locale.tr('ઇન્ટરનેટ નથી. કનેક્ટ થયા પછી સબમિટ કરો.', 'No internet connection.'));
      return;
    }
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() { _busy = true; _error = null; });
    try {
      final isOther = _selectedSchoolId == 'OTHER' || _selectedSchoolId == null;
      final data = await widget.api.post(
        '/registrations',
        {
          'fullName': _nameCtrl.text.trim(),
          'mobile': _mobileCtrl.text.trim(),
          'schoolId': isOther ? null : _selectedSchoolId,
          'schoolOtherText': isOther ? _schoolOtherCtrl.text.trim() : null,
          'lastStudyYear': int.parse(_yearCtrl.text.trim()),
          'whatsappSameAsMobile': _waSame,
          'whatsapp': _waSame ? null : (_waCtrl.text.trim().isEmpty ? null : _waCtrl.text.trim()),
          'birthPlace': _birthPlaceCtrl.text.trim().isEmpty ? null : _birthPlaceCtrl.text.trim(),
          'currentCity': _cityCtrl.text.trim().isEmpty ? null : _cityCtrl.text.trim(),
          'currentAddress': _addrCtrl.text.trim().isEmpty ? null : _addrCtrl.text.trim(),
          'yearOfBirth': _yobCtrl.text.trim().isEmpty ? null : int.tryParse(_yobCtrl.text.trim()),
          'qualification': _qualCtrl.text.trim().isEmpty ? null : _qualCtrl.text.trim(),
          'occupation': _occCtrl.text.trim().isEmpty ? null : _occCtrl.text.trim(),
          'email': _emailCtrl.text.trim(),
          'additionalNote': _noteCtrl.text.trim().isEmpty ? null : _noteCtrl.text.trim(),
          'channel': 'flutter',
          if (_matchedAlumniId != null) 'matchedAlumniId': _matchedAlumniId,
          'confirmDistinctFromDuplicate': confirmDistinct,
        },
        idempotencyKey: confirmDistinct ? '$_idemKey-distinct' : _idemKey,
      ) as Map;

      if (!mounted) return;
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => DigitalPassView(
            locale: widget.locale,
            api: widget.api,
            regUuid: data['id'].toString(),
            registrationId: data['registrationId'].toString(),
            fullName: _nameCtrl.text.trim(),
            qrPayloadUrl: data['qrPayloadUrl'].toString(),
            capabilityToken: data['capabilityToken']?.toString(),
            mobileVerified: data['mobileVerified'] == true,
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

  InputDecoration _dec(String label, {bool req = false}) => InputDecoration(
        labelText: req ? '$label *' : label,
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
                  TextFormField(controller: _nameCtrl, decoration: _dec(l.fullName, req: true), validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(controller: _mobileCtrl, keyboardType: TextInputType.phone, decoration: _dec(l.mobile, req: true), validator: (v) => (v == null || v.trim().length < 6) ? 'Required' : null),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        height: 54,
                        child: OutlinedButton.icon(
                          onPressed: _refBusy ? null : _lookupReference,
                          icon: const Icon(Icons.search, size: 18),
                          label: Text(_refBusy ? '...' : l.tr('શોધો', 'Prefill')),
                        ),
                      ),
                    ],
                  ),
                  if (_refMatches.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFFFFAF0), borderRadius: BorderRadius.circular(12), border: Border.all(color: kGold)),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(l.tr('જૂની યાદી (માત્ર સંદર્ભ — નોંધણી થયેલ નથી):', 'Past alumni reference only (NOT registered):'), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: kMaroon)),
                          ..._refMatches.map((m) => ListTile(
                                dense: true,
                                contentPadding: EdgeInsets.zero,
                                title: Text('${m['fullName']} (${m['lastStudyYear'] ?? '—'})', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                                subtitle: Text('${m['schoolRaw'] ?? '—'} • ${m['maskedMobile'] ?? ''}', style: const TextStyle(fontSize: 11)),
                                trailing: const Icon(Icons.download_done, size: 18, color: kMaroon),
                                onTap: () => _applyPrefill(m),
                              )),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedSchoolId,
                    decoration: _dec(l.school, req: true),
                    items: [
                      ..._schools.map((s) => DropdownMenuItem(value: s['id'].toString(), child: Text(l.isGu ? s['name_gu'].toString() : s['name_en'].toString(), overflow: TextOverflow.ellipsis))),
                      DropdownMenuItem(value: 'OTHER', child: Text(l.tr('અન્ય', 'Other'))),
                    ],
                    onChanged: (v) => setState(() => _selectedSchoolId = v),
                    validator: (v) => v == null ? 'Required' : null,
                  ),
                  if (_selectedSchoolId == 'OTHER') ...[
                    const SizedBox(height: 12),
                    TextFormField(controller: _schoolOtherCtrl, decoration: _dec(l.tr('અન્ય શાળાનું નામ', 'Other school name'), req: true), validator: (v) => (v == null || v.trim().length < 2) ? 'Required' : null),
                  ],
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _yearCtrl,
                    keyboardType: TextInputType.number,
                    decoration: _dec(l.lastStudyYear, req: true),
                    validator: (v) {
                      final n = int.tryParse(v?.trim() ?? '');
                      return (n == null || n < 1930 || n > 2026) ? '1930–2026' : null;
                    },
                  ),
                  const SizedBox(height: 14),
                  ExpansionTile(
                    title: Text(l.tr('વધારાની માહિતી (મરજિયાત)', 'Optional details'), style: const TextStyle(fontWeight: FontWeight.bold, color: kMaroon)),
                    childrenPadding: const EdgeInsets.only(bottom: 12),
                    children: [
                      CheckboxListTile(value: _waSame, onChanged: (v) => setState(() => _waSame = v ?? true), title: Text(l.tr('વોટ્સએપ નંબર મોબાઇલ જેવો જ છે', 'WhatsApp same as mobile'))),
                      if (!_waSame) ...[TextFormField(controller: _waCtrl, keyboardType: TextInputType.phone, decoration: _dec(l.whatsapp)), const SizedBox(height: 10)],
                      TextFormField(controller: _birthPlaceCtrl, decoration: _dec(l.birthPlace)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _cityCtrl, decoration: _dec(l.currentCity)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _addrCtrl, maxLines: 2, decoration: _dec(l.currentAddress)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _yobCtrl, keyboardType: TextInputType.number, decoration: _dec(l.yearOfBirth)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _qualCtrl, decoration: _dec(l.qualification)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _occCtrl, decoration: _dec(l.occupation)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _emailCtrl, keyboardType: TextInputType.emailAddress, decoration: _dec(l.email)),
                      const SizedBox(height: 10),
                      TextFormField(controller: _noteCtrl, maxLines: 2, decoration: _dec(l.additionalNote)),
                    ],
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
        _resolved = null;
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
                            Text('${_resolved!['schoolNameGu']} • Batch ${_resolved!['lastStudyYear']}', textAlign: TextAlign.center),
                            const SizedBox(height: 10),
                            Text('Active Date: ${_resolved!['activeEventDate']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                            const SizedBox(height: 18),
                            SizedBox(
                              width: double.infinity,
                              height: 54,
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
                                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                                ),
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
/// - Student mode (unauthenticated): issues/views QR pass only (attendance stays PENDING until volunteer approves).
/// - Volunteer mode (authenticated staff): approves check-in immediately in 1 tap.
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
  List<Map<String, dynamic>> _matches = [];
  String? _error;

  Future<void> _lookup() async {
    final mob = _mobileCtrl.text.trim();
    if (mob.length < 6 || !_isOnline) return;
    setState(() { _searching = true; _error = null; _searched = false; });
    try {
      final data = await widget.api.post('/quick-checkin/lookup', {'mobile': mob}) as Map;
      final list = (data['matches'] as List? ?? []).cast<Map<String, dynamic>>();
      if (!mounted) return;
      setState(() {
        _activeDate = (data['activeEventDate'] ?? '').toString();
        _matches = list;
        _searched = true;
      });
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

  Future<void> _confirm(Map<String, dynamic> m) async {
    if (!_isOnline) return;
    final id = m['id'].toString();
    setState(() { _busyId = id; _error = null; });
    try {
      final res = await widget.api.post('/quick-checkin/confirm', {
        'kind': m['kind'],
        'id': id,
        'mode': widget.isVolunteerMode ? 'check_in' : 'pass_only',
        if (_activeDate.isNotEmpty) 'eventDate': _activeDate,
      }) as Map;
      final marked = res['attendanceMarked'] == true;
      HapticFeedback.mediumImpact();
      if (!mounted) return;
      setState(() {
        _matches = _matches.map((row) {
          if (row['id'].toString() == id) {
            return {
              ...row,
              'kind': 'registered',
              'id': res['id'],
              'registrationId': res['registrationId'],
              'alreadyCheckedInToday': marked ? true : row['alreadyCheckedInToday'],
            };
          }
          return row;
        }).toList();
      });
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => DigitalPassView(
            locale: widget.locale,
            api: widget.api,
            regUuid: res['id'].toString(),
            registrationId: res['registrationId'].toString(),
            fullName: res['fullName'].toString(),
            qrPayloadUrl: (res['qrPayloadUrl'] ?? '').toString(),
            capabilityToken: res['capabilityToken']?.toString(),
            mobileVerified: false,
            attendancePending: !marked && res['day1CheckedIn'] != true && res['day2CheckedIn'] != true,
          ),
        ),
      );
    } on ApiFailure catch (e) {
      HapticFeedback.heavyImpact();
      if (mounted) {
        setState(() => _error = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message);
      }
    } finally {
      if (mounted) setState(() => _busyId = null);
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
        title: Text(
          widget.isVolunteerMode
              ? l.tr('સ્વયંસેવક ચેક-ઇન (મોબાઇલ)', 'Volunteer Mobile Check-in')
              : l.tr('મોબાઇલથી QR પાસ મેળવો', 'Get QR Pass by Mobile'),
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
                          'પૂર્વ-નોંધાયેલ ભૂતપૂર્વ વિદ્યાર્થીઓ માટે: મોબાઇલ નંબર દાખલ કરી QR પાસ મેળવો. સ્વયંસેવક સ્કેન કરશે ત્યારે હાજરી નોંધાશે.',
                          'Enter your mobile number to get your QR pass. Attendance is marked when a volunteer scans or approves at the gate.',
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
                        child: Text(_searching ? '...' : l.tr('શોધો', 'Find')),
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
                        '${_matches.length} records share this mobile number. Select the correct person.',
                      ),
                      style: const TextStyle(fontSize: 12, color: Color(0xFF4A2B0D)),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                ..._matches.map((m) {
                  final already = m['alreadyCheckedInToday'] == true;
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
                                backgroundColor: widget.isVolunteerMode
                                    ? (already ? Colors.amber.shade800 : Colors.green.shade700)
                                    : kMaroon,
                              ),
                              onPressed: ((widget.isVolunteerMode && already) || isBusy || !_isOnline) ? null : () => _confirm(m),
                              icon: Icon(widget.isVolunteerMode ? Icons.check_circle_outline : Icons.qr_code_2),
                              label: Text(
                                widget.isVolunteerMode
                                    ? (already
                                        ? l.tr('આજે હાજરી નોંધાઈ ગઈ છે', 'Already Checked In')
                                        : isBusy
                                            ? '...'
                                            : l.tr('હાજરી મંજૂર કરો ($_activeDate)', 'Approve Check-in ($_activeDate)'))
                                    : (isBusy
                                        ? '...'
                                        : already
                                            ? l.tr('QR પાસ જુઓ (હાજર ✓)', 'View QR Pass (Checked In ✓)')
                                            : l.tr('મારો QR પાસ મેળવો', 'Get My QR Pass')),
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
