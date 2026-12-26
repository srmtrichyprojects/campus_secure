import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../widgets/top_bar.dart';
import '../widgets/status_badge.dart';

class SupervisorHomeScreen extends StatelessWidget {
  final String fullName;
  final Function(String screen) onNavigate;

  const SupervisorHomeScreen({
    Key? key,
    required this.fullName,
    required this.onNavigate,
  }) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: TopBar(
        title: AppStrings.tr('CAMPUS SUPERVISOR', 'வளாக மேற்பார்வையாளர்'),
        subtitle: AppStrings.tr(
          'Security Oversight & Guard Management',
          'பாதுகாப்பு கண்காணிப்பு & காவலர் மேலாண்மை',
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Hero card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [AppColors.navy, Color(0xFF1F5DB3)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(18),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF153C72).withOpacity(0.18),
                    blurRadius: 20,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    AppStrings.tr('SECURITY OPERATIONS CENTER', 'பாதுகாப்பு செயல்பாட்டு மையம்'),
                    style: const TextStyle(color: Color(0xFFBDD4F4), fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: 1),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    AppStrings.tr('Supervisor $fullName', 'மேற்பார்வையாளர் $fullName'),
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    AppStrings.tr(
                      'Zone A - North Campus & Main Gates',
                      'மண்டலம் A - வடக்கு வளாகம் & முதன்மை வாயில்கள்',
                    ),
                    style: const TextStyle(color: Color(0xFFC9DAF3), fontSize: 11),
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      StatusBadge(
                        tone: StatusTone.green,
                        label: AppStrings.tr('SUPERVISOR ACTIVE', 'மேற்பார்வையாளர் பணியில்'),
                      ),
                      StatusBadge(
                        tone: StatusTone.blue,
                        label: AppStrings.tr('LIVE SYNC', 'நேரலை ஒத்திசைவு'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            Text(
              AppStrings.tr('Supervisory Management', 'மேற்பார்வை மேலாண்மை'),
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.text),
            ),
            const SizedBox(height: 10),

            _actionCard(
              title: AppStrings.tr('Review Incident Alerts', 'சம்பவ எச்சரிக்கைகளை மதிப்பாய்வு செய்க'),
              desc: AppStrings.tr(
                'Investigate and verify flagged unauthorized entries',
                'குறியிடப்பட்ட அனுமதியற்ற நுழைவுகளை விசாரித்து சரிபார்க்கவும்',
              ),
              icon: Icons.shield_outlined,
              iconColor: AppColors.amber,
              iconBg: AppColors.amberBg,
              onTap: () => onNavigate('alerts'),
            ),
            const SizedBox(height: 10),

            _actionCard(
              title: AppStrings.tr('Guard Workload & Shift Assignments', 'காவலர் பணிச்சுமை & ஷிப்ட் ஒதுக்கீடுகள்'),
              desc: AppStrings.tr(
                'Monitor active guard posts, gate duties, and shift hours',
                'செயலில் உள்ள காவலர் நிலைகள், வாயில் பணிகள் மற்றும் பணி நேரங்களைக் கண்காணிக்கவும்',
              ),
              icon: Icons.people_outline,
              iconColor: AppColors.blue,
              iconBg: AppColors.blueLight,
              onTap: () => onNavigate('assignments'),
            ),
            const SizedBox(height: 10),

            _actionCard(
              title: AppStrings.tr('Enroll New Security Guard', 'புதிய பாதுகாப்பு காவலரைப் பதிவு செய்க'),
              desc: AppStrings.tr(
                'Register guard profile, phone number, and assign gate',
                'காவலர் விவரம், தொலைபேசி எண் பதிவு செய்து வாயில் ஒதுக்கவும்',
              ),
              icon: Icons.person_add_outlined,
              iconColor: AppColors.green,
              iconBg: AppColors.greenBg,
              onTap: () => onNavigate('create-guard'),
            ),
            const SizedBox(height: 10),

            _actionCard(
              title: AppStrings.tr('Security Audit Records', 'பாதுகாப்பு தணிக்கை பதிவுகள்'),
              desc: AppStrings.tr(
                'View comprehensive verification and revocation trail',
                'முழுமையான சரிபார்ப்பு மற்றும் ரத்து பதிவுகளைப் பார்க்கவும்',
              ),
              icon: Icons.verified_user_outlined,
              iconColor: AppColors.navy,
              iconBg: const Color(0xFFEDF1F5),
              onTap: () => onNavigate('audit'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _actionCard({
    required String title,
    required String desc,
    required IconData icon,
    required Color iconColor,
    required Color iconBg,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.line),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(color: iconBg, borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.text)),
                  const SizedBox(height: 2),
                  Text(desc, style: const TextStyle(fontSize: 10, color: AppColors.textMuted)),
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: AppColors.textMuted),
          ],
        ),
      ),
    );
  }
}
