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

/// Reusable 6-meal bilingual selector with per-meal pass quantity controls (1..maxQty).
class MealSelectionCheckboxes extends StatelessWidget {
  final AppLocaleController locale;
  final List<Map<String, dynamic>> mealTypes;
  final Set<String> selectedCodes;
  final ValueChanged<Set<String>> onChanged;
  final Map<String, int>? quantities;
  final ValueChanged<Map<String, int>>? onQuantitiesChanged;
  final int maxQty;
  final bool disabled;
  final String? lockMessage;

  const MealSelectionCheckboxes({
    super.key,
    required this.locale,
    required this.mealTypes,
    required this.selectedCodes,
    required this.onChanged,
    this.quantities,
    this.onQuantitiesChanged,
    this.maxQty = 10,
    this.disabled = false,
    this.lockMessage,
  });

  @override
  Widget build(BuildContext context) {
    final l = locale;
    final cap = maxQty.clamp(1, 100);
    final list = mealTypes.isNotEmpty ? mealTypes : kFallbackMealTypes;
    final day1 = list.where((m) => m['event_date'] == '2026-12-26').toList();
    final day2 = list.where((m) => m['event_date'] == '2026-12-27').toList();

    int qtyOf(String code) {
      if (!selectedCodes.contains(code)) return 0;
      final q = quantities?[code] ?? 1;
      return q < 1 ? 1 : (q > cap ? cap : q);
    }

    void setQty(String code, int rawNext) {
      if (disabled) return;
      final nextQty = rawNext.clamp(0, cap);
      final nextCodes = Set<String>.from(selectedCodes);
      final nextQtys = Map<String, int>.from(quantities ?? {});
      if (nextQty <= 0) {
        nextCodes.remove(code);
        nextQtys.remove(code);
      } else {
        nextCodes.add(code);
        nextQtys[code] = nextQty;
      }
      onChanged(nextCodes);
      onQuantitiesChanged?.call(nextQtys);
    }

    final totalPasses = selectedCodes.fold<int>(0, (sum, c) => sum + qtyOf(c));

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
                  final qty = qtyOf(code);
                  final sub = l.isGu ? m['subtitle_gu'] : m['subtitle_en'];
                  return Column(
                    children: [
                      CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        activeColor: kMaroon,
                        value: checked,
                        onChanged: disabled
                            ? null
                            : (v) => setQty(code, v == true ? 1 : 0),
                        title: Text(
                          '${l.isGu ? m['name_gu'] : m['name_en']} (${l.isGu ? m['name_en'] : m['name_gu']})',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                        ),
                        subtitle: sub != null && sub.toString().isNotEmpty
                            ? Text(sub.toString(), style: const TextStyle(fontSize: 11))
                            : null,
                      ),
                      if (checked && onQuantitiesChanged != null)
                        Padding(
                          padding: const EdgeInsets.only(left: 14, right: 4, bottom: 6),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                l.tr('પાસની સંખ્યા', 'Pass Quantity'),
                                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: kMaroon),
                              ),
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    visualDensity: VisualDensity.compact,
                                    icon: const Icon(Icons.remove_circle_outline, color: kMaroon, size: 22),
                                    onPressed: disabled ? null : () => setQty(code, qty - 1),
                                  ),
                                  Container(
                                    width: 34,
                                    alignment: Alignment.center,
                                    padding: const EdgeInsets.symmetric(vertical: 2),
                                    decoration: BoxDecoration(
                                      border: Border.all(color: const Color(0xFFD6C5A9)),
                                      borderRadius: BorderRadius.circular(6),
                                      color: Colors.white,
                                    ),
                                    child: Text('$qty', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                                  ),
                                  IconButton(
                                    visualDensity: VisualDensity.compact,
                                    icon: const Icon(Icons.add_circle_outline, color: kMaroon, size: 22),
                                    onPressed: (disabled || qty >= cap) ? null : () => setQty(code, qty + 1),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                    ],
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
              if (totalPasses > 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(color: kMaroon, borderRadius: BorderRadius.circular(12)),
                  child: Text(
                    l.tr('કુલ: $totalPasses', 'Total: $totalPasses'),
                    style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                  ),
                ),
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

/// Step 2 of Pre-Registered Alumni Workflow:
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
  late Map<String, int> _quantities;
  bool _saving = false;
  String? _err;

  @override
  void initState() {
    super.initState();
    final raw = (widget.match['selectedMealCodes'] as List? ?? []).map((e) => e.toString());
    _selected = Set<String>.from(raw);
    final rawQtys = (widget.match['selectedMealQuantities'] as Map?) ?? {};
    _quantities = {};
    for (final code in _selected) {
      final q = (rawQtys[code] as num?)?.toInt() ?? 1;
      _quantities[code] = q < 1 ? 1 : q;
    }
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
        if (!editsLocked)
          'mealSelections': _selected
              .map((code) => {'mealCode': code, 'quantity': (_quantities[code] ?? 1).clamp(1, 100)})
              .toList(),
        if (!editsLocked) 'mealSelectionsSubmitted': true,
      }) as Map;

