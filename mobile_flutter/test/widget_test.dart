import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:amrut_mahotsav_mobile/core/api_client.dart';
import 'package:amrut_mahotsav_mobile/core/i18n.dart';
import 'package:amrut_mahotsav_mobile/features/meal_screens.dart';
import 'package:amrut_mahotsav_mobile/features/screens.dart';
import 'package:amrut_mahotsav_mobile/main.dart';

class _FakeApiClient extends ApiClient {
  bool failConfirm = false;

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    if (path == '/config/public') {
      return {
        'schools': [
          {'id': 'sch-1', 'name_gu': 'શ્રી રામ સર્વ વિદ્યાલય', 'name_en': 'Shree Ram Sarva Vidyalaya'},
        ],
      };
    }
    if (path == '/meals/counters') {
      return [
        {
          'id': 'mc-1',
          'code': 'MC-D1-BF',
          'name': '26 Dec – Breakfast Counter',
          'status': 'active',
          'meal_type_id': 'mt-1',
          'assignedToMe': true,
        },
      ];
    }
    return {};
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body, {String? idempotencyKey}) async {
    if (path == '/quick-checkin/lookup') {
      return {
        'activeEventDate': '2026-12-26',
        'mealTypes': kFallbackMealTypes,
        'matches': [
          {
            'kind': 'registered',
            'id': 'reg-1',
            'registrationId': 'AM26-000123',
            'fullName': 'Rameshbhai (Mock)',
            'maskedMobile': '+91****3210',
            'schoolNameGu': 'શ્રી રામ સર્વ વિદ્યાલય',
            'schoolNameEn': 'Shree Ram Sarva Vidyalaya',
            'lastStudyYear': 1998,
            'selectedMealCodes': ['d1_breakfast'],
            'mealEditsAllowed': true,
          },
          {
            'kind': 'preregistered',
            'id': 'alu-2',
            'registrationId': null,
            'fullName': 'Anitaben (Mock)',
            'maskedMobile': '+91****3210',
            'schoolNameGu': 'શ્રી જાનકી કન્યા વિદ્યાલય',
            'schoolNameEn': 'Shree Janki Kanya Vidyalaya',
            'lastStudyYear': 2003,
            'selectedMealCodes': [],
            'mealEditsAllowed': true,
          },
        ],
      };
    }
    if (path == '/quick-checkin/confirm') {
      if (failConfirm) {
        throw ApiFailure(status: 500, code: 'MEAL_SAVE_FAILED', message: 'Simulated save failure', messageGu: 'ભોજન સાચવવામાં ભૂલ');
      }
      return {
        'id': 'reg-1',
        'registrationId': 'AM26-000123',
        'fullName': 'Rameshbhai (Mock)',
        'attendanceMarked': false,
        'day1CheckedIn': false,
        'day2CheckedIn': false,
        'selectedMealCodes': body['selectedMealCodes'] ?? [],
        'qrPayloadUrl': 'https://amrut-mahotsav-five.vercel.app/v/mock_opaque',
        'capabilityToken': 'cap',
      };
    }
    if (path == '/check-ins/resolve') {
      return {
        'registrationUuid': 'reg-1',
        'registrationId': 'AM26-000123',
        'fullName': 'Rameshbhai (Mock)',
        'schoolNameGu': 'શ્રી રામ સર્વ વિદ્યાલય',
        'lastStudyYear': 1998,
        'activeEventDate': '2026-12-26',
        'mealConfig': {'maxQtyPerMeal': 10},
        'checkedIn': false,
        'day1CheckedIn': false,
        'day2CheckedIn': true,
        'meals': [
          {'mealTypeId': 'mt-1', 'code': 'd1_breakfast', 'eventDate': '2026-12-26', 'nameEn': 'Morning Breakfast', 'nameGu': 'સવારનો નાસ્તો', 'selected': true, 'hasAllocation': true, 'requestedQty': 3, 'defaultQty': 3, 'allocatedQty': 3, 'issuedQty': 3, 'remainingQty': 0, 'canEditAllocation': true, 'lockedByOtherVolunteer': false},
          {'mealTypeId': 'mt-2', 'code': 'd1_lunch', 'eventDate': '2026-12-26', 'nameEn': 'Lunch', 'nameGu': 'બપોરનું ભોજન', 'selected': true, 'hasAllocation': false, 'requestedQty': 2, 'defaultQty': 2, 'allocatedQty': 0, 'issuedQty': 0, 'remainingQty': 0, 'canEditAllocation': true, 'lockedByOtherVolunteer': false},
          {'mealTypeId': 'mt-3', 'code': 'd1_dinner', 'eventDate': '2026-12-26', 'nameEn': 'Dinner', 'nameGu': 'રાત્રિનું ભોજન', 'selected': false, 'hasAllocation': false, 'requestedQty': 0, 'defaultQty': 0, 'allocatedQty': 0, 'issuedQty': 0, 'remainingQty': 0, 'canEditAllocation': true, 'lockedByOtherVolunteer': false},
        ],
      };
    }
    return {};
  }
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets('Onboarding defaults to English and switches to Gujarati (persisting choice)', (WidgetTester tester) async {
    await tester.pumpWidget(const AmrutMahotsavApp());
    await tester.pumpAndSettle();

    expect(find.text('Amrut Mahotsav 2026'), findsOneWidget);
    expect(find.text('1952 – 2026'), findsOneWidget);
    expect(find.text('Registered? / Get QR Pass'), findsOneWidget);
    expect(find.text('Student Registration'), findsNothing);

    await tester.tap(find.text('ગુજરાતી'));
    await tester.pumpAndSettle();
    expect(find.text('અમૃત મહોત્સવ ૨૦૨૬'), findsOneWidget);

    final reloaded = AppLocaleController();
    await reloaded.load();
    expect(reloaded.isGu, isTrue);
  });

  testWidgets('Updated RegistrationScreen renders Current Address (req), Occupation (opt), NO Village + 6 meal checkboxes', (WidgetTester tester) async {
    final locale = AppLocaleController();
    await locale.setLang(AppLang.gu);
    final api = _FakeApiClient();

    await tester.pumpWidget(MaterialApp(home: RegistrationScreen(locale: locale, api: api)));
    await tester.pumpAndSettle();

    expect(find.text('પ્રથમ નામ *'), findsOneWidget);
    expect(find.text('મોબાઇલ નંબર *'), findsOneWidget);
    expect(find.text('શાળા / સંસ્થા *'), findsOneWidget);
    expect(find.text('અભ્યાસ / પાસિંગ વર્ષ (મરજિયાત)'), findsOneWidget);
    expect(find.text('હાલનું સરનામું *'), findsOneWidget);
    expect(find.text('વર્તમાન વ્યવસાય / નોકરી'), findsOneWidget);
    expect(find.text('ગામ *'), findsNothing);
    expect(find.textContaining('ફોટોગ્રાફ જરૂરી નથી'), findsOneWidget);
    expect(find.byIcon(Icons.camera_alt), findsNothing);

    await tester.scrollUntilVisible(
      find.text('અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી'), findsOneWidget);
    expect(find.byType(CheckboxListTile), findsNWidgets(6));
    expect(find.byIcon(Icons.add_circle_outline), findsNothing);

    // Checking a meal reveals per-meal quantity controls (default 1 -> increment to 2)
    final firstMealBox = find.byType(CheckboxListTile).first;
    await tester.ensureVisible(firstMealBox);
    await tester.pumpAndSettle();
    await tester.tap(firstMealBox);
    await tester.pumpAndSettle();
    final addBtn = find.byIcon(Icons.add_circle_outline).first;
    await tester.ensureVisible(addBtn);
    await tester.pumpAndSettle();
    expect(find.text('1'), findsOneWidget);
    await tester.tap(addBtn);
    await tester.pumpAndSettle();
    expect(find.text('2'), findsOneWidget);
  });

  testWidgets('RegistrationScreen shows Other school option and reveals custom name field', (WidgetTester tester) async {
    final locale = AppLocaleController();
    await locale.setLang(AppLang.en);
    final api = _FakeApiClient();

    await tester.pumpWidget(MaterialApp(home: RegistrationScreen(locale: locale, api: api)));
    await tester.pumpAndSettle();

    expect(find.text('Enter Your School Name *'), findsNothing);
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Other / અન્ય').last);
    await tester.pumpAndSettle();

    expect(find.text('Enter Your School Name *'), findsOneWidget);
  });

  testWidgets('PreRegMealSelectionScreen withholds QR on save error and allows retry', (WidgetTester tester) async {
    final locale = AppLocaleController();
    await locale.setLang(AppLang.gu);
    final api = _FakeApiClient()..failConfirm = true;
    final match = {
      'kind': 'registered',
      'id': 'reg-1',
      'registrationId': 'AM26-000123',
      'fullName': 'Rameshbhai (Mock)',
      'schoolNameGu': 'શ્રી રામ સર્વ વિદ્યાલય',
      'lastStudyYear': 1998,
      'selectedMealCodes': ['d1_breakfast'],
      'mealEditsAllowed': true,
    };

    await tester.pumpWidget(MaterialApp(
      home: PreRegMealSelectionScreen(locale: locale, api: api, match: match, mealTypes: kFallbackMealTypes, activeDate: '2026-12-26'),
    ));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(find.byType(FilledButton), 300, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.byType(FilledButton));
    await tester.pumpAndSettle();

    // Error shown, QR withheld, Retry button visible after scrolling into view
    expect(find.textContaining('QR બતાવેલ નથી'), findsOneWidget);
    await tester.scrollUntilVisible(find.textContaining('Retry'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.textContaining('Retry'), findsOneWidget);

    // Retry succeeds -> navigates to DigitalPassView with pending attendance badge
    api.failConfirm = false;
    await tester.tap(find.textContaining('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('AM26-000123'), findsOneWidget);
    expect(find.textContaining('હાજરી બાકી છે'), findsOneWidget);
  });

  testWidgets('Unified MealAllocationScreen pre-fills attendee requestedQty and makes all meals editable', (WidgetTester tester) async {
    final locale = AppLocaleController();
    await locale.setLang(AppLang.en);
    final api = _FakeApiClient();

    await tester.pumpWidget(MaterialApp(
      home: MealAllocationScreen(locale: locale, api: api, initialRegistrationId: 'AM26-000123'),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Rameshbhai (Mock)'), findsOneWidget);
    expect(find.text('Checked In ✓'), findsOneWidget);
    expect(find.text('Day 2 (27 Dec) ✓'), findsOneWidget);
    expect(find.text('Confirmed: 3 • Issued: 3'), findsOneWidget);
    expect(find.text('Requested: 2 • Issued: 0'), findsOneWidget);
    expect(find.text('Not selected • Issued: 0'), findsOneWidget);
    expect(find.text('Update & Issue Meal Passes'), findsOneWidget);
    final fields = tester.widgetList<TextField>(find.byType(TextField)).toList();
    expect(fields.length, 3);
    expect(fields[0].controller?.text, '3'); // already allocated
    expect(fields[1].controller?.text, '2'); // requested qty pre-filled for volunteer!
    expect(fields[2].controller?.text, '0'); // not selected -> defaults to 0 AND editable
  });

  testWidgets('QuickMobileCheckInScreen lists shared family members without auto-selecting', (WidgetTester tester) async {
    final locale = AppLocaleController();
    await locale.setLang(AppLang.en);
    final api = _FakeApiClient();

    await tester.pumpWidget(MaterialApp(
      home: QuickMobileCheckInScreen(locale: locale, api: api, isVolunteerMode: false),
    ));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), '9876543210');
    await tester.tap(find.text('Check In'));
    await tester.pumpAndSettle();

    expect(find.text('Rameshbhai (Mock)'), findsOneWidget);
    expect(find.text('Anitaben (Mock)'), findsOneWidget);
    expect(find.textContaining('2 records share this mobile number'), findsOneWidget);
    // Still on lookup list — did NOT auto-navigate to meal screen or QR!
    expect(find.text('Select & Choose Meals →'), findsNWidgets(2));
  });
}
