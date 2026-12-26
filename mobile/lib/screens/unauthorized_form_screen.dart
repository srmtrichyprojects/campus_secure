import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/api_service.dart';
import '../widgets/top_bar.dart';
import '../widgets/app_button.dart';
import '../widgets/voice_comment_field.dart';

class UnauthorizedFormScreen extends StatefulWidget {
  final String role;
  final VoidCallback onBack;
  final VoidCallback onSuccess;

  const UnauthorizedFormScreen({
    Key? key,
    this.role = 'security',
    required this.onBack,
    required this.onSuccess,
  }) : super(key: key);

  @override
  State<UnauthorizedFormScreen> createState() => _UnauthorizedFormScreenState();
}

class _UnauthorizedFormScreenState extends State<UnauthorizedFormScreen> {
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _reasonController = TextEditingController();
  String selectedGate = 'Gate 1 Main Entrance';
  bool _isLoading = false;
  String? _errorMessage;
  Uint8List? _proofBytes;
  String? _proofFileName;

  bool get _isSecurityL1 => widget.role == 'security';

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _reasonController.dispose();
    super.dispose();
  }

  final List<String> gates = [
    'Gate 1 Main Entrance',
    'Gate 2 Hospital Entrance',
    'Hostel Gate North',
    'Library & Admin Gate',
  ];

  bool _validatePhoneNumber(String phone) {
    if (phone.isEmpty) return false;
    final cleaned = phone.replaceAll(RegExp(r'[\s\-()]'), '');
    final indianRegex = RegExp(r'^(\+91|91|0)?[6-9]\d{9}$');
    final intlRegex = RegExp(r'^\+[1-9]\d{6,14}$');
    final genericRegex = RegExp(r'^\d{10,15}$');
    return indianRegex.hasMatch(cleaned) || intlRegex.hasMatch(cleaned) || genericRegex.hasMatch(cleaned);
  }

  Future<void> _pickProofPhoto(ImageSource source) async {
    try {
      final picker = ImagePicker();
      final XFile? photo = await picker.pickImage(
        source: source,
        preferredCameraDevice: CameraDevice.rear,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
      if (photo == null) return;
      final bytes = await photo.readAsBytes();
      if (!mounted) return;
      setState(() {
        _proofBytes = bytes;
        _proofFileName = photo.name;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _errorMessage = e.toString().replaceAll('Exception: ', '');
        });
      }
    }
  }

  Future<void> _submitUnauthorizedLog() async {
    final phone = _phoneController.text.trim();
    if (!_isSecurityL1) {
      if (phone.isEmpty) {
        setState(() {
          _errorMessage = AppStrings.tr(
            'Phone Number is mandatory. Please enter a valid phone number.',
            'தொலைபேசி எண் கட்டாயம். சரியான தொலைபேசி எண்ணை உள்ளிடவும்.',
          );
        });
        return;
      }

      if (!_validatePhoneNumber(phone)) {
        setState(() {
          _errorMessage = AppStrings.tr(
            'Please enter a valid phone number (e.g. +91 9876543210 or 9876543210).',
            'சரியான தொலைபேசி எண்ணை உள்ளிடவும் (எ.கா. +91 9876543210 அல்லது 9876543210).',
          );
        });
        return;
      }
    }

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final nameToSend = _isSecurityL1
          ? 'Unknown Individual'
          : (_nameController.text.trim().isNotEmpty ? _nameController.text.trim() : 'Unknown Individual');
      final reasonText = _reasonController.text.trim();
      final payload = <String, dynamic>{
        'person_type': 'Unauthorized',
        'name': nameToSend,
        'location_block': selectedGate,
        'event_type': 'ENTRY',
        'verification_method': 'Manual Security Flag',
        'verification_status': 'Unauthorized',
        'review_status': 'Pending Verification',
        'flag_reason': reasonText.isNotEmpty
            ? (_isSecurityL1 ? reasonText : 'Phone: $phone. $reasonText')
            : (_isSecurityL1
                ? 'Unauthorized person detected at security gate'
                : 'Phone: $phone. Unauthorized person detected at security gate'),
      };
      if (!_isSecurityL1 && phone.isNotEmpty) {
        payload['identifier_value'] = phone;
        payload['phone_number'] = phone;
      }
      if (_proofBytes != null) {
        payload['proof_image_base64'] = base64Encode(_proofBytes!);
      }

      await ApiService.logAccessEvent(payload);
      widget.onSuccess();
    } catch (e) {
      setState(() {
        _errorMessage = e.toString().replaceAll('Exception: ', '');
      });
    } finally {
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: TopBar(
        title: AppStrings.tr('LOG UNAUTHORIZED ATTEMPT', 'அனுமதியற்ற முயற்சியைப் பதிவு செய்க'),
        subtitle: AppStrings.tr('Security Alert Dispatch', 'பாதுகாப்பு எச்சரிக்கை அனுப்புதல்'),
        onBack: widget.onBack,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFFFFEAEC),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFF0C7CA)),
              ),
              child: Text(
                AppStrings.tr(
                  'Logging this event creates an immediate audit record and flags an alert in the Campus Supervisor dashboard.',
                  'இந்த நிகழ்வைப் பதிவு செய்வது உடனடி தணிக்கைப் பதிவை உருவாக்கி வளாக மேற்பார்வையாளர் தளத்தில் எச்சரிக்கையை அனுப்பும்.',
                ),
                style: const TextStyle(color: AppColors.redText, fontSize: 11, height: 1.4),
              ),
            ),
            const SizedBox(height: 18),

            // Form
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.line),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (!_isSecurityL1) ...[
                    Text(
                      AppStrings.tr('Full Name', 'முழுப் பெயர்'),
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                    ),
                    const SizedBox(height: 5),
                    TextField(
                      controller: _nameController,
                      style: const TextStyle(fontSize: 12),
                      decoration: InputDecoration(
                        hintText: AppStrings.tr('Enter name if available', 'பெயர் தெரிந்தால் உள்ளிடவும்'),
                        hintStyle: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: AppColors.line)),
                      ),
                    ),
                    const SizedBox(height: 12),

                    Text(
                      AppStrings.tr('Phone Number', 'தொலைபேசி எண்'),
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                    ),
                    const SizedBox(height: 5),
                    TextField(
                      controller: _phoneController,
                      keyboardType: TextInputType.phone,
                      style: const TextStyle(fontSize: 12),
                      decoration: InputDecoration(
                        hintText: AppStrings.tr('Enter phone number', 'தொலைபேசி எண்ணை உள்ளிடவும்'),
                        hintStyle: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: AppColors.line)),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],

                  Text(
                    AppStrings.tr('Gate / Access Point', 'வாயில் / நுழைவுப் புள்ளி'),
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                  ),
                  const SizedBox(height: 5),
                  DropdownButtonFormField<String>(
                    value: selectedGate,
                    isExpanded: true,
                    style: const TextStyle(fontSize: 12, color: AppColors.text),
                    decoration: InputDecoration(
                      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: AppColors.line)),
                    ),
                    items: gates
                        .map((g) => DropdownMenuItem(
                              value: g,
                              child: Text(AppStrings.translateGate(g), overflow: TextOverflow.ellipsis),
                            ))
                        .toList(),
                    onChanged: (val) => setState(() => selectedGate = val ?? selectedGate),
                  ),
                  const SizedBox(height: 12),

                  Text(
                    AppStrings.tr('Proof Photo (Optional)', 'ஆதாரப் புகைப்படம் (விருப்பம்)'),
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _pickProofPhoto(ImageSource.camera),
                          icon: const Icon(Icons.camera_alt_outlined, size: 16),
                          label: Text(
                            AppStrings.tr('Take Photo', 'புகைப்படம் எடு'),
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _pickProofPhoto(ImageSource.gallery),
                          icon: const Icon(Icons.upload_outlined, size: 16),
                          label: Text(
                            AppStrings.tr('Upload', 'பதிவேற்று'),
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (_proofBytes != null) ...[
                    const SizedBox(height: 8),
                    Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(10),
                          child: Image.memory(
                            _proofBytes!,
                            height: 120,
                            width: double.infinity,
                            fit: BoxFit.cover,
                          ),
                        ),
                        Positioned(
                          top: 4,
                          right: 4,
                          child: IconButton.filled(
                            iconSize: 16,
                            style: IconButton.styleFrom(backgroundColor: Colors.black54),
                            onPressed: () => setState(() {
                              _proofBytes = null;
                              _proofFileName = null;
                            }),
                            icon: const Icon(Icons.close, color: Colors.white),
                          ),
                        ),
                      ],
                    ),
                    if (_proofFileName != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          _proofFileName!,
                          style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
                        ),
                      ),
                  ],
                  const SizedBox(height: 12),

                  Text(
                    AppStrings.tr('Security Notes', 'பாதுகாப்பு குறிப்புகள்'),
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF45546B)),
                  ),
                  const SizedBox(height: 5),
                  VoiceCommentField(
                    fieldId: 'unauthorized_security_notes',
                    controller: _reasonController,
                    maxLines: 3,
                    hintText: AppStrings.tr('Optional operational notes', 'விருப்ப செயல்பாட்டு குறிப்புகள்'),
                    borderRadius: 11,
                    contentPadding: const EdgeInsets.all(12),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            if (_errorMessage != null) ...[
              Text(_errorMessage!, style: const TextStyle(color: AppColors.redText, fontSize: 11)),
              const SizedBox(height: 10),
            ],

            AppButton(
              text: AppStrings.tr(
                'Record & notify Campus Supervisor',
                'பதிவு செய்து மேற்பார்வையாளருக்கு அனுப்பு',
              ),
              variant: ButtonVariant.danger,
              onPressed: _submitUnauthorizedLog,
              isLoading: _isLoading,
              icon: const Icon(Icons.warning_amber_rounded, size: 16, color: AppColors.redText),
            ),
            const SizedBox(height: 8),
            AppButton(
              text: AppStrings.tr('Cancel', 'ரத்து செய்'),
              variant: ButtonVariant.secondary,
              onPressed: widget.onBack,
            ),
          ],
        ),
      ),
    );
  }
}
