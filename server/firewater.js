'use strict';

const { LEVELS } = require('../public/firewater-levels');

const FIRE = 1;
const WATER = 2;

function clampLevelIndex(raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return 0;
  return Math.min(LEVELS.length - 1, n);
}

function computeMaxUnlockedLevel(completedLevels = []) {
  const cleared = new Set(completedLevels);
  let unlocked = 0;
  while (unlocked < LEVELS.length - 1 && cleared.has(unlocked)) {
    unlocked += 1;
  }
  return unlocked;
}

function getLevelMeta(levelIndex) {
  const idx = clampLevelIndex(levelIndex);
  const lvl = LEVELS[idx];
  const fireGems = lvl.gems.filter((g) => g.type === 'fire').length;
  const waterGems = lvl.gems.filter((g) => g.type === 'water').length;
  return {
    index: idx,
    id: lvl.id,
    name: lvl.name,
    subtitle: lvl.subtitle,
    totalFireGems: fireGems,
    totalWaterGems: waterGems,
    totalGems: lvl.gems.length,
    gemIds: new Set(lvl.gems.map((g) => g.id)),
    leverIds: new Set(lvl.levers.map((l) => l.id)),
    crateIds: new Set(lvl.crates.map((c) => c.id)),
  };
}

function createInitialFirewaterState(levelIndex = 0, completedLevels = []) {
  const completed = Array.from(new Set(completedLevels)).sort((a, b) => a - b);
  const maxUnlockedLevel = computeMaxUnlockedLevel(completed);
  const idx = Math.min(clampLevelIndex(levelIndex), maxUnlockedLevel);
  return {
    levelIndex: idx,
    totalLevels: LEVELS.length,
    maxUnlockedLevel,
    startedAt: Date.now(),
    collectedGems: [],
    levers: {},
    crates: {},
    deaths: 0,
    levelStatus: 'playing', // 'playing' | 'cleared'
    clearStats: null,
    completedLevels: completed,
    atDoor: { 1: false, 2: false },
    lastLeverToggleAt: {},
  };
}

function computeClearGrade(collectedGems, meta, elapsedMs) {
  const allGems = collectedGems.length >= meta.totalGems;
  if (allGems && elapsedMs <= 45000) return 'S';
  if (allGems) return 'A';
  return 'B';
}

function serializeFirewaterState(fw) {
  const meta = getLevelMeta(fw.levelIndex);
  const lvl = LEVELS[meta.index];
  const collectedSet = new Set(fw.collectedGems);
  let fireGems = 0;
  let waterGems = 0;
  for (const g of lvl.gems) {
    if (!collectedSet.has(g.id)) continue;
    if (g.type === 'fire') fireGems++;
    else waterGems++;
  }

  return {
    levelIndex: meta.index,
    totalLevels: LEVELS.length,
    maxUnlockedLevel: computeMaxUnlockedLevel(fw.completedLevels),
    levelName: meta.name,
    levelSubtitle: meta.subtitle,
    collectedGems: fw.collectedGems.slice(),
    fireGems,
    waterGems,
    totalFireGems: meta.totalFireGems,
    totalWaterGems: meta.totalWaterGems,
    levers: { ...fw.levers },
    crates: { ...fw.crates },
    deaths: fw.deaths,
    levelStatus: fw.levelStatus,
    clearStats: fw.clearStats ? { ...fw.clearStats } : null,
    completedLevels: fw.completedLevels.slice(),
    startedAt: fw.startedAt,
    atDoor: { ...fw.atDoor },
  };
}

module.exports = {
  FIRE,
  WATER,
  LEVEL_COUNT: LEVELS.length,
  clampLevelIndex,
  computeMaxUnlockedLevel,
  getLevelMeta,
  createInitialFirewaterState,
  computeClearGrade,
  serializeFirewaterState,
};
