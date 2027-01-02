'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KC = require('../public/kitchen-core');

function findTile(grid, char) {
  for (let r = 0; r < KC.GRID_ROWS; r++) {
    for (let c = 0; c < KC.GRID_COLS; c++) {
      if (grid[r][c].char === char) return { col: c, row: r };
    }
  }
  return null;
}

test('All 20 Kitchen levels have valid 11x6 layouts, reachable spawns, stations, and recipe crates', () => {
  assert.equal(KC.LEVELS.length, 20);

  for (let i = 0; i < KC.LEVELS.length; i++) {
    const lvl = KC.LEVELS[i];
    const parsed = KC.parseLevelGrid(i);
    assert.equal(lvl.layout.length, KC.GRID_ROWS, `Level ${lvl.id} has 6 rows`);
    for (const row of lvl.layout) {
      assert.equal(row.length, KC.GRID_COLS, `Level ${lvl.id} row has 11 cols`);
    }

    // Spawns sit on walkable floor tiles
    const s1c = Math.floor(parsed.spawn1.x / KC.TILE);
    const s1r = Math.floor((parsed.spawn1.y - KC.HUD_TOP_H) / KC.TILE);
    const s2c = Math.floor(parsed.spawn2.x / KC.TILE);
    const s2r = Math.floor((parsed.spawn2.y - KC.HUD_TOP_H) / KC.TILE);
    assert.equal(parsed.grid[s1r][s1c].solid, false, `Level ${lvl.id} Chef 1 spawn walkable`);
    assert.equal(parsed.grid[s2r][s2c].solid, false, `Level ${lvl.id} Chef 2 spawn walkable`);

    // Essential stations exist
    assert.ok(findTile(parsed.grid, 'S'), `Level ${lvl.id} has serving pass`);
    assert.ok(findTile(parsed.grid, 'R'), `Level ${lvl.id} has plate rack`);
    assert.ok(findTile(parsed.grid, 'C'), `Level ${lvl.id} has cutting board`);
    assert.ok(findTile(parsed.grid, 'X'), `Level ${lvl.id} has trash bin`);
    if (lvl.dirtyPlates) {
      assert.ok(findTile(parsed.grid, 'W'), `Level ${lvl.id} with dirty plates has wash sink`);
    }

    // Every interactive station (C, P, F, S, R, W, X, crates) has at least 1 orthogonally adjacent walkable floor tile
    for (let r = 0; r < KC.GRID_ROWS; r++) {
      for (let c = 0; c < KC.GRID_COLS; c++) {
        const cell = parsed.grid[r][c];
        if (!cell.solid || cell.type === 'counter') continue;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const reachable = dirs.some(([dc, dr]) => {
          const nc = c + dc;
          const nr = r + dr;
          return nr >= 0 && nr < KC.GRID_ROWS && nc >= 0 && nc < KC.GRID_COLS && !parsed.grid[nr][nc].solid;
        });
        assert.ok(reachable, `Level ${lvl.id} station ${cell.char} at (${c},${r}) must touch walkable floor`);
      }
    }

    // Every required recipe ingredient has a matching crate on the map
    const crateIngs = new Set();
    for (let r = 0; r < KC.GRID_ROWS; r++) {
      for (let c = 0; c < KC.GRID_COLS; c++) {
        if (parsed.grid[r][c].ingredient) crateIngs.add(parsed.grid[r][c].ingredient);
      }
    }
    for (const rid of lvl.recipes) {
      const rec = KC.RECIPES[rid];
      assert.ok(rec, `Recipe ${rid} exists`);
      for (const ing of rec.icons) {
        assert.ok(crateIngs.has(ing), `Level ${lvl.id} has crate for ${ing} (used in ${rid})`);
      }
    }
  }
});

