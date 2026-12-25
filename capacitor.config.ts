import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.srmtrichy.campussecure',
  appName: 'Campus Secure',
  webDir: 'dist',
  server: {
    url: 'https://campus-secure.vercel.app',
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: ['campus-secure.vercel.app', '*.vercel.app'],
  },
};

export default config;
