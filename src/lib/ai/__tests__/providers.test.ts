import { describe, expect, it } from 'vitest';
import { AI_MODEL_CATALOG, extractJsonObject, findModelOption } from '../providers';

describe('AI multi-provider utilities', () => {
  it('strips think blocks and markdown fences when extracting JSON', () => {
    const raw =
      '<think>analyzing gold structure...</think>\n```json\n{"ok":true,"verdict":"WAIT"}\n```\nDone.';
    expect(JSON.parse(extractJsonObject(raw))).toEqual({
      ok: true,
      verdict: 'WAIT',
    });
  });

  it('extracts plain JSON cleanly without extra wrappers', () => {
    const raw = '  {"verdict":"ENTER_BUY","confidence":82}  ';
    expect(JSON.parse(extractJsonObject(raw))).toEqual({
      verdict: 'ENTER_BUY',
      confidence: 82,
    });
  });

  it('includes live Groq, NVIDIA NIM, Gemini, and OpenCode models', () => {
    expect(findModelOption('groq', 'openai/gpt-oss-120b')).toBeDefined();
    expect(findModelOption('groq', 'qwen/qwen3.8-27b')).toBeDefined();
    expect(
      findModelOption('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b'),
    ).toBeDefined();
    expect(
      findModelOption('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b'),
    ).toBeDefined();
    expect(
      findModelOption('nvidia', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'),
    ).toBeDefined();
    expect(findModelOption('nvidia', 'z-ai/glm-5.3-flash')).toBeDefined();
    expect(findModelOption('nvidia', 'qwen/qwen4-35b-a3b')).toBeDefined();
    expect(findModelOption('opencode', 'deepseek-v4.1-flash-free')).toBeDefined();
    expect(findModelOption('opencode', 'big-pickle')).toBeDefined();
    expect(findModelOption('gemini', 'gemini-helium')).toBeDefined();
    expect(AI_MODEL_CATALOG.length).toBeGreaterThanOrEqual(24);
  });
});
