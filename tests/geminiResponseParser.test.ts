import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  GeminiModelAdapter,
  ProviderError,
  QuotaGuard,
  parseGeminiResponse,
} from '../src/core/aiAdapter';

const MODEL = 'gemini-3.6-flash';

describe('parseGeminiResponse (P0.4 multipart & completion diagnostics)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. extracts single text part', () => {
    const res = parseGeminiResponse(
      {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Hello AEGIS' }] } }],
      },
      MODEL,
    );
    expect(res.text).toBe('Hello AEGIS');
    expect(res.completionStatus).toBe('COMPLETE');
  });

  it('2. concatenates multiple text parts in order', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: 'Part A. ' }, { text: 'Part B.' }] },
          },
        ],
      },
      MODEL,
    );
    expect(res.text).toBe('Part A. Part B.');
  });

  it('3. handles text followed by another text part', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: 'First\n' }, { text: 'Second' }] },
          },
        ],
      },
      MODEL,
    );
    expect(res.text).toBe('First\nSecond');
  });

  it('4. excludes thought part followed by final answer', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: 'INTERNAL_SECRET_REASONING' },
                { text: 'Final user-facing answer.' },
              ],
            },
          },
        ],
      },
      MODEL,
    );
    expect(res.text).toBe('Final user-facing answer.');
    expect(res.text).not.toContain('INTERNAL_SECRET_REASONING');
    expect(res.partTypes).toEqual(['thought', 'text']);
  });

  it('5. rejects thought-only response as EMPTY_USER_VISIBLE_TEXT', () => {
    expect(() =>
      parseGeminiResponse(
        {
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ thought: true, text: 'Only reasoning' }] },
            },
          ],
        },
        MODEL,
      ),
    ).toThrowError(ProviderError);
  });

  it('6. parses function-call-only response with thoughtSignature', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  functionCall: { name: 'lookupHydroponics', args: { crop: 'lettuce' } },
                  thoughtSignature: 'sig-123',
                },
              ],
            },
          },
        ],
      },
      MODEL,
    );
    expect(res.completionStatus).toBe('FUNCTION_CALL');
    expect(res.functionCalls).toEqual([
      { name: 'lookupHydroponics', args: { crop: 'lettuce' }, thoughtSignature: 'sig-123' },
    ]);
  });

  it('7. parses text and function-call combination', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { text: 'Checking data...' },
                { functionCall: { name: 'fetchMetrics', args: { region: 'Hyderabad' } } },
              ],
            },
          },
        ],
      },
      MODEL,
    );
    expect(res.text).toBe('Checking data...');
    expect(res.functionCalls).toHaveLength(1);
    expect(res.completionStatus).toBe('COMPLETE');
  });

  it('8. reports PROMPT_BLOCKED when no candidates and promptFeedback.blockReason exists', () => {
    try {
      parseGeminiResponse({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } }, MODEL);
      expect.fail('Expected ProviderError');
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderError);
      expect((err as ProviderError).details.errorCode).toBe('PROMPT_BLOCKED');
      expect((err as ProviderError).details.safeMessage).toContain('SAFETY');
    }
  });

  it('9. classifies SAFETY finishReason', () => {
    try {
      parseGeminiResponse({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }, MODEL);
      expect.fail('Expected ProviderError');
    } catch (err) {
      expect((err as ProviderError).details.errorCode).toBe('SAFETY');
    }
  });

  it('10. classifies RECITATION finishReason', () => {
    try {
      parseGeminiResponse({ candidates: [{ finishReason: 'RECITATION', content: { parts: [] } }] }, MODEL);
      expect.fail('Expected ProviderError');
    } catch (err) {
      expect((err as ProviderError).details.errorCode).toBe('RECITATION');
    }
  });

  it('11. distinguishes MAX_TOKENS with partial text as PARTIAL_MAX_TOKENS', () => {
    const res = parseGeminiResponse(
      {
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Partial output...' }] } }],
      },
      MODEL,
    );
    expect(res.text).toBe('Partial output...');
    expect(res.finishReason).toBe('MAX_TOKENS');
    expect(res.completionStatus).toBe('PARTIAL_MAX_TOKENS');
  });

  it('12. classifies MAX_TOKENS without text as MAX_TOKENS error', () => {
    try {
      parseGeminiResponse(
        {
          candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ thought: true, text: 'Hidden' }] } }],
        },
        MODEL,
      );
      expect.fail('Expected ProviderError');
    } catch (err) {
      expect((err as ProviderError).details.errorCode).toBe('MAX_TOKENS');
    }
  });

  it('13. rejects empty parts', () => {
    expect(() =>
      parseGeminiResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [] } }] }, MODEL),
    ).toThrowError(ProviderError);
  });

  it('14. rejects missing candidate content', () => {
    expect(() => parseGeminiResponse({ candidates: [{ finishReason: 'STOP' }] }, MODEL)).toThrowError(
      ProviderError,
    );
  });

  it('15. ignores unexpected non-text parts while keeping valid text', () => {
    const res = parseGeminiResponse(
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { inlineData: { mimeType: 'image/png', data: 'abc' } },
                { text: 'Valid text' },
              ],
            },
          },
        ],
      },
      MODEL,
    );
    expect(res.text).toBe('Valid text');
    expect(res.partTypes).toEqual(['non-text', 'text']);
  });

  it('16. rejects malformed response structure', () => {
    expect(() => parseGeminiResponse(null as unknown as Record<string, never>, MODEL)).toThrowError(
      ProviderError,
    );
  });

  it('17. preserves valid usageMetadata, responseId, and modelVersion', () => {
    const res = parseGeminiResponse(
      {
        responseId: 'resp-001',
        modelVersion: 'gemini-3.6-flash-001',
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, totalTokenCount: 30 },
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'OK' }] } }],
      },
      MODEL,
    );
    expect(res.responseId).toBe('resp-001');
    expect(res.modelVersion).toBe('gemini-3.6-flash-001');
    expect(res.usageMetadata?.totalTokenCount).toBe(30);
  });

  it('18. handles missing optional metadata gracefully', () => {
    const res = parseGeminiResponse(
      {
        candidates: [{ content: { parts: [{ text: 'Minimal' }] } }],
      },
      MODEL,
    );
    expect(res.text).toBe('Minimal');
    expect(res.responseId).toBeUndefined();
    expect(res.usageMetadata).toBeUndefined();
  });

  it('19. GeminiModelAdapter.generate throws MODEL_TOOL_CALL_UNSUPPORTED on functionCall-only response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ functionCall: { name: 'deleteDatabase', args: {} } }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const adapter = new GeminiModelAdapter({ apiKey: 'test-key', model: MODEL }, new QuotaGuard());
    await expect(adapter.generate({ agentId: 'jarvis', prompt: 'hello' })).rejects.toMatchObject({
      details: { errorCode: 'MODEL_TOOL_CALL_UNSUPPORTED' },
    });
  });

  it('20. GeminiModelAdapter.generate maps AbortError to ProviderError PROVIDER_TIMEOUT (HTTP 504)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      }),
    );

    const adapter = new GeminiModelAdapter({ apiKey: 'test-key', model: MODEL, timeoutMs: 50 }, new QuotaGuard());
    await expect(adapter.generate({ agentId: 'jarvis', prompt: 'hello' })).rejects.toMatchObject({
      details: { errorCode: 'PROVIDER_TIMEOUT', httpStatus: 504 },
    });
  });
});
