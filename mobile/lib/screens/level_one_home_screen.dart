import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../widgets/top_bar.dart';
import '../widgets/status_badge.dart';

class LevelOneHomeScreen extends StatelessWidget {
  final String role;
  final String fullName;
  final Function(String screen) onNavigate;

  const LevelOneHomeScreen({
    Key? key,
    required this.role,
    required this.fullName,
    required this.onNavigate,
  }) : super(key: key);

  String _getRoleTitle() {
    if (role == 'staff') return AppStrings.tr('Faculty & Staff Portal', 'ஆசிரியர் & பணியாளர் தளம்');
    return AppStrings.tr('Security Guard Portal', 'பாதுகாப்பு காவலர் தளம்');
  }

  String _getHeroSubtitle() {
    if (role == 'staff') {
      return AppStrings.tr(
        'Departmental Student Identification',
        'துறை மாணவர் அடையாளம் காணல்',
      );
    }
    return AppStrings.tr(
      'Gate 1 Main Entrance • Active Shift',
      'நுழைவாயில் 1 முதன்மை வாயில் • செயல்பாட்டு பணி',
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: TopBar(
        title: AppStrings.tr(
          'SRM GROUP OF INSTITUTION TRICHY',
          'எஸ்.ஆர்.எம் கல்வி நிறுவனக் குழுமம், திருச்சி',
        ),
        subtitle: _getRoleTitle(),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // User Header
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [Color(0xFF2D72E6), Color(0xFF153C72)],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Center(
                    child: Text(
                      fullName.isNotEmpty ? fullName[0] : 'S',
                      style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        fullName,
                        style: const TextStyle(color: AppColors.text, fontSize: 16, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 2),
                      Row(
                        children: [
                          StatusBadge(
                            tone: StatusTone.green,
                            label: AppStrings.tr('ON DUTY', 'பணியில்'),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            role == 'security'
                                ? AppStrings.tr('SG-101 • Gate 1', 'SG-101 • வாயில் 1')
                                : AppStrings.tr('Verified Staff', 'சரிபார்க்கப்பட்ட பணியாளர்'),
                            style: const TextStyle(color: AppColors.textMuted, fontSize: 11),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),

            // Hero Card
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
                    AppStrings.tr('ACCESS POINT MONITORING', 'நுழைவுப் புள்ளி கண்காணிப்பு'),
                    style: const TextStyle(color: Color(0xFFBDD4F4), fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: 1),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _getHeroSubtitle(),
                    style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        AppStrings.tr('AI Face Recognition Active', 'செயற்கை நுண்ணறிவு முக அடையாளம் செயலில்'),
                        style: const TextStyle(color: Color(0xFFC9DAF3), fontSize: 11),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: Colors.white.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          AppStrings.tr('Live Online', 'நேரலை இணைப்பு'),
                          style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // Action Buttons
            Text(
              AppStrings.tr('Quick Verification Actions', 'விரைவு சரிபார்ப்பு செயல்கள்'),
              style: const TextStyle(color: AppColors.text, fontSize: 14, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 10),

            // Primary Scan Button
            InkWell(
              onTap: () => onNavigate('scan'),
              borderRadius: BorderRadius.circular(16),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [Color(0xFF2A6EE6), Color(0xFF174CA9)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(16),
                  boxShadow: [
                    BoxShadow(
                      color: AppColors.blue.withOpacity(0.25),
                      blurRadius: 18,
                      offset: const Offset(0, 8),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: Colors.white.withOpacity(0.15),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.qr_code_scanner, color: Colors.white, size: 24),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            AppStrings.tr('Scan Face or Register ID', 'முகம் அல்லது பதிவு எண் ஸ்கேன்'),
                            style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            AppStrings.tr(
                              'Verify student, faculty, or visitor entry',
                              'மாணவர், ஆசிரியர் அல்லது பார்வையாளர் நுழைவைச் சரிபார்க்கவும்',
                            ),
                            style: const TextStyle(color: Color(0xFFCADCF8), fontSize: 11),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: Colors.white),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),

            // Secondary: View Logs
            InkWell(
              onTap: () => onNavigate('logs'),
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
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: AppColors.blueLight,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.access_time, color: AppColors.blue, size: 20),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            AppStrings.tr('View Entry & Exit Logs', 'நுழைவு & வெளியேறும் பதிவுகளைப் பார்க்க'),
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.text),
                          ),
                          Text(
                            AppStrings.tr(
                              'Check today’s campus activity history',
                              'இன்றைய வளாக செயல்பாட்டு வரலாற்றைச் சரிபார்க்கவும்',
                            ),
                            style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: AppColors.textMuted),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),

            // Secondary: Log Unauthorized
            InkWell(
              onTap: () => onNavigate('unauthorised'),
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
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFEAEC),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.warning_amber_rounded, color: AppColors.red, size: 20),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            AppStrings.tr('Log Unauthorized Entry', 'அனுமதியற்ற நுழைவைப் பதிவு செய்க'),
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.text),
                          ),
                          Text(
                            AppStrings.tr(
                              'Report unverified attempt to campus supervisor',
                              'சரிபார்க்கப்படாத முயற்சியை வளாக மேற்பார்வையாளருக்குப் புகாரளிக்கவும்',
                            ),
                            style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: AppColors.textMuted),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 18),

            // Mini Stats
            Container(
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.line),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      children: [
                        const Text('148', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.text)),
                        const SizedBox(height: 2),
                        Text(
                          AppStrings.tr('Today Entries', 'இன்றைய நுழைவுகள்'),
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                        ),
                      ],
                    ),
                  ),
                  Container(width: 1, height: 28, color: AppColors.line),
                  Expanded(
                    child: Column(
                      children: [
                        const Text('12', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.blue)),
                        const SizedBox(height: 2),
                        Text(
                          AppStrings.tr('Active Passes', 'செயலில் உள்ள அனுமதிகள்'),
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                        ),
                      ],
                    ),
                  ),
                  Container(width: 1, height: 28, color: AppColors.line),
                  Expanded(
                    child: Column(
                      children: [
                        const Text('1', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.redText)),
                        const SizedBox(height: 2),
                        Text(
                          AppStrings.tr('Alerts Flagged', 'குறியிடப்பட்ட எச்சரிக்கைகள்'),
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
