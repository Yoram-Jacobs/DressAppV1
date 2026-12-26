import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import * as THREE from 'three';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { dir: () => 'ltr', changeLanguage: () => new Promise(() => {}) },
  }),
  Translation: ({ children }) => children((key, options) => (options && options.defaultValue) || key),
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({ pathname: '/stylist' }),
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: null, loading: false }),
}));

jest.mock('@/lib/api', () => ({
  userStore: { get: () => null, subscribe: () => () => {} },
  closet: { list: jest.fn().mockResolvedValue([]) },
}));

jest.mock('framer-motion', () => ({
  motion: { div: ({ children, ...props }) => <div {...props}>{children}</div> },
}));

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, ...props }) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }) => <div>{children}</div>,
  DialogDescription: ({ children }) => <div>{children}</div>,
  DialogHeader: ({ children }) => <div>{children}</div>,
  DialogFooter: ({ children }) => <div>{children}</div>,
}));

const capturedContactShadowsProps = [];

jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-three-canvas">{children}</div>,
  useThree: () => ({
    camera: {
      position: { set: jest.fn(), lerp: jest.fn(), distanceTo: () => 0.01 },
    },
  }),
  useFrame: () => {},
}));

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(
    () => ({
      scene: {
        clone: () => ({
          traverse: (cb) => {
            cb({
              isMesh: true,
              material: {
                name: 'skin',
                color: { copy: jest.fn(), set: jest.fn() },
                needsUpdate: false,
                clone: jest.fn().mockReturnThis(),
              },
              morphTargetDictionary: { tall: 0 },
              morphTargetInfluences: [0],
            });
          },
        }),
      },
    }),
    { preload: jest.fn() }
  ),
  OrbitControls: () => <div data-testid="mock-orbit-controls" />,
  ContactShadows: (props) => {
    capturedContactShadowsProps.push(props);
    return (
      <div
        data-testid="mock-contact-shadows"
        data-frames={String(props.frames)}
        data-resolution={String(props.resolution)}
      />
    );
  },
}));

import { applyAvatarAppearance } from '@/components/DynamicAvatar';
import { bakeAvatarMorphTargets } from '@/lib/avatarAnatomyMath';
import DressingRoom3D from '@/components/DressingRoom3D';

