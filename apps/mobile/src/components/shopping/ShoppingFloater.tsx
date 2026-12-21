/**
 * apps/mobile/src/components/shopping/ShoppingFloater.tsx
 *
 * Draggable compact tape-measure floating action button over the in-app
 * shopping browser and Shopping Hub. Uses PanResponder + Animated so it
 * requires zero extra native dependencies and works cleanly on Android & iOS.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { SHOPPING_FAB_POS_KEY } from '@dressapp/api-client';

const FAB_SIZE = 48;
const EDGE_MARGIN = 12;
const DRAG_THRESHOLD = 6;

interface ShoppingFloaterProps {
  onPress: () => void;
  bottomOffset?: number;
  topOffset?: number;
  storageKey?: string;
}

export function ShoppingFloater({
  onPress,
  bottomOffset = 140,
  topOffset = 112,
  storageKey = SHOPPING_FAB_POS_KEY,
}: ShoppingFloaterProps) {
  const { t } = useTranslation();
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const currentPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStart = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const hasMoved = useRef(false);
  const [ready, setReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const clampPos = (x: number, y: number) => {
    const minX = EDGE_MARGIN;
    const maxX = Math.max(EDGE_MARGIN, winW - FAB_SIZE - EDGE_MARGIN);
    const minY = Math.max(EDGE_MARGIN, insets.top + topOffset);
    const safeBottom = Math.max(bottomOffset, insets.bottom + 96);
    const maxY = Math.max(minY, winH - FAB_SIZE - safeBottom);
    return {
      x: Math.min(Math.max(minX, x), maxX),
      y: Math.min(Math.max(minY, y), maxY),
    };
  };

  useEffect(() => {
    let active = true;
    const defaultPos = clampPos(
      winW - FAB_SIZE - EDGE_MARGIN - 4,
      winH - FAB_SIZE - Math.max(bottomOffset, insets.bottom + 110),
    );
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (!active) return;
        let next = defaultPos;
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
              next = clampPos(parsed.x, parsed.y);
            }
          } catch {
            // ignore corrupted value
          }
        }
        currentPos.current = next;
        pan.setValue(next);
        setReady(true);
      })
      .catch(() => {
        if (!active) return;
        currentPos.current = defaultPos;
        pan.setValue(defaultPos);
        setReady(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Re-clamp on screen rotation / resize / inset changes
  useEffect(() => {
    if (!ready) return;
    const clamped = clampPos(currentPos.current.x, currentPos.current.y);
    currentPos.current = clamped;
    pan.setValue(clamped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winW, winH, insets.top, insets.bottom, bottomOffset, topOffset]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        hasMoved.current = false;
        dragStart.current = { ...currentPos.current };
      },
      onPanResponderMove: (_, gestureState) => {
        const dx = gestureState.dx;
        const dy = gestureState.dy;
        if (!hasMoved.current && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
          hasMoved.current = true;
          setIsDragging(true);
        }
        if (hasMoved.current) {
          const next = clampPos(dragStart.current.x + dx, dragStart.current.y + dy);
          currentPos.current = next;
          pan.setValue(next);
        }
      },
      onPanResponderRelease: () => {
        setIsDragging(false);
        if (hasMoved.current) {
          AsyncStorage.setItem(
            storageKey,
            JSON.stringify({
              x: Math.round(currentPos.current.x),
              y: Math.round(currentPos.current.y),
            }),
          ).catch(() => {});
        } else {
          onPressRef.current?.();
        }
      },
      onPanResponderTerminate: () => {
        setIsDragging(false);
      },
    }),
  ).current;

  if (!ready) return null;

  return (
    <Animated.View
      {...panResponder.panHandlers}
      accessibilityRole="button"
      accessibilityLabel={t('shareTarget.badge', { defaultValue: 'Mobile Size Assistant' })}
      accessibilityHint={t('shoppingHub.floaterTooltip', {
        defaultValue: 'Drag anywhere to reposition. Tap for size recommendation.',
      })}
      style={[
        styles.container,
        {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            { scale: isDragging ? 1.1 : 1 },
          ],
          borderColor: isDragging ? '#38BDF8' : 'rgba(56, 189, 248, 0.85)',
        },
      ]}
    >
      <View pointerEvents="none" style={styles.inner}>
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Rect
            x="2"
            y="5"
            width="13"
            height="14"
            rx="4"
            fill="rgba(56, 189, 248, 0.18)"
            stroke="#38BDF8"
            strokeWidth="2"
          />
          <Circle cx="8.5" cy="12" r="2.5" fill="#38BDF8" />
          <Path
            d="M15 9h7v6h-7"
            fill="rgba(255, 255, 255, 0.1)"
            stroke="#38BDF8"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Line x1="17.5" y1="9" x2="17.5" y2="12" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
          <Line x1="19.5" y1="9" x2="19.5" y2="13.5" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
          <Line x1="21.5" y1="9" x2="21.5" y2="12" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 16,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    zIndex: 9999,
  },
  inner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
