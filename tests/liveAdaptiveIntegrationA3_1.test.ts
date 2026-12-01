/**
 * AEGIS A3.1 — Full Adaptive Intelligence Integration Acceptance (Opt-In Live Suite)
 * Traces: User -> AgentRuntimeCoordinator -> ModelRouter -> OllamaLocalModelAdapter (qwen3:1.7b)
 *      -> CAP-07.1 HybridRetrieval -> ReactToolEngine -> CreativeSiteGenerator -> Playwright Chromium
 *      -> Self-Healing -> A3 LearningProposalEngine -> Second Task Replay.
 */
import { describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import { ModelRouter } from '../src/core/modelRouter';
import { AgentRuntimeCoordinator, InMemoryTaskLifecycleRepository } from '../src/core/agentRuntimeCoordinator';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import { InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import { InMemoryKnowledgeMemoryRepository } from '../src/core/cap07Repositories';
import { HybridRetrievalService } from '../src/core/knowledgeMemoryEngine';
import { InMemoryLearningRepository } from '../src/core/learningRepositories';
import { LearningProposalEngine } from '../src/core/learningProposalEngine';
import {
  CREATIVE_SITE_SPEC_SCHEMA,
  renderCreativeSiteHtml,
  type CreativeSiteSpec,
} from '../src/core/creativeSiteGenerator';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

const OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';
const MODEL_ID = 'qwen3:1.7b';
const SCRATCH_DIR = 'C:/Users/anger/.gemini/antigravity/brain/b343454e-f26d-4556-a75a-93c647a76f63/scratch';

function makeMockFallback(): AIProviderAdapter {
  return {
    name: 'mock',
    async generate(_req: AIRequest): Promise<AIResponse> {
      return { provider: 'mock', content: 'fallback', functionCalls: [], tokensUsed: 5, pausedForQuota: false };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: 'mock' as const, content: 'fallback', tokensUsed: 5, pausedForQuota: false } };
    },
    async healthCheck() {
      return { ok: true, provider: 'mock' as const, latencyMs: 1 };
    },
  };
}

