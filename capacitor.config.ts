import type { CapacitorConfig } from '@capacitor/cli';

const allowCleartext = process.env.CAPACITOR_CLEARTEXT === 'true';

const config: CapacitorConfig = {
  appId: 'com.srmtrichy.campussecure',
  appName: 'Campus Secure',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    ...(allowCleartext ? { cleartext: true } : {}),
  },
};

export default config;
