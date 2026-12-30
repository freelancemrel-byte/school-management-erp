import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from './auth';
import { Loading, PrimaryButton, styles as shared } from './components';
import type { RootStackParamList, TabParamList } from './routes';
import AnnouncementsScreen from './screens/AnnouncementsScreen';
import AttendanceScreen from './screens/AttendanceScreen';
import FeesScreen from './screens/FeesScreen';
import HomeScreen from './screens/HomeScreen';
import HomeworkScreen from './screens/HomeworkScreen';
import LeaveRequestScreen from './screens/LeaveRequestScreen';
import LoginScreen from './screens/LoginScreen';
import NotificationsScreen from './screens/NotificationsScreen';
import ProfileScreen from './screens/ProfileScreen';
import ResultsScreen from './screens/ResultsScreen';
import TimetableScreen from './screens/TimetableScreen';
import { colors, spacing } from './theme';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<TabParamList>();

const TAB_ICONS: Record<keyof TabParamList, string> = {
  Home: '⌂',
  Attendance: '✓',
  Timetable: '◷',
  Homework: '✎',
  Notifications: '🔔',
};

function HomeTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: '#ffffff',
        tabBarActiveTintColor: colors.primary,
        tabBarIcon: ({ color, size }) => (
          <Text style={{ color, fontSize: size - 4 }}>{TAB_ICONS[route.name]}</Text>
        ),
      })}
    >
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: 'Greenwood School' }} />
      <Tabs.Screen name="Attendance" component={AttendanceScreen} />
      <Tabs.Screen name="Timetable" component={TimetableScreen} />
      <Tabs.Screen name="Homework" component={HomeworkScreen} />
      <Tabs.Screen name="Notifications" component={NotificationsScreen} />
    </Tabs.Navigator>
  );
}

function LockScreen() {
  const { unlock, logout } = useAuth();
  useEffect(() => { void unlock(); }, [unlock]);
  return (
    <View style={styles.lock}>
      <Text style={styles.lockTitle}>Greenwood School is locked</Text>
      <Text style={shared.muted}>Unlock with biometrics to continue.</Text>
      <PrimaryButton title="Unlock" onPress={() => void unlock()} />
      <PrimaryButton title="Sign out instead" danger onPress={() => void logout()} />
    </View>
  );
}

export default function RootNavigator() {
  const { user, restoring, locked } = useAuth();

  if (restoring) {
    return (
      <View style={styles.lock}>
        <Loading label="Restoring your session…" />
      </View>
    );
  }
  if (user && locked) return <LockScreen />;
  if (!user) return <LoginScreen />;

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.primary },
          headerTintColor: '#ffffff',
        }}
      >
        <Stack.Screen name="Tabs" component={HomeTabs} options={{ headerShown: false }} />
        <Stack.Screen name="Results" component={ResultsScreen} />
        <Stack.Screen name="Fees" component={FeesScreen} />
        <Stack.Screen name="Announcements" component={AnnouncementsScreen} />
        <Stack.Screen name="LeaveRequest" component={LeaveRequestScreen} options={{ title: 'Leave request' }} />
        <Stack.Screen name="Profile" component={ProfileScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  lock: {
    flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center',
    padding: spacing.lg, gap: spacing.md,
  },
  lockTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
});