test('Level 1 salad chop, plate combination, serving score/combo, and plate return work end-to-end', () => {
  const kc = KC.createInitialKitchenState(0);
  const parsed = KC.parseLevelGrid(0);
  const tomato = findTile(parsed.grid, 'T');
  const lettuce = findTile(parsed.grid, 'L');
  const board = findTile(parsed.grid, 'C');
  const rack = findTile(parsed.grid, 'R');
  const serve = findTile(parsed.grid, 'S');

  // Chef 1 grabs & chops tomato
  assert.equal(KC.performInteract(kc, 1, tomato.col, tomato.row).changed, true);
  assert.equal(kc.held[1].ingredient, 'tomato');
  assert.equal(KC.performInteract(kc, 1, board.col, board.row).changed, true);
  KC.performWork(kc, 1, board.col, board.row, 0.5);
  KC.performWork(kc, 1, board.col, board.row, 0.5);
  const doneChop = KC.performWork(kc, 1, board.col, board.row, 0.5);
  assert.equal(doneChop.effect, 'chop_done');

  // Chef 2 grabs clean plate and scoops chopped tomato straight onto plate!
  assert.equal(KC.performInteract(kc, 2, rack.col, rack.row).changed, true);
  assert.equal(kc.held[2].kind, 'plate');
  assert.equal(KC.performInteract(kc, 2, board.col, board.row).changed, true);
  assert.deepEqual(kc.held[2].contents, ['chopped:tomato']);

  // Chef 1 grabs & chops lettuce
  KC.performInteract(kc, 1, lettuce.col, lettuce.row);
  KC.performInteract(kc, 1, board.col, board.row);
  KC.performWork(kc, 1, board.col, board.row, 1.3);

  // Chef 2 adds chopped lettuce onto plate -> forms garden_salad!
  KC.performInteract(kc, 2, board.col, board.row);
  assert.equal(KC.matchRecipe(kc.held[2].contents).id, 'garden_salad');

  // Serve at pass!
  const served = KC.performInteract(kc, 2, serve.col, serve.row);
  assert.equal(served.changed, true);
  assert.equal(served.effect, 'serve_ok');
  assert.ok(kc.score >= 32);
  assert.equal(kc.combo, 1);
  assert.equal(kc.servedCount, 1);
  assert.equal(kc.held[2], null);
  assert.equal(kc.plateReturnQueue.length, 1);

  // Advance simulation 4s -> plate returns!
  KC.stepKitchenSimulation(kc, 4.0);
  assert.equal(kc.plateReturnQueue.length, 0);
});

test('Level 2 soup pot cooks, can be picked up off stove to stop burning, poured onto plate, and dumped in trash', () => {
  const kc = KC.createInitialKitchenState(1, [0]);
  const parsed = KC.parseLevelGrid(1);
  const pot = findTile(parsed.grid, 'P');
  const rack = findTile(parsed.grid, 'R');
  const serve = findTile(parsed.grid, 'S');
  const trash = findTile(parsed.grid, 'X');

  // Load 2 chopped tomatoes into pot
  kc.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  KC.performInteract(kc, 1, pot.col, pot.row);
  kc.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  const sizz = KC.performInteract(kc, 1, pot.col, pot.row);
  assert.equal(sizz.effect, 'sizzle');
  const potItem = kc.items[KC.tileKey(pot.col, pot.row)];
  assert.equal(potItem.state, 'cooking');

  // Cook to completion
  const sim = KC.stepKitchenSimulation(kc, KC.POT_COOK_TIME + 0.2);
  assert.equal(potItem.state, 'cooked');
  assert.ok(sim.events.some((e) => e.kind === 'cook_done'));

  // Chef 1 PICKS UP the whole Soup Pot off the stove!
  const pickPot = KC.performInteract(kc, 1, pot.col, pot.row);
  assert.equal(pickPot.changed, true);
  assert.equal(kc.held[1].kind, 'pot');
  assert.equal(kc.items[KC.tileKey(pot.col, pot.row)], undefined);

  // Off the stove, advancing 20s does NOT burn the held pot!
  KC.stepKitchenSimulation(kc, 20);
  assert.equal(kc.held[1].state, 'cooked');

  // Pour soup directly from HELD pot onto clean plate sitting on plate rack!
  const poured = KC.performInteract(kc, 1, rack.col, rack.row);
  assert.equal(poured.changed, true);
  assert.equal(kc.held[1].state, 'empty');
  assert.equal(KC.matchRecipe(kc.items[KC.tileKey(rack.col, rack.row)].contents).id, 'tomato_soup');

  // Chef 2 picks up soup plate & serves!
  KC.performInteract(kc, 2, rack.col, rack.row);
  const served = KC.performInteract(kc, 2, serve.col, serve.row);
  assert.equal(served.effect, 'serve_ok');

  // Put pot back onto empty stove, burn a batch, pick up burnt pot & dump into trash bin!
  const putBack = KC.performInteract(kc, 1, pot.col, pot.row);
  assert.equal(putBack.changed, true);
  kc.held[1] = { kind: 'food', ingredient: 'onion', state: 'chopped', chopSec: KC.CHOP_TIME };
  KC.performInteract(kc, 1, pot.col, pot.row);
  kc.held[1] = { kind: 'food', ingredient: 'onion', state: 'chopped', chopSec: KC.CHOP_TIME };
  KC.performInteract(kc, 1, pot.col, pot.row);
  KC.stepKitchenSimulation(kc, KC.BURN_FAIL_TIME + 0.5);
  assert.equal(kc.items[KC.tileKey(pot.col, pot.row)].state, 'burnt');
  KC.performInteract(kc, 1, pot.col, pot.row); // pick up burnt pot
  assert.equal(kc.held[1].state, 'burnt');
  const cleared = KC.performInteract(kc, 1, trash.col, trash.row); // dump in trash bin!
  assert.equal(cleared.effect, 'trash');
  assert.equal(kc.held[1].state, 'empty');
});

