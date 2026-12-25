import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum AppLang { gu, en }

class AppLocaleController extends ChangeNotifier {
  AppLang _lang = AppLang.en;
  AppLang get lang => _lang;
  bool get isGu => _lang == AppLang.gu;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('am_lang');
    if (saved == 'gu') {
      _lang = AppLang.gu;
    } else if (saved == 'en') {
      _lang = AppLang.en;
    }
    notifyListeners();
  }

  Future<void> setLang(AppLang next) async {
    _lang = next;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('am_lang', next.name);
  }

  String tr(String guText, String enText) => isGu ? guText : enText;

  // Simplified Registration fields (First Name, Mobile, School, Optional Year, Village)
  String get firstName => tr('પ્રથમ નામ', 'First name');
  String get fullName => tr('પ્રથમ નામ', 'First name');
  String get mobile => tr('મોબાઇલ નંબર', 'Mobile number');
  String get school => tr('શાળા / સંસ્થા', 'School / institute');
  String get lastStudyYear => tr('અભ્યાસ / પાસિંગ વર્ષ (મરજિયાત)', 'Year of study / passing year (optional)');
  String get village => tr('ગામ', 'Village');

  // Exact meal pass headings & instructions
  String get mealHeading => tr('અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી', 'Amrutparv 2026 – Meal Pass Selection');
  String get mealInstruction => tr(
        'આપને જે ભોજનના પાસ જોઈતા હોય તે પસંદ કરો અને કેટલા પાસ જોઈએ તેની સંખ્યા દાખલ કરો. રજિસ્ટ્રેશન ડેસ્ક પરથી પાસ મેળવી લેવા.',
        'Select the meal passes you need and choose the quantity for each. Confirm and collect your passes at the registration desk.',
      );
  String get mealOptionalNote => tr(
        'મરજિયાત — દરેક ભોજન માટે જરૂરી પાસની સંખ્યા પસંદ કરો. સ્વયંસેવક QR સ્કેન કરીને પુષ્ટિ કરશે.',
        'Optional — pick pass quantity for each selected meal. Volunteers confirm & issue them on QR scan.',
      );

  // Retained legacy field getters
  String get whatsapp => tr('વોટ્સએપ નંબર', 'WhatsApp number');
  String get birthPlace => tr('જન્મસ્થળ / વતન', 'Birth / native place');
  String get currentCity => tr('હાલનું ગામ / શહેર', 'Current village / city');
  String get currentAddress => tr('હાલનું સરનામું', 'Current address');
  String get yearOfBirth => tr('જન્મ વર્ષ', 'Year of birth');
  String get qualification => tr('ઉચ્ચતમ શૈક્ષણિક લાયકાત', 'Highest qualification');
  String get occupation => tr('વર્તમાન વ્યવસાય / નોકરી', 'Current occupation');
  String get email => tr('ઈમેલ', 'Email');
  String get additionalNote => tr('વધારાની માહિતી', 'Additional note');
}
