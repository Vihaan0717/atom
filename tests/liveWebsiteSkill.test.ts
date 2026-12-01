/**
 * Live Opt-In Benchmark: Ollama (qwen3:1.7b) Slot-Based Website Generation
 * Compares think: false vs think: true for CreativeSiteSpec JSON + Tier 0 renderCreativeSiteHtml.
 */
import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import {
  CREATIVE_SITE_SPEC_SCHEMA,
  renderCreativeSiteHtml,
  type CreativeSiteSpec,
} from '../src/core/creativeSiteGenerator';

const OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';
const MODEL_ID = 'qwen3:1.7b';
const OUT_DIR = 'C:/Users/anger/.gemini/antigravity/brain/b343454e-f26d-4556-a75a-93c647a76f63/scratch';
const OUT_FILE = `${OUT_DIR}/ollama_website.html`;

describe('Live Opt-In Benchmark: Slot-Based Website Generation (qwen3:1.7b)', () => {
  it('generates CreativeSiteSpec JSON with think: false and renders accessible HTML', async () => {
    const adapter = new OllamaLocalModelAdapter(OLLAMA_ENDPOINT, undefined, 60000);
    const health = await adapter.healthCheck();
    if (!health.ok) return;

    const prompt = `Generate a JSON design specification for "Kaveri Roasters", an Indian specialty coffee shop in Hyderabad with 3 menu items, warm-editorial theme, and bento-grid layout.`;

    const res = await adapter.generateStructured<CreativeSiteSpec>({
      agentId: 'developer',
      model: MODEL_ID,
      prompt,
      jsonSchema: CREATIVE_SITE_SPEC_SCHEMA,
      think: false,
      temperature: 0.2,
    });

    console.log(
      `[SLOT think=false] Latency: ${res.raw.latencyMs}ms | Tokens: ${res.raw.tokensUsed} | Tok/s: ${res.raw.tokensPerSecond ?? 'n/a'}`
    );
    expect(res.data).not.toBeNull();
    expect(res.data?.items?.length).toBeGreaterThanOrEqual(1);

    const html = renderCreativeSiteHtml(res.data!);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(OUT_FILE, html, 'utf-8');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('prefers-reduced-motion: reduce');
    expect(html).toContain(':focus-visible');
  }, 90000);

  it('benchmarks CreativeSiteSpec JSON with think: true for comparison', async () => {
    const adapter = new OllamaLocalModelAdapter(OLLAMA_ENDPOINT, undefined, 60000);
    const health = await adapter.healthCheck();
    if (!health.ok) return;

    const prompt = `Generate a JSON design specification for "Kaveri Roasters", an Indian specialty coffee shop in Hyderabad with 3 menu items, warm-editorial theme, and bento-grid layout.`;

    const res = await adapter.generateStructured<CreativeSiteSpec>({
      agentId: 'developer',
      model: MODEL_ID,
      prompt,
      jsonSchema: CREATIVE_SITE_SPEC_SCHEMA,
      think: true,
      temperature: 0.2,
    });

    console.log(
      `[SLOT think=true] Latency: ${res.raw.latencyMs}ms | Tokens: ${res.raw.tokensUsed} | Tok/s: ${res.raw.tokensPerSecond ?? 'n/a'}`
    );
    expect(res.data).not.toBeNull();
  }, 90000);
});