test('Level 3 split kitchen pass-through burger co-op & Level 4 dirty plate wash sink work', () => {
  // Level 3: Chef 1 chops meat on left and passes via col 7 counter; Chef 2 fries & plates classic_burger!
  const kc3 = KC.createInitialKitchenState(2, [0, 1]);
  const p3 = KC.parseLevelGrid(2);
  const meat = findTile(p3.grid, 'M');
  const board = findTile(p3.grid, 'C');
  const pan = findTile(p3.grid, 'F');
  const bun = findTile(p3.grid, 'B');
  const rack = findTile(p3.grid, 'R');
  const serve = findTile(p3.grid, 'S');
  const passCounter = { col: 5, row: 2 };

  // Chef 1 preps meat & places on middle pass-through counter
  KC.performInteract(kc3, 1, meat.col, meat.row);
  KC.performInteract(kc3, 1, board.col, board.row);
  KC.performWork(kc3, 1, board.col, board.row, 1.3);
  KC.performInteract(kc3, 1, board.col, board.row); // pick up chopped meat
  KC.performInteract(kc3, 1, passCounter.col, passCounter.row); // place on middle divider

  // Chef 2 grabs chopped meat off middle divider & fries in pan
  KC.performInteract(kc3, 2, passCounter.col, passCounter.row);
  KC.performInteract(kc3, 2, pan.col, pan.row);
  KC.stepKitchenSimulation(kc3, KC.PAN_COOK_TIME + 0.2);
  assert.equal(kc3.items[KC.tileKey(pan.col, pan.row)].state, 'cooked');

  // Chef 2 grabs bun -> places on plate -> scoops cooked patty -> serves classic_burger!
  KC.performInteract(kc3, 2, bun.col, bun.row);
  KC.performInteract(kc3, 2, rack.col, rack.row); // combine bun onto plate on rack
  KC.performInteract(kc3, 2, rack.col, rack.row); // pick up plate with bun
  KC.performInteract(kc3, 2, pan.col, pan.row); // scoop grilled patty onto plate
  assert.equal(KC.matchRecipe(kc3.held[2].contents).id, 'classic_burger');
  const served = KC.performInteract(kc3, 2, serve.col, serve.row);
  assert.equal(served.effect, 'serve_ok');

  // Level 4: dirty plate washing & round finish star unlocking
  const kc4 = KC.createInitialKitchenState(3, [0, 1, 2]);
  const p4 = KC.parseLevelGrid(3);
  const sink = findTile(p4.grid, 'W');
  kc4.held[1] = { kind: 'plate', contents: [], dirty: true };
  KC.performInteract(kc4, 1, sink.col, sink.row);
  const washed = KC.performWork(kc4, 1, sink.col, sink.row, 1.2);
  assert.equal(washed.effect, 'wash_done');
  assert.equal(kc4.items[KC.tileKey(sink.col, sink.row)].dirty, false);

  // End round & check stars (2 pending orders expire -20 on large step, so 220 -> 200 >= 190 = 2 stars!)
  kc4.score = 220;
  const endRes = KC.stepKitchenSimulation(kc4, kc4.timeLeft + 1);
  assert.equal(kc4.roundStatus, 'finished');
  assert.equal(kc4.roundStats.stars, 2);
  assert.equal(kc4.roundStats.passed, true);
  assert.ok(endRes.events.some((e) => e.kind === 'round_finished'));
});

