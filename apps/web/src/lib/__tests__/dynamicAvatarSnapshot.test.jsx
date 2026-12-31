import React from 'react';
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import * as THREE from 'three';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
  }),
}));

jest.mock('@/lib/footwearFitting', () => ({
  poseAvatarGeometry: jest.fn(),
  resolveNormalizedFootwearSpec: () => null,
}));

jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="mock-webgl-canvas">{children}</div>,
  useFrame: jest.fn(),
  useThree: () => ({
    gl: {
      setSize: jest.fn(),
      setClearColor: jest.fn(),
      clear: jest.fn(),
      render: jest.fn(),
      domElement: {
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        toDataURL: () => 'data:image/png;base64,' + 'A'.repeat(9000),
      },
    },
    scene: {},
    camera: {
      isOrthographicCamera: true,
      position: { set: jest.fn() },
      lookAt: jest.fn(),
      updateProjectionMatrix: jest.fn(),
    },
  }),
}));

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(
    () => ({
      scene: {
        clone: () => {
          const THREE_MOCK = require('three');
          return new THREE_MOCK.Group();
        },
      },
    }),
    { preload: jest.fn() }
  ),
}));

import DynamicAvatar, {
  CANONICAL_MALE_SNAPSHOT_URL,
  CANONICAL_FEMALE_SNAPSHOT_URL,
  SNAPSHOT_STORAGE_PREFIX,
  getCachedSnapshot,
  applyAvatarAppearance,
} from '@/components/DynamicAvatar';
import { retractCoveredAvatarSkin } from '@/lib/avatarAnatomyMath';
import {
  MODERN_UNDERWEAR_CACHE_KEY,
  patchModernUnderwearShaderSource,
} from '@/lib/avatarUnderwearShader';

describe('DynamicAvatar immediate custom snapshot & un-shrunk pelvis protection', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  test('getCachedSnapshot returns null on miss and restores custom user snapshot from localStorage', () => {
    const sig = 'male|180|45|100|84|98|64|82|#d8a878|#6b4423|0.40|test';
    expect(getCachedSnapshot(sig, true)).toBeNull();

    const fakePng = 'data:image/png;base64,' + 'X'.repeat(9000);
    window.localStorage.setItem(`${SNAPSHOT_STORAGE_PREFIX}${sig}`, fakePng);
    expect(getCachedSnapshot(sig, true)).toBe(fakePng);
  });

  test('never flashes canonical curly-black-hair image when WebGL is available on cache miss', () => {
    const originalWebGL = global.WebGLRenderingContext;
    global.WebGLRenderingContext = function MockWebGL() {};
    try {
      const { container } = render(
        <DynamicAvatar
          height={180}
          shoulders={45}
          chest={100}
          waist={84}
          hip={98}
          gender="male"
          skinColor="#d8a878"
          hair={{ color: '#8b4513' }}
          interactive={true}
        />
      );
      const imgs = Array.from(container.querySelectorAll('img'));
      for (const img of imgs) {
        expect(img.getAttribute('src')).not.toBe(CANONICAL_MALE_SNAPSHOT_URL);
        expect(img.getAttribute('src')).not.toBe(CANONICAL_FEMALE_SNAPSHOT_URL);
      }
      expect(container.querySelectorAll('svg line').length).toBe(0);
    } finally {
      global.WebGLRenderingContext = originalWebGL;
    }
  });

  test('falls back to canonical static snapshot only when WebGL is unavailable', () => {
    const originalWebGL = global.WebGLRenderingContext;
    delete global.WebGLRenderingContext;
    try {
      const { container } = render(
        <DynamicAvatar
          height={168}
          shoulders={38}
          chest={88}
          waist={68}
          hip={94}
          gender="female"
          interactive={false}
        />
      );
      const img = container.querySelector('img');
      expect(img).not.toBeNull();
      expect(img.getAttribute('src')).toBe(CANONICAL_FEMALE_SNAPSHOT_URL);
    } finally {
      global.WebGLRenderingContext = originalWebGL;
    }
  });

  test('retractCoveredAvatarSkin preserves exact un-shrunk pelvis and leg anatomy without hiding underwear mesh', () => {
    const root = new THREE.Group();

    const pelvisGeo = new THREE.BufferGeometry();
    pelvisGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-0.14, 0.92, 0.04, 0.14, 0.92, -0.09]), 3)
    );
    const underwearMat = new THREE.MeshStandardMaterial({ name: 'MBlab_generic' });
    const underwearMesh = new THREE.Mesh(pelvisGeo, underwearMat);

    const thighGeo = new THREE.BufferGeometry();
    thighGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-0.15, 0.75, 0.03, 0.15, 0.95, -0.08]), 3)
    );
    const skinMat = new THREE.MeshStandardMaterial({ name: 'MBLab_skin3' });
    const skinMesh = new THREE.Mesh(thighGeo, skinMat);

    root.add(underwearMesh);
    root.add(skinMesh);

    retractCoveredAvatarSkin(root, {
      coveredZones: {
        hasTop: true,
        hasBottom: true,
        hasOuterwear: false,
        hasShoes: false,
        bottomMinY: 0.10,
      },
      isMale: false,
    });

    expect(underwearMesh.visible).toBe(true);
    expect(underwearMesh.geometry.attributes.position.getX(0)).toBeCloseTo(-0.14, 5);
    expect(underwearMesh.geometry.attributes.position.getX(1)).toBeCloseTo(0.14, 5);
    expect(skinMesh.geometry.attributes.position.getX(0)).toBeCloseTo(-0.15, 5);
    expect(skinMesh.geometry.attributes.position.getX(1)).toBeCloseTo(0.15, 5);
  });

  test('applyAvatarAppearance hides MBLab bat-wing seam and attaches modern bikini GLSL shader cleanly', () => {
    const mockShader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    };
    expect(patchModernUnderwearShaderSource(mockShader)).toBe(true);
    expect(mockShader.vertexShader).toContain('vAvatarRestPos');
    expect(mockShader.fragmentShader).toContain('evalModernBikiniSdf');
    expect(mockShader.fragmentShader).toContain('bikiniCoverage');
    expect(mockShader.fragmentShader).not.toContain('stitchLine');
    expect(mockShader.fragmentShader).not.toContain('inPelvisBand');
    expect(mockShader.fragmentShader).not.toContain('inBustBand');

    const root = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ name: 'MBLab_skin3' });
    const genericMat = new THREE.MeshStandardMaterial({ name: 'MBlab_generic' });
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), skinMat));
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), genericMat));

    applyAvatarAppearance(root, { skinColor: '#D8A878', isMale: true });
    expect(genericMat.color.getHexString()).toBe(skinMat.color.getHexString());
    expect(genericMat.roughness).toBeCloseTo(skinMat.roughness, 4);
    expect(genericMat.customProgramCacheKey()).toBe(MODERN_UNDERWEAR_CACHE_KEY);
    expect(skinMat.customProgramCacheKey()).toBe(MODERN_UNDERWEAR_CACHE_KEY);
    expect(genericMat.userData.modernUnderwearUniforms.uBikiniIsMale.value).toBe(1.0);

    applyAvatarAppearance(root, { skinColor: '#D8A878', isMale: false });
    expect(genericMat.userData.modernUnderwearUniforms.uBikiniIsMale.value).toBe(0.0);
    expect(skinMat.userData.modernUnderwearUniforms.uBikiniIsMale.value).toBe(0.0);
  });
});
