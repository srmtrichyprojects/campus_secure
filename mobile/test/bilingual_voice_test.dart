import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:campus_secure/services/language_service.dart';
import 'package:campus_secure/services/voice_speech_service.dart';
import 'package:campus_secure/screens/level_one_home_screen.dart';
import 'package:campus_secure/screens/supervisor_home_screen.dart';
import 'package:campus_secure/screens/unauthorized_form_screen.dart';
import 'package:campus_secure/widgets/bottom_nav.dart';
import 'package:campus_secure/widgets/voice_comment_field.dart';

class FakeSpeechEngineAdapter implements SpeechEngineAdapter {
  bool shouldInitialize = true;
  List<String> locales = ['en-IN', 'ta-IN'];
  String? lastLocaleUsed;
  int stopCalls = 0;

  void Function(String errorMsg, bool permanent)? _onError;
  void Function(String status)? _onStatus;
  void Function(String recognizedWords, bool finalResult)? _onResult;

  @override
  Future<bool> initialize({
    required void Function(String errorMsg, bool permanent) onError,
    required void Function(String status) onStatus,
  }) async {
    _onError = onError;
    _onStatus = onStatus;
    return shouldInitialize;
  }

  @override
  Future<List<String>> availableLocales() async => locales;

  @override
  Future<void> listen({
    required String localeId,
    required void Function(String recognizedWords, bool finalResult) onResult,
  }) async {
    lastLocaleUsed = localeId;
    _onResult = onResult;
  }

  @override
  Future<void> stop() async {
    stopCalls += 1;
    _onStatus?.call('notListening');
  }

  @override
  Future<void> cancel() async {
    _onStatus?.call('notListening');
  }

  void emitResult(String words, {bool isFinal = false}) {
    _onResult?.call(words, isFinal);
  }

  void emitError(String errorMsg, {bool permanent = true}) {
    _onError?.call(errorMsg, permanent);
  }
}

void main() {
  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    LanguageService.instance.setActiveRole('');
    await LanguageService.instance.setLanguage(AppLanguage.english);
  });

  test('LanguageService scopes bilingual UI to Security and Supervisor', () async {
    final service = LanguageService.instance;
    await service.setLanguage(AppLanguage.tamil);

    service.setActiveRole('security');
    expect(service.isBilingualPortal, isTrue);
    expect(service.isTamil, isTrue);

    service.setActiveRole('supervisor');
    expect(service.isBilingualPortal, isTrue);
    expect(service.isTamil, isTrue);

    service.setActiveRole('access');
    expect(service.isBilingualPortal, isFalse);
    expect(service.isTamil, isFalse);
  });

  testWidgets('TopBar language switcher translates Security and Supervisor UI and preserves DB names',
      (WidgetTester tester) async {
    LanguageService.instance.setActiveRole('security');

    await tester.pumpWidget(
      MaterialApp(
        home: ListenableBuilder(
          listenable: LanguageService.instance,
          builder: (context, _) => Scaffold(
            body: LevelOneHomeScreen(
              role: 'security',
              fullName: 'G. Selvam',
              onNavigate: (_) {},
            ),
            bottomNavigationBar: AppBottomNav(
              role: 'security',
              activeScreen: 'home',
              onSelect: (_) {},
            ),
          ),
        ),
      ),
    );

    expect(find.text('Security Guard Portal'), findsOneWidget);
    expect(find.text('G. Selvam'), findsOneWidget);
    expect(find.byKey(const ValueKey('portal_language_switcher')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('lang_option_ta')));
    await tester.pumpAndSettle();

    expect(find.text('பாதுகாப்பு காவலர் தளம்'), findsOneWidget);
    expect(find.text('முகப்பு'), findsOneWidget);
    // DB / user-submitted name remains untranslated
    expect(find.text('G. Selvam'), findsOneWidget);

    // Switch to Supervisor home and confirm Tamil persists across pages/portals
    LanguageService.instance.setActiveRole('supervisor');
    await tester.pumpWidget(
      MaterialApp(
        home: ListenableBuilder(
          listenable: LanguageService.instance,
          builder: (context, _) => SupervisorHomeScreen(
            fullName: 'M. Rajesh',
            onNavigate: (_) {},
          ),
        ),
      ),
    );

    expect(find.text('வளாக மேற்பார்வையாளர்'), findsOneWidget);
    expect(find.text('மேற்பார்வையாளர் M. Rajesh'), findsOneWidget);
  });

  testWidgets('UnauthorizedFormScreen includes VoiceCommentField and keeps Tamil gate labels',
      (WidgetTester tester) async {
    LanguageService.instance.setActiveRole('security');
    await LanguageService.instance.setLanguage(AppLanguage.tamil);

    await tester.pumpWidget(
      MaterialApp(
        home: UnauthorizedFormScreen(
          onBack: () {},
          onSuccess: () {},
        ),
      ),
    );

    expect(find.text('பாதுகாப்பு குறிப்புகள்'), findsOneWidget);
    expect(find.byKey(const ValueKey('mic_btn_unauthorized_security_notes')), findsOneWidget);
  });

  testWidgets('VoiceCommentField supports independent ta-IN / en-IN, appends text, isolates fields, and shows errors',
      (WidgetTester tester) async {
    final adapter = FakeSpeechEngineAdapter();
    final speechService = VoiceSpeechService(adapter: adapter);
    final controllerA = TextEditingController(text: 'Initial note');
    final controllerB = TextEditingController(text: 'Untouched field B');

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              VoiceCommentField(
                fieldId: 'field_a',
                controller: controllerA,
                hintText: 'Comment A',
                speechService: speechService,
              ),
              VoiceCommentField(
                fieldId: 'field_b',
                controller: controllerB,
                hintText: 'Comment B',
                speechService: speechService,
              ),
            ],
          ),
        ),
      ),
    );

    // UI is in English, switch field A speech language to Tamil independently
    await tester.tap(find.text('EN').first);
    await tester.pump();
    expect(find.text('தமிழ்'), findsOneWidget);

    // Start dictation on field A
    await tester.tap(find.byKey(const ValueKey('mic_btn_field_a')));
    await tester.pump();

    expect(adapter.lastLocaleUsed, 'ta-IN');
    expect(find.textContaining('Listening in Tamil (ta-IN)'), findsOneWidget);

    adapter.emitResult('அடையாள அட்டை இல்லை', isFinal: true);
    await tester.pump();

    expect(controllerA.text, 'Initial note அடையாள அட்டை இல்லை');
    expect(controllerB.text, 'Untouched field B');

    // Switch field A speech language to EN and append English speech
    await tester.tap(find.text('தமிழ்').first);
    await tester.pump();

    await tester.tap(find.byKey(const ValueKey('mic_btn_field_a')));
    await tester.pump();
    expect(adapter.lastLocaleUsed, 'en-IN');

    adapter.emitResult('verified at gate', isFinal: false);
    await tester.pump();
    expect(controllerA.text, 'Initial note அடையாள அட்டை இல்லை verified at gate');
    expect(controllerB.text, 'Untouched field B');

    // Stop button terminates listening
    await tester.tap(find.byKey(const ValueKey('mic_btn_field_a')));
    await tester.pump();
    expect(adapter.stopCalls, greaterThanOrEqualTo(1));

    // Permission denied displays error message on the active field only
    await tester.tap(find.byKey(const ValueKey('mic_btn_field_b')));
    await tester.pump();
    adapter.emitError('not-allowed', permanent: true);
    await tester.pump();

    expect(find.textContaining('Microphone permission denied'), findsOneWidget);
    expect(controllerB.text, 'Untouched field B');
  });
}