function makeTestGeometry() {
  const geo = new THREE.BufferGeometry();
  const basePos = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    0, 1, 0,
  ]);
  const baseNorm = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1,
  ]);
  const uv = new Float32Array([
    0, 0,
    1, 0,
    0, 1,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(baseNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex([0, 1, 2]);
  geo.addGroup(0, 3, 0);

  const morphPos0 = new Float32Array([
    0.2, 0.4, 0,
    0, 0.4, 0,
    0, 0.4, 0.2,
  ]);
  const morphPos1 = new Float32Array([
    -0.1, 0, 0.5,
    0.1, 0, 0,
    0, -0.2, 0,
  ]);
  const morphNorm0 = new Float32Array([
    1, 0, 0,
    0, 1, 0,
    0, 0, 0,
  ]);
  const morphNorm1 = new Float32Array([
    0, 0, 0,
    0, 0, 0,
    0, 0, 0,
  ]);
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [
    new THREE.BufferAttribute(morphPos0, 3),
    new THREE.BufferAttribute(morphPos1, 3),
  ];
  geo.morphAttributes.normal = [
    new THREE.BufferAttribute(morphNorm0, 3),
    new THREE.BufferAttribute(morphNorm1, 3),
  ];
  return geo;
}

describe('Avatar & DressingRoom3D performance optimizations', () => {
  beforeEach(() => {
    capturedContactShadowsProps.length = 0;
  });

  test('applyAvatarAppearance clears transmission and thickness on cornea and transmissive materials', () => {
    const corneaMat = new THREE.MeshPhysicalMaterial({
      name: 'MBlab_cornea',
      transmission: 1,
      thickness: 0.5,
      opacity: 1,
      transparent: false,
    });
    const otherTransmissiveMat = new THREE.MeshPhysicalMaterial({
      name: 'MBlab_skin3',
      transmission: 0.3,
      thickness: 0.2,
    });
    const plainMockMat = {
      name: 'MBlab_nails',
      color: { copy: jest.fn(), set: jest.fn() },
      roughness: 0.5,
      metalness: 0,
      needsUpdate: false,
    };

    const scene = {
      traverse: (cb) => {
        cb({ isMesh: true, material: [corneaMat, otherTransmissiveMat, plainMockMat] });
      },
    };

    applyAvatarAppearance(scene, {
      skinColor: '#E0AC69',
      hairProps: { color: '#221100', roughness: 0.4, metalness: 0.04 },
      isMale: true,
    });

    expect(corneaMat.transmission).toBe(0);
    expect(corneaMat.thickness).toBe(0);
    expect(corneaMat.transparent).toBe(true);
    expect(corneaMat.opacity).toBeCloseTo(0.18);
    expect(corneaMat.depthWrite).toBe(false);
    expect(otherTransmissiveMat.transmission).toBe(0);
    expect(otherTransmissiveMat.thickness).toBe(0);
    expect(plainMockMat.needsUpdate).toBe(true);
  });

  test('bakeAvatarMorphTargets bakes positions and unit normals, strips morphAttributes, and never mutates original', () => {
    const original = makeTestGeometry();
    const originalPosSnapshot = new Float32Array(original.attributes.position.array);
    const originalNormSnapshot = new Float32Array(original.attributes.normal.array);

    const dict = { tall: 0, wide: 1 };
    const weights = { tall: 0.5, wide: 0.25 };
    const callOrder = [];

    const baked = bakeAvatarMorphTargets(original, dict, weights, {
      transformBase: (geo) => {
        callOrder.push('transformBase');
        // Shift vertex 0 X by +1.0 BEFORE morph accumulation
        const arr = geo.attributes.position.array;
        arr[0] += 1.0;
      },
    });

    expect(callOrder).toEqual(['transformBase']);
    expect(baked).not.toBe(original);
    expect(baked.morphAttributes).toEqual({});
    expect(baked.index.count).toBe(3);
    expect(baked.groups).toEqual([{ start: 0, count: 3, materialIndex: 0 }]);

    // Vertex 0: base(0,0,0) + transformBase(1,0,0) + 0.5*(0.2,0.4,0) + 0.25*(-0.1,0,0.5)
    expect(baked.attributes.position.getX(0)).toBeCloseTo(1.075, 5);
    expect(baked.attributes.position.getY(0)).toBeCloseTo(0.2, 5);
    expect(baked.attributes.position.getZ(0)).toBeCloseTo(0.125, 5);

    // Vertex 1: base(1,0,0) + 0.5*(0,0.4,0) + 0.25*(0.1,0,0)
    expect(baked.attributes.position.getX(1)).toBeCloseTo(1.025, 5);
    expect(baked.attributes.position.getY(1)).toBeCloseTo(0.2, 5);
    expect(baked.attributes.position.getZ(1)).toBeCloseTo(0, 5);

    // Normals must be re-normalized to unit length
    for (let i = 0; i < baked.attributes.normal.count; i += 1) {
      const nx = baked.attributes.normal.getX(i);
      const ny = baked.attributes.normal.getY(i);
      const nz = baked.attributes.normal.getZ(i);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1.0, 5);
    }

    // Vertex 0 normal: base(0,0,1) + 0.5*(1,0,0) = (0.5,0,1) normalized
    const expectedLen = Math.hypot(0.5, 0, 1);
    expect(baked.attributes.normal.getX(0)).toBeCloseTo(0.5 / expectedLen, 5);
    expect(baked.attributes.normal.getZ(0)).toBeCloseTo(1 / expectedLen, 5);

    // Original geometry stays completely untouched
    expect(original.attributes.position.array).toEqual(originalPosSnapshot);
    expect(original.attributes.normal.array).toEqual(originalNormSnapshot);
    expect(original.morphAttributes.position.length).toBe(2);
  });

  test('bakeAvatarMorphTargets supports preserveMorphsForPose path cleanly', () => {
    const original = makeTestGeometry();
    const callOrder = [];

    const baked = bakeAvatarMorphTargets(
      original,
      { tall: 0 },
      { tall: 1.0 },
      {
        preserveMorphsForPose: true,
        transformBase: () => callOrder.push('transformBase'),
        postCloneTransform: (geo) => {
          callOrder.push('postCloneTransform');
          // Mutate morph target delta in place (simulating poseAvatarGeometry)
          geo.morphAttributes.position[0].setY(0, 2.0);
        },
      }
    );

    expect(callOrder).toEqual(['transformBase', 'postCloneTransform']);
    expect(baked.attributes.position.getY(0)).toBeCloseTo(2.0, 5);
    expect(baked.morphAttributes).toEqual({});
    // Original morph delta untouched
    expect(original.morphAttributes.position[0].getY(0)).toBeCloseTo(0.4, 5);
  });

  test('DressingRoom3D bakes ContactShadows with finite frames <= 2', () => {
    render(
      <DressingRoom3D
        open={true}
        onOpenChange={jest.fn()}
        outfit={{ name: 'Performance Test Outfit' }}
        outfitItems={{
          top: {
            id: 'top-1',
            name: 'Basic Tee',
            url: 'https://example.com/tee.png',
            category: 'top',
            sub_category: 't-shirt',
          },
        }}
        measurements={{ height: 175, shoulders: 42, chest: 94, waist: 78, hip: 96, inseam: 80, gender: 'male' }}
        sex="male"
        skinColor="#E0AC69"
        hair={{ length: 'short', type: 'straight', color: 'Brown' }}
      />
    );

    expect(screen.getByTestId('mock-contact-shadows')).toBeInTheDocument();
    expect(capturedContactShadowsProps.length).toBeGreaterThan(0);
    const latest = capturedContactShadowsProps[capturedContactShadowsProps.length - 1];
    expect(Number.isFinite(latest.frames)).toBe(true);
    expect(latest.frames).toBeGreaterThanOrEqual(1);
    expect(latest.frames).toBeLessThanOrEqual(2);
    expect(latest.resolution).toBeLessThanOrEqual(256);
  });
});
