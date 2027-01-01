'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WORLD_W, WORLD_H, CHAR_W, CHAR_H, LEVELS } = require('../public/firewater-levels');
const fw = require('../server/firewater');

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test('All 5 Firewater levels have valid geometry, spawns, doors, triggers, and gems', () => {
  assert.equal(LEVELS.length, 5);

  for (const lvl of LEVELS) {
    const label = `Level ${lvl.id} (${lvl.name})`;
    const triggerIds = new Set([
      ...lvl.buttons.map((b) => b.id),
      ...lvl.levers.map((l) => l.id),
    ]);

    // Spawns are inside interior bounds and do not overlap static walls or hazards
    for (const [role, spawn] of [['fire', lvl.fireSpawn], ['water', lvl.waterSpawn]]) {
      const box = { x: spawn.x, y: spawn.y, w: CHAR_W, h: CHAR_H };
      assert.ok(box.x >= 24 && box.x + box.w <= WORLD_W - 24, `${label} ${role} spawn X in bounds`);
      assert.ok(box.y >= 24 && box.y + box.h <= WORLD_H - 24, `${label} ${role} spawn Y in bounds`);
      for (const s of lvl.solids) {
        assert.equal(overlaps(box, s), false, `${label} ${role} spawn should not embed in solid`);
      }
      for (const h of lvl.hazards) {
        assert.equal(overlaps(box, h), false, `${label} ${role} spawn should not start in hazard`);
      }
    }

    // Both exit doors sit cleanly inside bounds and are not blocked by static solids
    for (const [kind, door] of [['fireDoor', lvl.fireDoor], ['waterDoor', lvl.waterDoor]]) {
      assert.ok(door.x >= 24 && door.x + door.w <= WORLD_W - 24, `${label} ${kind} X in bounds`);
      assert.ok(door.y >= 24 && door.y + door.h <= WORLD_H - 24, `${label} ${kind} Y in bounds`);
      for (const s of lvl.solids) {
        assert.equal(overlaps(door, s), false, `${label} ${kind} should not overlap static solid`);
      }
    }

    // Every mover trigger references a real button or lever
    for (const m of lvl.movers) {
      assert.ok(m.triggers.length > 0, `${label} mover ${m.id} must have triggers`);
      for (const tid of m.triggers) {
        assert.ok(triggerIds.has(tid), `${label} mover ${m.id} trigger ${tid} must exist`);
      }
    }

    // Unique gem IDs, balanced fire & water gems
    const gemIds = new Set(lvl.gems.map((g) => g.id));
    assert.equal(gemIds.size, lvl.gems.length, `${label} gem IDs must be unique`);
    const fireCount = lvl.gems.filter((g) => g.type === 'fire').length;
    const waterCount = lvl.gems.filter((g) => g.type === 'water').length;
    assert.ok(fireCount >= 2 && waterCount >= 2, `${label} should have fire and water gems`);
  }
});

test('Firewater grade calculation and sequential level unlock progression', () => {
  const meta = fw.getLevelMeta(0);
  const allGems = Array.from(meta.gemIds);
  assert.equal(fw.computeClearGrade(allGems, meta, 28000), 'S');
  assert.equal(fw.computeClearGrade(allGems, meta, 70000), 'A');
  assert.equal(fw.computeClearGrade(allGems.slice(0, 2), meta, 20000), 'B');

  assert.equal(fw.computeMaxUnlockedLevel([]), 0);
  assert.equal(fw.computeMaxUnlockedLevel([0]), 1);
  assert.equal(fw.computeMaxUnlockedLevel([0, 1]), 2);
  // Clearing out-of-order cannot skip an uncleared prerequisite
  assert.equal(fw.computeMaxUnlockedLevel([2]), 0);
  assert.equal(fw.computeMaxUnlockedLevel([0, 1, 2, 3, 4]), 4);
});
