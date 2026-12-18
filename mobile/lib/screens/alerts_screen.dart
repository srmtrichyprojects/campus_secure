import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/api_service.dart';
import '../widgets/top_bar.dart';
import '../widgets/status_badge.dart';
import '../widgets/voice_comment_field.dart';

class AlertsScreen extends StatefulWidget {
  final VoidCallback onBack;

  const AlertsScreen({
    Key? key,
    required this.onBack,
  }) : super(key: key);

  @override
  State<AlertsScreen> createState() => _AlertsScreenState();
}

class _AlertsScreenState extends State<AlertsScreen> {
  List<dynamic> alerts = [];
  bool isLoading = true;
  String? error;
  final _reasonController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadAlerts();
  }

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _loadAlerts() async {
    setState(() {
      isLoading = true;
      error = null;
    });

    try {
      final res = await ApiService.getAccessLogs(reviewStatus: 'Pending Verification');
      setState(() {
        alerts = res;
      });
    } catch (e) {
      setState(() {
        error = e.toString().replaceAll('Exception: ', '');
      });
    } finally {
      if (mounted) {
        setState(() {
          isLoading = false;
        });
      }
    }
  }

  void _showActionDialog(int logId, String actionType) {
    _reasonController.clear();
    final actionLabel = AppStrings.translateReviewStatus(actionType);
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          AppStrings.tr(
            '$actionType Incident Record',
            '$actionLabel சம்பவப் பதிவு',
          ),
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              AppStrings.tr(
                'Enter reason for marking this attempt as $actionType:',
                'இந்த முயற்சியை "$actionLabel" எனக் குறிப்பதற்கான காரணத்தை உள்ளிடவும்:',
              ),
              style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
            ),
            const SizedBox(height: 10),
            VoiceCommentField(
              fieldId: 'supervisor_alert_review_$logId',
              controller: _reasonController,
              maxLines: 2,
              hintText: AppStrings.tr(
                'e.g. Identity verified with campus supervisor over phone',
                'எ.கா. வளாக மேற்பார்வையாளருடன் தொலைபேசியில் அடையாளம் சரிபார்க்கப்பட்டது',
              ),
              borderRadius: 10,
              contentPadding: const EdgeInsets.all(10),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(AppStrings.tr('Cancel', 'ரத்து செய்')),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: actionType == 'Verified' ? AppColors.green : AppColors.red,
            ),
            onPressed: () async {
              Navigator.pop(ctx);
              await _submitReview(logId, actionType, _reasonController.text.trim());
            },
            child: Text(actionLabel, style: const TextStyle(color: Colors.white)),
          ),
        ],
      ),
    );
  }

  Future<void> _submitReview(int logId, String actionType, String reason) async {
    try {
      await ApiService.reviewAccessLog(logId, actionType, reason.isNotEmpty ? reason : 'Action taken by Supervisor');
      _loadAlerts();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            AppStrings.tr('Failed to update status: $e', 'நிலையைப் புதுப்பிக்க முடியவில்லை: $e'),
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: TopBar(
        title: AppStrings.tr('SECURITY ALERTS', 'பாதுகாப்பு எச்சரிக்கைகள்'),
        subtitle: AppStrings.tr('Pending Supervisor Verification', 'மேற்பார்வையாளர் சரிபார்ப்பு நிலுவையில்'),
        onBack: widget.onBack,
        action: IconButton(
          icon: const Icon(Icons.refresh, color: AppColors.blue, size: 20),
          onPressed: _loadAlerts,
        ),
      ),
      body: isLoading
          ? const Center(child: CircularProgressIndicator())
          : error != null
              ? Center(child: Text(error!, style: const TextStyle(color: AppColors.redText)))
              : alerts.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.check_circle_outline, color: AppColors.green, size: 48),
                          const SizedBox(height: 12),
                          Text(
                            AppStrings.tr('No Pending Incident Alerts', 'நிலுவையில் உள்ள சம்பவ எச்சரிக்கைகள் இல்லை'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.text),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            AppStrings.tr('All access entries are verified and clear.', 'அனைத்து நுழைவுப் பதிவுகளும் சரிபார்க்கப்பட்டு தெளிவாக உள்ளன.'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                          ),
                        ],
                      ),
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: alerts.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 12),
                      itemBuilder: (context, index) {
                        final alert = alerts[index];
                        final id = alert['id'];
                        final recordId = alert['record_identifier'] ?? '';
                        final name = alert['name'] ?? 'Unknown';
                        final location = alert['location_block'] ?? 'Gate 1';
                        final reason = alert['flag_reason'] ?? 'Unverified face attempt';
                        final guard = alert['guard_name'] ?? 'Gate Guard';

                        return Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFFECD29F)),
                            boxShadow: [
                              BoxShadow(color: const Color(0xFF152A4A).withOpacity(0.04), blurRadius: 10, offset: const Offset(0, 4)),
                            ],
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(recordId, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.navy)),
                                  StatusBadge(
                                    tone: StatusTone.amber,
                                    label: AppStrings.tr('PENDING VERIFICATION', 'சரிபார்ப்பு நிலுவையில்'),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(name, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.text)),
                              const SizedBox(height: 2),
                              Text(
                                AppStrings.tr(
                                  'Flagged at: $location • Reported by: $guard',
                                  'குறியிடப்பட்ட இடம்: $location • புகார் செய்தவர்: $guard',
                                ),
                                style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                              ),
                              const SizedBox(height: 10),

                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFFF7E8),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Row(
                                  children: [
                                    const Icon(Icons.info_outline, size: 16, color: AppColors.amber),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(reason, style: const TextStyle(fontSize: 11, color: Color(0xFF7A4800))),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),

                              Row(
                                children: [
                                  Expanded(
                                    child: OutlinedButton(
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: AppColors.green,
                                        side: const BorderSide(color: AppColors.green),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                      ),
                                      onPressed: () => _showActionDialog(id, 'Verified'),
                                      child: Text(
                                        AppStrings.tr('Verify & Clear', 'சரிபார்த்து முடி'),
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: OutlinedButton(
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: AppColors.red,
                                        side: const BorderSide(color: AppColors.red),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                      ),
                                      onPressed: () => _showActionDialog(id, 'Unauthorised'),
                                      child: Text(
                                        AppStrings.tr('Confirm Unauthorized', 'அனுமதியற்றது என உறுதிசெய்'),
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        );
                      },
                    ),
    );
  }
}
