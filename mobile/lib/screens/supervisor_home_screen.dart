import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/api_service.dart';
import '../widgets/top_bar.dart';
import '../widgets/status_badge.dart';
import '../widgets/profile_head.dart';

class SupervisorHomeScreen extends StatefulWidget {
  final String fullName;
  final String? institutionName;
  final Function(String screen) onNavigate;

  const SupervisorHomeScreen({
    Key? key,
    required this.fullName,
    this.institutionName,
    required this.onNavigate,
  }) : super(key: key);

  @override
  State<SupervisorHomeScreen> createState() => _SupervisorHomeScreenState();
}

class _SupervisorHomeScreenState extends State<SupervisorHomeScreen> {
  int _misbehaviourCount = 0;
  int _unauthorisedCount = 0;
  List<Map<String, dynamic>> _assignedGuards = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadLiveDashboard();
  }

  Future<void> _loadLiveDashboard() async {
    try {
      final baseUrl = await ApiService.getBaseUrl();
      final token = await ApiService.getToken();
      final headers = <String, String>{
        if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
      };

      final guardsRes = await http
          .get(Uri.parse('$baseUrl/guards/assigned'), headers: headers)
          .timeout(const Duration(seconds: 15));
      if (guardsRes.statusCode == 200) {
        final decoded = jsonDecode(guardsRes.body);
        if (decoded is List) {
          _assignedGuards = decoded.map<Map<String, dynamic>>((g) {
            final map = g is Map ? Map<String, dynamic>.from(g) : <String, dynamic>{};
            return {
              'block': (map['current_gate'] ?? 'Main Gate').toString(),
              'name': (map['name'] ?? 'Security Officer').toString(),
              'status': map['is_active'] == false ? 'Off Duty' : (map['status'] ?? 'On Duty').toString(),
              'isActive': map['is_active'] != false,
            };
          }).toList();
        }
      }

      final logsRes = await http
          .get(Uri.parse('$baseUrl/logs'), headers: headers)
          .timeout(const Duration(seconds: 15));
      if (logsRes.statusCode == 200) {
        final decoded = jsonDecode(logsRes.body);
        if (decoded is List) {
          int mis = 0;
          int unauth = 0;
          for (final item in decoded) {
            if (item is! Map) continue;
            final vs = (item['verification_status'] ?? '').toString().toLowerCase();
            final rs = (item['review_status'] ?? '').toString().toLowerCase();
            if (vs.contains('misbehav')) {
              mis++;
            } else if ((vs.contains('unauth') || vs.contains('unrecogn')) && rs.contains('pending')) {
              unauth++;
            }
          }
          _misbehaviourCount = mis;
          _unauthorisedCount = unauth;
        }
      }
    } catch (_) {
      // Keep live counts at 0 gracefully when offline/unauthorized in test mode
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final activeGuardCount = _assignedGuards
        .where((g) =>
            g['isActive'] == true &&
            g['status'].toString().toLowerCase() != 'off duty' &&
            g['status'].toString().toLowerCase() != 'inactive')
        .length;

    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: TopBar(
        title: 'Campus Secure',
        subtitle: AppStrings.tr('Campus Supervisor Portal', 'வளாக மேற்பார்வையாளர் தளம்'),
        action: StatusBadge(
          tone: StatusTone.green,
          label: AppStrings.tr('Live', 'நேரலை'),
        ),
      ),
      body: RefreshIndicator(
        onRefresh: _loadLiveDashboard,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(18, 20, 18, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ProfileHead(
                role: 'supervisor',
                fullName: widget.fullName,
                institutionName: widget.institutionName,
                onProfileTap: () => widget.onNavigate('profile'),
                onAlertsTap: () => widget.onNavigate('alerts'),
              ),
              const SizedBox(height: 19),

              // Navy Hero Card (exact match to React SupervisorHome)
              Container(
                constraints: const BoxConstraints(minHeight: 123),
                padding: const EdgeInsets.all(19),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [AppColors.navy, Color(0xFF1F5DB3)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x2E153C72),
                      blurRadius: 25,
                      offset: Offset(0, 11),
                    ),
                  ],
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          AppStrings.tr('CAMPUS STATUS', 'வளாக நிலை'),
                          style: const TextStyle(
                            color: Color(0xFFBDD4F4),
                            fontSize: 9,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.0,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          _loading ? '—' : '$activeGuardCount / ${_assignedGuards.length}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 28,
                            fontWeight: FontWeight.w800,
                            height: 1.1,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          AppStrings.tr('Assigned Security', 'ஒதுக்கப்பட்ட பாதுகாப்பு'),
                          style: const TextStyle(
                            color: Color(0xFFC9DAF3),
                            fontSize: 10.5,
                          ),
                        ),
                      ],
                    ),
                    const Icon(Icons.verified_user_outlined, size: 52, color: Colors.white70),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 3 Live Dashboard Stat Cards
              Row(
                children: [
                  Expanded(
                    child: _statTile(
                      icon: Icons.manage_accounts_outlined,
                      iconBg: const Color(0xFFE7F0FF),
                      iconColor: AppColors.blue,
                      value: '$activeGuardCount',
                      label: AppStrings.tr('Security on duty', 'பணியில் உள்ள காவலர்கள்'),
                      onTap: () => widget.onNavigate('assignments'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _statTile(
                      icon: Icons.shield_outlined,
                      iconBg: const Color(0xFFFFF2D5),
                      iconColor: AppColors.amber,
                      value: '$_misbehaviourCount',
                      label: AppStrings.tr('Misbehaviour', 'தவறான நடத்தை'),
                      onTap: () => widget.onNavigate('alerts'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _statTile(
                      icon: Icons.warning_amber_rounded,
                      iconBg: const Color(0xFFFFE9EB),
                      iconColor: AppColors.red,
                      value: '$_unauthorisedCount',
                      label: AppStrings.tr('Unauthorised', 'அனுமதியற்றவை'),
                      onTap: () => widget.onNavigate('audit'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 22),

              // Block coverage heading
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    AppStrings.tr('Block coverage', 'தொகுதி பாதுகாப்பு'),
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppColors.text),
                  ),
                  TextButton(
                    onPressed: () => widget.onNavigate('assignments'),
                    style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 28)),
                    child: Text(
                      AppStrings.tr('View', 'பார்வை'),
                      style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: AppColors.blue),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),

              if (_assignedGuards.isNotEmpty)
                Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.line),
                  ),
                  child: Column(
                    children: _assignedGuards.asMap().entries.map((entry) {
                      final i = entry.key;
                      final g = entry.value;
                      final isBreak = g['status'].toString().toLowerCase() == 'break';
                      return Container(
                        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 12),
                        decoration: BoxDecoration(
                          border: i < _assignedGuards.length - 1
                              ? const Border(bottom: BorderSide(color: AppColors.line))
                              : null,
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 34,
                              height: 34,
                              decoration: BoxDecoration(
                                color: const Color(0xFFEAF2FF),
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: const Icon(Icons.location_on_outlined, size: 16, color: AppColors.blue),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    g['block'].toString(),
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.text),
                                  ),
                                  Text(
                                    g['name'].toString(),
                                    style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                                  ),
                                ],
                              ),
                            ),
                            StatusBadge(
                              tone: isBreak ? StatusTone.amber : StatusTone.green,
                              label: g['status'].toString(),
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  ),
                )
              else
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.line),
                  ),
                  child: Column(
                    children: [
                      const Icon(Icons.verified_user_outlined, size: 26, color: AppColors.textMuted),
                      const SizedBox(height: 8),
                      Text(
                        AppStrings.tr('No security assigned yet', 'பாதுகாப்பு ஒதுக்கீடு இல்லை'),
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.text),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        AppStrings.tr(
                          'Assigned guards created by CSO will appear here.',
                          'CSO உருவாக்கிய காவலர்கள் இங்கே தோன்றும்.',
                        ),
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _statTile({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String value,
    required String label,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.line),
        ),
        child: Column(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(color: iconBg, borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, size: 17, color: iconColor),
            ),
            const SizedBox(height: 7),
            Text(value, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.text)),
            const SizedBox(height: 2),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 9, color: AppColors.textMuted, height: 1.2),
            ),
          ],
        ),
      ),
    );
  }
}
