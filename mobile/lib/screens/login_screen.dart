import 'package:flutter/material.dart';
import '../config/theme.dart';
import '../services/api_service.dart';

class LoginScreen extends StatefulWidget {
  final Function(String role, String username, String fullName) onLoginSuccess;
  final VoidCallback onForgotPassword;

  const LoginScreen({
    Key? key,
    required this.onLoginSuccess,
    required this.onForgotPassword,
  }) : super(key: key);

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _mobileController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _showPassword = false;
  bool _submitting = false;
  String _error = '';

  @override
  void dispose() {
    _mobileController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    final rawInput = _mobileController.text.trim();
    final password = _passwordController.text;
    final digitsOnly = rawInput.replaceAll(RegExp(r'\D'), '');

    if (rawInput.isEmpty || password.isEmpty) {
      setState(() {
        _error = rawInput.isEmpty ? 'Mobile number is required.' : 'Password is required.';
      });
      return;
    }
    if (digitsOnly.length < 10) {
      setState(() {
        _error = 'Please enter a valid 10-digit mobile number.';
      });
      return;
    }

    final normalizedPhone = digitsOnly.substring(digitsOnly.length - 10);
    setState(() {
      _error = '';
      _submitting = true;
    });

    try {
      final data = await ApiService.login(normalizedPhone, password);
      if (!mounted) return;

      final role = (data['role'] ?? 'security').toString();
      final username = (data['username'] ?? normalizedPhone).toString();
      final fullName = (data['full_name'] ?? 'Security Officer').toString();
      widget.onLoginSuccess(role, username, fullName);
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString().replaceFirst('Exception: ', '').trim();
      setState(() {
        _error = msg.isNotEmpty
            ? msg
            : 'Incorrect mobile number or password. Please try again.';
      });
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.of(context).size.width >= 900;

    return Scaffold(
      body: Stack(
        fit: StackFit.expand,
        children: [
          // Campus Aerial Background Photo (exact match to React srm-campus-bg.jpg)
          Image.asset(
            'assets/images/srm-campus-bg.jpg',
            fit: BoxFit.cover,
            alignment: Alignment(0, isWide ? -0.16 : -0.44),
            errorBuilder: (_, __, ___) => Container(color: const Color(0xFF0D2F60)),
          ),
          // Exact Navy Gradient Overlay from index.css
          Container(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: isWide ? Alignment.centerLeft : Alignment.topCenter,
                end: isWide ? Alignment.centerRight : Alignment.bottomCenter,
                colors: isWide
                    ? const [
                        Color(0xD607162E),
                        Color(0xA80B2244),
                        Color(0x700B2244),
                      ]
                    : const [
                        Color(0xCC0D2F60),
                        Color(0xB80A1D3A),
                      ],
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: EdgeInsets.symmetric(
                  horizontal: isWide ? 40 : 18,
                  vertical: isWide ? 48 : 30,
                ),
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: isWide ? 980 : 420),
                  child: isWide
                      ? Row(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Expanded(child: _buildBrand(isWide: true)),
                            const SizedBox(width: 56),
                            SizedBox(width: 420, child: _buildCard()),
                          ],
                        )
                      : Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _buildBrand(isWide: false),
                            const SizedBox(height: 20),
                            _buildCard(),
                          ],
                        ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBrand({required bool isWide}) {
    final emblem = Container(
      width: isWide ? 72 : 64,
      height: isWide ? 72 : 64,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        boxShadow: const [
          BoxShadow(
            color: Color(0x5905142C),
            blurRadius: 22,
            offset: Offset(0, 8),
          ),
        ],
      ),
      child: Image.asset(
        'assets/images/srm-trichy-emblem.png',
        fit: BoxFit.contain,
        errorBuilder: (_, __, ___) => const Icon(Icons.shield, color: AppColors.navy, size: 34),
      ),
    );

    final textBlock = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text(
          'OFFICIAL INSTITUTION PORTAL',
          style: TextStyle(
            fontSize: 8.5,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.0,
            color: Color(0xFF5CE3A6),
          ),
        ),
        const SizedBox(height: 3),
        Text(
          'SRM GROUP OF INSTITUTIONS',
          style: TextStyle(
            fontSize: isWide ? 24 : 15,
            fontWeight: FontWeight.w800,
            letterSpacing: 0.2,
            height: 1.2,
            color: Colors.white,
            shadows: const [
              Shadow(color: Color(0x8C040F22), blurRadius: 10, offset: Offset(0, 2)),
            ],
          ),
        ),
        const SizedBox(height: 2),
        Text(
          'TRICHY',
          style: TextStyle(
            fontSize: isWide ? 14 : 9.5,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: const Color(0xFFBFDBFE),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          'Campus Secure',
          style: TextStyle(
            fontSize: isWide ? 13 : 9.5,
            fontWeight: FontWeight.w500,
            color: const Color(0xFF9BBFE8),
          ),
        ),
      ],
    );

    if (isWide) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          emblem,
          const SizedBox(height: 22),
          textBlock,
        ],
      );
    }

    return Row(
      children: [
        emblem,
        const SizedBox(width: 14),
        Expanded(child: textBlock),
      ],
    );
  }

  Widget _buildCard() {
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 20),
      decoration: BoxDecoration(
        color: const Color(0xF5FFFFFF),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: const Color(0xA6FFFFFF)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x6B040F22),
            blurRadius: 48,
            offset: Offset(0, 22),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'OFFICIAL ACCESS',
            style: TextStyle(
              color: AppColors.blue,
              fontSize: 9,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.2,
            ),
          ),
          const SizedBox(height: 7),
          const Text(
            'Sign in',
            style: TextStyle(
              color: AppColors.text,
              fontSize: 22,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 16),

          // Mobile Number
          const Text(
            'Mobile Number',
            style: TextStyle(color: Color(0xFF45546B), fontSize: 11, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          TextField(
            controller: _mobileController,
            keyboardType: TextInputType.phone,
            maxLength: 15,
            onSubmitted: (_) => _signIn(),
            style: const TextStyle(color: Color(0xFF1C2C44), fontSize: 12),
            decoration: InputDecoration(
              counterText: '',
              hintText: 'Enter 10-digit mobile number (e.g. 1234567890)',
              hintStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
              filled: true,
              fillColor: const Color(0xFFFBFCFE),
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(11),
                borderSide: const BorderSide(color: Color(0xFFDBE2EB)),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(11),
                borderSide: const BorderSide(color: Color(0xFF6D9AE8), width: 1.5),
              ),
            ),
          ),
          const SizedBox(height: 13),

          // Password
          const Text(
            'Password',
            style: TextStyle(color: Color(0xFF45546B), fontSize: 11, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          TextField(
            controller: _passwordController,
            obscureText: !_showPassword,
            onSubmitted: (_) => _signIn(),
            style: const TextStyle(color: Color(0xFF1C2C44), fontSize: 12),
            decoration: InputDecoration(
              hintText: 'Enter password',
              hintStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
              filled: true,
              fillColor: const Color(0xFFFBFCFE),
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(11),
                borderSide: const BorderSide(color: Color(0xFFDBE2EB)),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(11),
                borderSide: const BorderSide(color: Color(0xFF6D9AE8), width: 1.5),
              ),
              suffixIcon: IconButton(
                onPressed: () => setState(() => _showPassword = !_showPassword),
                icon: Icon(
                  _showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                  size: 18,
                  color: const Color(0xFF728198),
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),

          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: widget.onForgotPassword,
              style: TextButton.styleFrom(
                padding: EdgeInsets.zero,
                minimumSize: const Size(0, 28),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text(
                'Forgot password?',
                style: TextStyle(
                  color: AppColors.blue,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),

          if (_error.isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF1F2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFF0C7CA)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.warning_amber_rounded, size: 15, color: Color(0xFFB52A35)),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      _error,
                      style: const TextStyle(color: Color(0xFFB52A35), fontSize: 11, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),
          ],

          const SizedBox(height: 14),
          InkWell(
            onTap: _submitting ? null : _signIn,
            borderRadius: BorderRadius.circular(13),
            child: Container(
              height: 46,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: _submitting
                      ? const [Color(0xFF93B4F7), Color(0xFF7B9DD6)]
                      : const [Color(0xFF2B6EF1), Color(0xFF174CA9)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(13),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x2E2563EB),
                    blurRadius: 18,
                    offset: Offset(0, 8),
                  ),
                ],
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    _submitting ? 'Signing in...' : 'Sign in securely',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(width: 6),
                  const Icon(Icons.chevron_right, size: 17, color: Colors.white),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
