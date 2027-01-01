'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WORLD_W, WORLD_H, CHAR_W, CHAR_H, LEVELS } = require('../public/firewater-levels');
const fw = require('../server/firewater');

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test('All 6 Firewater levels have valid geometry, spawns, doors, triggers, contraptions, and gems', () => {
  assert.equal(LEVELS.length, 6);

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

    // Every mover trigger references a real button or lever (oscillating movers may have 0 triggers)
    for (const m of lvl.movers) {
      if (!m.oscillate) {
        assert.ok(m.triggers.length > 0, `${label} mover ${m.id} must have triggers`);
      }
      for (const tid of m.triggers) {
        assert.ok(triggerIds.has(tid), `${label} mover ${m.id} trigger ${tid} must exist`);
      }
    }

    // Validate new contraptions: fans, portals, springs, conveyors
    for (const fan of lvl.fans || []) {
      assert.ok(fan.x >= 24 && fan.x + fan.w <= WORLD_W - 24, `${label} fan ${fan.id} X in bounds`);
      assert.ok(fan.y >= 24 && fan.y + fan.h <= WORLD_H - 24, `${label} fan ${fan.id} Y in bounds`);
      for (const tid of fan.triggers || []) {
        assert.ok(triggerIds.has(tid), `${label} fan ${fan.id} trigger ${tid} must exist`);
      }
    }
    for (const pt of lvl.portals || []) {
      for (const [side, px, py] of [['A', pt.ax, pt.ay], ['B', pt.bx, pt.by]]) {
        const pBox = { x: px, y: py, w: pt.w, h: pt.h };
        assert.ok(pBox.x >= 24 && pBox.x + pBox.w <= WORLD_W - 24, `${label} portal ${pt.id} ${side} X in bounds`);
        assert.ok(pBox.y >= 24 && pBox.y + pBox.h <= WORLD_H - 24, `${label} portal ${pt.id} ${side} Y in bounds`);
        for (const s of lvl.solids) {
          assert.equal(overlaps(pBox, s), false, `${label} portal ${pt.id} ${side} should not embed in solid`);
        }
      }
      for (const tid of pt.triggers || []) {
        assert.ok(triggerIds.has(tid), `${label} portal ${pt.id} trigger ${tid} must exist`);
      }
    }
    for (const sp of lvl.springs || []) {
      assert.ok(sp.x >= 24 && sp.x + sp.w <= WORLD_W - 24, `${label} spring ${sp.id} X in bounds`);
      assert.ok(sp.power >= 550 && sp.power <= 800, `${label} spring ${sp.id} power sane`);
      for (const s of lvl.solids) {
        assert.equal(overlaps(sp, s), false, `${label} spring ${sp.id} should not embed in solid`);
      }
    }
    for (const conv of lvl.conveyors || []) {
      assert.ok(conv.x >= 24 && conv.x + conv.w <= WORLD_W - 24, `${label} conveyor ${conv.id} X in bounds`);
      for (const s of lvl.solids) {
        assert.equal(overlaps(conv, s), false, `${label} conveyor ${conv.id} should sit flush without overlapping static solid`);
      }
      for (const tid of conv.reverseTriggers || []) {
        assert.ok(triggerIds.has(tid), `${label} conveyor ${conv.id} reverseTrigger ${tid} must exist`);
      }
    }

    // Unique gem IDs, balanced fire & water gems
    const gemIds = new Set(lvl.gems.map((g) => g.id));
    assert.equal(gemIds.size, lvl.gems.length, `${label} gem IDs must be unique`);
    const fireCount = lvl.gems.filter((g) => g.type === 'fire').length;
    const waterCount = lvl.gems.filter((g) => g.type === 'water').length;
    assert.ok(fireCount >= 2 && waterCount >= 2, `${label} should have fire and water gems`);

    // Headroom / anti-headbonk check: every narrow step/stair platform (w <= 160, interior y)
    // MUST have >= 100px vertical clearance above it (no low solid ceiling directly blocking jumps!)
    for (const step of lvl.solids) {
      if (step.x <= 0 || step.y <= 24 || step.y >= 540 || step.w > 160 || step.h < 18) continue;
      for (const other of lvl.solids) {
        if (other === step || other.y === 0) continue;
        const horizOverlap = Math.min(step.x + step.w, other.x + other.w) - Math.max(step.x, other.x);
        if (horizOverlap <= 8) continue;
        const otherBottom = other.y + other.h;
        if (otherBottom <= step.y && step.y - otherBottom < 100) {
          assert.fail(
            `${label}: step (${step.x}..${step.x + step.w}, y=${step.y}) blocked overhead by (${other.x}..${other.x + other.w}, bottom=${otherBottom}, clearance=${step.y - otherBottom}px)`
          );
        }
      }
    }

    // Crate jump-over clearance: players (CHAR_H=38) must be able to jump over every crate
    // without getting trapped behind a low ceiling!
    for (const crate of lvl.crates) {
      for (const other of lvl.solids) {
        if (other.y === 0) continue;
        const horizOverlap = Math.min(crate.x + crate.w, other.x + other.w) - Math.max(crate.x, other.x);
        if (horizOverlap <= 4) continue;
        const otherBottom = other.y + other.h;
        if (otherBottom <= crate.y && crate.y - otherBottom < CHAR_H + 10) {
          assert.fail(
            `${label}: crate ${crate.id} (top=${crate.y}) has insufficient jump-over headroom below (${other.x}..${other.x + other.w}, bottom=${otherBottom}, gap=${crate.y - otherBottom}px)`
          );
        }
      }
    }

    // Hazard jump clearance: every hazard pool must have >= 100px vertical headroom above it
    for (const haz of lvl.hazards) {
      for (const other of lvl.solids) {
        if (other.y === 0) continue;
        const horizOverlap = Math.min(haz.x + haz.w, other.x + other.w) - Math.max(haz.x, other.x);
        if (horizOverlap <= 8) continue;
        const otherBottom = other.y + other.h;
        if (otherBottom <= haz.y && haz.y - otherBottom < 100) {
          assert.fail(
            `${label}: hazard (${haz.x}..${haz.x + haz.w}, y=${haz.y}) has low ceiling (${other.x}..${other.x + other.w}, bottom=${otherBottom}, clearance=${haz.y - otherBottom}px)`
          );
        }
      }
    }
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
  assert.equal(fw.computeMaxUnlockedLevel([0, 1, 2, 3, 4, 5]), 5);
});
