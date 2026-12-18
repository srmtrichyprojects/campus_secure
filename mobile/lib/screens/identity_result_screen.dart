import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/api_service.dart';
import '../widgets/top_bar.dart';
import '../widgets/app_button.dart';
import '../widgets/voice_comment_field.dart';

class IdentityResultScreen extends StatefulWidget {
  final Map<String, dynamic> person;
  final VoidCallback onConfirmEntry;
  final VoidCallback onCancel;

  const IdentityResultScreen({
    Key? key,
    required this.person,
    required this.onConfirmEntry,
    required this.onCancel,
  }) : super(key: key);

  @override
  State<IdentityResultScreen> createState() => _IdentityResultScreenState();
}

class _IdentityResultScreenState extends State<IdentityResultScreen> {
  static const List<String> _locations = [
    'Gate 1 Main Entrance',
    'Gate 2 Hospital Entrance',
    'Hostel Gate North',
    'Library & Admin Gate',
    'Main Campus',
  ];

  bool _misbehaveSubmitted = false;

  Future<void> _openMisbehaveForm(BuildContext context, String personName, String regNo) async {
    final commentController = TextEditingController();
    String selectedLocation = _locations.first;
    bool submitting = false;
    String? formError;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (sheetCtx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color: AppColors.redBg,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(Icons.warning_amber_rounded, color: AppColors.red),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                AppStrings.tr('Confirm Misbehave Report', 'தவறான நடத்தை புகாரை உறுதி செய்'),
                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.text),
                              ),
                              Text(
                                '$personName · $regNo',
                                style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    Text(
                      AppStrings.tr('Location', 'இடம்'),
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                    ),
                    const SizedBox(height: 5),
                    DropdownButtonFormField<String>(
                      value: selectedLocation,
                      isExpanded: true,
                      style: const TextStyle(fontSize: 12, color: AppColors.text),
                      decoration: InputDecoration(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: AppColors.line)),
                      ),
                      items: _locations
                          .map((loc) => DropdownMenuItem(value: loc, child: Text(loc, overflow: TextOverflow.ellipsis)))
                          .toList(),
                      onChanged: submitting ? null : (val) => setSheetState(() => selectedLocation = val ?? selectedLocation),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      AppStrings.tr('Voice / Text Comment', 'குரல் / உரை கருத்து'),
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                    ),
                    const SizedBox(height: 5),
                    VoiceCommentField(
                      fieldId: 'flutter_misbehave_comment',
                      controller: commentController,
                      maxLines: 3,
                      hintText: AppStrings.tr('Speak or type security observation...', 'பாதுகாப்புக் கருத்தைப் பேசவும் அல்லது தட்டச்சு செய்யவும்...'),
                      borderRadius: 11,
                      contentPadding: const EdgeInsets.all(12),
                    ),
                    if (formError != null) ...[
                      const SizedBox(height: 10),
                      Text(formError!, style: const TextStyle(color: AppColors.redText, fontSize: 11)),
                    ],
                    const SizedBox(height: 16),
                    AppButton(
                      text: AppStrings.tr('Submit Misbehaviour Report', 'தவறான நடத்தை புகாரைச் சமர்ப்பி'),
                      variant: ButtonVariant.danger,
                      isLoading: submitting,
                      onPressed: () async {
                        setSheetState(() {
                          submitting = true;
                          formError = null;
                        });
                        try {
                          await ApiService.submitSecurityReport({
                            'classification': 'AUTHORISED',
                            'case_type': 'MISBEHAVE',
                            'register_number': regNo.toString(),
                            'person_name': personName,
                            'location_block': selectedLocation,
                            'comments': commentController.text.trim(),
                            'notify_cso': true,
                          });
                          if (!mounted) return;
                          setState(() => _misbehaveSubmitted = true);
                          Navigator.of(sheetCtx).pop();
                          widget.onConfirmEntry();
                        } catch (e) {
                          setSheetState(() {
                            submitting = false;
                            formError = e.toString().replaceAll('Exception: ', '');
                          });
                        }
                      },
                    ),
                    const SizedBox(height: 8),
                    AppButton(
                      text: AppStrings.tr('Cancel', 'ரத்து செய்'),
                      variant: ButtonVariant.secondary,
                      onPressed: submitting ? null : () => Navigator.of(sheetCtx).pop(),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
    commentController.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final person = widget.person;
    final name = person['name'] ?? 'Kavitha R';
    final regNo = person['identifier'] ?? person['register_number'] ?? '22MBBS041';
    final dept = person['department'] ?? 'MBBS';
    final year = person['year_roman'] ?? person['year'] ?? 'II';
    final formattedYear = year.toString().toLowerCase().startsWith('year') ? year.toString() : 'Year $year';
    final batch = person['batch'] ?? '2023–2028';
    final residence = person['residence_type'] ?? 'Hostel';
    final hostel = person['hostel_name'] ?? 'Kaveri Hostel';
    final room = person['room_number'] ?? '304';
    final isStudent = person['person_type'] != 'staff';

    return Scaffold(
      appBar: TopBar(
        title: AppStrings.tr('VERIFIED IDENTITY', 'சரிபார்க்கப்பட்ட அடையாளம்'),
        subtitle: isStudent
            ? AppStrings.tr('Student Record Matched', 'மாணவர் பதிவு பொருந்தியது')
            : AppStrings.tr('Faculty Record Matched', 'பணியாளர் பதிவு பொருந்தியது'),
        onBack: widget.onCancel,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Status Banner
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.greenBg,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFBCEBD5)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.check_circle, color: AppColors.green, size: 22),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          AppStrings.tr('AUTHORIZED CAMPUS ENTRY', 'அங்கீகரிக்கப்பட்ட வளாக நுழைவு'),
                          style: const TextStyle(color: AppColors.green, fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 0.5),
                        ),
                        Text(
                          AppStrings.tr(
                            'Biometric Match Confirmed • Active Enrolled Status',
                            'பயோமெட்ரிக் பொருத்தம் உறுதி • செயலில் உள்ள பதிவு நிலை',
                          ),
                          style: const TextStyle(color: Color(0xFF13593D), fontSize: 11, fontWeight: FontWeight.w500),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),

            // Profile ID Card
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.line),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF192C46).withOpacity(0.06),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ],
              ),
              child: Column(
                children: [
                  // Avatar
                  Container(
                    width: 72,
                    height: 72,
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF2D72E6), Color(0xFF153C72)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(22),
                      boxShadow: [
                        BoxShadow(
                          color: AppColors.blue.withOpacity(0.2),
                          blurRadius: 12,
                          offset: const Offset(0, 4),
                        ),
                      ],
                    ),
                    child: Center(
                      child: Text(
                        name.isNotEmpty ? name.split(' ').map((n) => n[0]).take(2).join() : 'KR',
                        style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),

                  Text(
                    name,
                    style: const TextStyle(color: AppColors.text, fontSize: 18, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  if (isStudent)
                    Text(
                      '${AppStrings.tr('Student', 'மாணவர்')} · ${AppStrings.translateYear(formattedYear)} · ${AppStrings.tr('Batch', 'தொகுதி')} $batch',
                      style: const TextStyle(color: Color(0xFF45546B), fontSize: 12, fontWeight: FontWeight.w600),
                    )
                  else
                    Text(
                      AppStrings.tr('Staff', 'பணியாளர்'),
                      style: const TextStyle(color: Color(0xFF45546B), fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  const SizedBox(height: 4),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.blueLight,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      AppStrings.tr(
                        'SRM GROUP OF INSTITUTION TRICHY',
                        'எஸ்.ஆர்.எம் கல்வி நிறுவனக் குழுமம், திருச்சி',
                      ),
                      style: const TextStyle(color: AppColors.blue, fontSize: 11, fontWeight: FontWeight.w700),
                    ),
                  ),
                  const SizedBox(height: 18),
                  const Divider(color: AppColors.line),
                  const SizedBox(height: 12),

                  // Detail Rows
                  _buildDetailRow(AppStrings.tr('Name', 'பெயர்'), name),
                  const SizedBox(height: 8),
                  _buildDetailRow(AppStrings.tr('Register Number', 'பதிவு எண்'), regNo),
                  const SizedBox(height: 8),
                  _buildDetailRow(AppStrings.tr('Department', 'துறை'), dept),
                  const SizedBox(height: 8),
                  _buildDetailRow(AppStrings.tr('Academic Year', 'கல்வி ஆண்டு'), AppStrings.translateYear(formattedYear)),
                  const SizedBox(height: 8),
                  _buildDetailRow(AppStrings.tr('Batch', 'தொகுதி'), batch),
                  const SizedBox(height: 8),
                  _buildDetailRow(AppStrings.tr('Residence Category', 'தங்குமிட வகை'), AppStrings.translateResidence(residence)),
                  if (residence == 'Hostel') ...[
                    const SizedBox(height: 8),
                    _buildDetailRow(AppStrings.tr('Hostel & Room', 'விடுதி & அறை'), '$hostel - ${AppStrings.tr('Room', 'அறை')} $room'),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 24),

            // Confirm Button
            AppButton(
              text: AppStrings.tr('Confirm & Log Entry', 'உறுதிசெய்து நுழைவைப் பதிவு செய்க'),
              onPressed: widget.onConfirmEntry,
              icon: const Icon(Icons.check, size: 18, color: Colors.white),
            ),
            const SizedBox(height: 10),
            AppButton(
              text: _misbehaveSubmitted
                  ? AppStrings.tr('Reported', 'பதியப்பட்டது')
                  : AppStrings.tr('Misbehaviour', 'தவறான நடத்தை'),
              variant: ButtonVariant.danger,
              onPressed: _misbehaveSubmitted
                  ? null
                  : () => _openMisbehaveForm(context, name.toString(), regNo.toString()),
              icon: const Icon(Icons.warning_amber_rounded, size: 18, color: AppColors.redText),
            ),
            const SizedBox(height: 10),
            AppButton(
              text: AppStrings.tr('Cancel', 'ரத்து செய்'),
              variant: ButtonVariant.secondary,
              onPressed: widget.onCancel,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDetailRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textMuted, fontSize: 11)),
        const SizedBox(width: 12),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.right,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(color: AppColors.text, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}
