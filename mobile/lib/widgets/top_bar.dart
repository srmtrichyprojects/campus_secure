import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/language_service.dart';

class TopBar extends StatelessWidget implements PreferredSizeWidget {
  final String title;
  final String? subtitle;
  final VoidCallback? onBack;
  final Widget? action;
  final bool collegeBrand;
  final bool showLanguageSwitcher;

  const TopBar({
    Key? key,
    required this.title,
    this.subtitle,
    this.onBack,
    this.action,
    this.collegeBrand = true,
    this.showLanguageSwitcher = true,
  }) : super(key: key);

  @override
  Size get preferredSize => Size.fromHeight(collegeBrand && onBack == null ? 80.0 : 70.0);

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: LanguageService.instance,
      builder: (context, _) {
        final showLang = showLanguageSwitcher && LanguageService.instance.isBilingualPortal;
        final isBranded = collegeBrand && onBack == null;

        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(bottom: BorderSide(color: AppColors.line, width: 1)),
          ),
          child: SafeArea(
            bottom: false,
            child: Row(
              children: [
                if (onBack != null)
                  Container(
                    width: 38,
                    height: 38,
                    margin: const EdgeInsets.only(right: 11),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(11),
                      border: Border.all(color: AppColors.line),
                    ),
                    child: IconButton(
                      padding: EdgeInsets.zero,
                      icon: const Icon(Icons.arrow_back, size: 20, color: AppColors.text),
                      onPressed: onBack,
                    ),
                  )
                else
                  Container(
                    width: isBranded ? 44 : 38,
                    height: isBranded ? 44 : 38,
                    margin: const EdgeInsets.only(right: 12),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(isBranded ? 12 : 10),
                      boxShadow: [
                        BoxShadow(
                          color: const Color(0xFF123466).withOpacity(0.08),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ],
                    ),
                    padding: const EdgeInsets.all(2),
                    child: Image.asset(
                      'assets/images/srm-trichy-emblem.png',
                      fit: BoxFit.contain,
                      errorBuilder: (_, __, ___) => const Icon(Icons.shield, color: AppColors.navy),
                    ),
                  ),
                Expanded(
                  child: isBranded
                      ? Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              AppStrings.tr('SRM GROUP OF INSTITUTIONS', 'எஸ்.ஆர்.எம் கல்வி நிறுவனக் குழுமம்'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: AppColors.navy,
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.3,
                                height: 1.2,
                              ),
                            ),
                            Text(
                              AppStrings.tr('TRICHY', 'திருச்சி'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Color(0xFF1D4ED8),
                                fontSize: 8.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.5,
                                height: 1.25,
                              ),
                            ),
                            if (subtitle != null) ...[
                              const SizedBox(height: 2),
                              Text(
                                subtitle!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.textMuted,
                                  fontSize: 8.5,
                                  fontWeight: FontWeight.w600,
                                  height: 1.2,
                                ),
                              ),
                            ],
                          ],
                        )
                      : Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: AppColors.text,
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                letterSpacing: -0.25,
                                height: 1.2,
                              ),
                            ),
                            if (subtitle != null)
                              Text(
                                subtitle!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.textMuted,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                          ],
                        ),
                ),
                if (showLang) ...[
                  const SizedBox(width: 6),
                  const _LanguageSwitcherPill(),
                ],
                if (action != null) ...[
                  const SizedBox(width: 6),
                  action!,
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}

class _LanguageSwitcherPill extends StatelessWidget {
  const _LanguageSwitcherPill();

  @override
  Widget build(BuildContext context) {
    final service = LanguageService.instance;
    final current = service.preferredLanguage;

    return Container(
      key: const ValueKey('portal_language_switcher'),
      height: 28,
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: const Color(0xFFF3F6FA),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.line),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _langOption(
            key: const ValueKey('lang_option_en'),
            label: 'EN',
            tooltip: 'English',
            selected: current == AppLanguage.english,
            onTap: () => service.setLanguage(AppLanguage.english),
          ),
          _langOption(
            key: const ValueKey('lang_option_ta'),
            label: 'தமிழ்',
            tooltip: 'தமிழ் (Tamil)',
            selected: current == AppLanguage.tamil,
            onTap: () => service.setLanguage(AppLanguage.tamil),
          ),
        ],
      ),
    );
  }

  Widget _langOption({
    required Key key,
    required String label,
    required String tooltip,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        key: key,
        onTap: onTap,
        borderRadius: BorderRadius.circular(6),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(
            color: selected ? AppColors.navy : Colors.transparent,
            borderRadius: BorderRadius.circular(6),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 9.5,
              fontWeight: FontWeight.w700,
              color: selected ? Colors.white : AppColors.textMuted,
            ),
          ),
        ),
      ),
    );
  }
}
