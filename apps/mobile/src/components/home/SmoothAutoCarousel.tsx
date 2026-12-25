/**
 * apps/mobile/src/components/home/SmoothAutoCarousel.tsx
 *
 * RTL-proof, 60fps native-driver continuous carousel for DressApp mobile.
 * Avoids React Native Android Fabric's broken FlatList.scrollToOffset in RTL
 * by positioning a tiny sliding window of cards absolutely with physical `left`
 * and gliding the track via Animated.Value `translateX` (useNativeDriver: true).
 *
 * Benefits:
 *  - Identical smooth motion in English, Hebrew, Arabic (LTR & RTL), Android & iOS.
 *  - Constant memory footprint (mounts only visibleCount + 2 cards even for 500+ items).
 *  - Zero blinking: React keeps the exact same mounted card/image node across shifts.
 *  - Zero whip-back jump: wraps seamlessly modulo items.length forever.
 *  - Supports manual horizontal swipes (doesn't steal vertical ScrollView gestures) + arrows.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import type { ViewStyle } from 'react-native';
import * as Lucide from 'lucide-react-native';

import { shadows } from '@mobile/theme/tokens';

export interface SmoothAutoCarouselProps<T> {
  items: T[];
  itemWidth: number;
  gap?: number;
  height: number;
  durationPerItemMs?: number;
  autoPlay?: boolean;
  /** 'continuous' = seamless linear marquee (web parity), 'step' = pause then slide */
  mode?: 'continuous' | 'step';
  stepPauseMs?: number;
  stepTransitionMs?: number;
  renderItem: (item: T, index: number) => React.ReactNode;
  keyExtractor: (item: T, index: number) => string;
  showArrows?: boolean;
  arrowColor?: string;
  prevAriaLabel?: string;
  nextAriaLabel?: string;
  onIndexChange?: (index: number) => void;
  style?: ViewStyle;
  /** Optional imperative jump key (e.g. clicking pagination dot) */
  jumpTo?: { index: number; token: number } | null;
}