test('Level 3 Throw mechanic: toss over divider onto floor + pickup, mid-air partner catch, and pan slam-dunk', () => {
  const kc = KC.createInitialKitchenState(2);
  // Position Chef 1 on left side at col 4, row 2 facing right toward divider col 5
  kc.chefs[1] = { x: 4 * KC.TILE + 40, y: KC.HUD_TOP_H + 2 * KC.TILE + 40, facingX: 1, facingY: 0 };
  // Position Chef 2 far away at col 9, row 4
  kc.chefs[2] = { x: 9 * KC.TILE + 40, y: KC.HUD_TOP_H + 4 * KC.TILE + 40, facingX: -1, facingY: 0 };

  // 1. Throw chopped tomato RIGHT OVER col 5 divider -> lands cleanly on right side floor (col 7, row 2)!
  kc.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  const toss1 = KC.performThrow(kc, 1, kc.chefs[1].x, kc.chefs[1].y, 1, 0);
  assert.equal(toss1.changed, true);
  assert.equal(toss1.effect, 'throw_land');
  assert.ok(toss1.col > 5, 'thrown food must clear col 5 divider onto right side');
  assert.equal(kc.held[1], null);
  assert.equal(kc.items[KC.tileKey(toss1.col, toss1.row)].ingredient, 'tomato');

  // Chef 2 picks up the thrown tomato cleanly off the floor!
  const pick = KC.performInteract(kc, 2, toss1.col, toss1.row);
  assert.equal(pick.changed, true);
  assert.equal(kc.held[2].ingredient, 'tomato');
  kc.held[2] = null;

  // 2. Mid-air partner catch! Put Chef 2 empty-handed on right side at col 7, row 2
  kc.chefs[2] = { x: 7 * KC.TILE + 40, y: KC.HUD_TOP_H + 2 * KC.TILE + 40, facingX: -1, facingY: 0 };
  kc.held[1] = { kind: 'food', ingredient: 'lettuce', state: 'chopped', chopSec: KC.CHOP_TIME };
  const caught = KC.performThrow(kc, 1, kc.chefs[1].x, kc.chefs[1].y, 1, 0);
  assert.equal(caught.changed, true);
  assert.equal(caught.effect, 'throw_catch');
  assert.equal(kc.held[2].ingredient, 'lettuce');

  // 3. Slam dunk chopped meat straight into Frying Pan at (6,0)!
  kc.chefs[2] = { x: 6 * KC.TILE + 40, y: KC.HUD_TOP_H + 2 * KC.TILE + 40, facingX: 0, facingY: -1 };
  kc.held[2] = { kind: 'food', ingredient: 'meat', state: 'chopped', chopSec: KC.CHOP_TIME };
  const dunk = KC.performThrow(kc, 2, kc.chefs[2].x, kc.chefs[2].y, 0, -1);
  assert.equal(dunk.changed, true);
  assert.equal(dunk.effect, 'throw_dunk');
  assert.equal(kc.items['6,0'].state, 'cooking');
  assert.equal(kc.items['6,0'].ingredient, 'meat');
});

