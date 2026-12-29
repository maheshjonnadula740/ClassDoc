import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'ClassHub',
  slug: 'classhub',
  scheme: 'classhub',
  version: '0.1.0',
  orientation: 'portrait',
  android: {
    package: 'in.classhub.app',
  },
  plugins: ['expo-router'],
};

export default config;
