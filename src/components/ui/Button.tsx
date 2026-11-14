import React, { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, TouchableOpacityProps, ViewStyle } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { radius, shadow, spacing, touchTarget, typography, useThemeColors } from '../../styles/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface ButtonProps extends TouchableOpacityProps {
  label: string;
  /** FontAwesome5 icon name shown before the label. */
  icon?: string;
  variant?: ButtonVariant;
  loading?: boolean;
  fullWidth?: boolean;
  style?: ViewStyle;
}

const Button = ({ label, icon, variant = 'primary', loading = false, fullWidth = false, style, disabled, ...rest }: ButtonProps) => {
  const colors = useThemeColors();
  const { styles, variantStyles, variantTextStyles } = useMemo(() => createStyles(colors), [colors]);
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      style={[
        styles.base,
        variantStyles[variant],
        fullWidth && styles.fullWidth,
        isDisabled && styles.disabled,
        style,
      ]}
      disabled={isDisabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variantTextStyles[variant].color} />
      ) : (
        <>
          {icon ? <FontAwesome5 name={icon as any} size={13} color={variantTextStyles[variant].color} /> : null}
          <Text style={[styles.label, variantTextStyles[variant]]} numberOfLines={1}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) => {
  const styles = StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: touchTarget,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.sm,
      gap: spacing.sm,
    },
    fullWidth: {
      width: '100%',
    },
    disabled: {
      opacity: 0.5,
      // A disabled button is not raised.
      shadowOpacity: 0,
      elevation: 0,
    },
    label: {
      ...typography.bodyBold,
      flexShrink: 1,
    },
  });

  const variantStyles: Record<ButtonVariant, ViewStyle> = {
    primary: { backgroundColor: colors.primary, ...shadow.sm },
    secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    danger: { backgroundColor: colors.danger, ...shadow.sm },
    ghost: { backgroundColor: 'transparent' },
  };

  const variantTextStyles: Record<ButtonVariant, { color: string }> = {
    primary: { color: colors.white },
    secondary: { color: colors.text },
    danger: { color: colors.white },
    ghost: { color: colors.primary },
  };

  return { styles, variantStyles, variantTextStyles };
};

export default Button;