test('Magnetic throw directly into pots (stove, counter, held) and plates (rack, counter, held)', () => {
  // 1. Level 2: Long-range slightly off-angle throw from bottom cutting area (col 3, row 4) into top copper pot (2,0)!
  const kc2 = KC.createInitialKitchenState(1);
  kc2.chefs[1] = { x: 3 * KC.TILE + 12, y: KC.HUD_TOP_H + 4 * KC.TILE + 40, facingX: -0.18, facingY: -0.98 };
  kc2.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  const predPot = KC.predictThrowTarget(kc2, 1, kc2.chefs[1].x, kc2.chefs[1].y, -0.18, -0.98);
  assert.equal(predPot.effect, 'throw_dunk');
  assert.equal(predPot.col, 2);
  assert.equal(predPot.row, 0);
  const resPot = KC.performThrow(kc2, 1, kc2.chefs[1].x, kc2.chefs[1].y, -0.18, -0.98);
  assert.equal(resPot.changed, true);
  assert.equal(resPot.effect, 'throw_dunk');
  assert.deepEqual(kc2.items['2,0'].ingredients, ['tomato']);

  // 2. Move copper pot onto center counter island (5,2) -> throw 2nd chopped tomato into counter pot!
  kc2.items['5,2'] = kc2.items['2,0'];
  delete kc2.items['2,0'];
  kc2.chefs[1] = { x: 5 * KC.TILE + 40, y: KC.HUD_TOP_H + 4 * KC.TILE + 40, facingX: 0, facingY: -1 };
  kc2.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  const resCounterPot = KC.performThrow(kc2, 1, kc2.chefs[1].x, kc2.chefs[1].y, 0, -1);
  assert.equal(resCounterPot.changed, true);
  assert.equal(resCounterPot.effect, 'throw_dunk');
  assert.equal(kc2.items['5,2'].state, 'cooking');
  assert.equal(kc2.items['5,2'].ingredients.length, 2);

  // 3. Throw chopped onion straight into a copper pot HELD IN PARTNER'S HANDS!
  kc2.chefs[1] = { x: 2 * KC.TILE + 40, y: KC.HUD_TOP_H + 3 * KC.TILE + 40, facingX: 1, facingY: 0 };
  kc2.chefs[2] = { x: 6 * KC.TILE + 40, y: KC.HUD_TOP_H + 3 * KC.TILE + 40, facingX: -1, facingY: 0 };
  kc2.held[2] = { kind: 'pot', ingredients: [], cookSec: 0, state: 'empty' };
  kc2.held[1] = { kind: 'food', ingredient: 'onion', state: 'chopped', chopSec: KC.CHOP_TIME };
  const resPartnerPot = KC.performThrow(kc2, 1, kc2.chefs[1].x, kc2.chefs[1].y, 1, 0);
  assert.equal(resPartnerPot.changed, true);
  assert.equal(resPartnerPot.effect, 'throw_dunk');
  assert.equal(resPartnerPot.catcherColor, 2);
  assert.deepEqual(kc2.held[2].ingredients, ['onion']);

  // 4. Level 1: Throw chopped tomato straight onto clean plate on rack (10,4) AND onto a plate HELD by partner!
  const kc1 = KC.createInitialKitchenState(0);
  kc1.chefs[1] = { x: 6 * KC.TILE + 40, y: KC.HUD_TOP_H + 4 * KC.TILE + 20, facingX: 1, facingY: 0.08 };
  kc1.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  const resRackPlate = KC.performThrow(kc1, 1, kc1.chefs[1].x, kc1.chefs[1].y, 1, 0.08);
  assert.equal(resRackPlate.changed, true);
  assert.equal(resRackPlate.effect, 'throw_plate');
  assert.deepEqual(kc1.items['10,4'].contents, ['chopped:tomato']);

  // Throw chopped lettuce onto partner's held plate!
  kc1.chefs[1] = { x: 2 * KC.TILE + 40, y: KC.HUD_TOP_H + 2 * KC.TILE + 40, facingX: 1, facingY: 0 };
  kc1.chefs[2] = { x: 7 * KC.TILE + 40, y: KC.HUD_TOP_H + 2 * KC.TILE + 40, facingX: -1, facingY: 0 };
  kc1.held[2] = { kind: 'plate', contents: ['chopped:tomato'], dirty: false };
  kc1.held[1] = { kind: 'food', ingredient: 'lettuce', state: 'chopped', chopSec: KC.CHOP_TIME };
  const resPartnerPlate = KC.performThrow(kc1, 1, kc1.chefs[1].x, kc1.chefs[1].y, 1, 0);
  assert.equal(resPartnerPlate.changed, true);
  assert.equal(resPartnerPlate.effect, 'throw_plate');
  assert.equal(resPartnerPlate.catcherColor, 2);
  assert.ok(KC.matchRecipe(kc1.held[2].contents), 'Partner held plate should now be a complete Fresh Salad!');
});

