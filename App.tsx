import React, { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppState, StatusBar } from 'react-native';
import { deactivateKeepAwake, ExpoKeepAwakeTag } from 'expo-keep-awake';
import RootNavigator from './src/navigation/RootNavigator';
import { UserProvider } from './src/context/UserContext';
import SessionExpiredModal from './src/components/modals/SessionExpiredModal';
import KeyboardInsetView from './src/components/common/KeyboardInsetView';
import { useStatusBarStyle, useThemeColors } from './src/styles/theme';

/**
 * Lets the phone go to sleep while the app is open. Expo's dev tools keep the screen awake in
 * development builds (tag ExpoKeepAwakeTag): that lock is released here so the device follows its own
 * screen timeout / power saving. Only a live session keeps the screen on (LiveSessionScreen, own tag).
 */
const useAllowDeviceSleep = () => {
  useEffect(() => {
    const release = () => {
      deactivateKeepAwake(ExpoKeepAwakeTag).catch(() => {});
    };
    // After the dev tools' own effect (it runs once the root is mounted).
    const timer = setTimeout(release, 1000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') release();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
};

const App = () => {
  useAllowDeviceSleep();
  const statusBarStyle = useStatusBarStyle();
  // The app draws edge to edge: this is what shows behind the system navigation bar, so it must
  // follow the theme (it stayed white in dark mode on phones with a translucent bar).
  const themeColors = useThemeColors();
  return (
    <UserProvider>
      <SafeAreaProvider style={{ backgroundColor: themeColors.surface }}>
        <StatusBar barStyle={statusBarStyle} />
        <KeyboardInsetView>
          <RootNavigator />
        </KeyboardInsetView>
        <SessionExpiredModal />
      </SafeAreaProvider>
    </UserProvider>
  );
};

export default App;
