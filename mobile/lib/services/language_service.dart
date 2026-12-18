import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum AppLanguage {
  english('en', 'English', 'EN'),
  tamil('ta', 'தமிழ்', 'தமிழ்');

  final String code;
  final String displayName;
  final String shortLabel;

  const AppLanguage(this.code, this.displayName, this.shortLabel);
}

class LanguageService extends ChangeNotifier {
  LanguageService._();

  static final LanguageService instance = LanguageService._();

  static const String _prefKey = 'campus_secure_portal_language';
  static const Set<String> bilingualRoles = {'security', 'supervisor'};

  AppLanguage _preferredLanguage = AppLanguage.english;
  String _activeRole = '';
  bool _initialized = false;

  AppLanguage get preferredLanguage => _preferredLanguage;
  String get activeRole => _activeRole;
  bool get isBilingualPortal => bilingualRoles.contains(_activeRole);
  bool get isTamil => isBilingualPortal && _preferredLanguage == AppLanguage.tamil;

  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_prefKey);
      if (saved == AppLanguage.tamil.code) {
        _preferredLanguage = AppLanguage.tamil;
      } else {
        _preferredLanguage = AppLanguage.english;
      }
      notifyListeners();
    } catch (_) {
      // Fall back to default English if preferences fail to load
    }
  }

  void setActiveRole(String role) {
    if (_activeRole == role) return;
    _activeRole = role;
    notifyListeners();
  }

  Future<void> setLanguage(AppLanguage language) async {
    if (_preferredLanguage == language) return;
    _preferredLanguage = language;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefKey, language.code);
    } catch (_) {
      // Ignore persistence write error; in-memory state remains updated
    }
  }

  Future<void> toggleLanguage() async {
    await setLanguage(
      _preferredLanguage == AppLanguage.english ? AppLanguage.tamil : AppLanguage.english,
    );
  }
}