test('New Levels 5-8: mushroom soup/steak, horizontal food-truck cheeseburger throw, cheese shrimp & master kitchen', () => {
  // Level 5 (index 4): Mushroom Soup & Mushroom Steak
  const kc5 = KC.createInitialKitchenState(4);
  const p5 = KC.parseLevelGrid(4);
  const uCrate = findTile(p5.grid, 'U');
  const oCrate = findTile(p5.grid, 'O');
  const board5 = findTile(p5.grid, 'C');
  const pot5 = findTile(p5.grid, 'P');
  assert.ok(uCrate && oCrate && board5 && pot5);

  // Grab & chop mushroom -> dunk into pot, then grab & chop onion -> dunk into pot -> starts cooking!
  KC.performInteract(kc5, 1, uCrate.col, uCrate.row);
  KC.performInteract(kc5, 1, board5.col, board5.row);
  KC.performWork(kc5, 1, board5.col, board5.row, 1.5);
  KC.performInteract(kc5, 1, board5.col, board5.row);
  KC.performInteract(kc5, 1, pot5.col, pot5.row);
  KC.performInteract(kc5, 1, oCrate.col, oCrate.row);
  KC.performInteract(kc5, 1, board5.col, board5.row);
  KC.performWork(kc5, 1, board5.col, board5.row, 1.5);
  KC.performInteract(kc5, 1, board5.col, board5.row);
  KC.performInteract(kc5, 1, pot5.col, pot5.row);
  assert.equal(kc5.items[KC.tileKey(pot5.col, pot5.row)].state, 'cooking');
  KC.stepKitchenSimulation(kc5, KC.POT_COOK_TIME + 0.2);
  assert.equal(kc5.items[KC.tileKey(pot5.col, pot5.row)].state, 'cooked');

  // Pour creamy mushroom soup onto clean plate -> matches mushroom_soup recipe!
  kc5.held[1] = { kind: 'plate', contents: [], dirty: false };
  KC.performInteract(kc5, 1, pot5.col, pot5.row);
  assert.equal(KC.matchRecipe(kc5.held[1].contents)?.id, 'mushroom_soup');

  // Level 6 (index 5): Horizontal split food truck — throw chopped meat from upper row 1 straight into bottom frying pan (2,5)!
  const kc6 = KC.createInitialKitchenState(5);
  kc6.chefs[1] = { x: 2 * KC.TILE + 40, y: KC.HUD_TOP_H + 1 * KC.TILE + 40, facingX: 0, facingY: 1 };
  kc6.held[1] = { kind: 'food', ingredient: 'meat', state: 'chopped', chopSec: KC.CHOP_TIME };
  const truckDunk = KC.performThrow(kc6, 1, kc6.chefs[1].x, kc6.chefs[1].y, 0, 1);
  assert.equal(truckDunk.changed, true);
  assert.equal(truckDunk.effect, 'throw_dunk');
  assert.equal(kc6.items['2,5'].state, 'cooking');

  // Super Cheese Burger recipe match check (bun + cooked meat + chopped cheese + chopped tomato)
  assert.equal(
    KC.matchRecipe(['raw:bun', 'cooked:meat', 'chopped:cheese', 'chopped:tomato'])?.id,
    'super_cheese_burger'
  );

  // Level 7 (index 6): Cheese Shrimp & Seafood Mushroom Soup recipe matches
  assert.equal(KC.matchRecipe(['cooked:shrimp', 'chopped:cheese'])?.id, 'cheese_shrimp');
  assert.equal(KC.matchRecipe(['soup:mushroom_shrimp'])?.id, 'seafood_mushroom_soup');
  assert.equal(KC.matchRecipe(['cooked:meat', 'cooked:mushroom'])?.id, 'mushroom_steak');

  // Level 8 (index 7): Master kitchen loads with 4 initial plates & wash sink ready
  const kc8 = KC.createInitialKitchenState(7);
  assert.equal(kc8.levelIndex, 7);
  assert.equal(kc8.roundStatus, 'playing');
  assert.ok(KC.LEVELS[7].recipes.length === 5);
});

