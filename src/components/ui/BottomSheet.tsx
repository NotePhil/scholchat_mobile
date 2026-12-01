import React, { ReactNode, useMemo } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { radius, shadow, spacing, typography, useThemeColors } from '../../styles/theme';
import { useT } from '../../i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import KeyboardInsetView from '../common/KeyboardInsetView';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

/**
 * Mobile-native replacement for the web app's centered dialog modals
 * (ProfessorModal, StudentModal, ParentModal, etc.) — slides up from the
 * bottom instead of overlaying a desktop-style dialog box.
 */
const BottomSheet = ({ visible, onClose, title, children }: BottomSheetProps) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useT();
  // Edge-to-edge: the sheet runs under the system navigation bar, so its last row (action buttons)
  // needs the bar's height plus a visible gap, not a fixed padding.
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* RN Modal = separate window: pad by the keyboard height on Android (edge-to-edge). */}
      <KeyboardInsetView>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} accessible={false} />
        <View style={[styles.sheet, { paddingBottom: Math.max(40, insets.bottom + 20) }]}>
          <View style={styles.handle} />
          {title ? (
            <View style={styles.header}>
              <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={t('a11y.close')}
              >
                <FontAwesome5 name="times" size={14} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : null}
          {children}
        </View>
      </KeyboardAvoidingView>
      </KeyboardInsetView>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: 40,
    maxHeight: '90%',
    // Hairline top edge so the sheet reads against the scrim in dark mode too.
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    // Upward shadow: the sheet rises from the bottom edge.
    ...shadow.nav,
    shadowOpacity: 0.16,
    elevation: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    marginLeft: spacing.md,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.grayLight,
    marginVertical: spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.h3,
    color: colors.text,
    flex: 1,
  },
});

export default BottomSheet;