      HapticFeedback.mediumImpact();
      if (!mounted) return;
      final savedCodes = (res['selectedMealCodes'] as List? ?? _selected.toList()).map((e) => e.toString()).toList();
      final resQtysRaw = (res['selectedMealQuantities'] as Map?) ?? _quantities;
      final savedQtys = <String, int>{};
      for (final c in savedCodes) {
        final q = (resQtysRaw[c] as num?)?.toInt() ?? (_quantities[c] ?? 1);
        savedQtys[c] = q < 1 ? 1 : q;
      }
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
            selectedMealQuantities: savedQtys,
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
            quantities: _quantities,
            onQuantitiesChanged: (next) => setState(() => _quantities = next),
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

/// Unified Volunteer Single Check-in + All 6 Editable Meal Passes Screen:
/// - No separate Day 1 / Day 2 check-in split!
/// - No separate meal counter assignment required!
/// - ALL 6 meals editable (selected defaults to 1, unselected defaults to 0).
/// - One button atomically checks in attendee + allocates + auto-issues passes!
class MealAllocationScreen extends StatefulWidget {
  final AppLocaleController locale;
  final ApiClient api;
  final String? initialRegistrationId;
  final Map<String, dynamic>? preRegisteredMatch;
  final List<Map<String, dynamic>>? mealTypes;
  final String resolveMethod;

