import { MaterialIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, loadedFontFaces } from '../../src/theme/tokens';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 8);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceMuted,
        tabBarStyle: {
          backgroundColor: colors.surfaceContainerLowest,
          borderTopColor: colors.outlineVariant,
          borderTopWidth: 1,
          height: 58 + bottomPadding,
          paddingTop: 6,
          paddingBottom: bottomPadding,
        },
        tabBarLabelStyle: {
          fontFamily: loadedFontFaces.bodySemiBold,
          fontSize: 12,
          letterSpacing: 0.2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Sesiones',
          tabBarIcon: ({ focused }) => (
            <MaterialIcons
              name="terminal"
              size={22}
              color={focused ? colors.primary : colors.onSurfaceMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="repos"
        options={{
          title: 'Repos',
          tabBarIcon: ({ focused }) => (
            <MaterialIcons
              name="code"
              size={22}
              color={focused ? colors.primary : colors.onSurfaceMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Ajustes',
          tabBarIcon: ({ focused }) => (
            <MaterialIcons
              name="tune"
              size={22}
              color={focused ? colors.primary : colors.onSurfaceMuted}
            />
          ),
        }}
      />
    </Tabs>
  );
}
