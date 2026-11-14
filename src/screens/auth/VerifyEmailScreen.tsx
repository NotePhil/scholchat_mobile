import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { FontAwesome5 } from '@expo/vector-icons';
import { userService } from '../../services/api';
import { translate, useT } from '../../i18n';
import { ThemeColors, useStatusBarStyle, useThemeColors } from '../../styles/theme';

/**
 * Enterprise-grade VerifyEmail screen informing the newly registered user
 * to activate their account via the email link, matching Scholchat Web design.
 */
const VerifyEmailScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { t } = useT();
  const colors = useThemeColors();
  const statusBarStyle = useStatusBarStyle();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const email: string | undefined = route.params?.email;
  const userType: string | undefined = route.params?.userType;

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [isError, setIsError] = useState(false);

  const topPadding = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);

  const handleResend = async () => {
    if (!email || userType === 'Professeur') return;
    setSending(true);
    setFeedback('');
    setIsError(false);
    try {
      await userService.resendActivationEmail(email);
      setFeedback(translate('auth.verifyEmail.resent'));
    } catch (err) {
      setIsError(true);
      setFeedback(err instanceof Error ? err.message : translate('auth.verifyEmail.resendFailed'));
    } finally {
      setSending(false);
    }
  };

  const handleGoToLogin = () => {
    try {
      navigation.reset({
        index: 0,
        routes: [{ name: 'App' }],
      });
      return;
    } catch {
      // Fallback if reset is not supported
    }

    try {
      navigation.navigate('App', { screen: 'Login' });
      return;
    } catch {
      // Fallback
    }

    try {
      navigation.navigate('Login');
      return;
    } catch {
      navigation.goBack();
    }
  };

  return (
    <View style={[styles.safeArea, { paddingTop: topPadding }]}>
      <StatusBar barStyle={statusBarStyle} backgroundColor={colors.background} />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <View style={styles.iconBadge}>
            <FontAwesome5 name="envelope-open-text" size={36} color={colors.infoDark} />
          </View>

          <Text style={styles.title}>{t('auth.verifyEmail.title')}</Text>

          <Text style={styles.subtitle}>
            {t('auth.verifyEmail.sentTo')}
          </Text>

          <View style={styles.emailChip}>
            <Text style={styles.emailText}>{email || t('auth.verifyEmail.yourAddress')}</Text>
          </View>

          <Text style={styles.instructions}>
            {userType === 'Professeur'
              ? t('auth.verifyEmail.teacherInstructions')
              : t('auth.verifyEmail.instructions')}
          </Text>

          {feedback ? (
            <View style={[styles.feedbackBox, isError ? styles.feedbackBoxError : styles.feedbackBoxSuccess]}>
              <FontAwesome5
                name={isError ? 'exclamation-circle' : 'check-circle'}
                size={14}
                color={isError ? colors.dangerText : colors.successText}
              />
              <Text style={[styles.feedbackText, isError ? styles.feedbackTextError : styles.feedbackTextSuccess]}>
                {feedback}
              </Text>
            </View>
          ) : null}

          {userType !== 'Professeur' && (
            <TouchableOpacity
              style={[styles.resendButton, sending && styles.buttonDisabled]}
              onPress={handleResend}
              disabled={sending}
              activeOpacity={0.85}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.primaryText} />
              ) : (
                <View style={styles.resendRow}>
                  <FontAwesome5 name="redo-alt" size={13} color={colors.primaryText} />
                  <Text style={styles.resendButtonText}>{t('auth.verifyEmail.resend')}</Text>
                </View>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.loginButton}
            onPress={handleGoToLogin}
            activeOpacity={0.85}
          >
            <Text style={styles.loginButtonText}>{t('auth.activation.goToLogin')}</Text>
            <FontAwesome5 name="arrow-right" size={13} color={colors.white} />
          </TouchableOpacity>
        </View>

        <Text style={styles.helpText}>
          {t('auth.verifyEmail.help')}
        </Text>
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 4,
  },
  iconBadge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.infoLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: 10,
  },
  emailChip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emailText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  instructions: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    width: '100%',
    marginBottom: 16,
  },
  feedbackBoxSuccess: {
    backgroundColor: colors.successLight,
    borderWidth: 1,
    borderColor: colors.successLight,
  },
  feedbackBoxError: {
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: colors.dangerLight,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  feedbackTextSuccess: {
    color: colors.successText,
  },
  feedbackTextError: {
    color: colors.dangerText,
  },
  resendButton: {
    width: '100%',
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    backgroundColor: colors.infoLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resendButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primaryText,
  },
  loginButton: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.infoDark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  loginButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  helpText: {
    marginTop: 20,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },
});

export default VerifyEmailScreen;
