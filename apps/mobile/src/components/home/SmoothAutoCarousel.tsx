/**
 * apps/mobile/src/components/home/SmoothAutoCarousel.tsx
 *
 * RTL-proof, 60fps native-driver continuous carousel for DressApp mobile.
 *
 * Uses a **monotonic virtual track** so visible cards NEVER change their `left`
 * position and `translateX` is NEVER reset while cards are on screen:
 *  - Card at virtual slot `v` lives permanently at physical `left: v * stepWidth`
 *    and maps to `items[((v % count) + count) % count]`.
 *  - `translateX` glides strictly monotonically (`0 -> -W -> -2W -> -3W -> ...`)
 *    on the native UI thread (`useNativeDriver: true`).
 *  - As each card exits left, React simply unmounts the offscreen slot and mounts
 *    one new offscreen slot on the right — zero re-position, zero reset, zero flash!
 *  - Constant tiny memory footprint (mounts only `visibleSlots + 3` cards even for 500+ items).
 *  - Works identically in LTR & RTL (English, Hebrew, Arabic), Android & iOS.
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

const mod = (n: number, m: number) => ((n % m) + m) % m;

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
  // Monotonic virtual index — NEVER reset on wrap (eliminates 1-frame flash completely!)
  const [virtualIdx, setVirtualIdx] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);

  const translateX = useRef(new Animated.Value(0)).current;
  const virtualIdxRef = useRef<number>(0);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleSlots = Math.max(1, Math.ceil(viewportWidth / stepWidth) + 1);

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

  // Notify parent of logical index (0 .. count-1)
  useEffect(() => {
    if (count > 0) {
      onIndexChange?.(mod(virtualIdx, count));
    }
  }, [virtualIdx, count, onIndexChange]);

  // Handle imperative dot jump smoothly via nearest virtual slot delta
  useEffect(() => {
    if (!jumpTo || count <= 1) return;
    stopAll();
    const curLogical = mod(virtualIdxRef.current, count);
    const targetLogical = mod(jumpTo.index, count);
    if (curLogical !== targetLogical) {
      const forwardDelta = mod(targetLogical - curLogical, count);
      const backDelta = forwardDelta - count;
      const delta = Math.abs(forwardDelta) <= Math.abs(backDelta) ? forwardDelta : backDelta;
      const nextV = virtualIdxRef.current + delta;
      virtualIdxRef.current = nextV;
      setVirtualIdx(nextV);
      Animated.timing(translateX, {
        toValue: -nextV * stepWidth,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    setPaused(true);
    scheduleResume();
  }, [jumpTo, count, scheduleResume, stepWidth, stopAll, translateX]);

  // Main 60fps monotonic autoplay loop — translateX NEVER resets!
  useEffect(() => {
    if (!autoPlay || paused || count <= 1) {
      stopAll();
      return;
    }

    let cancelled = false;

    const advance = () => {
      if (cancelled) return;
      const nextV = virtualIdxRef.current + 1;
      const targetX = -nextV * stepWidth;

      if (mode === 'continuous') {
        const anim = Animated.timing(translateX, {
          toValue: targetX,
          duration: durationPerItemMs,
          easing: Easing.linear,
          useNativeDriver: true,
        });
        animRef.current = anim;
        anim.start(({ finished }) => {
          if (cancelled || !finished) return;
          virtualIdxRef.current = nextV;
          setVirtualIdx(nextV);
        });
      } else {
        stepTimerRef.current = setTimeout(() => {
          if (cancelled) return;
          const anim = Animated.timing(translateX, {
            toValue: targetX,
            duration: stepTransitionMs,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          });
          animRef.current = anim;
          anim.start(({ finished }) => {
            if (cancelled || !finished) return;
            virtualIdxRef.current = nextV;
            setVirtualIdx(nextV);
          });
        }, stepPauseMs);
      }
    };

    advance();
    return () => {
      cancelled = true;
      stopAll();
    };
  }, [
    virtualIdx,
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
      const nextV = virtualIdxRef.current + (delta > 0 ? 1 : -1);
      virtualIdxRef.current = nextV;
      setVirtualIdx(nextV);
      const anim = Animated.timing(translateX, {
        toValue: -nextV * stepWidth,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      animRef.current = anim;
      anim.start(() => {
        scheduleResume();
      });
    },
    [count, scheduleResume, stepWidth, stopAll, translateX]
  );

  // Horizontal swipe gesture (never steals vertical ScrollView gestures or card taps)
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gs) =>
          count > 1 && Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.4,
        onPanResponderGrant: () => {
          stopAll();
          setPaused(true);
        },
        onPanResponderMove: (_, gs) => {
          const base = -virtualIdxRef.current * stepWidth;
          translateX.setValue(base + Math.max(-stepWidth, Math.min(stepWidth, gs.dx)));
        },
        onPanResponderRelease: (_, gs) => {
          const dx = gs.dx;
          let delta = 0;
          if (Math.abs(dx) > stepWidth * 0.25 || Math.abs(gs.vx) > 0.4) {
            delta = dx < 0 ? 1 : -1;
          }
          const nextV = virtualIdxRef.current + delta;
          virtualIdxRef.current = nextV;
          if (delta !== 0) setVirtualIdx(nextV);
          Animated.timing(translateX, {
            toValue: -nextV * stepWidth,
            duration: 200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => scheduleResume());
        },
        onPanResponderTerminate: () => {
          Animated.timing(translateX, {
            toValue: -virtualIdxRef.current * stepWidth,
            duration: 160,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => scheduleResume());
        },
      }),
    [count, scheduleResume, stepWidth, stopAll, translateX]
  );

  // Each slot is keyed strictly by its monotonic virtual index `v`, and positioned
  // permanently at `left: v * stepWidth`, so visible cards NEVER re-render, move, or flash.
  const windowCards = useMemo(() => {
    if (count === 0) return [];
    if (count === 1) {
      return [{ v: 0, realIdx: 0, item: items[0], key: `v0-${keyExtractor(items[0], 0)}` }];
    }
    const slots: Array<{ v: number; realIdx: number; item: T; key: string }> = [];
    for (let v = virtualIdx - 1; v <= virtualIdx + visibleSlots + 1; v++) {
      const realIdx = mod(v, count);
      const item = items[realIdx];
      slots.push({
        v,
        realIdx,
        item,
        key: `v${v}-${keyExtractor(item, realIdx)}`,
      });
    }
    return slots;
  }, [virtualIdx, count, items, keyExtractor, visibleSlots]);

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
        {windowCards.map(({ v, realIdx, item, key }) => (
          <View
            key={key}
            style={[
              styles.cardSlot,
              {
                width: itemWidth,
                height,
                left: v * stepWidth,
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
            onPress={() => handleStep(-1)}
            accessibilityRole="button"
            accessibilityLabel={prevAriaLabel}
            activeOpacity={0.85}
          >
            <Lucide.ChevronLeft size={18} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.arrow, styles.arrowRight, { backgroundColor: arrowColor }]}
            onPress={() => handleStep(1)}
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
