import { describe, expect, it } from 'vitest';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import type { Candle } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import {
  validateAndClampAiOutput,
  type ParsedAiPayload,
} from '../geminiAnalyst';

function makeBasePayload(overrides: Partial<ParsedAiPayload> = {}): ParsedAiPayload {
  return {
    verdict: 'WAIT',
    confidence: 55,
    headlineAr: 'انتظر',
    headlineHighlightAr: 'انتظر',
    headlineEn: 'Wait',
    headlineHighlightEn: 'Wait',
    actionTitleAr: 'انتظار',
    actionTitleEn: 'WAIT',
    instructionAr: 'دخول عند 4,330 ووقف عند 4,310',
    instructionEn: 'Watch entry near 4,330 with stop at 4,310.',
    invalidationAr: 'كسر 4,310 يلغي الفكرة',
    invalidationEn: 'Break below 4,310 invalidates.',
    ...overrides,
  };
}

describe('LOLIA v9 AI Grounding & Anti-Trap Guards', () => {
  it('clamps inflated AI confidence and blocks AI from upgrading WAIT into ENTER_BUY', () => {
    const base = analyzeMarketSmc(REPLAY_PRESET_CANDLES.slice(0, 23), null, {
      symbol: 'XAUUSD',
    });
    expect(base.verdict).toBe('WAIT');

    const guarded = validateAndClampAiOutput(
      base,
      makeBasePayload({
        verdict: 'ENTER_BUY',
        confidence: 95,
      }),
    );
    expect(guarded.safeVerdict).toBe('WAIT');
    expect(guarded.safeConfidence).toBeLessThanOrEqual(65);
  });

  it('catches and neutralizes hallucinated prices outside verified market range', () => {
    const base = analyzeMarketSmc(REPLAY_PRESET_CANDLES.slice(0, 31), null, {
      symbol: 'XAUUSD',
    });
    expect(base.lastPrice).toBeGreaterThan(4000);

    // Valid grounded prices pass cleanly
    const clean = validateAndClampAiOutput(
      base,
      makeBasePayload({
        verdict: 'ENTER_BUY',
        confidence: 85,
        instructionEn: `Enter BUY near ${base.setup!.entry.toFixed(2)} with stop ${base.setup!.stopLoss.toFixed(2)}.`,
        instructionAr: `ادخل شراء عند ${base.setup!.entry.toFixed(2)} والوقف ${base.setup!.stopLoss.toFixed(2)}.`,
        invalidationEn: `Invalidated below ${base.setup!.stopLoss.toFixed(2)}.`,
        invalidationAr: `الإلغاء أسفل ${base.setup!.stopLoss.toFixed(2)}.`,
      }),
    );
    expect(clean.hallucinationGuarded).toBe(false);

    // Hallucinated Gold price (2,100 vs ~4,330) gets replaced by deterministic verified text
    const bad = validateAndClampAiOutput(
      base,
      makeBasePayload({
        verdict: 'ENTER_BUY',
        confidence: 85,
        instructionEn: 'Enter BUY at 2,100.00 targeting 2,400.00.',
        invalidationEn: 'Stop at 2,050.00.',
      }),
    );
    expect(bad.hallucinationGuarded).toBe(true);
    expect(bad.instructionEn).toBe(base.instructionEn);
    expect(bad.invalidationEn).toBe(base.invalidationEn);
  });

  it('blocks opposing liquidity sweep traps and never confirms SELL with a bullish rejection bar', () => {
    // Build a bearish structure where the latest closed bar sweeps a prior swing low
    // and closes back UP with a bullish hammer/pin-bar (BULLISH_SSL_SWEEP)
    const t0 = 1_760_000_000;
    const bars: Candle[] = [];
    for (let i = 0; i < 40; i++) {
      const p = 3050 - i * 1.2 + Math.sin(i / 2) * 8;
      bars.push({
        time: t0 + i * 3600,
        open: Number(p.toFixed(2)),
        high: Number((p + 4).toFixed(2)),
        low: Number((p - 4).toFixed(2)),
        close: Number((p - 0.5).toFixed(2)),
        volume: 100,
      });
    }
    const last = bars[bars.length - 1];
    // Find lowest low in prior bars and sweep below it with strong close back up
    const minLow = Math.min(...bars.slice(-20).map((b) => b.low));
    const swept: Candle = {
      time: last.time + 3600,
      open: minLow + 3,
      high: minLow + 6,
      low: minLow - 8,
      close: minLow + 5.5,
      volume: 300,
    };
    const forming: Candle = {
      time: swept.time + 3600,
      open: swept.close,
      high: swept.close + 2,
      low: swept.close - 1,
      close: swept.close + 1,
      volume: 50,
    };

    const res = analyzeMarketSmc([...bars, swept, forming], null, {
      symbol: 'XAUUSD',
    });
    // Must NEVER fire ENTER_SELL after a fresh bullish SSL sweep
    expect(res.verdict).not.toBe('ENTER_SELL');
    if (res.setup?.side === 'SELL') {
      expect(res.structure.rejectionConfirmed).toBe(false);
    }
  });
});