export function SmoothAutoCarousel<T>({
  items,
  itemWidth,
  gap = 12,
  height,
  durationPerItemMs = 3000,
  autoPlay = true,
  mode = 'continuous',
  stepPauseMs = 4200,
  stepTransitionMs = 450,
  renderItem,
  keyExtractor,
  showArrows = true,
  arrowColor = '#1F5C45',
  prevAriaLabel = 'Previous slide',
  nextAriaLabel = 'Next slide',
  onIndexChange,
  style,
  jumpTo = null,
}: SmoothAutoCarouselProps<T>) {
  const count = items.length;
  const stepWidth = itemWidth + gap;
  const [viewportWidth, setViewportWidth] = useState<number>(itemWidth * 2);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);

  const translateX = useRef(new Animated.Value(0)).current;
  const activeIdxRef = useRef<number>(0);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragOffsetRef = useRef<number>(0);

  // Number of cards visible simultaneously across the measured viewport
  const visibleSlots = Math.max(1, Math.ceil(viewportWidth / stepWidth) + 1);

  // Keep activeIdx within bounds if items length shrinks
  useEffect(() => {
    if (count > 0 && activeIdxRef.current >= count) {
      activeIdxRef.current = 0;
      setActiveIdx(0);
      translateX.setValue(0);
    }
  }, [count, translateX]);

  // Notify parent when activeIdx changes
  useEffect(() => {
    onIndexChange?.(activeIdx);
  }, [activeIdx, onIndexChange]);

  const stopAll = useCallback(() => {
    if (animRef.current) {
      animRef.current.stop();
      animRef.current = null;
    }
    if (stepTimerRef.current) {
      clearTimeout(stepTimerRef.current);
      stepTimerRef.current = null;
    }
  }, []);

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => {
      setPaused(false);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      stopAll();
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, [stopAll]);

  // Handle imperative dot jump
  useEffect(() => {
    if (!jumpTo || count <= 1) return;
    stopAll();
    const target = ((jumpTo.index % count) + count) % count;
    activeIdxRef.current = target;
    setActiveIdx(target);
    translateX.setValue(0);
    setPaused(true);
    scheduleResume();
  }, [jumpTo, count, scheduleResume, stopAll, translateX]);

  // Main 60fps autoplay loop
  useEffect(() => {
    if (!autoPlay || paused || count <= 1) {
      stopAll();
      return;
    }

    let cancelled = false;

    const advanceOne = () => {
      if (cancelled) return;
      if (mode === 'continuous') {
        translateX.setValue(0);
        const anim = Animated.timing(translateX, {
          toValue: -stepWidth,
          duration: durationPerItemMs,
          easing: Easing.linear,
          useNativeDriver: true,
        });
        animRef.current = anim;
        anim.start(({ finished }) => {
          if (cancelled || !finished) return;
          const next = (activeIdxRef.current + 1) % count;
          activeIdxRef.current = next;
          // Shift rendered window & reset translateX atomically
          setActiveIdx(next);
          translateX.setValue(0);
        });
      } else {
        stepTimerRef.current = setTimeout(() => {
          if (cancelled) return;
          translateX.setValue(0);
          const anim = Animated.timing(translateX, {
            toValue: -stepWidth,
            duration: stepTransitionMs,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          });
          animRef.current = anim;
          anim.start(({ finished }) => {
            if (cancelled || !finished) return;
            const next = (activeIdxRef.current + 1) % count;
            activeIdxRef.current = next;
            setActiveIdx(next);
            translateX.setValue(0);
          });
        }, stepPauseMs);
      }
    };

    advanceOne();
    return () => {
      cancelled = true;
      stopAll();
    };
  }, [
    activeIdx,
    autoPlay,
    count,
    durationPerItemMs,
    mode,
    paused,
    stepPauseMs,
    stepTransitionMs,
    stepWidth,
    stopAll,
    translateX,
  ]);

  // Smooth manual arrow step (+1 forward / -1 backward)
  const handleStep = useCallback(
    (delta: number) => {
      if (count <= 1) return;
      stopAll();
      setPaused(true);
      const targetX = delta > 0 ? -stepWidth : stepWidth;
      const anim = Animated.timing(translateX, {
        toValue: targetX,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      animRef.current = anim;
      anim.start(({ finished }) => {
        if (!finished) return;
        const next = (activeIdxRef.current + (delta > 0 ? 1 : -1) + count) % count;
        activeIdxRef.current = next;
        setActiveIdx(next);
        translateX.setValue(0);
        scheduleResume();
      });
    },
    [count, scheduleResume, stepWidth, stopAll, translateX]
  );

  // Horizontal swipe gesture (never blocks vertical ScrollView or card taps)
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gs) =>
          count > 1 && Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.4,
        onPanResponderGrant: () => {
          stopAll();
          setPaused(true);
          dragOffsetRef.current = 0;
        },
        onPanResponderMove: (_, gs) => {
          dragOffsetRef.current = gs.dx;
          translateX.setValue(Math.max(-stepWidth, Math.min(stepWidth, gs.dx)));
        },
        onPanResponderRelease: (_, gs) => {
          const dx = gs.dx;
          if (Math.abs(dx) > stepWidth * 0.28 || Math.abs(gs.vx) > 0.45) {
            const forward = dx < 0;
            const targetX = forward ? -stepWidth : stepWidth;
            const anim = Animated.timing(translateX, {
              toValue: targetX,
              duration: 180,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            });
            animRef.current = anim;
            anim.start(() => {
              const next = (activeIdxRef.current + (forward ? 1 : -1) + count) % count;
              activeIdxRef.current = next;
              setActiveIdx(next);
              translateX.setValue(0);
              scheduleResume();
            });
          } else {
            Animated.timing(translateX, {
              toValue: 0,
              duration: 160,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start(() => scheduleResume());
          }
        },
        onPanResponderTerminate: () => {
          Animated.timing(translateX, {
            toValue: 0,
            duration: 140,
            useNativeDriver: true,
          }).start(() => scheduleResume());
        },
      }),
    [count, scheduleResume, stepWidth, stopAll, translateX]
  );

  // Build only the tiny window [activeIdx - 1 ... activeIdx + visibleSlots]
  // Note: when I18nManager.isRTL is true, RN still treats explicit `left` inside a
  // `direction: 'ltr'` container as physical left-to-right.
  const windowCards = useMemo(() => {
    if (count === 0) return [];
    if (count === 1) {
      return [{ slot: 0, realIdx: 0, item: items[0], key: keyExtractor(items[0], 0) }];
    }
    const slots: Array<{ slot: number; realIdx: number; item: T; key: string }> = [];
    const usedKeys = new Set<string>();
    for (let slot = -1; slot <= visibleSlots; slot++) {
      const realIdx = ((activeIdx + slot) % count + count) % count;
      const item = items[realIdx];
      const baseKey = keyExtractor(item, realIdx);
      const uniqueKey = usedKeys.has(baseKey) ? `${baseKey}__s${slot}` : baseKey;
      usedKeys.add(uniqueKey);
      slots.push({
        slot,
        realIdx,
        item,
        key: uniqueKey,
      });
    }
    return slots;
  }, [activeIdx, count, items, keyExtractor, visibleSlots]);

  // Physical arrows match slide direction: '>' reveals next item from right, '<' reveals previous
  const handleLeftArrow = () => handleStep(-1);
  const handleRightArrow = () => handleStep(1);

  return (
    <View
      style={[styles.container, { height }, style]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - viewportWidth) > 2) {
          setViewportWidth(w);
        }
      }}
      {...panResponder.panHandlers}
    >
      <Animated.View
        style={[
          styles.track,
          { height, transform: [{ translateX }] },
        ]}
      >
        {windowCards.map(({ slot, realIdx, item, key }) => (
          <View
            key={key}
            style={[
              styles.cardSlot,
              {
                width: itemWidth,
                height,
                left: slot * stepWidth,
              },
            ]}
          >
            {renderItem(item, realIdx)}
          </View>
        ))}
      </Animated.View>

      {showArrows && count > 1 ? (
        <>
          <TouchableOpacity
            style={[styles.arrow, styles.arrowLeft, { backgroundColor: arrowColor }]}
            onPress={handleLeftArrow}
            accessibilityRole="button"
            accessibilityLabel={prevAriaLabel}
            activeOpacity={0.85}
          >
            <Lucide.ChevronLeft size={18} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.arrow, styles.arrowRight, { backgroundColor: arrowColor }]}
            onPress={handleRightArrow}
            accessibilityRole="button"
            accessibilityLabel={nextAriaLabel}
            activeOpacity={0.85}
          >
            <Lucide.ChevronRight size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
    direction: 'ltr',
  },
  track: {
    width: '100%',
    position: 'relative',
    direction: 'ltr',
  },
  cardSlot: {
    position: 'absolute',
    top: 0,
  },
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    zIndex: 10,
    ...shadows.md,
  },
  arrowLeft: {
    left: 4,
  },
  arrowRight: {
    right: 4,
  },
});
