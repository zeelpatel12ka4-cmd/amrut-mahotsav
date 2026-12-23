import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum AppLang { gu, en }

class AppLocaleController extends ChangeNotifier {
  AppLang _lang = AppLang.gu;
  AppLang get lang => _lang;
  bool get isGu => _lang == AppLang.gu;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('am_lang');
    if (saved == 'en') _lang = AppLang.en;
    notifyListeners();
  }

  Future<void> setLang(AppLang next) async {
    _lang = next;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('am_lang', next.name);
  }

  String tr(String guText, String enText) => isGu ? guText : enText;

  // All 13 canonical PRD Section 7 field labels
  String get fullName => tr('પૂરું નામ', 'Full name');
  String get mobile => tr('મોબાઇલ નંબર', 'Mobile number');
  String get school => tr('શાળા / સંસ્થા', 'School / institute');
  String get lastStudyYear => tr('અભ્યાસ પૂર્ણ કર્યાનું વર્ષ', 'Last study year');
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
