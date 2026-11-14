import { useCallback, useRef } from 'react';
import { Animated, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * Floating button that gets out of the way while the list scrolls down (so it never sits on top of
 * a card's actions) and comes back as soon as the user scrolls up or reaches the top.
 * Spread `scrollProps` on the ScrollView and put `style` on the floating container (Animated.View).
 */
export const useHideOnScroll = (distance = 120) => {
  const offset = useRef(new Animated.Value(0)).current;
  const lastY = useRef(0);
  const hidden = useRef(false);

  const setHidden = useCallback(
    (next: boolean) => {
      if (hidden.current === next) return;
      hidden.current = next;
      Animated.timing(offset, { toValue: next ? distance : 0, duration: 180, useNativeDriver: true }).start();
    },
    [offset, distance]
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const delta = y - lastY.current;
      lastY.current = y;
      if (y <= 8) setHidden(false);
      else if (delta > 6) setHidden(true);
      else if (delta < -6) setHidden(false);
    },
    [setHidden]
  );

  return {
    scrollProps: { onScroll, scrollEventThrottle: 32 },
    // Fades out as it slides: the app draws edge to edge, so a button merely pushed down would
    // still show over the system navigation bar.
    style: {
      opacity: offset.interpolate({ inputRange: [0, distance * 0.6, distance], outputRange: [1, 0, 0] }),
      transform: [{ translateY: offset }],
    },
    show: () => setHidden(false),
  };
};
