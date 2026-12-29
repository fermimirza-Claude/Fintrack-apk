import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme, DarkTheme, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { openExpoDb } from './src/db/expoDb';
import { migrate } from './src/db/migrations';
import { Repo } from './src/db/repo';
import { setIdGenerator } from './src/db/types';
import { AppProvider, readSettings, useApp, type AppSettings } from './src/state/AppContext';
import { syncReminders } from './src/services/notifications';
import { uuid } from './src/services/platform';
import { processPending, syncCaptureConfig } from './src/services/notifCapture';
import { runAutoBackup } from './src/services/autoBackup';
import { backupFolder } from './src/services/files';
import { onboardingStep } from './src/services/onboarding';
import { Onboarding } from './src/screens/Onboarding';
import { PrivacyScreen } from './src/screens/PrivacyScreen';
import { RecapScreen } from './src/screens/RecapScreen';
import { DebtScreen } from './src/screens/DebtScreen';
import { GoalsScreen } from './src/screens/GoalsScreen';
import { bestHeard } from './src/services/quickEntry';
import { syncPanel, updateSnapshot } from './src/services/panel';
import NotifListener from './modules/notif-listener';
import { light } from './src/ui/theme';
import type { RootStackParamList, TabParamList } from './src/navigation/types';

import DashboardScreen from './src/screens/DashboardScreen';
import TransactionsScreen, { TxFilteredScreen } from './src/screens/TransactionsScreen';
import TxFormScreen from './src/screens/TxFormScreen';
import BudgetScreen from './src/screens/BudgetScreen';
import ReportsScreen from './src/screens/ReportsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { AccountFormScreen, AccountsScreen } from './src/screens/AccountsScreens';
import { CategoriesScreen, CategoryFormScreen } from './src/screens/CategoriesScreens';
import { RecurringFormScreen, RecurringScreen } from './src/screens/RecurringScreens';
import { NotifCaptureScreen } from './src/screens/NotifScreens';
import { BackupScreen, ImportCsvScreen } from './src/screens/BackupScreens';
import { LockScreen, ProfileScreen, SecurityScreen } from './src/screens/SecurityScreens';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const RELOCK_AFTER_MS = 30_000;

function Tabs() {
  const { colors: c } = useApp();
  const insets = useSafeAreaInsets();
  const icons: Record<keyof TabParamList, [string, string]> = {
    Dashboard: ['home', 'home-outline'],
    Transactions: ['list', 'list-outline'],
    Budget: ['pie-chart', 'pie-chart-outline'],
    Reports: ['bar-chart', 'bar-chart-outline'],
    Settings: ['settings', 'settings-outline'],
  };
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: c.bg },
        headerShadowVisible: false,
        headerTitleStyle: { color: c.text, fontWeight: '700' },
        tabBarActiveTintColor: c.mode === 'dark' ? c.accent : c.primary,
        tabBarInactiveTintColor: c.textFaint,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, height: 60 + insets.bottom, paddingBottom: 8 + insets.bottom, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons name={(focused ? icons[route.name][0] : icons[route.name][1]) as any} size={size - 2} color={color} />
        ),
        animation: 'shift',
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ headerShown: false, title: 'Dashboard' }} />
      <Tab.Screen name="Transactions" component={TransactionsScreen} options={{ title: 'Transaksi' }} />
      <Tab.Screen name="Budget" component={BudgetScreen} options={{ title: 'Anggaran' }} />
      <Tab.Screen name="Reports" component={ReportsScreen} options={{ title: 'Laporan' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Pengaturan' }} />
    </Tab.Navigator>
  );
}

