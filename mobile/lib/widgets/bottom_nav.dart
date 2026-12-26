import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../l10n/app_strings.dart';
import '../services/language_service.dart';

class BottomNavItem {
  final String id;
  final String label;
  final IconData icon;
  final int badgeCount;

  BottomNavItem({
    required this.id,
    required this.label,
    required this.icon,
    this.badgeCount = 0,
  });
}

class AppBottomNav extends StatelessWidget {
  final String role;
  final String activeScreen;
  final Function(String) onSelect;
  final int alertCount;

  const AppBottomNav({
    Key? key,
    required this.role,
    required this.activeScreen,
    required this.onSelect,
    this.alertCount = 0,
  }) : super(key: key);

  List<BottomNavItem> _getMenuItems() {
    switch (role) {
      case 'security':
      case 'warden':
        return [
          BottomNavItem(id: 'home', label: 'Overview', icon: Icons.shield_outlined),
          BottomNavItem(id: 'scan', label: 'Scan', icon: Icons.center_focus_strong_outlined),
          BottomNavItem(id: 'alerts', label: 'Alerts', icon: Icons.notifications_none_rounded, badgeCount: alertCount),
        ];
      case 'staff':
        return [
          BottomNavItem(id: 'home', label: 'Overview', icon: Icons.badge_outlined),
          BottomNavItem(id: 'scan', label: 'Identify', icon: Icons.center_focus_strong_outlined),
          BottomNavItem(id: 'logs', label: 'Entries', icon: Icons.history),
          BottomNavItem(id: 'alerts', label: 'Alerts', icon: Icons.notifications_none_rounded, badgeCount: alertCount),
        ];
      case 'supervisor':
        return [
          BottomNavItem(id: 'home', label: 'Overview', icon: Icons.shield_outlined),
          BottomNavItem(id: 'assignments', label: 'Security', icon: Icons.manage_accounts_outlined),
          BottomNavItem(id: 'scan', label: 'Scan', icon: Icons.center_focus_strong_outlined),
          BottomNavItem(id: 'audit', label: 'Records', icon: Icons.history),
          BottomNavItem(id: 'alerts', label: 'Alerts', icon: Icons.notifications_none_rounded, badgeCount: alertCount),
        ];
      case 'access':
      case 'access-supervisor':
        return [
          BottomNavItem(id: 'visitor-pass', label: 'Passes', icon: Icons.confirmation_number_outlined),
          BottomNavItem(id: 'pass-records', label: 'Records', icon: Icons.receipt_long_outlined),
          BottomNavItem(id: 'access-notifications', label: 'Alerts', icon: Icons.notifications_none),
          BottomNavItem(id: 'profile', label: 'Profile', icon: Icons.person_outline),
        ];
      default:
        return [
          BottomNavItem(id: 'home', label: 'Overview', icon: Icons.shield_outlined),
          BottomNavItem(id: 'scan', label: 'Scan', icon: Icons.center_focus_strong_outlined),
          BottomNavItem(id: 'alerts', label: 'Alerts', icon: Icons.notifications_none_rounded, badgeCount: alertCount),
        ];
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: LanguageService.instance,
      builder: (context, _) {
        final items = _getMenuItems();

        return Container(
          decoration: BoxDecoration(
            color: Colors.white.withOpacity(0.98),
            border: const Border(top: BorderSide(color: AppColors.line, width: 1)),
            boxShadow: [
              BoxShadow(
                color: const Color(0xFF0F172A).withOpacity(0.06),
                blurRadius: 20,
                offset: const Offset(0, -6),
              ),
            ],
          ),
          child: SafeArea(
            top: false,
            child: Container(
              height: 70,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(
                children: items.map((item) {
                  final isActive = activeScreen == item.id;
                  final color = isActive ? AppColors.blue : const Color(0xFF8A97A8);
                  final label = AppStrings.translateNavLabel(role, item.id, item.label);

                  return Expanded(
                    child: InkWell(
                      onTap: () => onSelect(item.id),
                      borderRadius: BorderRadius.circular(10),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Stack(
                            clipBehavior: Clip.none,
                            children: [
                              Icon(item.icon, size: 21, color: color),
                              if (item.id == 'alerts' && item.badgeCount > 0)
                                Positioned(
                                  top: -4,
                                  right: -9,
                                  child: Container(
                                    constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                                    padding: const EdgeInsets.symmetric(horizontal: 4),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFCB3340),
                                      borderRadius: BorderRadius.circular(99),
                                      border: Border.all(color: Colors.white, width: 1.5),
                                    ),
                                    alignment: Alignment.center,
                                    child: Text(
                                      item.badgeCount > 99 ? '99+' : '${item.badgeCount}',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 8,
                                        fontWeight: FontWeight.w800,
                                        height: 1,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: color,
                              fontSize: 10,
                              fontWeight: isActive ? FontWeight.w700 : FontWeight.w500,
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
          ),
        );
      },
    );
  }
}
