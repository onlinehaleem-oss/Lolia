import { describe, expect, it } from 'vitest';
import { selectActiveStrategies, formatStrategiesForPrompt } from '../retriever';
import type { StrategyModule } from '../types';
import {
  detectVideoPlatform,
  extractYouTubeVideoId,
  isAllowedTikTokMediaUrl,
  parseTranscriptXml,
} from '../videoExtractor';

describe('videoExtractor helpers', () => {
  it('detectVideoPlatform accepts only valid YouTube and TikTok hosts (SSRF-safe)', () => {
    expect(detectVideoPlatform('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('youtube');
    expect(detectVideoPlatform('https://youtu.be/dQw4w9WgXcQ')).toBe('youtube');
    expect(detectVideoPlatform('https://youtube.com/shorts/abcDEF12345')).toBe('youtube');
    expect(detectVideoPlatform('https://www.tiktok.com/@trader/video/7723509165854919943')).toBe('tiktok');
    expect(detectVideoPlatform('https://vt.tiktok.com/ZStR99jMe/')).toBe('tiktok');
    expect(detectVideoPlatform('https://vm.tiktok.com/ZStR99jMe/')).toBe('tiktok');

    expect(detectVideoPlatform('http://localhost:3000/secret')).toBeNull();
    expect(detectVideoPlatform('http://127.0.0.1/admin')).toBeNull();
    expect(detectVideoPlatform('https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(detectVideoPlatform('javascript:alert(1)')).toBeNull();
    expect(detectVideoPlatform('not-a-url')).toBeNull();
  });

  it('extractYouTubeVideoId extracts ID from watch, short, shorts, live, and embed URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/abcDEF12345')).toBe('abcDEF12345');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/xyz98765432')).toBe('xyz98765432');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/12345678901')).toBe('12345678901');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
  });

  it('parseTranscriptXml strips tags and decodes entities cleanly', () => {
    const xml =
      '<transcript><text start="0" dur="2">Wait for &amp; confirm &#39;CHoCH&#39;</text><text start="2">then &quot;enter&quot; FVG</text></transcript>';
    expect(parseTranscriptXml(xml)).toBe("Wait for & confirm 'CHoCH' then \"enter\" FVG");
  });

  it('isAllowedTikTokMediaUrl strictly allows official TikTok CDN HTTPS hosts only', () => {
    expect(isAllowedTikTokMediaUrl('https://v16m.tiktokcdn-us.com/abc/video.mp4')).toBe(true);
    expect(isAllowedTikTokMediaUrl('https://v16-ies-music.tiktokcdn-us.com/abc/audio.mp3')).toBe(true);
    expect(isAllowedTikTokMediaUrl('https://sf16-ies-music-va.tiktokcdn.com/obj/test.mp3')).toBe(true);
    expect(isAllowedTikTokMediaUrl('https://www.tikwm.com/video/media/play/123.mp4')).toBe(true);

    expect(isAllowedTikTokMediaUrl('http://v16m.tiktokcdn-us.com/abc/video.mp4')).toBe(false);
    expect(isAllowedTikTokMediaUrl('https://127.0.0.1/video.mp4')).toBe(false);
    expect(isAllowedTikTokMediaUrl('https://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isAllowedTikTokMediaUrl('https://evil.com/tiktokcdn.com/video.mp4')).toBe(false);
    expect(isAllowedTikTokMediaUrl('https://v16m.tiktokcdn-us.com:8443/abc/video.mp4')).toBe(false);
    expect(isAllowedTikTokMediaUrl('https://localhost/video.mp4')).toBe(false);
  });
});

describe('AI Brain retriever priority for user-learned strategies', () => {
  it('reserves top slots for user-learned video strategies even with lower priority than built-ins', () => {
    const builtins: StrategyModule[] = Array.from({ length: 6 }, (_, i) => ({
      id: `builtin-${i}`,
      title: `Builtin ${i}`,
      titleAr: `مدمج ${i}`,
      sourceType: 'skill',
      sourceRef: 'skill',
      assetScope: 'ALL',
      regimeScope: 'ALL',
      rules: 'rule',
      enabled: true,
      priority: 95 - i,
      builtin: true,
    }));

    const learned: StrategyModule = {
      id: 'yt-gold-sweep',
      title: 'YouTube Gold Strategy',
      titleAr: 'استراتيجية ذهب يوتيوب',
      sourceType: 'video',
      sourceRef: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      assetScope: 'XAUUSD',
      regimeScope: 'ALL',
      rules: '1. Wait for sweep.',
      enabled: true,
      priority: 50,
      builtin: false,
    };

    const picked = selectActiveStrategies([...builtins, learned], {
      symbol: 'XAUUSD',
      regime: 'TRENDING_BULL',
      maxCount: 5,
    });

    expect(picked[0].id).toBe('yt-gold-sweep');
    const prompt = formatStrategiesForPrompt(picked);
    expect(prompt).toContain('[USER LEARNED STRATEGY 1]');
  });
});