function Root({ firstStep }: { firstStep: number | null }) {
  const { colors: c, repo, settings, dataVersion, notifyDataChanged, setVoiceDraft } = useApp();
  const navRef = useNavigationContainerRef<RootStackParamList>();
  const [locked, setLocked] = useState(settings.lockEnabled);
  const bgAt = useRef<number | null>(null);
  const [welcome, setWelcome] = useState(firstStep);
  const openNext = useRef<'restore' | undefined>(undefined);

  // Notifications captured in the background become transactions when the app is opened.
  const importNotifications = useCallback(async () => {
    try {
      await syncCaptureConfig(repo, NotifListener);
      const r = await processPending(repo, NotifListener);
      await syncPanel(repo, NotifListener);
      await syncCaptureConfig(repo, NotifListener); // new recipients and answers for the next question
      await NotifListener?.clearAsks(); // still open ones are asked on the dashboard
      if (r.recorded + r.review + (r.answered ?? 0) > 0) notifyDataChanged();
    } catch (e) {
      console.warn('importNotifications failed', e);
    }
  }, [repo, notifyDataChanged]);
  const backUp = useCallback(async () => {
    if ((await runAutoBackup(repo, backupFolder)) !== 'skipped') notifyDataChanged();
  }, [repo, notifyDataChanged]);
  // Text from the microphone button is shown on the dashboard, never recorded unseen.
  const showVoiceDraft = useCallback(async () => {
    try {
      const heard = (await NotifListener?.takeVoiceDraft()) ?? [];
      if (!heard.length) return;
      setVoiceDraft(await bestHeard(repo, heard));
      if (navRef.isReady()) navRef.navigate('Tabs', { screen: 'Dashboard' });
    } catch (e) {
      console.warn('showVoiceDraft failed', e);
    }
  }, [repo, navRef, setVoiceDraft]);
  useEffect(() => { showVoiceDraft(); importNotifications().then(backUp); }, [showVoiceDraft, importNotifications, backUp]);
  // Numbers for the evening summary, which is shown while the app is closed.
  useEffect(() => { updateSnapshot(repo, NotifListener, settings.lockEnabled).catch(() => undefined); }, [repo, dataVersion, settings.lockEnabled]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (s) => {
      if (s === 'background') bgAt.current = Date.now();
      if (s === 'active') {
        if (settings.lockEnabled && bgAt.current && Date.now() - bgAt.current > RELOCK_AFTER_MS) setLocked(true);
        bgAt.current = null;
        await showVoiceDraft();
        // A new day may have started while the app was in the background.
        const created = await repo.materializeDue().catch(() => 0);
        if (created > 0) { notifyDataChanged(); syncReminders(repo); }
        await importNotifications();
        await backUp();
      }
    });
    return () => sub.remove();
  }, [settings.lockEnabled, repo, notifyDataChanged, importNotifications, showVoiceDraft, backUp]);

  const navTheme = c.mode === 'dark'
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.accent } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.primary } };

  if (welcome !== null) {
    return (
      <View style={{ flex: 1 }}>
        <StatusBar style={c.mode === 'dark' ? 'light' : 'dark'} />
        <Onboarding initialStep={welcome} onDone={(next) => { openNext.current = next; setWelcome(null); importNotifications(); }} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
    <NavigationContainer ref={navRef} theme={navTheme} onReady={() => { if (openNext.current === 'restore') { openNext.current = undefined; navRef.navigate('Backup'); } }}>
      <StatusBar style={c.mode === 'dark' ? 'light' : 'dark'} />
      <Stack.Navigator screenOptions={{
        headerStyle: { backgroundColor: c.bg }, headerShadowVisible: false, headerTintColor: c.text,
        headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right',
      }}>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
        <Stack.Screen name="TxForm" component={TxFormScreen} options={{ title: 'Transaksi', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="TxFiltered" component={TxFilteredScreen} options={({ route }) => ({ title: route.params.title })} />
        <Stack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Akun' }} />
        <Stack.Screen name="AccountForm" component={AccountFormScreen} options={{ title: 'Akun' }} />
        <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: 'Kategori' }} />
        <Stack.Screen name="CategoryForm" component={CategoryFormScreen} options={{ title: 'Kategori' }} />
        <Stack.Screen name="Recurring" component={RecurringScreen} options={{ title: 'Transaksi berulang' }} />
        <Stack.Screen name="RecurringForm" component={RecurringFormScreen} options={{ title: 'Transaksi berulang' }} />
        <Stack.Screen name="Debts" component={DebtScreen} options={{ title: 'Utang & patungan' }} />
        <Stack.Screen name="Goals" component={GoalsScreen} options={{ title: 'Target tabungan' }} />
        <Stack.Screen name="NotifCapture" component={NotifCaptureScreen} options={{ title: 'Catat otomatis' }} />
        <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Backup & data' }} />
        <Stack.Screen name="Recap" component={RecapScreen} options={{ title: 'Rekap bulanan' }} />
        <Stack.Screen name="Privacy" component={PrivacyScreen} options={{ title: 'Privasi' }} />
        <Stack.Screen name="ImportCsv" component={ImportCsvScreen} options={{ title: 'Impor CSV' }} />
        <Stack.Screen name="Security" component={SecurityScreen} options={{ title: 'PIN & biometrik' }} />
        <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profil' }} />
      </Stack.Navigator>
    </NavigationContainer>
      {locked && settings.lockEnabled ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <LockScreen repo={repo} colors={c} biometric={settings.biometricEnabled} onUnlock={() => setLocked(false)} />
        </View>
      ) : null}
    </View>
  );
}

export default function App() {
  const [boot, setBoot] = useState<{ repo: Repo; settings: AppSettings; firstStep: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setIdGenerator(uuid);
        const db = await openExpoDb();
        await migrate(db);
        const repo = new Repo(db);
        await repo.ensureSeed();
        await repo.materializeDue();
        const settings = await readSettings(repo);
        setBoot({ repo, settings, firstStep: await onboardingStep(repo) });
        syncReminders(repo);
      } catch (e: any) {
        setError(e?.message ?? String(e));
      }
    })();
  }, []);

  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: light.bg }}>
        <Text style={{ fontSize: 18, fontWeight: '700', color: light.text }}>Gagal membuka database</Text>
        <Text style={{ marginTop: 8, color: light.textMuted, textAlign: 'center' }}>{error}</Text>
      </View>
    );
  }
  if (!boot) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B1F3A' }}>
        <Text style={{ color: '#FFF', fontSize: 26, fontWeight: '800', letterSpacing: -0.5 }}>FinTrack</Text>
        <ActivityIndicator color="#5EE6E0" style={{ marginTop: 16 }} />
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <AppProvider repo={boot.repo} initialSettings={boot.settings}>
        <Root firstStep={boot.firstStep} />
      </AppProvider>
    </SafeAreaProvider>
  );
}
