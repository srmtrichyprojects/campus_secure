import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:campus_secure/main.dart';
import 'package:campus_secure/services/api_service.dart';

void main() {
  testWidgets('CampusSecureApp renders Sign In screen and points to production API', (WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});

    await tester.pumpWidget(const CampusSecureApp());
    await tester.pumpAndSettle();

    expect(find.text('Select Role Portal'), findsOneWidget);
    expect(find.text('Sign In to Portal'), findsOneWidget);
    expect(ApiService.defaultBaseUrl, 'https://campus-secure.vercel.app/api/v1');
  });
}
