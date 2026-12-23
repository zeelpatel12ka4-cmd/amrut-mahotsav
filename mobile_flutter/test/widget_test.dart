import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:amrut_mahotsav_mobile/core/api_client.dart';
import 'package:amrut_mahotsav_mobile/core/i18n.dart';
import 'package:amrut_mahotsav_mobile/features/screens.dart';
import 'package:amrut_mahotsav_mobile/main.dart';

class _FakeApiClient extends ApiClient {
  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    if (path == '/config/public') {
      return {
        'schools': [
          {'id': 'sch-1', 'name_gu': 'શ્રી રામ સર્વ વિદ્યાલય', 'name_en': 'Shree Ram Sarva Vidyalaya'},
        ],
      };
    }
    return {};
  }
}

void main() {
  testWidgets('Onboarding renders Gujarati title and switches to English', (WidgetTester tester) async {
    await tester.pumpWidget(const AmrutMahotsavApp());
    await tester.pumpAndSettle();

    expect(find.text('અમૃત મહોત્સવ ૨૦૨૬'), findsOneWidget);
    expect(find.text('1952 – 2026'), findsOneWidget);

    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();
    expect(find.text('Amrut Mahotsav 2026'), findsOneWidget);
    expect(find.text('Quick Attendance by Mobile'), findsOneWidget);
    expect(find.text('Student Registration'), findsOneWidget);
  });

  testWidgets('RegistrationScreen renders required Gujarati fields, prefill action, and NO photo picker', (WidgetTester tester) async {
    final locale = AppLocaleController();
    final api = _FakeApiClient();

    await tester.pumpWidget(MaterialApp(home: RegistrationScreen(locale: locale, api: api)));
    await tester.pumpAndSettle();

    expect(find.text('પૂરું નામ *'), findsOneWidget);
    expect(find.text('મોબાઇલ નંબર *'), findsOneWidget);
    expect(find.text('શાળા / સંસ્થા *'), findsOneWidget);
    expect(find.text('અભ્યાસ પૂર્ણ કર્યાનું વર્ષ *'), findsOneWidget);
    expect(find.text('શોધો'), findsOneWidget); // Reference prefill button
    expect(find.textContaining('ફોટોગ્રાફ જરૂરી નથી'), findsOneWidget);
    expect(find.byIcon(Icons.camera_alt), findsNothing); // Explicitly no student photo capture!
  });
}