test('Levels 9-20: egg/tomato soup, salmon sushi, donburi, horizontal split II & 20th Royal Banquet finale', () => {
  // Level 9: Tomato Egg Soup (egg + tomato in copper pot) + Deluxe Egg Burger
  assert.equal(KC.matchRecipe(['soup:egg_tomato'])?.id, 'tomato_egg_soup');
  assert.equal(KC.matchRecipe(['raw:bun', 'cooked:meat', 'cooked:egg', 'chopped:cheese'])?.id, 'deluxe_egg_burger');
  assert.equal(KC.matchRecipe(['cooked:egg', 'cooked:meat'])?.id, 'steak_egg');

  // Level 10 & 11: Salmon Sushi, Shrimp Sushi, Egg Don, Salmon Don, Mushroom Beef Don
  assert.equal(KC.matchRecipe(['raw:rice', 'chopped:salmon'])?.id, 'salmon_sushi');
  assert.equal(KC.matchRecipe(['raw:rice', 'cooked:shrimp'])?.id, 'shrimp_sushi');
  assert.equal(KC.matchRecipe(['raw:rice', 'cooked:egg'])?.id, 'egg_don');
  assert.equal(KC.matchRecipe(['raw:rice', 'cooked:salmon'])?.id, 'salmon_don');
  assert.equal(KC.matchRecipe(['raw:rice', 'cooked:meat', 'cooked:mushroom'])?.id, 'mushroom_beef_don');
  assert.equal(KC.matchRecipe(['cooked:salmon', 'chopped:cheese'])?.id, 'cheese_salmon');
  assert.equal(KC.matchRecipe(['soup:salmon_shrimp'])?.id, 'salmon_shrimp_soup');

  // Level 16 (index 15): Horizontal Split II — throw chopped shrimp from upper deck straight into bottom pan (2,5)!
  const kc16 = KC.createInitialKitchenState(15);
  kc16.chefs[1] = { x: 2 * KC.TILE + 40, y: KC.HUD_TOP_H + 1 * KC.TILE + 40, facingX: 0, facingY: 1 };
  kc16.held[1] = { kind: 'food', ingredient: 'shrimp', state: 'chopped', chopSec: KC.CHOP_TIME };
  const dunk16 = KC.performThrow(kc16, 1, kc16.chefs[1].x, kc16.chefs[1].y, 0, 1);
  assert.equal(dunk16.changed, true);
  assert.equal(dunk16.effect, 'throw_dunk');
  assert.equal(kc16.items['2,5'].state, 'cooking');

  // Level 20 (index 19): Royal Banquet finale initializes cleanly with 6 recipes, 2 pots, 2 pans & wash sink
  const kc20 = KC.createInitialKitchenState(19);
  assert.equal(kc20.levelIndex, 19);
  assert.equal(kc20.maxUnlockedLevel, 19);
  assert.equal(KC.LEVELS[19].recipes.length, 6);
});

