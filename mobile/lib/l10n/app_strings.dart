import '../services/language_service.dart';

class AppStrings {
  static bool get _isTamil => LanguageService.instance.isTamil;

  static String tr(String en, String ta) => _isTamil ? ta : en;

  static String translateRole(String role) {
    if (!_isTamil) {
      if (role == 'security') return 'Campus Security Personnel';
      if (role == 'supervisor') return 'Campus Security Supervisor';
      if (role == 'access' || role == 'access-supervisor') return 'Access & Visitor Supervisor';
      if (role == 'staff') return 'Faculty Member';
      if (role == 'admin') return 'System Administrator';
      if (role == 'cso') return 'Chief Security Officer';
      if (role == 'manager') return 'Institute General Manager';
      return role.toUpperCase();
    }
    switch (role) {
      case 'security':
        return 'வளாக பாதுகாப்புப் பணியாளர்';
      case 'supervisor':
        return 'வளாக பாதுகாப்பு மேற்பார்வையாளர்';
      default:
        return role.toUpperCase();
    }
  }

  static String translatePersonType(String type) {
    if (!_isTamil) return type;
    switch (type) {
      case 'All':
        return 'அனைத்தும்';
      case 'Student':
        return 'மாணவர்';
      case 'Staff':
        return 'பணியாளர்';
      case 'Visitor':
        return 'பார்வையாளர்';
      case 'Unauthorized':
        return 'அனுமதியற்றவர்';
      default:
        return type;
    }
  }

  static String translateReviewStatus(String status) {
    if (!_isTamil) return status;
    switch (status) {
      case 'Verified':
        return 'சரிபார்க்கப்பட்டது';
      case 'Authorised':
        return 'அங்கீகரிக்கப்பட்டது';
      case 'Pending Verification':
        return 'சரிபார்ப்பு நிலுவையில்';
      case 'Unauthorised':
        return 'அனுமதியற்றது';
      case 'Revoked':
        return 'ரத்து செய்யப்பட்டது';
      default:
        return status;
    }
  }

  static String translateGate(String gate) {
    if (!_isTamil) return gate;
    switch (gate) {
      case 'Gate 1 Main Entrance':
        return 'வாயில் 1 முதன்மை நுழைவு';
      case 'Gate 2 Hospital Entrance':
        return 'வாயில் 2 மருத்துவமனை நுழைவு';
      case 'Hostel Gate North':
        return 'வடக்கு விடுதி வாயில்';
      case 'Library & Admin Gate':
        return 'நூலகம் & நிர்வாக வாயில்';
      default:
        return gate;
    }
  }

  static String translateNavLabel(String role, String id, String fallback) {
    if (!_isTamil) return fallback;
    if (role == 'security') {
      switch (id) {
        case 'home':
          return 'முகப்பு';
        case 'scan':
          return 'அடையாளம்';
        case 'logs':
          return 'பதிவுகள்';
        case 'profile':
          return 'சுயவிவரம்';
      }
    } else if (role == 'supervisor') {
      switch (id) {
        case 'home':
          return 'மேற்பார்வை';
        case 'assignments':
          return 'காவலர்கள்';
        case 'audit':
          return 'தணிக்கை';
        case 'profile':
          return 'சுயவிவரம்';
      }
    }
    return fallback;
  }

  static String translateResidence(String residence) {
    if (!_isTamil) return residence;
    switch (residence) {
      case 'Hostel':
        return 'விடுதி';
      case 'Day Scholar':
        return 'பகல் மாணவர்';
      default:
        return residence;
    }
  }

  static String translateYear(String formattedYear) {
    if (!_isTamil) return formattedYear;
    if (formattedYear.startsWith('Year ')) {
      return formattedYear.replaceFirst('Year ', 'ஆண்டு ');
    }
    if (formattedYear.endsWith(' Year')) {
      return formattedYear.replaceFirst(' Year', ' ஆண்டு');
    }
    return formattedYear;
  }
}
