import type { Candle } from './types';

// Curated 41-candle XAUUSD M5 DB × FVG scenario matching the reference playbook:
// Downtrend (2x BOS) -> Double Bottom (~4308) -> Trendline Break -> CHoCH -> FVG (4323-4329) -> Retest -> Entry 4329 / SL 4305 / TP1 4353 / TP2 4372 -> Rally to 4373
const BASE_TIME = Math.floor(new Date('2026-12-24T13:00:00Z').getTime() / 1000); // Thu 15:00 Cairo (London/NY Overlap, past timestamp)

const RAW_BARS: Array<[number, number, number, number]> = [
  // [open, high, low, close]
  [4372, 4374, 4364, 4365], // 0
  [4365, 4368, 4357, 4359], // 1
  [4359, 4362, 4350, 4352], // 2
  [4352, 4355, 4345, 4347], // 3
  [4347, 4349, 4342, 4344], // 4  swing low 1 (4342)
  [4344, 4353, 4343, 4351], // 5
  [4351, 4358, 4349, 4356], // 6  swing high 1 (4358)
  [4356, 4357, 4346, 4347], // 7
  [4347, 4348, 4338, 4339], // 8  BOS 1 break below 4342
  [4339, 4341, 4330, 4332], // 9
  [4332, 4334, 4326, 4328], // 10 swing low 2 (4326)
  [4328, 4337, 4327, 4335], // 11
  [4335, 4344, 4334, 4342], // 12 swing high 2 (4344) - Trendline anchor
  [4342, 4343, 4332, 4333], // 13
  [4333, 4334, 4322, 4323], // 14 BOS 2 break below 4326
  [4323, 4324, 4312, 4314], // 15
  [4314, 4316, 4307, 4310], // 16 BOTTOM 1 (low 4307)
  [4310, 4320, 4309, 4318], // 17
  [4318, 4326, 4316, 4324], // 18
  [4324, 4331, 4322, 4328], // 19 swing high 3 (4331) - CHoCH level & Trendline anchor 2
  [4328, 4329, 4319, 4320], // 20
  [4320, 4322, 4312, 4314], // 21
  [4314, 4315, 4308, 4311], // 22 BOTTOM 2 (low 4308)
  [4311, 4321, 4310, 4319], // 23 bounce off double bottom
  [4319, 4325, 4317, 4323], // 24 FVG candle i-1 (high = 4325)
  [4323, 4334, 4322, 4333], // 25 TREND BREAK + CHoCH impulse candle (closes above 4331!)
  [4333, 4339, 4329, 4337], // 26 FVG candle i+1 (low = 4329) -> FVG 4325..4329
  [4337, 4342, 4334, 4340], // 27 extension high (4342)
  [4340, 4341, 4333, 4335], // 28 pullback begins
  [4335, 4336, 4327, 4329], // 29 FVG retest inside 4325..4329
  [4329, 4334, 4325, 4333], // 30 strong rejection candle off FVG (ENTRY ~4329!)
  [4333, 4340, 4331, 4338], // 31
  [4338, 4345, 4337, 4343], // 32
  [4343, 4349, 4340, 4347], // 33
  [4347, 4354, 4345, 4353], // 34 TP1 hit (4353)
  [4353, 4357, 4349, 4351], // 35 brief pause
  [4351, 4359, 4350, 4357], // 36
  [4357, 4364, 4355, 4362], // 37
  [4362, 4367, 4359, 4365], // 38
  [4365, 4373, 4364, 4372], // 39 TP2 hit (4372)
  [4372, 4375, 4369, 4373], // 40
];

export const REPLAY_PRESET_CANDLES: Candle[] = RAW_BARS.map(
  ([open, high, low, close], idx) => ({
    time: BASE_TIME + idx * 300,
    open,
    high,
    low,
    close,
    volume: 120 + (idx % 5) * 35 + Math.abs(close - open) * 14,
  }),
);

// Synced candle reveal counts per playbook step (0=MODEL, 1..6=Steps, 7=RECAP)
export const REPLAY_STEP_REVEAL: number[] = [
  10, // MODEL intro
  16, // 01 Downtrend + BOS
  23, // 02 Double Bottom
  26, // 03 Trendline Break
  28, // 04 CHoCH + FVG Formation
  31, // 05 FVG Retest Rejection
  35, // 06 Entry / SL / TP1 / TP2
  41, // RECAP full rally
];
