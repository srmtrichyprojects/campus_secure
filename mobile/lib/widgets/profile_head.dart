import 'package:flutter/material.dart';
import '../config/theme.dart';

class ProfileHead extends StatelessWidget {
  final String role;
  final String fullName;
  final String? institutionName;
  final VoidCallback onProfileTap;
  final VoidCallback? onAlertsTap;

  const ProfileHead({
    Key? key,
    required this.role,
    required this.fullName,
    this.institutionName,
    required this.onProfileTap,
    this.onAlertsTap,
  }) : super(key: key);

  String _initials() {
    final trimmed = fullName.trim();
    if (trimmed.isEmpty) return role == 'supervisor' ? 'CS' : 'SG';
    final parts = trimmed.split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    final chars = parts.map((w) => w[0]).join().toUpperCase();
    return chars.length >= 2 ? chars.substring(0, 2) : chars;
  }

  String _scopeText() {
    final inst = (institutionName != null && institutionName!.trim().isNotEmpty)
        ? institutionName!.trim()
        : 'SRM Group of Institutions, Trichy';
    if (role == 'security') return 'Main Gate · $inst';
    if (role == 'warden') return 'Bharathi Hostel · $inst';
    return inst;
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        InkWell(
          onTap: onProfileTap,
          borderRadius: BorderRadius.circular(15),
          child: Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF2D72E6), Color(0xFF153C72)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(15),
            ),
            alignment: Alignment.center,
            child: Text(
              _initials(),
              style: const TextStyle(
                color: Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                fullName.trim().isNotEmpty ? fullName.trim() : 'Security Officer',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: AppColors.text,
                  fontSize: 18,
                  fontWeight: FontWeight.w800,
                  height: 1.2,
                ),
              ),
              const SizedBox(height: 3),
              Row(
                children: [
                  const Icon(Icons.location_on_outlined, size: 12, color: AppColors.textMuted),
                  const SizedBox(width: 3),
                  Expanded(
                    child: Text(
                      _scopeText(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.textMuted,
                        fontSize: 10,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (onAlertsTap != null)
          InkWell(
            onTap: onAlertsTap,
            borderRadius: BorderRadius.circular(12),
            child: Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.line),
              ),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  const Icon(Icons.notifications_none_rounded, size: 19, color: AppColors.text),
                  Positioned(
                    top: 7,
                    right: 8,
                    child: Container(
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: const Color(0xFFE23A46),
                        shape: BoxShape.circle,
                        border: Border.all(color: Colors.white, width: 1.2),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
