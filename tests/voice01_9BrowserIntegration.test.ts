import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import http from 'node:http';
import * as esbuild from 'esbuild';

function createValidWavBytes(durationMs = 250): Buffer {
  const sampleRate = 16000;
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataBytes = numSamples * 2;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + dataBytes, true);
  buf.set([0x57, 0x41, 0x56, 0x45], 8);
  buf.set([0x66, 0x6d, 0x74, 0x20], 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  buf.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 16000);
    view.setInt16(44 + i * 2, sample, true);
  }
  return Buffer.from(buf);
}

describe('Milestone 01.9 — Integrated Browser Voice Validation (Chromium)', () => {
  let server: http.Server | null = null;
  let browser: Browser | null = null;
  let baseUrl = '';

  beforeAll(async () => {
    const built = await esbuild.build({
      stdin: {
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { VoicePanel } from './src/client/VoicePanel';
          createRoot(document.getElementById('root')!).render(React.createElement(VoicePanel));
        `,
        resolveDir: process.cwd(),
        loader: 'tsx',
      },
      bundle: true,
      write: false,
      format: 'esm',
    });
    const jsBundle = built.outputFiles[0].text;

    server = http.createServer((req, res) => {
      if (req.url === '/bundle.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(jsBundle);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!DOCTYPE html><html><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>');
    });

    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
  }, 30000);

  afterAll(async () => {
    await browser?.close();
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()));
    }
  });

  async function openVoicePage(): Promise<Page> {
    const context = await browser!.newContext({ permissions: ['microphone'] });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /push to talk/i }).waitFor({ state: 'visible', timeout: 10000 });
    return page;
  }

  it('acquires fake microphone, transitions listening -> idle, switches languages, and plays WAV', async () => {
    const page = await openVoicePage();
    await page.addInitScript(() => {
      (window as unknown as { __playCount: number; __pauseCount: number }).__playCount = 0;
      (window as unknown as { __playCount: number; __pauseCount: number }).__pauseCount = 0;
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        (window as unknown as { __playCount: number }).__playCount += 1;
        return origPlay.call(this);
      };
      const origPause = HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.pause = function () {
        (window as unknown as { __pauseCount: number }).__pauseCount += 1;
        return origPause.call(this);
      };
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /push to talk/i }).waitFor({ state: 'visible', timeout: 10000 });

    const ttsRequests: Array<{ text: string; language: string; agentId?: string }> = [];
    const wavBytes = createValidWavBytes(250);

    await page.route('**/api/voice/tts', async (route) => {
      const body = route.request().postDataJSON() as { text: string; language: string; agentId?: string };
      ttsRequests.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: wavBytes,
      });
    });

    // 1. Microphone start -> listening -> stop -> idle
    const pttBtn = page.getByRole('button', { name: /push to talk/i });
    const stopBtn = page.getByRole('button', { name: /^stop$/i });
    await pttBtn.click();
    await page.waitForFunction(() => document.querySelector('[aria-pressed="true"]') !== null);
    expect(await pttBtn.getAttribute('aria-pressed')).toBe('true');
    expect(await stopBtn.isEnabled()).toBe(true);
    await stopBtn.click();
    await page.waitForFunction(() => document.querySelector('[aria-pressed="false"]') !== null);
    expect(await pttBtn.getAttribute('aria-pressed')).toBe('false');
    expect(await stopBtn.isDisabled()).toBe(true);

    // 2. Language switching via text fallback (MockSpeechProvider STT) + real WAV playback
    const input = page.locator('input[type="text"], textarea').first();
    for (const utterance of [
      'Find pizza places near me',
      'आसपास कोई मेडिकल स्टोर है क्या?',
      'నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?',
    ]) {
      const responsePromise = page.waitForResponse('**/api/voice/tts');
      await input.fill(utterance);
      await input.press('Enter');
      await responsePromise;
    }

    await page.waitForFunction(() => (window as unknown as { __playCount: number }).__playCount === 3);
    expect(ttsRequests.map((r) => r.language)).toEqual(['en-IN', 'hi-IN', 'te-IN']);
    expect(ttsRequests.every((r) => r.agentId === 'jarvis')).toBe(true);

    // 3. Barge-in: record pauseCount before Push to Talk, then verify Push to Talk increments pauseCount
    const pauseCountBefore = await page.evaluate(() => (window as unknown as { __pauseCount: number }).__pauseCount);
    await pttBtn.click();
    await page.waitForFunction(() => document.querySelector('[aria-pressed="true"]') !== null);
    expect(await pttBtn.getAttribute('aria-pressed')).toBe('true');
    const pauseCountAfter = await page.evaluate(() => (window as unknown as { __pauseCount: number }).__pauseCount);
    expect(pauseCountAfter).toBeGreaterThan(pauseCountBefore);
    await stopBtn.click();
    await page.context().close();
  }, 20000);

  it('surfaces user-visible 503 error and cancels in-flight /api/voice/tts on Cancel', async () => {
    const page = await openVoicePage();

    await page.route('**/api/voice/tts', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'LIVE_PROVIDER_DISABLED' }),
      });
    });

    const input = page.locator('input[type="text"], textarea').first();
    const errResPromise = page.waitForResponse('**/api/voice/tts');
    await input.fill('Check network resilience');
    await input.press('Enter');
    await errResPromise;

    const alert = page.getByTestId('mic-error');
    await alert.waitFor({ state: 'visible', timeout: 5000 });
    expect(await alert.textContent()).toContain('HTTP 503');

    // Now test cancelling an in-flight /api/voice/tts request
    let notifyRequestStarted!: () => void;
    const requestStarted = new Promise<void>((r) => {
      notifyRequestStarted = r;
    });

    await page.unroute('**/api/voice/tts');
    await page.route('**/api/voice/tts', async (_route) => {
      notifyRequestStarted();
      // Hold request open until browser aborts it on Cancel
    });

    const requestFailedPromise = page.waitForEvent(
      'requestfailed',
      (req) => req.url().includes('/api/voice/tts')
    );

    await input.fill('Cancel while pending');
    await input.press('Enter');
    await requestStarted;
    await page.getByRole('button', { name: /cancel/i }).click();

    const failedReq = await requestFailedPromise;
    expect(failedReq.failure()?.errorText).toContain('ERR_ABORTED');
    const pttBtn = page.getByRole('button', { name: /push to talk/i });
    expect(await pttBtn.isEnabled()).toBe(true);
    await page.context().close();
  }, 20000);
});