  const MealAllocationScreen({
    super.key,
    required this.locale,
    required this.api,
    this.initialRegistrationId,
    this.preRegisteredMatch,
    this.mealTypes,
    this.resolveMethod = 'qr_flutter',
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
  late String _method = widget.resolveMethod;
  Map<String, dynamic>? _resolved;
  String? _statusMsg;
  Color _statusColor = Colors.green;

  @override
  void initState() {
    super.initState();
    if (widget.preRegisteredMatch != null) {
      final m = widget.preRegisteredMatch!;
      final catalog = (widget.mealTypes?.isNotEmpty == true) ? widget.mealTypes! : kFallbackMealTypes;
      final selectedSet = ((m['selectedMealCodes'] as List?) ?? []).map((e) => e.toString()).toSet();
      final rawQtys = (m['selectedMealQuantities'] as Map?) ?? {};
      final meals = catalog.map((mt) {
        final code = mt['code'].toString();
        final sel = selectedSet.contains(code);
        final reqQty = sel ? ((rawQtys[code] as num?)?.toInt() ?? 1).clamp(1, 100) : 0;
        return {
          'code': code,
          'eventDate': mt['event_date'],
          'nameEn': mt['name_en'],
          'nameGu': mt['name_gu'],
          'selected': sel,
          'requestedQty': reqQty,
          'defaultQty': reqQty,
          'allocatedQty': 0,
          'issuedQty': 0,
          'remainingQty': 0,
        };
      }).toList();
      _resolved = {
        'kind': 'preregistered',
        'alumniId': m['id'].toString(),
        'registrationId': null,
        'fullName': m['fullName'].toString(),
        'schoolNameGu': m['schoolNameGu'] ?? '',
        'schoolNameEn': m['schoolNameEn'] ?? '',
        'lastStudyYear': m['lastStudyYear'],
        'checkedIn': false,
        'day1CheckedIn': false,
        'day2CheckedIn': false,
        'mealConfig': {'maxQtyPerMeal': 10},
        'meals': meals,
      };
      _method = 'volunteer_mobile_checkin';
      _hydrateCtrls(meals);
    } else if (widget.initialRegistrationId != null && widget.initialRegistrationId!.isNotEmpty) {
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
      final hasAlloc = m['hasAllocation'] == true;
      final alloc = (m['allocatedQty'] as num?)?.toInt() ?? 0;
      final def = hasAlloc
          ? alloc
          : (alloc > 0
              ? alloc
              : ((m['defaultQty'] as num?)?.toInt() ??
                  (m['selected'] == true ? ((m['requestedQty'] as num?)?.toInt() ?? 1).clamp(1, 100) : 0)));
      if (_qtyCtrls.containsKey(code)) {
        _qtyCtrls[code]!.text = def.toString();
      } else {
        _qtyCtrls[code] = TextEditingController(text: def.toString());
      }
    }
  }

  void _stepQty(String code, int delta, int maxQty) {
    final ctrl = _qtyCtrls[code];
    if (ctrl == null) return;
    final cur = int.tryParse(ctrl.text.trim()) ?? 0;
    final next = (cur + delta).clamp(0, maxQty);
    setState(() {
      ctrl.text = next.toString();
    });
  }

  Future<void> _resolve({String? qrToken, String? regId}) async {
    if (_busy || !_isOnline) return;
    setState(() {
      _busy = true;
      _statusMsg = null;
      _method = qrToken != null ? 'qr_flutter' : 'manual_flutter';
    });
    try {
      final data = await widget.api.post('/check-ins/resolve', {
        if (qrToken != null) 'qrToken': qrToken,
        if (regId != null) 'registrationId': regId,
      }) as Map;
      final map = Map<String, dynamic>.from(data);
      map['kind'] = 'registered';
      map['day1CheckedIn'] = map['day1CheckedIn'] == true;
      map['day2CheckedIn'] = map['day2CheckedIn'] == true;
      map['checkedIn'] = map['checkedIn'] == true || map['day1CheckedIn'] == true || map['day2CheckedIn'] == true;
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

  Future<void> _confirmCheckInAndIssueMeals() async {
    if (_resolved == null || !_isOnline) return;
    final maxQty = ((_resolved!['mealConfig'] as Map?)?['maxQtyPerMeal'] as num?)?.toInt() ?? 10;
    final meals = (_resolved!['meals'] as List? ?? []).cast<Map>();
    final items = <Map<String, dynamic>>[];
    bool reducingIssued = false;

    for (final m in meals) {
      final code = m['code'].toString();
      final qty = int.tryParse(_qtyCtrls[code]?.text.trim() ?? '0');
      if (qty == null || qty < 0 || qty > maxQty) {
        setState(() { _statusColor = Colors.red.shade700; _statusMsg = 'Invalid quantity for $code (0–$maxQty).'; });
        return;
      }
      final issued = (m['issuedQty'] as num?)?.toInt() ?? 0;
      if (qty < issued) reducingIssued = true;
      items.add({'mealCode': code, 'quantity': qty});
    }

    if (reducingIssued && _reasonCtrl.text.trim().length < 3) {
      setState(() {
        _statusColor = Colors.red.shade700;
        _statusMsg = widget.locale.tr('પહેલા આપેલા પાસ ઘટાડવા માટે કારણ ફરજિયાત છે (એડમિન).', 'Admin reason (min 3 chars) required to reduce issued passes.');
      });
      return;
    }

    setState(() { _busy = true; _statusMsg = null; });
    try {
      final isPreReg = _resolved!['kind'] == 'preregistered';
      final res = await widget.api.post('/check-ins/complete-with-meals', {
        if (isPreReg) 'kind': 'preregistered',
        if (isPreReg) 'id': _resolved!['alumniId'],
        if (!isPreReg) 'kind': 'registered',
        if (!isPreReg) 'registrationUuid': _resolved!['registrationUuid'],
        'allocations': items,
        'method': _method,
        if (_reasonCtrl.text.trim().isNotEmpty) 'reason': _reasonCtrl.text.trim(),
      }) as Map;

      final updatedMeals = res['meals'] as List? ?? [];
      _hydrateCtrls(updatedMeals);
      HapticFeedback.mediumImpact();
      if (mounted) {
        final totalIssued = (res['totalMealsIssued'] as num?)?.toInt() ?? 0;
        final day2Now = res['day2CheckedInNow'] == true;
        final day2Done = res['day2CheckedIn'] == true;
        setState(() {
          _resolved = {
            ..._resolved!,
            'kind': 'registered',
            'registrationUuid': res['registrationUuid'],
            'registrationId': res['registrationId'],
            'checkedIn': true,
            'day1CheckedIn': res['day1CheckedIn'] == true || _resolved!['day1CheckedIn'] == true,
            'day2CheckedIn': day2Done,
            'checkInTime': res['checkInTime'],
            'meals': updatedMeals,
          };
          _reasonCtrl.clear();
          _statusColor = Colors.green.shade700;
          _statusMsg = widget.locale.tr(
            'ચેક-ઇન પૂર્ણ ✓ (${res['registrationId']})${day2Now ? " • દિવસ ૨ (27 ડિસે.) આપમેળે ચેક-ઇન!" : day2Done ? " • દિવસ ૨ ✓" : ""} — કુલ $totalIssued ભોજન પાસ ઇશ્યૂ થયા!',
            'Checked in ✓ (${res['registrationId']})${day2Now ? " • Day 2 (27 Dec) auto-checked in!" : day2Done ? " • Day 2 (27 Dec) ✓" : ""} — $totalIssued meal pass(es) issued!',
          );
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
    final isCheckedIn = _resolved?['checkedIn'] == true;
    final isDay2CheckedIn = _resolved?['day2CheckedIn'] == true;
    final reducingIssued = meals.any((m) {
      final code = m['code'].toString();
      final val = int.tryParse(_qtyCtrls[code]?.text.trim() ?? '0') ?? 0;
      return val < ((m['issuedQty'] as num?)?.toInt() ?? 0);
    });

    return Scaffold(
      backgroundColor: kCream,
      appBar: AppBar(
        backgroundColor: kMaroon,
        foregroundColor: Colors.white,
        title: Text(l.tr('ચેક-ઇન અને ભોજન પાસ', 'Check-in & Meal Passes')),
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
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: kGold, width: 1.5)),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      _resolved!['registrationId']?.toString() ?? l.tr('પૂર્વ-નોંધાયેલ (Excel)', 'Pre-registered (Excel)'),
                                      style: const TextStyle(fontWeight: FontWeight.bold, color: kMaroon, fontSize: 12),
                                    ),
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: isCheckedIn ? Colors.green.shade100 : Colors.amber.shade100,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Text(
                                      isCheckedIn ? l.tr('ચેક-ઇન પૂર્ણ ✓', 'Checked In ✓') : l.tr('ચેક-ઇન બાકી', 'Not Checked In'),
                                      style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: isCheckedIn ? Colors.green.shade900 : Colors.amber.shade900),
                                    ),
                                  ),
                                  if (isDay2CheckedIn) ...[
                                    const SizedBox(width: 6),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                      decoration: BoxDecoration(
                                        color: Colors.blue.shade100,
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                      child: Text(
                                        l.tr('દિવસ ૨ ✓', 'Day 2 (27 Dec) ✓'),
                                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.blue.shade900),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text('${_resolved!['fullName']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 19)),
                              Text('${(_resolved!['schoolNameGu'] ?? _resolved!['schoolNameEn'] ?? '—')} • Batch ${_resolved!['lastStudyYear'] ?? '—'}', style: const TextStyle(fontSize: 12, color: Colors.black54)),
                              const SizedBox(height: 6),
                              Align(
                                alignment: Alignment.centerRight,
                                child: TextButton(
                                  onPressed: () => setState(() { _resolved = null; _statusMsg = null; }),
                                  child: Text(l.tr('બીજું QR સ્કેન કરો', 'Scan Next')),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        l.tr(
                          'અરજદારે માંગેલ પાસની સંખ્યા પહેલેથી ભરેલી છે (પસંદ ન હોય તો ૦). જરૂર મુજબ બદલી શકાય છે.',
                          'Pre-filled with attendee requested qty (0 if unselected). Adjust if needed (max $maxQty / meal).',
                        ),
                        style: const TextStyle(fontSize: 11, color: Colors.black54),
                      ),
                      const SizedBox(height: 6),
                      ...meals.map((m) {
                        final selected = m['selected'] == true;
                        final issued = (m['issuedQty'] as num?)?.toInt() ?? 0;
                        final code = m['code'].toString();
                        final val = int.tryParse(_qtyCtrls[code]?.text.trim() ?? '0') ?? 0;
                        return Card(
                          color: val > 0 ? const Color(0xFFFFFAF0) : Colors.grey.shade100,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: BorderSide(color: val > 0 ? kGold : Colors.grey.shade300),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '${m['eventDate'] == '2026-12-26' ? '26 Dec' : '27 Dec'} • ${l.isGu ? m['nameGu'] : m['nameEn']}',
                                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                                      ),
                                      Text(
                                        () {
                                          final req = (m['requestedQty'] as num?)?.toInt() ?? (selected ? 1 : 0);
                                          final allocQty = (m['allocatedQty'] as num?)?.toInt() ?? 0;
                                          final processed = m['hasAllocation'] == true || issued > 0;
                                          if (processed && allocQty > 0) {
                                            final suffix = (selected && req > 0 && req != allocQty) ? ' (req $req)' : '';
                                            return '${l.tr('કન્ફર્મ: $allocQty', 'Confirmed: $allocQty')}$suffix • Issued: $issued';
                                          }
                                          if (processed && allocQty == 0) {
                                            return '${selected && req > 0 ? l.tr('0 કરેલ (માંગેલ $req)', 'Set to 0 (req $req)') : l.tr('ન પસંદ કરેલ', 'Not selected')} • Issued: $issued';
                                          }
                                          return '${selected ? l.tr('માંગેલ: ${req < 1 ? 1 : req}', 'Requested: ${req < 1 ? 1 : req}') : l.tr('ન પસંદ કરેલ', 'Not selected')} • Issued: $issued';
                                        }(),
                                        style: TextStyle(fontSize: 11, color: (m['hasAllocation'] == true && ((m['allocatedQty'] as num?)?.toInt() ?? 0) > 0) ? Colors.green.shade800 : (selected ? Colors.amber.shade900 : Colors.black54)),
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.remove_circle_outline, color: kMaroon),
                                  onPressed: () => _stepQty(code, -1, maxQty),
                                ),
                                SizedBox(
                                  width: 44,
                                  child: TextField(
                                    controller: _qtyCtrls[code],
                                    keyboardType: TextInputType.number,
                                    textAlign: TextAlign.center,
                                    decoration: const InputDecoration(isDense: true, border: OutlineInputBorder()),
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.add_circle_outline, color: kMaroon),
                                  onPressed: () => _stepQty(code, 1, maxQty),
                                ),
                              ],
                            ),
                          ),
                        );
                      }),
                      if (reducingIssued) ...[
                        const SizedBox(height: 8),
                        TextField(
                          controller: _reasonCtrl,
                          decoration: InputDecoration(
                            labelText: l.tr('પાસ ઘટાડવાનું કારણ (એડમિન માટે ફરજિયાત)', 'Reason (Admin only when reducing issued)'),
                            filled: true,
                            fillColor: Colors.amber.shade50,
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                      ],
                      const SizedBox(height: 14),
                      SizedBox(
                        height: 54,
                        child: FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: Colors.green.shade700),
                          onPressed: _busy ? null : _confirmCheckInAndIssueMeals,
                          icon: const Icon(Icons.check_circle_outline),
                          label: _busy
                              ? const CircularProgressIndicator(color: Colors.white)
                              : Text(
                                  isCheckedIn
                                      ? l.tr('ભોજન પાસ અપડેટ અને ઇશ્યૂ કરો', 'Update & Issue Meal Passes')
                                      : l.tr('ચેક-ઇન પૂર્ણ અને ભોજન પાસ આપો', 'Confirm Check-in & Issue Passes'),
                                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                                ),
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
