import { describe, expect, it } from 'vitest';
import {
  detectPlaceholderRules,
  detectVideoPlatform,
  extractYouTubeVideoId,
} from '../videoExtractor';

describe('Video Distillation Anti-Placeholder Guard', () => {
  it('catches generic filler/placeholder rules and short text', () => {
    expect(
      detectPlaceholderRules(
        '1. Market Bias: Follow the video to assess bias. 2. Entry Setup: Use the entry criteria presented in the video. 3. Confirmation: Apply the confirmation signals outlined by the presenter. 4. SL: Place SL as instructed in the tutorial.',
      ),
    ).toBe(true);

    expect(
      detectPlaceholderRules('1. Short placeholder rule that lacks detail.'),
    ).toBe(true);
  });

  it('accepts concrete real strategy rules with timeframes, triggers, SL, and TP', () => {
    expect(
      detectPlaceholderRules(
        '1. Bias: Align 1H and 15m structure (naked XAUUSD charts, zero lagging indicators). 2. Entry: Wait for price to tap a 15m POI (OB/FVG) and sweep liquidity ($$), then confirm with an internal Market Shift (MS) or momentum candle. 3. SL: Place stop strictly behind the sweep wick. 4. TP: Target the nearest opposing 15m liquidity pool (~1:3 R:R).',
      ),
    ).toBe(false);
  });

  it('detects YouTube and TikTok platforms and parses 11-char IDs', () => {
    expect(detectVideoPlatform('https://www.youtube.com/watch?v=en8RMFRqSME')).toBe('youtube');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=en8RMFRqSME')).toBe('en8RMFRqSME');
    expect(extractYouTubeVideoId('https://youtu.be/en8RMFRqSME')).toBe('en8RMFRqSME');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/en8RMFRqSME')).toBe('en8RMFRqSME');
    expect(detectVideoPlatform('https://vt.tiktok.com/ZStR99jMe/')).toBe('tiktok');
    expect(detectVideoPlatform('https://example.com/video')).toBeNull();
  });
});
