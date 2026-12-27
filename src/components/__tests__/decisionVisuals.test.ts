import { describe, expect, it } from 'vitest';
import { CHART_THEMES } from '@/lib/chart/chartThemes';
import {
  computeKillzoneTimeline,
  computeLadderPositions,
} from '../DecisionVisuals';

describe('DecisionVisuals helpers & chart themes', () => {
  it('computes proportional BUY and SELL ladder positions accurately', () => {
    const buy = computeLadderPositions({
      side: 'BUY',
      entry: 100,
      stopLoss: 90,
      tp1: 110,
      tp2: 120,
      livePrice: 105,
    });
    expect(buy).not.toBeNull();
    expect(buy!.slPct).toBe(0);
    expect(buy!.entryPct).toBeCloseTo(33.3, 0);
    expect(buy!.livePct).toBe(50);
    expect(buy!.tp2Pct).toBe(100);

    // Clamps runaway live price inside [0, 100]
    const clamped = computeLadderPositions({
      side: 'BUY',
      entry: 100,
      stopLoss: 90,
      tp1: 110,
      tp2: 120,
      livePrice: 150,
    });
    expect(clamped!.livePct).toBe(100);

    // Handles SELL orientation cleanly
    const sell = computeLadderPositions({
      side: 'SELL',
      entry: 100,
      stopLoss: 110,
      tp1: 90,
      tp2: 80,
      livePrice: 95,
    });
    expect(sell!.isBuy).toBe(false);
    expect(sell!.slPct).toBe(100);
    expect(sell!.tp2Pct).toBe(0);

    // Invalid equal levels return null safely
    expect(
      computeLadderPositions({
        side: 'BUY',
        entry: 100,
        stopLoss: 100,
        tp1: 100,
        tp2: 100,
        livePrice: 100,
      }),
    ).toBeNull();
  });

  it('computes accurate 24h UTC killzone timeline states', () => {
    const overlap = computeKillzoneTimeline(Date.UTC(2026, 11, 28, 14, 0, 0));
    expect(overlap.isKillzoneNow).toBe(true);
    expect(overlap.markerPct).toBeCloseTo((14 / 24) * 100, 1);

    const london = computeKillzoneTimeline(Date.UTC(2026, 11, 28, 8, 30, 0));
    expect(london.isKillzoneNow).toBe(true);
    expect(london.activeLabelEn).toContain('London');

    const asia = computeKillzoneTimeline(Date.UTC(2026, 11, 28, 3, 0, 0));
    expect(asia.isKillzoneNow).toBe(false);
    expect(asia.activeLabelEn).toContain('Asian');
  });

  it('exposes complete gold, pro, and ice chart palettes', () => {
    for (const id of ['gold', 'pro', 'ice'] as const) {
      const t = CHART_THEMES[id];
      expect(t.upColor).toMatch(/^#/);
      expect(t.downColor).toMatch(/^#/);
      expect(t.areaLine).toMatch(/^#/);
      expect(t.volUp).toContain('rgba(');
    }
  });
});
