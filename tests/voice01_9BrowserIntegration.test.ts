import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import http from 'node:http';
import * as esbuild from 'esbuild';

function createValidWavBase64(pcm: number[] = [1, 2, 3, 4]): string {
  const buf = new Uint8Array(44 + pcm.length);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + pcm.length, true);
  buf.set([0x57, 0x41, 0x56, 0x45], 8);
  buf.set([0x66, 0x6d, 0x74, 0x20], 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  buf.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, pcm.length, true);
  buf.set(pcm, 44);
  return Buffer.from(buf).toString('base64');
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

  it('acquires fake microphone, switches en-IN / hi-IN / te-IN, and plays mocked WAV', async () => {
    const page = await openVoicePage();
    const ttsRequests: Array<{ text: string; language: string; agentId?: string }> = [];
    const wavBytes = Buffer.from(createValidWavBase64([10, 20, 30, 40]), 'base64');

    await page.route('**/api/voice/tts', async (route) => {
      const body = route.request().postDataJSON() as { text: string; language: string; agentId?: string };
      ttsRequests.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: wavBytes,
      });
    });

    // 1. Microphone start/stop
    await page.getByRole('button', { name: /push to talk/i }).click();
    await page.waitForTimeout(100);
    await page.getByRole('button', { name: /stop/i }).click();

    // 2. Language switching via fallback text input (MockSpeechProvider STT)
    const input = page.locator('input[type="text"], textarea').first();
    for (const utterance of [
      'Find pizza places near me',
      'आसपास कोई मेडिकल स्टोर है क्या?',
      'నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?',
    ]) {
      await input.fill(utterance);
      await input.press('Enter');
      await page.waitForTimeout(150);
    }

    expect(ttsRequests.length).toBe(3);
    expect(ttsRequests.map((r) => r.language)).toEqual(['en-IN', 'hi-IN', 'te-IN']);
    expect(ttsRequests.every((r) => r.agentId === 'jarvis')).toBe(true);
    await page.context().close();
  }, 20000);

  it('handles /api/voice/tts 503 failure and Cancel barge-in without hanging UI', async () => {
    const page = await openVoicePage();

    await page.route('**/api/voice/tts', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'LIVE_PROVIDER_DISABLED' }),
      });
    });

    const input = page.locator('input[type="text"], textarea').first();
    await input.fill('Check network resilience');
    await input.press('Enter');
    await page.waitForTimeout(150);

    await page.getByRole('button', { name: /cancel/i }).click();
    const startBtn = page.getByRole('button', { name: /push to talk/i });
    expect(await startBtn.isEnabled()).toBe(true);
    await page.context().close();
  }, 20000);
});
