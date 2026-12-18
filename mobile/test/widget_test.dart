import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:campus_secure/main.dart';
import 'package:campus_secure/services/api_service.dart';

void main() {
  testWidgets('CampusSecureApp renders login portal and role selection', (WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(const CampusSecureApp());
    await tester.pumpAndSettle();

    expect(find.text('Select Role Portal'), findsOneWidget);
    expect(find.text('Sign In to Portal'), findsOneWidget);
    expect(find.text('security'), findsOneWidget);

    await tester.ensureVisible(find.text('Institute Manager'));
    await tester.tap(find.text('Institute Manager'));
    await tester.pump();
    expect(find.text('manager'), findsOneWidget);
  });

  test('ApiService defaults to live HTTPS backend and clears stale URLs', () async {
    SharedPreferences.setMockInitialValues({
      'api_base_url': 'http://10.11.48.236:8000/api/v1',
    });
    final resolved = await ApiService.getBaseUrl();
    expect(resolved, 'https://campus-secure.vercel.app/api/v1');
  });
}
