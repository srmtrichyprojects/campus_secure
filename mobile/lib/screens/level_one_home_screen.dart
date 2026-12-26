import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../widgets/top_bar.dart';
import '../widgets/status_badge.dart';
import '../widgets/profile_head.dart';

class LevelOneHomeScreen extends StatelessWidget {
  final String role;
  final String fullName;
  final String? institutionName;
  final Function(String screen) onNavigate;

  const LevelOneHomeScreen({
    Key? key,
    required this.role,
    required this.fullName,
    this.institutionName,
    required this.onNavigate,
  }) : super(key: key);

  String _portalTitle() {
    if (role == 'warden') return AppStrings.tr('Warden Portal', 'விடுதி காப்பாளர் தளம்');
    if (role == 'staff') return 'Staff Portal';
    return AppStrings.tr('Security Portal', 'பாதுகாப்பு தளம்');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: TopBar(
        title: 'Campus Secure',
        subtitle: _portalTitle(),
        action: StatusBadge(
          tone: StatusTone.green,
          label: AppStrings.tr('On duty', 'பணியில்'),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 20, 18, 28),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ProfileHead(
              role: role,
              fullName: fullName,
              institutionName: institutionName,
              onProfileTap: () => onNavigate('profile'),
              onAlertsTap: () => onNavigate('alerts'),
            ),
            const SizedBox(height: 24),
            Text(
              AppStrings.tr('Verify a person', 'நபரைச் சரிபார்க்கவும்'),
              style: const TextStyle(
                color: AppColors.text,
                fontSize: 14,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 11),

            // Single Primary Scan Card (exact match to React LevelOneHome)
            InkWell(
              onTap: () => onNavigate('scan'),
              borderRadius: BorderRadius.circular(15),
              child: Container(
                constraints: const BoxConstraints(minHeight: 87),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [Color(0xFF2A6EE6), Color(0xFF174CA9)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(15),
                  border: Border.all(color: const Color(0xFF245FC6)),
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF2563EB).withOpacity(0.18),
                      blurRadius: 16,
                      offset: const Offset(0, 6),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: Colors.white.withOpacity(0.14),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.center_focus_strong_outlined, color: Colors.white, size: 26),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            AppStrings.tr('Scan person', 'நபரை ஸ்கேன் செய்'),
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            AppStrings.tr(
                              'Capture face and verify campus identity',
                              'முகத்தைப் பதிவு செய்து வளாக அடையாளத்தைச் சரிபார்க்கவும்',
                            ),
                            style: const TextStyle(
                              color: Color(0xFFCADCF8),
                              fontSize: 10,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: Colors.white, size: 20),
                  ],
                ),
              ),
            ),

            if (role == 'staff') ...[
              const SizedBox(height: 22),
              const Text(
                'Assigned operations',
                style: TextStyle(color: AppColors.text, fontSize: 14, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 11),
              _secondaryAction(
                icon: Icons.history,
                iconBg: const Color(0xFFE9F2FF),
                iconColor: AppColors.blue,
                title: 'Entries log',
                subtitle: 'View only records within your assigned scope',
                onTap: () => onNavigate('logs'),
              ),
              const SizedBox(height: 8),
              _secondaryAction(
                icon: Icons.shield_outlined,
                iconBg: const Color(0xFFFFF2D8),
                iconColor: AppColors.amber,
                title: 'Security alerts',
                subtitle: 'Review and raise relevant alerts',
                onTap: () => onNavigate('alerts'),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _secondaryAction({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(15),
      child: Container(
        constraints: const BoxConstraints(minHeight: 70),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(15),
          border: Border.all(color: AppColors.line),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(color: iconBg, borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, color: iconColor, size: 21),
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(color: AppColors.text, fontSize: 11.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text(subtitle, style: const TextStyle(color: AppColors.textMuted, fontSize: 9)),
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: AppColors.textMuted, size: 18),
          ],
        ),
      ),
    );
  }
}
