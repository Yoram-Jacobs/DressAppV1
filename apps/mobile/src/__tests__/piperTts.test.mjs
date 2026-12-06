/**
 * apps/mobile/src/__tests__/piperTts.test.mjs
 *
 * Unit & configuration integrity tests for the offline Piper TTS integration.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isPiperNativeAvailable,
  isSystemSpeechVoice,
  pickSystemVoice,
  systemSpeechLanguage,
  normalizeFsPath,
  resolvePiperVoiceArchive,
  stripMarkdownForSpeech,
} from '../services/piperTts.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '../..');

describe('piperTts helpers', () => {
  it('strips markdown formatting, links, code blocks, URLs, and emojis cleanly', () => {
    const raw = [
      '### Today’s Look ✨',
      '- Pair your **navy blazer** with [white sneakers](https://dressapp.co/items/1).',
      'Check `outfit_1` at https://example.com/shop.',
      '```json\n{"ignored": true}\n```',
    ].join('\n');

    const cleaned = stripMarkdownForSpeech(raw);
    assert.equal(
      cleaned,
      'Today’s Look Pair your navy blazer with white sneakers. Check outfit_1 at'
    );
  });

  it('normalizes file:// URIs to raw POSIX/Android paths', () => {
    assert.equal(
      normalizeFsPath('file:///data/user/0/com.project.dressapp/files/piper-voices'),
      '/data/user/0/com.project.dressapp/files/piper-voices'
    );
  });

  it('resolves supported Piper archives cleanly', () => {
    const ryan = resolvePiperVoiceArchive('en_US-ryan-medium');
    assert.equal(ryan.available, true);
    assert.equal(ryan.archiveName, 'vits-piper-en_US-ryan-medium.tar.bz2');
    assert.ok(ryan.url?.endsWith('/vits-piper-en_US-ryan-medium.tar.bz2'));

    const amy = resolvePiperVoiceArchive('en_US-amy-low');
    assert.equal(amy.available, true);
    assert.equal(amy.folderName, 'vits-piper-en_US-amy-low');

    for (const id of ['ar_JO-kareem-low', 'de_DE-thorsten-medium', 'nl_NL-alex-medium', 'hi_IN-rohan-medium', 'it_IT-riccardo-medium']) {
      const info = resolvePiperVoiceArchive(id);
      assert.equal(info.available, true, `${id} should resolve to an archive`);
      assert.ok(info.url?.startsWith('https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/'));
    }
  });

  it('maps Italian and Dutch to archive names that exist in the sherpa-onnx tts-models release', () => {
    assert.equal(resolvePiperVoiceArchive('it_IT-riccardo-medium').archiveName, 'vits-piper-it_IT-riccardo-x_low.tar.bz2');
    assert.equal(resolvePiperVoiceArchive('nl_NL-alex-medium').archiveName, 'vits-piper-nl_NL-alex-medium.tar.bz2');
    assert.equal(resolvePiperVoiceArchive('hi_IN-rohan-medium').archiveName, 'vits-piper-hi_IN-rohan-medium.tar.bz2');
  });

  it('uses the siwis-medium archive for French and picks a male-labelled system voice when one exists', () => {
    assert.equal(resolvePiperVoiceArchive('fr_FR-siwis-medium').archiveName, 'vits-piper-fr_FR-siwis-medium.tar.bz2');
    const voices = [
      { identifier: 'he-il-x-heb-network', name: 'he-il-x-heb-network', language: 'he-IL' },
      { identifier: 'he-il-male-1', name: 'Hebrew male', language: 'he-IL' },
      { identifier: 'en-us-female', name: 'English female', language: 'en-US' },
    ];
    assert.equal(pickSystemVoice(voices, 'he')?.identifier, 'he-il-male-1');
    assert.equal(pickSystemVoice([voices[0], { identifier: 'he-female', name: 'female', language: 'he-IL' }], 'he'), undefined);
  });

  it('routes Hebrew voices to the Android system speech engine instead of Piper', () => {
    assert.equal(isSystemSpeechVoice('he_IL-hebrew-medium'), true);
    assert.equal(isSystemSpeechVoice('he'), true);
    assert.equal(isSystemSpeechVoice('en_US-amy-low'), false);
    assert.equal(isSystemSpeechVoice('ja_JP-koko-medium'), true);
    assert.equal(systemSpeechLanguage('ja_JP-koko-medium'), 'ja-JP');
    assert.equal(isSystemSpeechVoice('hi_IN-rohan-medium'), false);
    assert.equal(isSystemSpeechVoice(undefined), false);
    assert.equal(systemSpeechLanguage('he_IL-hebrew-medium'), 'he-IL');
    assert.equal(resolvePiperVoiceArchive('he_IL-hebrew-medium').available, false);
  });

  it('marks unpublished voices like ja_JP-koko-medium unavailable with guidance', () => {
    const ja = resolvePiperVoiceArchive('ja_JP-koko-medium');
    assert.equal(ja.available, false);
    assert.match(ja.reason || '', /Japanese|en_US-amy-low/i);
  });

  it('guards native module availability safely in Node tests', () => {
    assert.equal(isPiperNativeAvailable(), false);
  });
});

describe('mobile native packaging configuration', () => {
  it('pins @siteed/sherpa-onnx.rn to exact 1.3.1 (retaining espeak-ng for Piper VITS)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies['@siteed/sherpa-onnx.rn'], '1.3.1');
  });

  it('declares expo-speech for Hebrew system text-to-speech', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'));
    assert.match(pkg.dependencies['expo-speech'], /57\./);
  });

  it('adds **/libonnxruntime.so to Android packaging.jniLibs.pickFirsts', () => {
    const gradle = fs.readFileSync(path.join(mobileRoot, 'android/app/build.gradle'), 'utf8');
    assert.match(gradle, /pickFirsts\s*\+=\s*\[[^\]]*'\*\*\/libonnxruntime\.so'/);
  });
});

describe('Sherpa-ONNX patch and DeveloperPanel i18n', () => {
  it('ships a patch-package fix for the sherpa-onnx.rn Kotlin TTS config and applies it on install', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts.postinstall, 'patch-package');
    assert.ok(pkg.devDependencies['patch-package']);
    const patch = fs.readFileSync(
      path.join(mobileRoot, 'patches', '@siteed+sherpa-onnx.rn+1.3.1.patch'),
      'utf8'
    );
    assert.match(patch, /OfflineTtsZipVoiceModelConfig/);
    assert.match(patch, /OfflineTtsSupertonicModelConfig/);
  });

  it('defines every devPiper* key in all 13 locales with matching placeholders', () => {
    const localesDir = path.resolve(mobileRoot, '../../packages/i18n/locales');
    const load = (l) => JSON.parse(fs.readFileSync(path.join(localesDir, `${l}.json`), 'utf8')).profile;
    const en = load('en');
    const keys = Object.keys(en).filter((k) => k.startsWith('devPiper'));
    assert.ok(keys.length >= 19);
    const placeholders = (s) => (String(s).match(/{{\w+}}/g) || []).sort().join();
    for (const lang of ['en', 'he', 'ar', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'ru', 'zh', 'ja', 'hi']) {
      const profile = load(lang);
      for (const key of keys) {
        assert.ok(profile[key], `${lang}.profile.${key} is missing`);
        assert.equal(placeholders(profile[key]), placeholders(en[key]), `${lang}.profile.${key} placeholders`);
      }
    }
  });
});