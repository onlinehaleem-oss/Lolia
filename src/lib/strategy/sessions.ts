import type { Candle } from '@/lib/market/types';
import type { AsianSweepState, SessionName, SessionSnapshot } from './types';

const formatterCache = new Map<string, Intl.DateTimeFormat>();
const hourMinuteCache = new Map<
  string,
  { hour: number; minute: number; weekday: string; label: string }
>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

function getHourAndMinute(unixSec: number, timeZone: string): {
  hour: number;
  minute: number;
  weekday: string;
  label: string;
} {
  const minuteBucket = Math.floor(unixSec / 60);
  const cacheKey = `${timeZone}:${minuteBucket}`;
  const cached = hourMinuteCache.get(cacheKey);
  if (cached) return cached;

  const date = new Date(unixSec * 1000);
  const parts = getFormatter(timeZone).formatToParts(date);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const result = {
    hour,
    minute,
    weekday,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };

  if (hourMinuteCache.size >= 20_000) {
    hourMinuteCache.clear();
  }
  hourMinuteCache.set(cacheKey, result);
  return result;
}

function classifySession(
  londonHour: number,
  nyHour: number,
  nyWeekday: string,
  tokyoHour: number,
): {
  activeSession: SessionName;
  isKillzone: boolean;
  labelAr: string;
  labelEn: string;
  noteAr: string;
  noteEn: string;
} {
  // Weekend guard (Fri >= 17:00 ET, Sat all day, Sun < 18:00 ET)
  const isFxWeekend =
    nyWeekday === 'Sat' ||
    (nyWeekday === 'Fri' && nyHour >= 17) ||
    (nyWeekday === 'Sun' && nyHour < 18);

  if (isFxWeekend) {
    return {
      activeSession: 'DEAD_ZONE',
      isKillzone: false,
      labelAr: 'عطلة نهاية الأسبوع (سيولة منخفضة)',
      labelEn: 'Weekend Session (Low Liquidity)',
      noteAr: 'سوق الذهب الفوري مغلق في العطلة — الحذر من التحركات الضعيفة.',
      noteEn: 'Spot/COMEX Gold is closed for the weekend.',
    };
  }

  // London & NY Overlap (DST-safe across US/UK spring & autumn shift gaps)
  if (londonHour >= 8 && londonHour < 16 && nyHour >= 8 && nyHour < 12) {
    return {
      activeSession: 'OVERLAP_KILLZONE',
      isKillzone: true,
      labelAr: 'تداخل لندن × نيويورك',
      labelEn: 'London × NY Overlap',
      noteAr: 'أعلى سيولة في اليوم للذهب — مثالي لاختراقات FVG و CHoCH.',
      noteEn: 'Peak daily liquidity for Gold — optimal for CHoCH & FVG setups.',
    };
  }

  // London Open Killzone
  if (londonHour >= 7 && londonHour < 10) {
    return {
      activeSession: 'LONDON_KILLZONE',
      isKillzone: true,
      labelAr: 'افتتاح لندن · ذروة السيولة',
      labelEn: 'London Open Killzone',
      noteAr: 'عادة يسحب الذهب سيولة قمة/قاع آسيا ثم ينعكس.',
      noteEn: 'Gold frequently sweeps Asian High/Low then reverses sharply.',
    };
  }

  // NY Open Killzone
  if (nyHour >= 8 && nyHour < 12) {
    return {
      activeSession: 'NY_KILLZONE',
      isKillzone: true,
      labelAr: 'افتتاح نيويورك · ذروة',
      labelEn: 'NY Open Killzone',
      noteAr: 'سيولة عالية وأخبار أمريكية محتملة — التزم بوقف الخسارة.',
      noteEn: 'High liquidity window; guard against US news spikes.',
    };
  }

  // Asian Session (Range Building — unified 09:00..15:00 Tokyo window)
  if (tokyoHour >= 9 && tokyoHour < 15) {
    return {
      activeSession: 'ASIA',
      isKillzone: false,
      labelAr: 'جلسة آسيا · تجميع النطاق',
      labelEn: 'Asian Session · Range',
      noteAr: 'يتم بناء قمة وقاع آسيا (أهداف سيولة لندن ونيويورك).',
      noteEn: 'Building Asian High/Low liquidity targets for London/NY.',
    };
  }

  return {
    activeSession: 'DEAD_ZONE',
    isKillzone: false,
    labelAr: 'فترة هدوء السيولة',
    labelEn: 'Low-Liquidity Window',
    noteAr: 'تجنب مطاردة الكسور الوهمية خارج أوقات الذروة.',
    noteEn: 'Avoid chasing marginal breakouts outside primary killzones.',
  };
}

