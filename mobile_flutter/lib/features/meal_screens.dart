import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../core/api_client.dart';
import '../core/connectivity_banner.dart';
import '../core/i18n.dart';
import 'screens.dart';

const List<Map<String, dynamic>> kFallbackMealTypes = [
  {'code': 'd1_breakfast', 'event_date': '2026-12-26', 'meal_slot': 'breakfast', 'name_en': 'Morning Breakfast', 'name_gu': 'સવારનો નાસ્તો', 'subtitle_en': 'Up to 9:00 AM', 'subtitle_gu': 'સવારે ૯:૦૦ વાગ્યા સુધી', 'sort_order': 1},
  {'code': 'd1_lunch', 'event_date': '2026-12-26', 'meal_slot': 'lunch', 'name_en': 'Lunch', 'name_gu': 'બપોરનું ભોજન', 'subtitle_en': null, 'subtitle_gu': null, 'sort_order': 2},
  {'code': 'd1_dinner', 'event_date': '2026-12-26', 'meal_slot': 'dinner', 'name_en': 'Dinner', 'name_gu': 'રાત્રિનું ભોજન', 'subtitle_en': null, 'subtitle_gu': null, 'sort_order': 3},
  {'code': 'd2_breakfast', 'event_date': '2026-12-27', 'meal_slot': 'breakfast', 'name_en': 'Morning Breakfast', 'name_gu': 'સવારનો નાસ્તો', 'subtitle_en': 'Up to 9:00 AM', 'subtitle_gu': 'સવારે ૯:૦૦ વાગ્યા સુધી', 'sort_order': 4},
  {'code': 'd2_lunch', 'event_date': '2026-12-27', 'meal_slot': 'lunch', 'name_en': 'Lunch', 'name_gu': 'બપોરનું ભોજન', 'subtitle_en': null, 'subtitle_gu': null, 'sort_order': 5},
  {'code': 'd2_dinner', 'event_date': '2026-12-27', 'meal_slot': 'dinner', 'name_en': 'Dinner', 'name_gu': 'રાત્રિનું ભોજન', 'subtitle_en': null, 'subtitle_gu': null, 'sort_order': 6},
];

/// Reusable 6-meal bilingual checkbox selector for attendees (ZERO quantity inputs, ZERO +/- buttons!).
class MealSelectionCheckboxes extends StatelessWidget {
  final AppLocaleController locale;
  final List<Map<String, dynamic>> mealTypes;
  final Set<String> selectedCodes;
  final ValueChanged<Set<String>> onChanged;
  final bool disabled;
  final String? lockMessage;

  const MealSelectionCheckboxes({
    super.key,
    required this.locale,
    required this.mealTypes,
    required this.selectedCodes,
    required this.onChanged,
    this.disabled = false,
    this.lockMessage,
  });

