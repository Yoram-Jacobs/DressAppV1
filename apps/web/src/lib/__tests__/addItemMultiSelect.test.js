import fs from 'fs';
import path from 'path';

describe('AddItem green camera button multi-select regression checks', () => {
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

  test('routes ?source=camera navigation to pickFiles() and depends on sourceParam', () => {
    const sourceEffectMatch = source.match(
      /const sourceParam = searchParams\.get\("source"\);[\s\S]*?useEffect\(\(\) => \{[\s\S]*?\}, \[sourceParam\]\);/
    );

    expect(sourceEffectMatch).not.toBeNull();
    const block = sourceEffectMatch[0];
    expect(block).toMatch(/sourceParam === "camera"/);
    expect(block).toMatch(/pickFiles\(\)/);
    expect(block).not.toMatch(/openCamera\(\)/);
    expect(block).not.toMatch(/pickFilesWithMemory\(\)/);
  });
});
