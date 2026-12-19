/**
 * apps/mobile/src/components/DynamicAvatarSvg.tsx
 *
 * Canonical 3D MBLab avatar renderer for mobile (replaces legacy 2D SVG Bezier mannequin).
 * Preserves the DynamicAvatarSvg export & props contract across all mobile callers while
 * rendering the canonical MBLab 3D renders (`/models/avatar_*_canonical.png`) or user body
 * photo in a locked 200:450 coordinate frame with optional anatomical measurement guidelines.
 */

import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import Svg, { G, Line } from 'react-native-svg';

const CANONICAL_FEMALE_AVATAR = require('../assets/models/avatar_female_canonical.png');
const CANONICAL_MALE_AVATAR = require('../assets/models/avatar_male_canonical.png');

const MALE_TOKENS = new Set(['male', 'man', 'men', 'm', 'גבר', 'זכר']);

export interface DynamicAvatarSvgProps {
  height?: number;
  shoulders?: number;
  chest?: number;
  waist?: number;
  hip?: number;
  armLength?: number;
  inseam?: number;
  gender?: string;
  skinColor?: string;
  width?: number;
  showGuideLines?: boolean;
  bodyPhotoUrl?: string | null;
}

function isMaleGender(gender?: string): boolean {
  return MALE_TOKENS.has(String(gender || '').trim().toLowerCase());
}

function computeGuideLines(height: number, inseam: number, isMale: boolean) {
  const numH = Math.max(130, Math.min(215, Number(height) || (isMale ? 178 : 168)));
  const numIns = Math.max(52, Math.min(100, Number(inseam) || (isMale ? 82 : 76)));

  const viewBoxHeight = 450;
  const totalBodySvgHeight = 360 * (numH / 170.0);
  const yHeadTop = (viewBoxHeight - totalBodySvgHeight) / 2 + 10;
  const yFeet = yHeadTop + totalBodySvgHeight;

  const headHeight = totalBodySvgHeight * 0.13;
  const yChin = yHeadTop + headHeight;
  const neckHeight = totalBodySvgHeight * (isMale ? 0.044 : 0.046);
  const yShoulders = yChin + neckHeight;

  const inseamCalib = isMale ? 0.48 / (82.0 / 178.0) : 0.4845 / (76.0 / 168.0);
  const inseamSvg = totalBodySvgHeight * (numIns / numH) * inseamCalib;
  const yCrotch = yFeet - inseamSvg;

  const torsoHeight = yCrotch - yShoulders;
  const yChest = yShoulders + torsoHeight * (isMale ? 0.34 : 0.3);
  const yWaist = yShoulders + torsoHeight * (isMale ? 0.55 : 0.51);
  const yHip = yShoulders + torsoHeight * 0.88;

  return { yShoulders, yChest, yWaist, yHip, yCrotch };
}

function DynamicAvatarSvg({
  height = 170,
  shoulders: _shoulders = 40,
  chest: _chest = 90,
  waist: _waist = 72,
  hip: _hip = 96,
  armLength: _armLength = 60,
  inseam = 78,
  gender = 'female',
  skinColor: _skinColor = '#E0AC69',
  width = 200,
  showGuideLines = true,
  bodyPhotoUrl = null,
}: DynamicAvatarSvgProps) {
  const stageHeight = Math.round(width * 2.25);
  const isMale = isMaleGender(gender);

  const guide = useMemo(
    () => computeGuideLines(height, inseam, isMale),
    [height, inseam, isMale]
  );

  const avatarSource = bodyPhotoUrl
    ? { uri: bodyPhotoUrl }
    : isMale
      ? CANONICAL_MALE_AVATAR
      : CANONICAL_FEMALE_AVATAR;

  return (
    <View style={[styles.container, { width, height: stageHeight }]}>
      <Image
        source={avatarSource}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        contentPosition="center"
        transition={120}
      />

      {showGuideLines && !bodyPhotoUrl && (
        <Svg
          width={width}
          height={stageHeight}
          viewBox="0 0 200 450"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <G stroke="rgba(100,116,139,0.35)" strokeWidth={0.75} strokeDasharray="2,3">
            <Line x1={15} y1={guide.yShoulders} x2={185} y2={guide.yShoulders} />
            <Line x1={20} y1={guide.yChest} x2={180} y2={guide.yChest} />
            <Line x1={25} y1={guide.yWaist} x2={175} y2={guide.yWaist} />
            <Line x1={20} y1={guide.yHip} x2={180} y2={guide.yHip} />
            <Line x1={30} y1={guide.yCrotch} x2={170} y2={guide.yCrotch} />
          </G>
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
    alignSelf: 'center',
    direction: 'ltr',
  },
});

export { DynamicAvatarSvg };