  @override
  Widget build(BuildContext context) {
    final l = locale;
    final list = mealTypes.isNotEmpty ? mealTypes : kFallbackMealTypes;
    final day1 = list.where((m) => m['event_date'] == '2026-12-26').toList();
    final day2 = list.where((m) => m['event_date'] == '2026-12-27').toList();

    Widget buildDaySection(String title, List<Map<String, dynamic>> items) {
      return Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: const BorderSide(color: Color(0xFFEADBC1)),
          ),
          clipBehavior: Clip.antiAlias,
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: kMaroon)),
                const Divider(height: 12),
                ...items.map((m) {
                  final code = m['code'].toString();
                  final checked = selectedCodes.contains(code);
                  final sub = l.isGu ? m['subtitle_gu'] : m['subtitle_en'];
                  return CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    activeColor: kMaroon,
                    value: checked,
                    onChanged: disabled
                        ? null
                        : (v) {
                            final next = Set<String>.from(selectedCodes);
                            if (v == true) {
                              next.add(code);
                            } else {
                              next.remove(code);
                            }
                            onChanged(next);
                          },
                    title: Text(
                      '${l.isGu ? m['name_gu'] : m['name_en']} (${l.isGu ? m['name_en'] : m['name_gu']})',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    subtitle: sub != null && sub.toString().isNotEmpty
                        ? Text(sub.toString(), style: const TextStyle(fontSize: 11))
                        : null,
                  );
                }),
              ],
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFAF0),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: kGold, width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.restaurant_menu, color: kMaroon, size: 18),
              const SizedBox(width: 6),
              Expanded(child: Text(l.mealHeading, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: kMaroon))),
            ],
          ),
          const SizedBox(height: 4),
          Text(l.mealInstruction, style: const TextStyle(fontSize: 12, color: Color(0xFF4A2B0D))),
          const SizedBox(height: 4),
          Text(l.mealOptionalNote, style: const TextStyle(fontSize: 11, color: Colors.black54)),
          if (lockMessage != null) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(color: Colors.amber.shade50, borderRadius: BorderRadius.circular(8), border: Border.all(color: Colors.amber.shade300)),
              child: Text(lockMessage!, style: TextStyle(fontSize: 11, color: Colors.amber.shade900)),
            ),
          ],
          buildDaySection(l.tr('૨૬ ડિસેમ્બર ૨૦૨૬ (દિવસ ૧)', '26 December 2026 (Day 1)'), day1),
          buildDaySection(l.tr('૨૭ ડિસેમ્બર ૨૦૨૬ (દિવસ ૨)', '27 December 2026 (Day 2)'), day2),
        ],
      ),
    );
  }
}

/// Step 2 of Pre-Registered Alumni Workflow (Part 4):
/// Shows 6 meal checkboxes BEFORE final QR generation. If save fails, shows Retry and NEVER navigates to QR!
class PreRegMealSelectionScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final Map<String, dynamic> match;
  final List<Map<String, dynamic>> mealTypes;
  final String activeDate;

  const PreRegMealSelectionScreen({
    super.key,
    required this.locale,
    required this.api,
    required this.match,
    required this.mealTypes,
    required this.activeDate,
  });

  @override
  State<PreRegMealSelectionScreen> createState() => _PreRegMealSelectionScreenState();
}

class _PreRegMealSelectionScreenState extends State<PreRegMealSelectionScreen> {
  late Set<String> _selected;
  bool _saving = false;
  String? _err;

  @override
  void initState() {
    super.initState();
    final raw = (widget.match['selectedMealCodes'] as List? ?? []).map((e) => e.toString());
    _selected = Set<String>.from(raw);
  }