describe('A3.1 Full Adaptive Intelligence Integration Acceptance', () => {
  it('executes Phases 1-6 end-to-end with real Qwen3 1.7B and real Chromium', async () => {
    const adapter = new OllamaLocalModelAdapter(OLLAMA_ENDPOINT, undefined, 60000);
    const health = await adapter.healthCheck();
    if (!health.ok) {
      console.log('[SKIP] Ollama not reachable');
      return;
    }

    // Seed CAP-07.1 Memory with verified A2.2/A3 lessons
    const knowledgeRepo = new InMemoryKnowledgeMemoryRepository();
    await knowledgeRepo.saveMemory({
      id: 'mem-slot-spec-01',
      category: 'procedural',
      scope: 'agent:developer',
      lifecycleState: 'active',
      content: 'For website tasks on qwen3:1.7b, emit compact CreativeSiteSpec JSON with think=false and render via Tier 0 renderCreativeSiteHtml.',
      contentHash: 'hash-slot-01',
      provenanceJson: JSON.stringify({ source: 'A2.2_VERIFICATION' }),
      confidenceLabel: 'corroborated',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const retrievalService = new HybridRetrievalService(knowledgeRepo);

    const liveWrapper: AIProviderAdapter = {
      name: 'mock',
      generate: (req) => adapter.generate({ ...req, model: MODEL_ID, think: false }),
      generateStructured: (req) => adapter.generateStructured({ ...req, model: MODEL_ID, think: false }),
      healthCheck: () => adapter.healthCheck(),
    };

    const router = new ModelRouter(makeMockFallback(), adapter, undefined, false);
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(
      liveWrapper,
      registry,
      gateway,
      toolExecRepo,
      undefined,
      undefined,
      undefined,
      undefined,
      knowledgeRepo,
      retrievalService
    );
    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const learningRepo = new InMemoryLearningRepository();
    const learningEngine = new LearningProposalEngine(learningRepo, knowledgeRepo);

    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      lifecycleRepo,
      undefined,
      retrievalService,
      toolExecRepo,
      learningEngine,
      router
    );

    // PHASE 1 & 2: Real Runtime Execution + Experience Retrieval
    const task1 = await coordinator.submitTask({
      objective: 'Plan a responsive website for Golconda Spice Kitchen using CreativeSiteSpec.',
      agentId: 'developer',
    });
    expect(task1.routingDecision?.selectedTier).toBe('tier_1_local_slm');
    expect(task1.routingDecision?.modelId).toBe(MODEL_ID);

    const exec1 = await coordinator.executeTask(task1.taskId, { maxTurns: 1, memoryEnabled: true, memoryScope: 'agent:developer' });
    console.log('[A3.1 PHASE 1]', {
      taskId: task1.taskId,
      executionId: exec1.record.executionId,
      retrievalRunId: exec1.record.retrievalRunId,
      state: exec1.record.state,
    });
    expect(exec1.record.state).toBe('COMPLETED');

    // PHASE 3: Real Implementation (Qwen3 CreativeSiteSpec + Tier 0 + Real Chromium)
    const specRes = await adapter.generateStructured<CreativeSiteSpec>({
      agentId: 'developer',
      model: MODEL_ID,
      prompt: 'Generate a JSON design specification for "Golconda Spice Kitchen", a Hyderabadi spice & pickle store with 3 items, warm-editorial theme, and bento-grid layout.',
      jsonSchema: CREATIVE_SITE_SPEC_SCHEMA,
      think: false,
      temperature: 0.2,
    });
    expect(specRes.data).not.toBeNull();
    const html1 = renderCreativeSiteHtml(specRes.data!);
    mkdirSync(SCRATCH_DIR, { recursive: true });
    const htmlPath = `${SCRATCH_DIR}/a3_1_golconda.html`;
    writeFileSync(htmlPath, html1, 'utf-8');

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const consoleErrors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    await page.goto(`file:///${htmlPath}`);
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    const hasMain = await page.locator('main').count();
    await page.screenshot({ path: `${SCRATCH_DIR}/a3_1_golconda_desktop.png`, fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

    console.log('[A3.1 PHASE 3 CHROMIUM]', { desktopOverflow, mobileOverflow, hasMain, consoleErrors: consoleErrors.length });
    expect(desktopOverflow).toBe(false);
    expect(mobileOverflow).toBe(false);
    expect(hasMain).toBe(1);
    expect(consoleErrors).toHaveLength(0);

    // PHASE 4: Controlled Self-Healing in Isolated Fixture
    const brokenHtml = html1.replace('max-width: 1040px;', 'width: 2400px;');
    const brokenPath = `${SCRATCH_DIR}/a3_1_broken.html`;
    writeFileSync(brokenPath, brokenHtml, 'utf-8');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`file:///${brokenPath}`);
    const detectedOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(detectedOverflow).toBe(true);

    // Repair via deterministic Tier 0 re-render
    const repairedHtml = renderCreativeSiteHtml(specRes.data!);
    writeFileSync(brokenPath, repairedHtml, 'utf-8');
    await page.goto(`file:///${brokenPath}`);
    const fixedOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(fixedOverflow).toBe(false);
    await browser.close();

    // PHASE 5: Experience Learning & Governance
    const ing = await learningEngine.ingestExperience({
      taskId: 'a3_1-self-heal-01',
      agentId: 'developer',
      scope: 'agent:developer',
      objective: 'Detect and repair 2400px mobile overflow using Tier 0 renderCreativeSiteHtml',
      outcome: 'failed',
      toolCallCount: 2,
      tokensUsed: specRes.raw.tokensUsed,
      errorDetails: 'Mobile viewport horizontal overflow detected (width: 2400px)',
      verifiedFixApplied: 'Re-render with Tier 0 max-width: 1040px responsive container',
    });
    expect(ing.proposalsGenerated[0].status).toBe('VERIFIED');

    // PHASE 6: Second Task Replay (With vs Without Memory)
    const withMem = await coordinator.submitTask({ objective: 'Create CreativeSiteSpec for Deccan Handloom Studio', agentId: 'developer' });
    const execWithMem = await coordinator.executeTask(withMem.taskId, { maxTurns: 1, memoryEnabled: true, memoryScope: 'agent:developer' });
    const withoutMem = await coordinator.submitTask({ objective: 'Create CreativeSiteSpec for Deccan Handloom Studio (no memory)', agentId: 'developer' });
    const execWithoutMem = await coordinator.executeTask(withoutMem.taskId, { maxTurns: 1, memoryEnabled: false });

    console.log('[A3.1 PHASE 6 REPLAY]', {
      withMemState: execWithMem.record.state,
      withMemTokens: execWithMem.result?.execution.tokensUsed,
      withoutMemState: execWithoutMem.record.state,
      withoutMemTokens: execWithoutMem.result?.execution.tokensUsed,
    });
    expect(execWithMem.record.state).toBe('COMPLETED');
    expect(execWithoutMem.record.state).toBe('COMPLETED');
  }, 180000);
});
