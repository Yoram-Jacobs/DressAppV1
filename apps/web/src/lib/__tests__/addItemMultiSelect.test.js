import fs from 'fs';
import path from 'path';
import React from 'react';
import { render } from '@testing-library/react';

let mockLocation = { pathname: '/closet', search: '', hash: '', state: null, key: 'k1' };
jest.mock('react-router-dom', () => ({
  useLocation: () => mockLocation,
}));

import { ScrollRestoration } from '../../components/ScrollRestoration';

describe('AddItem green camera FAB scroll & multi-select regression checks', () => {
  const addItemPath = path.resolve(__dirname, '../../pages/AddItem.jsx');
  const source = fs.readFileSync(addItemPath, 'utf8');

  test('enables multiple file selection on both add-item-file-input and add-item-camera-input', () => {
    const fileInputMatch = source.match(/<input[\s\S]*?data-testid="add-item-file-input"[\s\S]*?\/>/);
    const cameraInputMatch = source.match(/<input[\s\S]*?data-testid="add-item-camera-input"[\s\S]*?\/>/);

    expect(fileInputMatch).not.toBeNull();
    expect(cameraInputMatch).not.toBeNull();
    expect(fileInputMatch[0]).toMatch(/\bmultiple\b/);
    expect(fileInputMatch[0]).not.toMatch(/\bcapture=/);
    expect(cameraInputMatch[0]).toMatch(/\bmultiple\b/);
    expect(cameraInputMatch[0]).toMatch(/capture="environment"/);
  });

  test('navigates ?source=camera directly to the upload controls without auto-triggering file or camera pickers', () => {
    const sourceEffectMatch = source.match(
      /const sourceParam = searchParams\.get\("source"\);[\s\S]*?useEffect\(\(\) => \{[\s\S]*?\}, \[sourceParam\]\);/
    );

    expect(sourceEffectMatch).not.toBeNull();
    const block = sourceEffectMatch[0];
    expect(block).toMatch(/sourceParam === "camera"/);
    expect(block).toMatch(/setCaptureTab\("upload"\)/);
    expect(block).toMatch(/fromCameraFab:\s*true/);
    expect(block).toMatch(/scrollToUploadControls\(\)/);
    expect(block).not.toMatch(/openCamera\(\)/);
    expect(block).not.toMatch(/pickFiles\(\)/);
    expect(block).not.toMatch(/pickFilesWithMemory\(\)/);
  });

  test('ScrollRestoration skips scroll-to-top only for camera FAB navigation to /closet/add and keeps top scroll elsewhere', () => {
    const origScrollTo = window.scrollTo;
    const scrollToSpy = jest.fn();
    window.scrollTo = scrollToSpy;

    try {
      mockLocation = { pathname: '/closet', search: '', hash: '', state: null, key: 'k1' };
      const { rerender } = render(<ScrollRestoration />);

      // Initial mount scrolls to top
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'instant' });
      scrollToSpy.mockClear();

      // Navigating via green camera FAB (?source=camera) skips ScrollRestoration's (0, 0) reset
      mockLocation = { pathname: '/closet/add', search: '?source=camera', hash: '', state: null, key: 'k2' };
      rerender(<ScrollRestoration />);
      expect(scrollToSpy).not.toHaveBeenCalled();

      // Replace transition stripping ?source=camera with state.fromCameraFab also skips (0, 0) reset
      mockLocation = { pathname: '/closet/add', search: '', hash: '', state: { fromCameraFab: true }, key: 'k3' };
      rerender(<ScrollRestoration />);
      expect(scrollToSpy).not.toHaveBeenCalled();

      // First-time visit to any other route still scrolls to top (0, 0)
      mockLocation = { pathname: '/stylist', search: '', hash: '', state: null, key: 'k4' };
      rerender(<ScrollRestoration />);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'instant' });
      scrollToSpy.mockClear();

      // Normal visit to /closet/add without ?source=camera still scrolls to top (0, 0)
      mockLocation = { pathname: '/closet/add', search: '', hash: '', state: null, key: 'k5' };
      rerender(<ScrollRestoration />);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'instant' });
    } finally {
      window.scrollTo = origScrollTo;
    }
  });
});