  Future<void> _confirmAndShowQr() async {
    setState(() { _saving = true; _err = null; });
    try {
      final editsLocked = widget.match['mealEditsAllowed'] == false;
      final res = await widget.api.post('/quick-checkin/confirm', {
        'kind': widget.match['kind'],
        'id': widget.match['id'].toString(),
        'mode': 'pass_only',
        if (widget.activeDate.isNotEmpty) 'eventDate': widget.activeDate,
        if (!editsLocked) 'selectedMealCodes': _selected.toList(),
        if (!editsLocked) 'mealSelectionsSubmitted': true,
      }) as Map;

      HapticFeedback.mediumImpact();
      if (!mounted) return;
      final savedCodes = (res['selectedMealCodes'] as List? ?? _selected.toList()).map((e) => e.toString()).toList();
      final marked = res['attendanceMarked'] == true;

      Navigator.pushReplacement(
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
            selectedMealCodes: savedCodes,
            mealTypes: widget.mealTypes,
          ),
        ),
      );
    } on ApiFailure catch (e) {
      HapticFeedback.heavyImpact();
      if (mounted) {
        setState(() => _err = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message);
      }
    } catch (_) {
      if (mounted) {
        setState(() => _err = widget.locale.tr('ભોજન પાસ સાચવવામાં ભૂલ આવી. ફરી પ્રયાસ કરો.', 'Failed to save meal preferences. Please retry.'));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    final locked = widget.match['mealEditsAllowed'] == false;
    final lockReason = widget.match['mealEditLockReason']?.toString();

    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('ભોજન પાસ પસંદગી (પગલું ૨/૨)', 'Select Meals (Step 2/2)')),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: ListTile(
              title: Text(widget.match['fullName'].toString(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 17)),
              subtitle: Text('${(l.isGu ? widget.match['schoolNameGu'] : widget.match['schoolNameEn']) ?? '—'} • Batch ${widget.match['lastStudyYear'] ?? '—'}'),
              trailing: Text(
                widget.match['kind'] == 'registered' ? widget.match['registrationId'].toString() : l.tr('પૂર્વ-નોંધાયેલ', 'Pre-reg'),
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 11, color: kMaroon),
              ),
            ),
          ),
          const SizedBox(height: 12),
          MealSelectionCheckboxes(
            locale: l,
            mealTypes: widget.mealTypes,
            selectedCodes: _selected,
            onChanged: (next) => setState(() => _selected = next),
            disabled: locked,
            lockMessage: locked
                ? (lockReason == 'deadline_passed'
                    ? l.tr('ભોજન પસંદગીની સમયમર્યાદા પૂર્ણ થઈ ગઈ છે — અગાઉ સાચવેલ પસંદગી બતાવેલ છે.', 'Selection deadline passed — showing saved choices.')
                    : l.tr('ભોજન પસંદગી લોક છે.', 'Selections are locked.'))
                : null,
          ),
          if (_err != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: Colors.red.shade50, borderRadius: BorderRadius.circular(12), border: Border.all(color: Colors.red.shade200)),
              child: Text(
                '$_err\n${l.tr("પસંદગી સાચવાઈ નથી તેથી QR બતાવેલ નથી.", "QR pass is withheld until preferences are saved.")}',
                style: TextStyle(color: Colors.red.shade900, fontSize: 12),
              ),
            ),
          ],
          const SizedBox(height: 16),
          SizedBox(
            height: 54,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: kMaroon),
              onPressed: _saving ? null : _confirmAndShowQr,
              icon: Icon(_err != null ? Icons.refresh : Icons.qr_code_2),
              label: _saving
                  ? const CircularProgressIndicator(color: Colors.white)
                  : Text(
                      _err != null
                          ? l.tr('ફરી પ્રયાસ કરો (Retry)', 'Retry Save & Continue')
                          : l.tr('કન્ફર્મ કરો અને QR પાસ મેળવો', 'Confirm & Continue to QR Pass'),
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Volunteer Meal Quantity Allocation Screen (Part 6 + Correction #7):
/// Desk counter NOT required! Qty input ONLY for selected meals; unselected disabled.
class MealAllocationScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final String? initialRegistrationId;

  const MealAllocationScreen({
    super.key,
    required this.locale,
    required this.api,
    this.initialRegistrationId,
  });

  @override
  State<MealAllocationScreen> createState() => _MealAllocationScreenState();
}

class _MealAllocationScreenState extends State<MealAllocationScreen> {
  final _manualCtrl = TextEditingController();
  final _reasonCtrl = TextEditingController();
  final Map<String, TextEditingController> _qtyCtrls = {};
  bool _isOnline = true;
  bool _busy = false;
  Map<String, dynamic>? _resolved;
  String? _statusMsg;
  Color _statusColor = Colors.green;

  @override
  void initState() {
    super.initState();
    if (widget.initialRegistrationId != null && widget.initialRegistrationId!.isNotEmpty) {
      _manualCtrl.text = widget.initialRegistrationId!;
      WidgetsBinding.instance.addPostFrameCallback((_) => _resolve(regId: widget.initialRegistrationId));
    }
  }

  @override
  void dispose() {
    for (final c in _qtyCtrls.values) {
      c.dispose();
    }
    _manualCtrl.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  void _hydrateCtrls(List<dynamic> meals) {
    for (final raw in meals) {
      final m = raw as Map;
      final code = m['code'].toString();
      final val = (m['allocatedQty'] ?? 0).toString();
      if (_qtyCtrls.containsKey(code)) {
        _qtyCtrls[code]!.text = val;
      } else {
        _qtyCtrls[code] = TextEditingController(text: val);
      }
    }
  }

  Future<void> _resolve({String? qrToken, String? regId}) async {
    if (_busy || !_isOnline) return;
    setState(() { _busy = true; _statusMsg = null; });
    try {
      final data = await widget.api.post('/check-ins/resolve', {
        if (qrToken != null) 'qrToken': qrToken,
        if (regId != null) 'registrationId': regId,
      }) as Map;
      final map = Map<String, dynamic>.from(data);
      _hydrateCtrls(map['meals'] as List? ?? []);
      HapticFeedback.selectionClick();
      if (mounted) setState(() => _resolved = map);
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() { _statusColor = Colors.red.shade700; _statusMsg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message; });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveAllocations() async {
    if (_resolved == null || !_isOnline) return;
    final maxQty = ((_resolved!['mealConfig'] as Map?)?['maxQtyPerMeal'] as num?)?.toInt() ?? 10;
    final meals = (_resolved!['meals'] as List? ?? []).cast<Map>();
    final items = <Map<String, dynamic>>[];
    bool needsReason = false;

    for (final m in meals) {
      if (m['selected'] != true || m['canEditAllocation'] != true) continue;
      final code = m['code'].toString();
      final qty = int.tryParse(_qtyCtrls[code]?.text.trim() ?? '');
      if (qty == null || qty < 0 || qty > maxQty) {
        setState(() { _statusColor = Colors.red.shade700; _statusMsg = 'Invalid quantity for $code (0–$maxQty).'; });
        return;
      }
      final prev = (m['allocatedQty'] as num?)?.toInt() ?? 0;
      if (prev > 0 && qty != prev) needsReason = true;
      items.add({'mealCode': code, 'quantity': qty});
    }
    if (items.isEmpty) {
      setState(() { _statusColor = Colors.amber.shade800; _statusMsg = 'No editable selected meals.'; });
      return;
    }
    if (needsReason && _reasonCtrl.text.trim().length < 3) {
      setState(() { _statusColor = Colors.red.shade700; _statusMsg = 'Reason required (min 3 chars) to change existing allocation.'; });
      return;
    }

    setState(() { _busy = true; _statusMsg = null; });
    try {
      final res = await widget.api.post('/meals/allocations', {
        'registrationUuid': _resolved!['registrationUuid'],
        'allocations': items,
        if (_reasonCtrl.text.trim().isNotEmpty) 'reason': _reasonCtrl.text.trim(),
      }) as Map;
      final updatedMeals = res['meals'] as List? ?? [];
      _hydrateCtrls(updatedMeals);
      HapticFeedback.mediumImpact();
      if (mounted) {
        setState(() {
          _resolved = {..._resolved!, 'meals': updatedMeals};
          _reasonCtrl.clear();
          _statusColor = Colors.green.shade700;
          _statusMsg = widget.locale.tr('ભોજન પાસની ફાળવણી સાચવાઈ ગઈ!', 'Meal pass allocations saved!');
        });
      }
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() { _statusColor = Colors.red.shade700; _statusMsg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message; });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    final meals = (_resolved?['meals'] as List? ?? []).cast<Map>();
    final maxQty = ((_resolved?['mealConfig'] as Map?)?['maxQtyPerMeal'] as num?)?.toInt() ?? 10;

    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('ભોજન પાસ સંખ્યા ફાળવણી', 'Meal Quantity Allocation')),
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l, onStatusChanged: (v) => setState(() => _isOnline = v)),
          if (_statusMsg != null)
            Container(
              width: double.infinity,
              color: _statusColor,
              padding: const EdgeInsets.all(10),
              child: Text(_statusMsg!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
            ),
          Expanded(
            child: _resolved == null
                ? Column(
                    children: [
                      Expanded(
                        child: MobileScanner(
                          onDetect: (c) {
                            final raw = c.barcodes.firstOrNull?.rawValue;
                            if (raw != null && raw.isNotEmpty) _resolve(qrToken: raw);
                          },
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.all(12),
                        color: Colors.white,
                        child: Row(
                          children: [
                            Expanded(child: TextField(controller: _manualCtrl, decoration: InputDecoration(labelText: 'AM26-000001', isDense: true, border: OutlineInputBorder(borderRadius: BorderRadius.circular(10))))),
                            const SizedBox(width: 8),
                            FilledButton(style: FilledButton.styleFrom(backgroundColor: kMaroon), onPressed: () => _resolve(regId: _manualCtrl.text.trim()), child: Text(l.tr('શોધો', 'Lookup'))),
                          ],
                        ),
                      ),
                    ],
                  )
                : ListView(
                    padding: const EdgeInsets.all(14),
                    children: [
                      Card(
                        child: ListTile(
                          title: Text('${_resolved!['fullName']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
                          subtitle: Text('${_resolved!['registrationId']} • Max $maxQty / meal'),
                          trailing: TextButton(onPressed: () => setState(() => _resolved = null), child: Text(l.tr('બીજું QR', 'Scan Next'))),
                        ),
                      ),
                      const SizedBox(height: 8),
                      ...meals.map((m) {
                        final selected = m['selected'] == true;
                        final canEdit = m['canEditAllocation'] == true;
                        final lockedOther = m['lockedByOtherVolunteer'] == true;
                        final code = m['code'].toString();
                        return Card(
                          color: !selected ? Colors.grey.shade200 : (lockedOther ? Colors.amber.shade50 : Colors.white),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('${m['eventDate']} • ${l.isGu ? m['nameGu'] : m['nameEn']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                                      if (!selected)
                                        Text(l.tr('પસંદ કરેલ નથી (Disabled)', 'Not selected — disabled'), style: const TextStyle(fontSize: 11, color: Colors.black54))
                                      else
                                        Text(
                                          'Issued: ${m['issuedQty']} • Rem: ${m['remainingQty']}${lockedOther ? ' • Locked (${m['allocatedByName'] ?? 'other'})' : ''}',
                                          style: const TextStyle(fontSize: 11, color: Colors.black54),
                                        ),
                                    ],
                                  ),
                                ),
                                if (selected)
                                  SizedBox(
                                    width: 72,
                                    child: TextField(
                                      controller: _qtyCtrls[code],
                                      enabled: canEdit,
                                      keyboardType: TextInputType.number,
                                      textAlign: TextAlign.center,
                                      decoration: InputDecoration(
                                        labelText: 'Qty',
                                        isDense: true,
                                        filled: true,
                                        fillColor: canEdit ? Colors.white : Colors.grey.shade100,
                                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        );
                      }),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _reasonCtrl,
                        decoration: InputDecoration(
                          labelText: l.tr('ફેરફારનું કારણ (અગાઉ >0 હોય તો ફરજિયાત)', 'Reason (required if editing >0 allocation)'),
                          filled: true,
                          fillColor: Colors.white,
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                      const SizedBox(height: 12),
                      SizedBox(
                        height: 52,
                        child: FilledButton(
                          style: FilledButton.styleFrom(backgroundColor: kMaroon),
                          onPressed: _busy ? null : _saveAllocations,
                          child: Text(l.tr('ફાળવણી સાચવો', 'Confirm Allocation'), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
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

/// Physical Counter Pass Distribution Screen (Part 7 + Correction #7):
/// Assigned meal counter MANDATORY; shows Allocated / Already Issued / Remaining; supports partial issuance.
class CounterIssuanceScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;

  const CounterIssuanceScreen({super.key, required this.locale, required this.api});

  @override
  State<CounterIssuanceScreen> createState() => _CounterIssuanceScreenState();
}

class _CounterIssuanceScreenState extends State<CounterIssuanceScreen> {
  final _manualCtrl = TextEditingController();
  final _qtyCtrl = TextEditingController(text: '1');
  final _noteCtrl = TextEditingController();
  List<Map<String, dynamic>> _counters = [];
  List<Map<String, dynamic>> _mobileMatches = [];
  String? _selectedCounterId;
  bool _isOnline = true;
  bool _busy = false;
  Map<String, dynamic>? _resolved;
  String? _msg;
  Color _msgColor = Colors.green;

  @override
  void initState() {
    super.initState();
    _loadCounters();
  }

  Future<void> _loadCounters() async {
    try {
      final list = (await widget.api.get('/meals/counters') as List).cast<Map<String, dynamic>>();
      final assigned = list.where((c) => c['assignedToMe'] == true && c['status'] == 'active').toList();
      if (mounted) {
        setState(() {
          _counters = list;
          if (assigned.isNotEmpty) _selectedCounterId = assigned.first['id'].toString();
        });
      }
    } catch (_) {}
  }

  Future<void> _lookupManualOrMobile() async {
    final q = _manualCtrl.text.trim();
    if (_busy || _selectedCounterId == null || q.isEmpty) return;
    final looksLikePhone = !q.toUpperCase().startsWith('AM') && RegExp(r'^\+?[\d\s()-]{6,}$').hasMatch(q);
    if (!looksLikePhone) {
      setState(() => _mobileMatches = []);
      await _resolve(regId: q);
      return;
    }

    setState(() { _busy = true; _msg = null; _mobileMatches = []; _resolved = null; });
    try {
      final list = (await widget.api.get('/registrations/search?q=${Uri.encodeQueryComponent(q)}&pageSize=20') as List)
          .cast<Map<String, dynamic>>()
          .where((r) => r['status'] != 'deactivated')
          .toList();
      if (!mounted) return;
      setState(() {
        _mobileMatches = list;
        if (list.isEmpty) {
          _msgColor = Colors.amber.shade800;
          _msg = widget.locale.tr('આ મોબાઇલ નંબર માટે કોઈ નોંધાયેલ નામ મળ્યું નથી.', 'No registered attendee found for this mobile number.');
        }
      });
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() { _msgColor = Colors.red.shade700; _msg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message; });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resolve({String? qrToken, String? regId}) async {
    if (_busy || _selectedCounterId == null) return;
    setState(() { _busy = true; _msg = null; });
    try {
      final data = await widget.api.post('/check-ins/resolve', {
        if (qrToken != null) 'qrToken': qrToken,
        if (regId != null) 'registrationId': regId,
      }) as Map;
      final map = Map<String, dynamic>.from(data);
      final counter = _counters.firstWhere((c) => c['id'].toString() == _selectedCounterId);
      final mealRow = (map['meals'] as List? ?? []).cast<Map>().firstWhere(
        (m) => m['mealTypeId'] == counter['meal_type_id'],
        orElse: () => {},
      );
      final rem = (mealRow['remainingQty'] as num?)?.toInt() ?? 0;
      _qtyCtrl.text = (rem > 0 ? rem : 1).toString();
      if (mounted) setState(() => _resolved = map);
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() { _msgColor = Colors.red.shade700; _msg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message; });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _issue() async {
    if (_resolved == null || _selectedCounterId == null) return;
    final qty = int.tryParse(_qtyCtrl.text.trim());
    if (qty == null || qty <= 0) {
      setState(() { _msgColor = Colors.red.shade700; _msg = 'Enter a positive integer.'; });
      return;
    }
    setState(() { _busy = true; _msg = null; });
    try {
      final res = await widget.api.post(
        '/meals/issuances',
        {
          'registrationUuid': _resolved!['registrationUuid'],
          'mealCounterId': _selectedCounterId,
          'issueQty': qty,
          if (_noteCtrl.text.trim().isNotEmpty) 'note': _noteCtrl.text.trim(),
        },
        idempotencyKey: 'fl-issue-${_resolved!['registrationUuid']}-$_selectedCounterId-${DateTime.now().microsecondsSinceEpoch}',
      ) as Map;
      HapticFeedback.mediumImpact();
      setState(() {
        _msgColor = Colors.green.shade700;
        _msg = 'Issued ${res['issued_now']} • Total ${res['total_issued']}/${res['allocated_qty']} • Remaining ${res['remaining_qty']}';
        _noteCtrl.clear();
      });
      await _resolve(regId: _resolved!['registrationId'].toString());
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(() { _msgColor = Colors.red.shade700; _msg = widget.locale.isGu ? (e.messageGu ?? e.message) : e.message; });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    final activeCounter = _counters.where((c) => c['id'].toString() == _selectedCounterId).firstOrNull;
    final mealRow = _resolved == null || activeCounter == null
        ? null
        : (_resolved!['meals'] as List? ?? []).cast<Map>().where((m) => m['mealTypeId'] == activeCounter['meal_type_id']).firstOrNull;

    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('કાઉન્ટર પાસ વિતરણ', 'Counter Pass Distribution')),
      ),
      body: Column(
        children: [
          ConnectivityGuardBanner(locale: l, onStatusChanged: (v) => setState(() => _isOnline = v)),
          Padding(
            padding: const EdgeInsets.all(12),
            child: DropdownButtonFormField<String>(
              initialValue: _selectedCounterId,
              decoration: InputDecoration(
                labelText: l.tr('સોંપેલું ભોજન કાઉન્ટર પસંદ કરો', 'Assigned Meal Counter'),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
              items: _counters.where((c) => c['assignedToMe'] == true && c['status'] == 'active').map((c) {
                return DropdownMenuItem(value: c['id'].toString(), child: Text('${c['name']} (${c['code']})', overflow: TextOverflow.ellipsis));
              }).toList(),
              onChanged: (v) => setState(() { _selectedCounterId = v; _resolved = null; _mobileMatches = []; }),
            ),
          ),
          if (_msg != null)
            Container(
              width: double.infinity,
              color: _msgColor,
              padding: const EdgeInsets.all(10),
              child: Text(_msg!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13)),
            ),
          Expanded(
            child: _selectedCounterId == null
                ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(l.tr('તમને કોઈ ભોજન કાઉન્ટર સોંપાયેલ નથી.', 'No meal counter is assigned to your account.'), textAlign: TextAlign.center)))
                : _resolved == null
                    ? Column(
                        children: [
                          Expanded(
                            child: _mobileMatches.isNotEmpty
                                ? ListView(
                                    padding: const EdgeInsets.symmetric(horizontal: 12),
                                    children: [
                                      if (_mobileMatches.length > 1)
                                        Container(
                                          margin: const EdgeInsets.only(bottom: 8),
                                          padding: const EdgeInsets.all(10),
                                          decoration: BoxDecoration(color: const Color(0xFFFFF8E6), borderRadius: BorderRadius.circular(10), border: Border.all(color: kGold)),
                                          child: Text(
                                            l.tr(
                                              'આ નંબર પર ${_mobileMatches.length} નામો મળ્યા છે. સાચું નામ પસંદ કરો.',
                                              '${_mobileMatches.length} people share this mobile number. Select the correct person.',
                                            ),
                                            style: const TextStyle(fontSize: 12, color: Color(0xFF4A2B0D)),
                                          ),
                                        ),
                                      ..._mobileMatches.map((m) => Card(
                                            margin: const EdgeInsets.only(bottom: 8),
                                            child: ListTile(
                                              title: Text('${m['full_name']}', style: const TextStyle(fontWeight: FontWeight.bold)),
                                              subtitle: Text('${m['registration_id']} • Batch ${m['last_study_year'] ?? '—'}'),
                                              trailing: FilledButton(
                                                style: FilledButton.styleFrom(backgroundColor: kMaroon),
                                                onPressed: () {
                                                  setState(() => _mobileMatches = []);
                                                  _resolve(regId: m['registration_id'].toString());
                                                },
                                                child: Text(l.tr('પસંદ કરો', 'Select')),
                                              ),
                                            ),
                                          )),
                                      TextButton(
                                        onPressed: () => setState(() => _mobileMatches = []),
                                        child: Text(l.tr('પાછા સ્કેનર પર', 'Back to Scanner')),
                                      ),
                                    ],
                                  )
                                : MobileScanner(
                                    onDetect: (c) {
                                      final raw = c.barcodes.firstOrNull?.rawValue;
                                      if (raw != null && raw.isNotEmpty) _resolve(qrToken: raw);
                                    },
                                  ),
                          ),
                          Container(
                            padding: const EdgeInsets.all(12),
                            color: Colors.white,
                            child: Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: _manualCtrl,
                                    decoration: InputDecoration(
                                      labelText: l.tr('AM26-... અથવા મોબાઇલ નંબર', 'AM26-000001 or Mobile'),
                                      hintText: '9876543210',
                                      isDense: true,
                                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                FilledButton(
                                  style: FilledButton.styleFrom(backgroundColor: kMaroon),
                                  onPressed: _isOnline ? _lookupManualOrMobile : null,
                                  child: Text(l.tr('લાવો', 'Fetch')),
                                ),
                              ],
                            ),
                          ),
                        ],
                      )
                    : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          Card(
                            child: ListTile(
                              title: Text('${_resolved!['fullName']}', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.bold)),
                              subtitle: Text('${_resolved!['registrationId']} • ${activeCounter?['name']}'),
                              trailing: TextButton(onPressed: () => setState(() => _resolved = null), child: Text(l.tr('બીજું QR', 'Scan Next'))),
                            ),
                          ),
                          const SizedBox(height: 12),
                          if (mealRow != null) ...[
                            Row(
                              children: [
                                _statBox('Allocated', '${mealRow['allocatedQty']}', Colors.white, kMaroon),
                                const SizedBox(width: 8),
                                _statBox('Issued', '${mealRow['issuedQty']}', Colors.green.shade50, Colors.green.shade900),
                                const SizedBox(width: 8),
                                _statBox('Remaining', '${mealRow['remainingQty']}', const Color(0xFFFFF8E6), kMaroon),
                              ],
                            ),
                            const SizedBox(height: 14),
                            if (((mealRow['remainingQty'] as num?)?.toInt() ?? 0) > 0) ...[
                              TextField(controller: _qtyCtrl, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: 'Issue Quantity (max ${mealRow['remainingQty']})', filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                              const SizedBox(height: 10),
                              TextField(controller: _noteCtrl, decoration: InputDecoration(labelText: 'Note (optional)', filled: true, fillColor: Colors.white, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)))),
                              const SizedBox(height: 12),
                              SizedBox(
                                height: 54,
                                child: FilledButton(
                                  style: FilledButton.styleFrom(backgroundColor: Colors.green.shade700),
                                  onPressed: _busy ? null : _issue,
                                  child: Text(l.tr('પાસ વિતરણ નોંધો', 'Issue Physical Passes'), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                                ),
                              ),
                            ] else
                              Card(
                                color: Colors.amber.shade50,
                                child: Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: Text(
                                    ((mealRow['allocatedQty'] as num?)?.toInt() ?? 0) == 0
                                        ? l.tr('હજુ સુધી આ ભોજન માટે પાસ ફાળવવામાં આવ્યા નથી.', 'No passes allocated yet for this meal.')
                                        : l.tr('તમામ ફાળવેલ પાસ આપી દેવાયા છે.', 'All allocated passes have already been issued.'),
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(fontWeight: FontWeight.bold),
                                  ),
                                ),
                              ),
                          ],
                        ],
                      ),
          ),
        ],
      ),
    );
  }

  Widget _statBox(String label, String value, Color bg, Color fg) => Expanded(
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFEADBC1))),
          child: Column(
            children: [
              Text(label, style: const TextStyle(fontSize: 11, color: Colors.black54)),
              const SizedBox(height: 4),
              Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: fg)),
            ],
          ),
        ),
      );
}
