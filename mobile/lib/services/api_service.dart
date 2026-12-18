import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiService {
  static const String _envBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://campus-secure.vercel.app/api/v1',
  );
  static const Duration _loginTimeout = Duration(seconds: 45);
  static const Duration _requestTimeout = Duration(seconds: 25);

  static String _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.isEmpty) return '';
    if (trimmed.toLowerCase().endsWith('/api/v1')) return trimmed;
    return '$trimmed/api/v1';
  }

  static String get defaultBaseUrl {
    if (kIsWeb && (Uri.base.host == 'localhost' || Uri.base.host == '127.0.0.1')) {
      return 'http://${Uri.base.host}:8000/api/v1';
    }
    return _normalizeBaseUrl(_envBaseUrl);
  }
  static String _token = '';

  static dynamic _decodeUtf8Json(http.Response response) {
    return jsonDecode(utf8.decode(response.bodyBytes));
  }

  static Map<String, dynamic>? _tryDecodeJsonMap(http.Response response) {
    try {
      final decoded = _decodeUtf8Json(response);
      if (decoded is Map<String, dynamic>) return decoded;
    } catch (_) {}
    return null;
  }

  static String _extractErrorMessage(http.Response response, String fallback) {
    final err = _tryDecodeJsonMap(response);
    final detail = err?['detail'];
    if (detail is String && detail.trim().isNotEmpty) {
      return detail.trim();
    }
    return '$fallback (HTTP ${response.statusCode})';
  }

  static Future<String> getBaseUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('api_base_url')?.trim() ?? '';
    if (saved.isEmpty ||
        saved.contains('10.11.48.236') ||
        saved.contains('backend-production-19f741ab.up.railway.app')) {
      if (saved.isNotEmpty) {
        await prefs.remove('api_base_url');
      }
      return defaultBaseUrl;
    }
    return _normalizeBaseUrl(saved);
  }

  static Future<void> setBaseUrl(String url) async {
    final prefs = await SharedPreferences.getInstance();
    final normalized = _normalizeBaseUrl(url);
    if (normalized.isEmpty) {
      await prefs.remove('api_base_url');
    } else {
      await prefs.setString('api_base_url', normalized);
    }
  }

  static Future<String> getOrCreateDeviceId() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getString('device_id')?.trim() ?? '';
    if (existing.isNotEmpty) return existing;
    final rand = Random();
    final suffix = List.generate(12, (_) => rand.nextInt(36).toRadixString(36)).join();
    final created = 'flutter-$suffix';
    await prefs.setString('device_id', created);
    return created;
  }

  static Future<void> saveToken(String token) async {
    _token = token;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('jwt_token', token);
  }

  static Future<void> clearToken() async {
    _token = '';
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('jwt_token');
  }

  static Future<String?> getToken() async {
    if (_token.isNotEmpty) return _token;
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString('jwt_token') ?? '';
    return _token.isNotEmpty ? _token : null;
  }

  static Future<Map<String, String>> _headers() async {
    final token = await getToken();
    final headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Accept': 'application/json',
    };
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  // 1. Authentication
  static Future<Map<String, dynamic>> login(String username, String password) async {
    final trimmedUsername = username.trim();
    if (trimmedUsername.isEmpty) {
      throw Exception('Username or mobile number is required.');
    }
    if (password.isEmpty) {
      throw Exception('Password is required.');
    }

    final baseUrl = await getBaseUrl();
    final deviceId = await getOrCreateDeviceId();
    final uri = Uri.parse('$baseUrl/auth/login');
    final body = jsonEncode({
      'username': trimmedUsername,
      'password': password,
      'device_id': deviceId,
    });

    http.Response response;
    try {
      response = await http
          .post(
            uri,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Accept': 'application/json',
            },
            body: body,
          )
          .timeout(_loginTimeout);
    } on TimeoutException {
      // Retry once in case the serverless backend experienced a cold start.
      try {
        response = await http
            .post(
              uri,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Accept': 'application/json',
              },
              body: body,
            )
            .timeout(_loginTimeout);
      } on TimeoutException {
        throw Exception('Server timed out while waking up. Please try again.');
      } on http.ClientException {
        throw Exception('Unable to reach server. Please check your internet connection.');
      }
    } on http.ClientException {
      throw Exception('Unable to reach server. Please check your internet connection.');
    } catch (_) {
      throw Exception('Unable to reach server. Please check your internet connection.');
    }

    if (response.statusCode == 200) {
      final data = _tryDecodeJsonMap(response);
      final token = data?['access_token'];
      if (data == null || token is! String || token.trim().isEmpty) {
        throw Exception('Unexpected login response from server.');
      }
      await saveToken(token);
      return data;
    }

    throw Exception(_extractErrorMessage(response, 'Incorrect username or password'));
  }

  static Future<void> logout() async {
    try {
      final baseUrl = await getBaseUrl();
      final headers = await _headers();
      final deviceId = await getOrCreateDeviceId();
      await http
          .post(
            Uri.parse('$baseUrl/auth/logout'),
            headers: headers,
            body: jsonEncode({'device_id': deviceId}),
          )
          .timeout(const Duration(seconds: 5));
    } catch (_) {
      // Best-effort server logout; always clear local token below.
    } finally {
      await clearToken();
    }
  }

  static Future<Map<String, dynamic>> getCurrentUser() async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http
        .get(Uri.parse('$baseUrl/auth/me'), headers: headers)
        .timeout(_requestTimeout);
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception(_extractErrorMessage(response, 'Failed to load user profile'));
  }

  // 2. Access Logs
  static Future<List<dynamic>> getAccessLogs({
    String? personType,
    String? reviewStatus,
    String? query,
  }) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final uri = Uri.parse('$baseUrl/access-logs/').replace(queryParameters: {
      if (personType != null && personType != 'All') 'person_type': personType,
      if (reviewStatus != null && reviewStatus != 'All') 'review_status': reviewStatus,
      if (query != null && query.isNotEmpty) 'query': query,
    });
    final response = await http.get(uri, headers: headers);
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to load access logs');
  }

  static Future<Map<String, dynamic>> logAccessEvent(Map<String, dynamic> logData) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/access-logs/'),
      headers: headers,
      body: jsonEncode(logData),
    );
    if (response.statusCode == 201) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to record access log');
  }

  static Future<Map<String, dynamic>> reviewAccessLog(int logId, String actionType, String reason) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/access-logs/$logId/review'),
      headers: headers,
      body: jsonEncode({'action_type': actionType, 'reason': reason}),
    );
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to submit review');
  }

  // 3. Visitor Passes
  static Future<List<dynamic>> getVisitorPasses({String? query, String? status}) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final uri = Uri.parse('$baseUrl/visitor-passes/').replace(queryParameters: {
      if (query != null && query.isNotEmpty) 'query': query,
      if (status != null && status != 'All') 'status': status,
    });
    final response = await http.get(uri, headers: headers);
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to load visitor passes');
  }

  static Future<Map<String, dynamic>> createVisitorPass(Map<String, dynamic> passDraft) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/visitor-passes/'),
      headers: headers,
      body: jsonEncode(passDraft),
    );
    if (response.statusCode == 201) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to issue visitor pass');
  }

  static Future<Map<String, dynamic>> cancelVisitorPass(int passId, String reason) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/visitor-passes/$passId/cancel'),
      headers: headers,
      body: jsonEncode({'reason': reason}),
    );
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to cancel pass');
  }

  // 4. Face & Biometric Verification
  static Future<Map<String, dynamic>> verifyFace({
    String? imageBase64,
    String? registerNumber,
    String locationBlock = 'Gate 1 Main Entrance',
    String guardName = 'G. Selvam',
  }) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/ai/verify-face'),
      headers: headers,
      body: jsonEncode({
        if (imageBase64 != null) 'image_base64': imageBase64,
        if (registerNumber != null) 'register_number': registerNumber,
        'location_block': locationBlock,
        'guard_name': guardName,
      }),
    );
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Face verification failed');
  }

  // 5. Guards & Supervisors
  static Future<List<dynamic>> getGuards() async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.get(Uri.parse('$baseUrl/guards/'), headers: headers);
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to load guards');
  }

  static Future<Map<String, dynamic>> createGuard(Map<String, dynamic> guardData) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/guards/'),
      headers: headers,
      body: jsonEncode(guardData),
    );
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to create guard');
  }

  // 6. Bulk Import
  static Future<Map<String, dynamic>> previewBulkExcel(Uint8List bytes, String filename) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    headers.remove('Content-Type'); // Let multipart set the boundary

    final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/bulk-import/preview'));
    request.headers.addAll(headers);
    request.files.add(http.MultipartFile.fromBytes('file', bytes, filename: filename));

    final streamedResponse = await request.send();
    final response = await http.Response.fromStream(streamedResponse);
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to preview bulk file');
  }

  static Future<Map<String, dynamic>> confirmBulkImport(Map<String, dynamic> requestBody) async {
    final baseUrl = await getBaseUrl();
    final headers = await _headers();
    final response = await http.post(
      Uri.parse('$baseUrl/bulk-import/confirm'),
      headers: headers,
      body: jsonEncode(requestBody),
    );
    if (response.statusCode == 200) {
      return _decodeUtf8Json(response);
    }
    throw Exception('Failed to issue bulk passes');
  }
}
