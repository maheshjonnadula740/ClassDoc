import { StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { ALLOWED_SECTION_SLUGS, APP_NAME } from '@classhub/shared';
import type { SectionSlug } from '@classhub/types';

export default function HomeScreen() {
  const sections: readonly SectionSlug[] = ALLOWED_SECTION_SLUGS;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{APP_NAME}</Text>
      <Text style={styles.subtitle}>
        Android foundation shell. Sections: {sections.join(', ').toUpperCase()}
      </Text>
      <StatusBar style="light" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    color: '#fafafa',
    fontSize: 28,
    fontWeight: '600',
    marginBottom: 8,
  },
  subtitle: {
    color: '#a3a3a3',
    fontSize: 14,
    textAlign: 'center',
  },
});