test('Plate stacking: clean plates stack & peel, plated food preserves underClean, dirty plates stack & batch-wash in sink', () => {
  const kc4 = KC.createInitialKitchenState(3);
  const p4 = KC.parseLevelGrid(3);
  const sink = findTile(p4.grid, 'W');
  const rack = findTile(p4.grid, 'R');
  const counter = { col: 4, row: 2 };

  // 1. Clean plates can stack cleanly onto any counter and peel 1-by-1 on pickup!
  kc4.held[1] = { kind: 'plate', contents: [], dirty: false, count: 1 };
  KC.performInteract(kc4, 1, counter.col, counter.row);
  kc4.held[1] = { kind: 'plate', contents: [], dirty: false, count: 2 };
  KC.performInteract(kc4, 1, counter.col, counter.row);
  assert.equal(kc4.items['4,2'].count, 3);
  assert.equal(kc4.held[1], null);

  // Drop chopped tomato onto the 3-plate clean stack -> top plate gets tomato, 2 clean plates stay underneath!
  kc4.held[1] = { kind: 'food', ingredient: 'tomato', state: 'chopped', chopSec: KC.CHOP_TIME };
  KC.performInteract(kc4, 1, counter.col, counter.row);
  assert.deepEqual(kc4.items['4,2'].contents, ['chopped:tomato']);
  assert.equal(kc4.items['4,2'].underClean, 2);

  // Pick up the plated tomato dish -> immediately reveals the remaining 2 clean stacked plates!
  KC.performInteract(kc4, 1, counter.col, counter.row);
  assert.deepEqual(kc4.held[1].contents, ['chopped:tomato']);
  assert.equal(kc4.items['4,2'].dirty, false);
  assert.equal(kc4.items['4,2'].count, 2);
  kc4.held[1] = null;

  // 2. Dirty plates stack on rack, pick up as an entire stack, scoop more dirty plates, and stack into Wash Sink!
  const rKey = KC.tileKey(rack.col, rack.row);
  kc4.items[rKey] = { kind: 'plate', contents: [], dirty: true, count: 2 };
  KC.performInteract(kc4, 1, rack.col, rack.row);
  assert.equal(kc4.held[1].dirty, true);
  assert.equal(kc4.held[1].count, 2);

  // Drop 2 dirty plates into sink, then bring 1 more dirty plate and stack it right into the same sink!
  KC.performInteract(kc4, 1, sink.col, sink.row);
  const sKey = KC.tileKey(sink.col, sink.row);
  assert.equal(kc4.items[sKey].dirty, true);
  assert.equal(kc4.items[sKey].count, 2);

  kc4.held[1] = { kind: 'plate', contents: [], dirty: true, count: 1 };
  KC.performInteract(kc4, 1, sink.col, sink.row);
  assert.equal(kc4.items[sKey].dirty, true);
  assert.equal(kc4.items[sKey].count, 3);

  // 3. Batch continuous dishwashing in sink!
  // Wash #1 -> 2 dirty left soaking, 1 sparkling clean plate drying!
  const w1 = KC.performWork(kc4, 1, sink.col, sink.row, 1.2);
  assert.equal(w1.effect, 'wash_done');
  assert.equal(kc4.items[sKey].dirty, true);
  assert.equal(kc4.items[sKey].count, 2);
  assert.equal(kc4.items[sKey].washedCount, 1);

  // Partner grabs the 1 newly washed clean plate right off the sink while 2 dirty plates remain!
  KC.performInteract(kc4, 2, sink.col, sink.row);
  assert.equal(kc4.held[2].dirty, false);
  assert.equal(kc4.held[2].count, 1);
  assert.equal(kc4.items[sKey].washedCount, undefined);
  assert.equal(kc4.items[sKey].count, 2);
  kc4.held[2] = null;

  // Wash #2 and #3 -> sink finishes with a clean stack of 2 sparkling plates!
  KC.performWork(kc4, 1, sink.col, sink.row, 1.2);
  assert.equal(kc4.items[sKey].count, 1);
  assert.equal(kc4.items[sKey].washedCount, 1);
  KC.performWork(kc4, 1, sink.col, sink.row, 1.2);
  assert.equal(kc4.items[sKey].dirty, false);
  assert.equal(kc4.items[sKey].count, 2);

  // Can drop a new dirty plate straight into sink even while 2 washed clean plates are still drying there!
  kc4.held[1] = { kind: 'plate', contents: [], dirty: true, count: 1 };
  KC.performInteract(kc4, 1, sink.col, sink.row);
  assert.equal(kc4.items[sKey].dirty, true);
  assert.equal(kc4.items[sKey].count, 1);
  assert.equal(kc4.items[sKey].washedCount, 2);
});