/**
 * Ported from HimanshuJ16/algo-trading-skills: `multi-timezone-session-scheduling`
 * Strictly DST-safe using IANA timezone keys via Intl.DateTimeFormat (never fixed UTC offsets).
 */
export function analyzeTradingSession(
  candles: Candle[],
  options?: { excludeFormingBar?: boolean },
): SessionSnapshot {
  const lastCandle = candles[candles.length - 1];
  const refTime = lastCandle ? lastCandle.time : Math.floor(Date.now() / 1000);
  const excludeForming = options?.excludeFormingBar !== false;
  const closedCandles =
    excludeForming && candles.length >= 9 ? candles.slice(0, -1) : candles;

  const cairo = getHourAndMinute(refTime, 'Africa/Cairo');
  const london = getHourAndMinute(refTime, 'Europe/London');
  const ny = getHourAndMinute(refTime, 'America/New_York');
  const tokyo = getHourAndMinute(refTime, 'Asia/Tokyo');

  const meta = classifySession(london.hour, ny.hour, ny.weekday, tokyo.hour);

  // Extract Asian session range strictly from Tokyo 09:00..15:00 closed candles
  const asianCandles = closedCandles.filter((c) => {
    const t = getHourAndMinute(c.time, 'Asia/Tokyo');
    return t.hour >= 9 && t.hour < 15 && t.weekday !== 'Sat' && t.weekday !== 'Sun';
  });

  // Use the most recent contiguous cluster of Asian candles (prevents mixing multi-day highs)
  let recentAsian: Candle[] = [];
  if (asianCandles.length >= 1) {
    recentAsian = [asianCandles[asianCandles.length - 1]];
    for (let i = asianCandles.length - 2; i >= 0; i--) {
      const gap = asianCandles[i + 1].time - asianCandles[i].time;
      if (gap <= 6 * 3600) {
        recentAsian.unshift(asianCandles[i]);
      } else {
        break;
      }
    }
  }

  const barStepSec =
    closedCandles.length >= 2
      ? Math.max(
          60,
          closedCandles[closedCandles.length - 1].time -
            closedCandles[closedCandles.length - 2].time,
        )
      : 900;
  const minAsianBars = barStepSec >= 14_400 ? 1 : barStepSec >= 3_600 ? 2 : 3;

  let asianHigh: number | null = null;
  let asianLow: number | null = null;
  let asianSweep: AsianSweepState = 'NONE';

  if (recentAsian.length >= minAsianBars) {
    const lastAsianTime = recentAsian[recentAsian.length - 1].time;
    // Ignore stale Friday Asian range after >24h elapsed
    if (refTime - lastAsianTime <= 24 * 3600) {
      asianHigh = Number(Math.max(...recentAsian.map((c) => c.high)).toFixed(2));
      asianLow = Number(Math.min(...recentAsian.map((c) => c.low)).toFixed(2));

      const postAsian = closedCandles
        .filter((c) => c.time > lastAsianTime)
        .slice(-14);

      if (postAsian.length > 0) {
        const sweptLow = postAsian.some(
          (c) => c.low < asianLow! && c.close > asianLow!,
        );
        const sweptHigh = postAsian.some(
          (c) => c.high > asianHigh! && c.close < asianHigh!,
        );
        if (sweptLow && !sweptHigh) asianSweep = 'SWEPT_LOW_BULLISH';
        else if (sweptHigh && !sweptLow) asianSweep = 'SWEPT_HIGH_BEARISH';
        else if (sweptLow && sweptHigh) {
          const last = postAsian[postAsian.length - 1];
          const mid = (asianHigh + asianLow) / 2;
          asianSweep =
            last.close >= mid ? 'SWEPT_LOW_BULLISH' : 'SWEPT_HIGH_BEARISH';
        }
      }
    }
  }

  return {
    activeSession: meta.activeSession,
    isKillzone: meta.isKillzone,
    cairoTime: cairo.label,
    londonTime: london.label,
    nyTime: ny.label,
    labelAr: meta.labelAr,
    labelEn: meta.labelEn,
    asianHigh,
    asianLow,
    asianSweep,
    noteAr: meta.noteAr,
    noteEn: meta.noteEn,
  };
}
