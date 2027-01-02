'use strict';

(function attachKitchenCore(global) {
  const WORLD_W = 880;
  const HUD_TOP_H = 88; // Top hanging order ticket rail inside canvas
  const GRID_COLS = 11;
  const GRID_ROWS = 6;
  const TILE = 80; // 11*80 = 880, 6*80 = 480, 88 + 480 = 568 (cozy compact Overcooked scale!)
  const WORLD_H = HUD_TOP_H + GRID_ROWS * TILE; // 568

  // Timing constants (seconds)
  const CHOP_TIME = 1.15;
  const WASH_TIME = 1.05;
  const POT_COOK_TIME = 5.2;
  const PAN_COOK_TIME = 4.5;
  const BURN_WARN_TIME = 9.5; // gentle grace period before burning
  const BURN_FAIL_TIME = 13.5;
  const PLATE_RETURN_TIME = 3.8;
  const ORDER_LIFETIME = 52; // generous couple-friendly patience per ticket
  const MAX_ACTIVE_ORDERS = 4;

  // Ingredients metadata
  const INGREDIENTS = {
    tomato:  { name: '番茄', choppable: true,  potCookable: true,  panCookable: false, rawPlatable: false, choppedPlatable: true },
    lettuce: { name: '生菜', choppable: true,  potCookable: false, panCookable: false, rawPlatable: false, choppedPlatable: true },
    onion:   { name: '洋葱', choppable: true,  potCookable: true,  panCookable: false, rawPlatable: false, choppedPlatable: false },
    meat:    { name: '鲜肉', choppable: true,  potCookable: false, panCookable: true,  rawPlatable: false, choppedPlatable: false },
    bun:     { name: '汉堡胚', choppable: false, potCookable: false, panCookable: false, rawPlatable: true,  choppedPlatable: true },
    shrimp:  { name: '鲜虾', choppable: true,  potCookable: true,  panCookable: true,  rawPlatable: false, choppedPlatable: false },
    mushroom:{ name: '鲜蘑菇', choppable: true, potCookable: true,  panCookable: true,  rawPlatable: false, choppedPlatable: false },
    cheese:  { name: '芝士', choppable: true,  potCookable: false, panCookable: false, rawPlatable: false, choppedPlatable: true },
    salmon:  { name: '三文鱼', choppable: true, potCookable: true,  panCookable: true,  rawPlatable: false, choppedPlatable: true },
    rice:    { name: '米饭', choppable: false, potCookable: false, panCookable: false, rawPlatable: true,  choppedPlatable: true },
    egg:     { name: '鸡蛋', choppable: true,  potCookable: true,  panCookable: true,  rawPlatable: false, choppedPlatable: false },
  };

  // Canonical dish recipes (matched by sorted item keys on a plate)
  const RECIPES = {
    garden_salad: {
      id: 'garden_salad',
      name: '鲜蔬沙拉',
      points: 32,
      needs: ['chopped:lettuce', 'chopped:tomato'],
      icons: ['tomato', 'lettuce'],
      cookMethod: 'chop',
    },
    tomato_salad: {
      id: 'tomato_salad',
      name: '双倍番茄沙拉',
      points: 28,
      needs: ['chopped:tomato', 'chopped:tomato'],
      icons: ['tomato', 'tomato'],
      cookMethod: 'chop',
    },
    tomato_soup: {
      id: 'tomato_soup',
      name: '番茄浓汤',
      points: 42,
      needs: ['soup:tomato_tomato'],
      icons: ['tomato', 'tomato'],
      cookMethod: 'pot',
    },
    onion_soup: {
      id: 'onion_soup',
      name: '法式洋葱汤',
      points: 42,
      needs: ['soup:onion_onion'],
      icons: ['onion', 'onion'],
      cookMethod: 'pot',
    },
    duo_soup: {
      id: 'duo_soup',
      name: '双鲜暖锅',
      points: 48,
      needs: ['soup:onion_tomato'],
      icons: ['tomato', 'onion'],
      cookMethod: 'pot',
    },
    classic_burger: {
      id: 'classic_burger',
      name: '招牌汉堡',
      points: 48,
      needs: ['cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat'],
      cookMethod: 'pan',
    },
    fresh_burger: {
      id: 'fresh_burger',
      name: '鲜蔬汉堡',
      points: 58,
      needs: ['chopped:lettuce', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'lettuce'],
      cookMethod: 'pan',
    },
    deluxe_burger: {
      id: 'deluxe_burger',
      name: '至尊双料堡',
      points: 68,
      needs: ['chopped:lettuce', 'chopped:tomato', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'tomato', 'lettuce'],
      cookMethod: 'pan',
    },
    shrimp_soup: {
      id: 'shrimp_soup',
      name: '鲜虾番茄锅',
      points: 58,
      needs: ['soup:shrimp_tomato'],
      icons: ['shrimp', 'tomato'],
      cookMethod: 'pot',
    },
    seared_shrimp: {
      id: 'seared_shrimp',
      name: '香煎鲜虾蔬',
      points: 56,
      needs: ['chopped:lettuce', 'cooked:shrimp'],
      icons: ['shrimp', 'lettuce'],
      cookMethod: 'pan',
    },
    mushroom_soup: {
      id: 'mushroom_soup',
      name: '奶油蘑菇汤',
      points: 54,
      needs: ['soup:mushroom_onion'],
      icons: ['mushroom', 'onion'],
      cookMethod: 'pot',
    },
    double_mushroom_soup: {
      id: 'double_mushroom_soup',
      name: '双倍菌菇锅',
      points: 50,
      needs: ['soup:mushroom_mushroom'],
      icons: ['mushroom', 'mushroom'],
      cookMethod: 'pot',
    },
    mushroom_steak: {
      id: 'mushroom_steak',
      name: '黑椒菌菇扒',
      points: 62,
      needs: ['cooked:meat', 'cooked:mushroom'],
      icons: ['meat', 'mushroom'],
      cookMethod: 'pan',
    },
    cheese_burger: {
      id: 'cheese_burger',
      name: '芝士瀑布堡',
      points: 62,
      needs: ['chopped:cheese', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'cheese'],
      cookMethod: 'pan',
    },
    super_cheese_burger: {
      id: 'super_cheese_burger',
      name: '满贯芝士堡',
      points: 74,
      needs: ['chopped:cheese', 'chopped:tomato', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'cheese', 'tomato'],
      cookMethod: 'pan',
    },
    cheese_shrimp: {
      id: 'cheese_shrimp',
      name: '芝士焗鲜虾',
      points: 60,
      needs: ['chopped:cheese', 'cooked:shrimp'],
      icons: ['shrimp', 'cheese'],
      cookMethod: 'pan',
    },
    seafood_mushroom_soup: {
      id: 'seafood_mushroom_soup',
      name: '海鲜菌菇煲',
      points: 64,
      needs: ['soup:mushroom_shrimp'],
      icons: ['shrimp', 'mushroom'],
      cookMethod: 'pot',
    },
    tomato_egg_soup: {
      id: 'tomato_egg_soup',
      name: '番茄鸡蛋汤',
      points: 46,
      needs: ['soup:egg_tomato'],
      icons: ['egg', 'tomato'],
      cookMethod: 'pot',
    },
    steak_egg: {
      id: 'steak_egg',
      name: '太阳蛋牛排',
      points: 62,
      needs: ['cooked:egg', 'cooked:meat'],
      icons: ['meat', 'egg'],
      cookMethod: 'pan',
    },
    egg_burger: {
      id: 'egg_burger',
      name: '黄金流心蛋堡',
      points: 64,
      needs: ['cooked:egg', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'egg'],
      cookMethod: 'pan',
    },
    deluxe_egg_burger: {
      id: 'deluxe_egg_burger',
      name: '芝士双蛋堡',
      points: 78,
      needs: ['chopped:cheese', 'cooked:egg', 'cooked:meat', 'raw:bun'],
      icons: ['bun', 'meat', 'cheese', 'egg'],
      cookMethod: 'pan',
    },
    salmon_sushi: {
      id: 'salmon_sushi',
      name: '三文鱼寿司',
      points: 46,
      needs: ['chopped:salmon', 'raw:rice'],
      icons: ['rice', 'salmon'],
      cookMethod: 'chop',
    },
    shrimp_sushi: {
      id: 'shrimp_sushi',
      name: '鲜虾寿司',
      points: 54,
      needs: ['cooked:shrimp', 'raw:rice'],
      icons: ['rice', 'shrimp'],
      cookMethod: 'pan',
    },
    salmon_salad: {
      id: 'salmon_salad',
      name: '三文鱼鲜沙拉',
      points: 48,
      needs: ['chopped:lettuce', 'chopped:salmon'],
      icons: ['salmon', 'lettuce'],
      cookMethod: 'chop',
    },
    egg_don: {
      id: 'egg_don',
      name: '滑蛋盖饭',
      points: 48,
      needs: ['cooked:egg', 'raw:rice'],
      icons: ['rice', 'egg'],
      cookMethod: 'pan',
    },
    salmon_don: {
      id: 'salmon_don',
      name: '香煎三文鱼饭',
      points: 58,
      needs: ['cooked:salmon', 'raw:rice'],
      icons: ['rice', 'salmon'],
      cookMethod: 'pan',
    },
    mushroom_beef_don: {
      id: 'mushroom_beef_don',
      name: '菌菇牛排饭',
      points: 72,
      needs: ['cooked:meat', 'cooked:mushroom', 'raw:rice'],
      icons: ['rice', 'meat', 'mushroom'],
      cookMethod: 'pan',
    },
    cheese_salmon: {
      id: 'cheese_salmon',
      name: '芝士烤三文鱼',
      points: 64,
      needs: ['chopped:cheese', 'cooked:salmon'],
      icons: ['salmon', 'cheese'],
      cookMethod: 'pan',
    },
    salmon_shrimp_soup: {
      id: 'salmon_shrimp_soup',
      name: '海鲜鲜鱼锅',
      points: 66,
      needs: ['soup:salmon_shrimp'],
      icons: ['salmon', 'shrimp'],
      cookMethod: 'pot',
    },
  };

  function soupKeyFromIngredients(list) {
    return `soup:${list.slice().sort().join('_')}`;
  }

  function matchRecipe(plateContents) {
    if (!Array.isArray(plateContents) || plateContents.length === 0) return null;
    const sorted = plateContents.slice().sort().join('|');
    for (const recipe of Object.values(RECIPES)) {
      if (recipe.needs.slice().sort().join('|') === sorted) {
        return recipe;
      }
    }
    return null;
  }

  function canCombineIntoPlate(plateContents, itemKey, allowedRecipeIds) {
    if (!Array.isArray(plateContents)) return false;
    if (plateContents.length >= 4) return false;
    const next = [...plateContents, itemKey].sort();
    // Allow if `next` is a valid subset of at least one recipe active in this level
    for (const rid of allowedRecipeIds) {
      const rec = RECIPES[rid];
      if (!rec) continue;
      if (isMultisetSubset(next, rec.needs)) {
        return true;
      }
    }
    return false;
  }

  function isMultisetSubset(sub, sup) {
    const counts = {};
    for (const x of sup) counts[x] = (counts[x] || 0) + 1;
    for (const x of sub) {
      if (!counts[x]) return false;
      counts[x] -= 1;
    }
    return true;
  }

  // Tile Legend for compact 11 cols x 6 rows kitchen layouts:
  // '.' = walkable floor
  // '#' = plain wooden counter (can place/pass any item)
  // 'C' = cutting board
  // 'P' = stove with copper soup pot (capacity 2 chopped items)
  // 'F' = stove with cast-iron frying pan (capacity 1 chopped meat/shrimp)
  // 'S' = serving pass (出餐口)
  // 'R' = plate return rack (回盘架, starts with clean plates)
  // 'W' = wash sink (洗碗池, for dirty plates in Level 4)
  // 'X' = trash bin (垃圾桶)
  // 'T' = tomato crate
  // 'L' = lettuce crate
  // 'O' = onion crate
  // 'M' = meat crate
  // 'B' = bun crate
  // 'H' = shrimp crate
  // '1' = Chef 1 spawn (floor)
  // '2' = Chef 2 spawn (floor)
  const LEVELS = [
    {
      id: 1,
      name: '阳光沙拉吧',
      subtitle: '切番茄配生菜，装盘送上出餐口，轻松热身冲三星！',
      durationSec: 150,
      starTargets: [60, 120, 180],
      recipes: ['garden_salad', 'tomato_salad'],
      dirtyPlates: false,
      orderIntervalSec: 14,
      initialPlates: 3,
      layout: [
        '##T#C#C#L##',
        '#.........#',
        '#.1..#..2.S',
        '#....#....S',
        '#.........R',
        '##X#####R##',
      ],
    },
    {
      id: 2,
      name: '暖心浓汤屋',
      subtitle: '切菜下铜锅熬煮，可整锅端起防烧糊并直接盛盘！',
      durationSec: 155,
      starTargets: [75, 145, 220],
      recipes: ['tomato_soup', 'onion_soup', 'duo_soup'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '##P##P#####',
        'T.........#',
        '#.1.###.2.S',
        'O.........S',
        '#.........R',
        '##X#C#C#R##',
      ],
    },
    {
      id: 3,
      name: '默契传菜岛',
      subtitle: '紧凑左右分边！乖巧茄子切菜可放中台或直接抛菜，高地小牛煎肉出堡！',
      durationSec: 165,
      starTargets: [90, 165, 245],
      recipes: ['classic_burger', 'fresh_burger', 'deluxe_burger'],
      dirtyPlates: false,
      orderIntervalSec: 16,
      initialPlates: 3,
      layout: [
        '##M#C#F##F#',
        'T....#....B',
        '#.1..#..2.S',
        'L....#....S',
        'C....#....R',
        '##X####R#X#',
      ],
    },
    {
      id: 4,
      name: '星级海鲜坊',
      subtitle: '煮锅、煎锅、洗碗池全开！端锅抛菜联手挑战满汉三星！',
      durationSec: 180,
      starTargets: [105, 190, 280],
      recipes: ['shrimp_soup', 'seared_shrimp', 'tomato_soup', 'garden_salad'],
      dirtyPlates: true,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '##P#P#F#F##',
        'T.........H',
        '#.1.###.2.S',
        'L.........S',
        '#.........R',
        '##X#C#C#WR#',
      ],
    },
    {
      id: 5,
      name: '森林菌菇屋',
      subtitle: '新增鲜蘑菇！左侧熬奶油菌菇汤、右侧煎黑椒菌菇扒，双区默契配合！',
      durationSec: 170,
      starTargets: [100, 185, 275],
      recipes: ['mushroom_soup', 'double_mushroom_soup', 'mushroom_steak'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '##P#P#F#F##',
        'U....#....M',
        '#.1..#..2.S',
        'O.........S',
        '#..#...#..R',
        '##X#C#C#R##',
      ],
    },
    {
      id: 6,
      name: '芝士汉堡车',
      subtitle: '上下分边餐车！上排切肉切芝士直接抛过长台进煎锅，下排组堡火速出餐！',
      durationSec: 175,
      starTargets: [110, 200, 295],
      recipes: ['cheese_burger', 'super_cheese_burger', 'classic_burger'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '#M#C#Z#C#T#',
        'B..1......X',
        '###########',
        'R..2......S',
        '#.........S',
        '##F#F#X#R##',
      ],
    },
    {
      id: 7,
      name: '芝士海味馆',
      subtitle: '回字形环岛厨房！芝士焗鲜虾、海鲜菌菇煲配洗碗池，环岛传菜超丝滑！',
      durationSec: 185,
      starTargets: [115, 210, 310],
      recipes: ['cheese_shrimp', 'seafood_mushroom_soup', 'shrimp_soup', 'seared_shrimp'],
      dirtyPlates: true,
      orderIntervalSec: 15,
      initialPlates: 4,
      layout: [
        '#P#F#F#P#W#',
        'H.........Z',
        '#1..###..2S',
        'U...###...S',
        'T.........R',
        '##X#C#C#LR#',
      ],
    },
    {
      id: 8,
      name: '满汉三星殿',
      subtitle: '终极双岛通道米其林大厨考场！7种食材全开，芝士堡/菌菇扒/海鲜煲齐冲三星！',
      durationSec: 200,
      starTargets: [130, 235, 350],
      recipes: ['super_cheese_burger', 'mushroom_steak', 'seafood_mushroom_soup', 'cheese_shrimp', 'mushroom_soup'],
      dirtyPlates: true,
      orderIntervalSec: 14,
      initialPlates: 4,
      layout: [
        '#P#F#W#F#P#',
        'M.........H',
        'U.1.#.#.2.S',
        'O...#.#...S',
        'T.........R',
        '#B#C#Z#CRX#',
      ],
    },
    {
      id: 9,
      name: '暖胃番茄蛋',
      subtitle: '新增土鸡蛋！打蛋熬国民番茄鸡蛋汤、煎流心太阳蛋牛排与蛋堡！',
      durationSec: 170,
      starTargets: [105, 190, 285],
      recipes: ['tomato_egg_soup', 'steak_egg', 'egg_burger'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '##P#P#F#F##',
        'G.........M',
        '#.1.#...2.S',
        'T.....#...S',
        'B.........R',
        '##X#C#C#R##',
      ],
    },
    {
      id: 10,
      name: '东京寿司屋',
      subtitle: '新增香软米饭与鲜三文鱼！切厚切刺身捏寿司、煎鲜虾配米饭！',
      durationSec: 170,
      starTargets: [105, 195, 290],
      recipes: ['salmon_sushi', 'shrimp_sushi', 'salmon_salad'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '#A#C#F#F#C#',
        'E.........H',
        '#.1.###.2.S',
        'L.........S',
        '#....#....R',
        '##X#C#C#R##',
      ],
    },
    {
      id: 11,
      name: '深夜盖饭铺',
      subtitle: '暖心日式L型吧台！滑蛋盖饭、香煎三文鱼饭、菌菇牛排饭配洗碗池！',
      durationSec: 185,
      starTargets: [120, 215, 320],
      recipes: ['egg_don', 'salmon_don', 'mushroom_beef_don', 'tomato_egg_soup'],
      dirtyPlates: true,
      orderIntervalSec: 15,
      initialPlates: 4,
      layout: [
        '#P#F#F#W#P#',
        'G.........A',
        'E.1.##..2.S',
        'U....#....S',
        'M.........R',
        '#T#C#C#RX##',
      ],
    },
    {
      id: 12,
      name: '双岛抛菜谷',
      subtitle: '左右分边升级版！左岸切三文鱼/蛋/芝士抛过中台进煎锅，右岸配米饭出餐！',
      durationSec: 180,
      starTargets: [115, 210, 310],
      recipes: ['salmon_don', 'egg_don', 'cheese_salmon', 'salmon_sushi'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '#A#C##F#F##',
        'G....#....E',
        '#.1..#..2.S',
        'Z....#....S',
        'C....#....R',
        '##X####R#X#',
      ],
    },
    {
      id: 13,
      name: '黄金早午餐',
      subtitle: 'U型早午餐吧台！黄金流心蛋堡、芝士双蛋堡配奶油蘑菇汤香气四溢！',
      durationSec: 180,
      starTargets: [120, 220, 325],
      recipes: ['egg_burger', 'deluxe_egg_burger', 'steak_egg', 'mushroom_soup'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '#P#F#F#P#B#',
        'M.........Z',
        'G.1.....2.S',
        'U..#####..S',
        'O.........R',
        '##X#C#C#R##',
      ],
    },
    {
      id: 14,
      name: '海风刺身船',
      subtitle: '甲板双廊海鲜厨房！海鲜鲜鱼锅、芝士烤三文鱼、双味寿司齐上阵！',
      durationSec: 190,
      starTargets: [125, 230, 340],
      recipes: ['salmon_shrimp_soup', 'cheese_salmon', 'salmon_sushi', 'shrimp_sushi', 'seafood_mushroom_soup'],
      dirtyPlates: true,
      orderIntervalSec: 15,
      initialPlates: 4,
      layout: [
        '#P#P#F#F#W#',
        'A.........H',
        '#1.##.##.2S',
        'U.........S',
        'Z.........R',
        '#E#C#X#C#R#',
      ],
    },
    {
      id: 15,
      name: '十字迷宫厨',
      subtitle: '经典十字星中岛！四区食材穿梭传菜，善用抛菜跨岛事半功倍！',
      durationSec: 185,
      starTargets: [125, 225, 335],
      recipes: ['cheese_burger', 'tomato_egg_soup', 'mushroom_steak', 'salmon_sushi'],
      dirtyPlates: false,
      orderIntervalSec: 15,
      initialPlates: 3,
      layout: [
        '#P#F###F#P#',
        'M....#....A',
        'U.1.###.2.S',
        'Z....#....S',
        'T.........R',
        '#B#CG#CE#X#',
      ],
    },
    {
      id: 16,
      name: '上下传送阁',
      subtitle: '上下分边海鲜阁！上层切菜熬鲜锅并抛料给下层，下层煎烤洗盘速出餐！',
      durationSec: 195,
      starTargets: [130, 235, 345],
      recipes: ['seafood_mushroom_soup', 'cheese_shrimp', 'salmon_shrimp_soup', 'egg_don'],
      dirtyPlates: true,
      orderIntervalSec: 15,
      initialPlates: 4,
      layout: [
        '#U#P#H#C#A#',
        'G..1......Z',
        '###########',
        'E..2......S',
        'W.........S',
        '##F#F#C#RX#',
      ],
    },
    {
      id: 17,
      name: '双子火锅城',
      subtitle: '四口铜锅火力全开！记得端起热锅防烧糊，直接把切好的菜扔进锅里！',
      durationSec: 190,
      starTargets: [130, 240, 355],
      recipes: ['tomato_egg_soup', 'mushroom_soup', 'salmon_shrimp_soup', 'shrimp_soup', 'duo_soup'],
      dirtyPlates: false,
      orderIntervalSec: 14,
      initialPlates: 4,
      layout: [
        '#P#P###P#P#',
        'T.........A',
        'G.1.#.#.2.S',
        'U.........S',
        'O.........R',
        '#H#C#X#C#R#',
      ],
    },
    {
      id: 18,
      name: '铁板烧酒场',
      subtitle: '四口铸铁平底锅滋滋作响！牛排、菌菇、鲜虾、三文鱼全线高燃煎烤！',
      durationSec: 195,
      starTargets: [135, 245, 365],
      recipes: ['mushroom_steak', 'steak_egg', 'cheese_salmon', 'cheese_shrimp', 'seared_shrimp'],
      dirtyPlates: true,
      orderIntervalSec: 14,
      initialPlates: 4,
      layout: [
        '#F#F#W#F#F#',
        'M.........A',
        'U.1.##..2.S',
        'G.....##..S',
        'Z.........R',
        '#H#C#L#CRX#',
      ],
    },
    {
      id: 19,
      name: '巅峰双拼岛',
      subtitle: '三柱闪避极速赛道！冲刺穿梭传菜、隔柱磁吸抛进锅盘冲刺三星！',
      durationSec: 200,
      starTargets: [140, 255, 380],
      recipes: ['deluxe_egg_burger', 'salmon_don', 'seafood_mushroom_soup', 'cheese_shrimp', 'steak_egg'],
      dirtyPlates: true,
      orderIntervalSec: 14,
      initialPlates: 4,
      layout: [
        '#P#F#W#F#P#',
        'M.........A',
        'G1.#.#.#.2S',
        'U.........S',
        'H.........R',
        '#B#C#Z#CEX#',
      ],
    },
    {
      id: 20,
      name: '萌厨世界之巅',
      subtitle: '第20关皇家终极盛宴！9大食材、6道满汉世界名菜全开，双人默契封神之战！',
      durationSec: 215,
      starTargets: [155, 280, 420],
      recipes: ['deluxe_egg_burger', 'salmon_shrimp_soup', 'mushroom_beef_don', 'cheese_salmon', 'tomato_egg_soup', 'super_cheese_burger'],
      dirtyPlates: true,
      orderIntervalSec: 13,
      initialPlates: 4,
      layout: [
        '#PF#WPF#TH#',
        'M.........B',
        'G.1.#.#.2.S',
        'U...###...S',
        'A.........R',
        '#E#C#Z#CRX#',
      ],
    },
  ];

  const TILE_META = {
    '.': { type: 'floor', solid: false },
    '1': { type: 'floor', solid: false },
    '2': { type: 'floor', solid: false },
    '#': { type: 'counter', solid: true },
    'C': { type: 'cutting', solid: true },
    'P': { type: 'pot', solid: true },
    'F': { type: 'pan', solid: true },
    'S': { type: 'serve', solid: true },
    'R': { type: 'plate_rack', solid: true },
    'W': { type: 'sink', solid: true },
    'X': { type: 'trash', solid: true },
    'T': { type: 'crate', solid: true, ingredient: 'tomato' },
    'L': { type: 'crate', solid: true, ingredient: 'lettuce' },
    'O': { type: 'crate', solid: true, ingredient: 'onion' },
    'M': { type: 'crate', solid: true, ingredient: 'meat' },
    'B': { type: 'crate', solid: true, ingredient: 'bun' },
    'H': { type: 'crate', solid: true, ingredient: 'shrimp' },
    'U': { type: 'crate', solid: true, ingredient: 'mushroom' },
    'Z': { type: 'crate', solid: true, ingredient: 'cheese' },
    'A': { type: 'crate', solid: true, ingredient: 'salmon' },
    'E': { type: 'crate', solid: true, ingredient: 'rice' },
    'G': { type: 'crate', solid: true, ingredient: 'egg' },
  };

  function clampLevelIndex(raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) return 0;
    return Math.min(LEVELS.length - 1, n);
  }

  function computeMaxUnlockedLevel() {
    // All 4 restaurant kitchens are freely selectable from the start
    return LEVELS.length - 1;
  }

  function computeStars(score, levelIndex) {
    const lvl = LEVELS[clampLevelIndex(levelIndex)];
    const [s1, s2, s3] = lvl.starTargets;
    if (score >= s3) return 3;
    if (score >= s2) return 2;
    if (score >= s1) return 1;
    return 0;
  }

  function tileKey(col, row) {
    return `${col},${row}`;
  }

  function parseLevelGrid(levelIndex) {
    const lvl = LEVELS[clampLevelIndex(levelIndex)];
    const grid = [];
    let spawn1 = { col: 3, row: 2 };
    let spawn2 = { col: 11, row: 2 };
    const plateRacks = [];

    for (let r = 0; r < GRID_ROWS; r++) {
      const line = lvl.layout[r] || '';
      const rowArr = [];
      for (let c = 0; c < GRID_COLS; c++) {
        const ch = line[c] || '#';
        if (ch === '1') spawn1 = { col: c, row: r };
        if (ch === '2') spawn2 = { col: c, row: r };
        const meta = TILE_META[ch] || TILE_META['#'];
        const cell = { col: c, row: r, char: ch, ...meta };
        rowArr.push(cell);
        if (cell.type === 'plate_rack') {
          plateRacks.push({ col: c, row: r });
        }
      }
      grid.push(rowArr);
    }

    return {
      level: lvl,
      grid,
      plateRacks,
      spawn1: {
        x: spawn1.col * TILE + TILE / 2,
        y: HUD_TOP_H + spawn1.row * TILE + TILE / 2,
      },
      spawn2: {
        x: spawn2.col * TILE + TILE / 2,
        y: HUD_TOP_H + spawn2.row * TILE + TILE / 2,
      },
    };
  }

  function createOrder(lvl, nextId, seedIdx = 0) {
    const rid = lvl.recipes[seedIdx % lvl.recipes.length];
    return {
      id: nextId,
      recipeId: rid,
      remaining: ORDER_LIFETIME,
      maxTime: ORDER_LIFETIME,
    };
  }

  const AVATARS = {
    eggplant: { id: 'eggplant', name: '乖巧茄子', emoji: '🍆' },
    calf: { id: 'calf', name: '高地小牛', emoji: '🐮' },
    maltese: { id: 'maltese', name: '小白狗', emoji: '🐶' },
    retriever: { id: 'retriever', name: '小棕狗', emoji: '🐕' },
  };
  const DEFAULT_AVATARS = { 1: 'eggplant', 2: 'calf' };

  function sanitizeAvatarId(id, fallback = 'eggplant') {
    return typeof id === 'string' && AVATARS[id] ? id : fallback;
  }

  function sanitizeAvatars(av) {
    return {
      1: sanitizeAvatarId(av && av[1], DEFAULT_AVATARS[1]),
      2: sanitizeAvatarId(av && av[2], DEFAULT_AVATARS[2]),
    };
  }

  function getPlateCount(p) {
    return Math.max(1, Number(p?.count) || 1);
  }

  function isEmptyCleanPlate(p) {
    return Boolean(p && p.kind === 'plate' && !p.dirty && (!p.contents || p.contents.length === 0));
  }

  function isDirtyPlate(p) {
    return Boolean(p && p.kind === 'plate' && p.dirty);
  }

  function makePlate({ contents = [], dirty = false, count = 1, washedCount = 0, underClean = 0 } = {}) {
    const p = {
      kind: 'plate',
      contents: contents.slice(),
      dirty: Boolean(dirty),
      count: Math.max(1, Number(count) || 1),
    };
    if (washedCount > 0) p.washedCount = washedCount;
    if (underClean > 0) p.underClean = underClean;
    return p;
  }

  function peelTopForPlating(plate) {
    const cnt = getPlateCount(plate);
    if (cnt > 1) {
      plate.underClean = (plate.underClean || 0) + (cnt - 1);
      plate.count = 1;
    }
  }

  function createInitialKitchenState(levelIndex = 0, completedLevels = [], bestStars = {}, avatars = null) {
    const completed = Array.from(new Set(completedLevels)).sort((a, b) => a - b);
    const maxUnlockedLevel = computeMaxUnlockedLevel(completed);
    const idx = clampLevelIndex(levelIndex);
    const parsed = parseLevelGrid(idx);
    const lvl = parsed.level;

    // Station items map keyed by "col,row"
    const items = {};
    // Pre-populate pots, pans, and visibly stacked starting clean plates on plate racks!
    let platesPlaced = 0;
    const targetPlates = lvl.initialPlates || 3;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const cell = parsed.grid[r][c];
        const key = tileKey(c, r);
        if (cell.type === 'pot') {
          items[key] = { kind: 'pot', ingredients: [], cookSec: 0, state: 'empty' };
        } else if (cell.type === 'pan') {
          items[key] = { kind: 'pan', ingredient: null, cookSec: 0, state: 'empty' };
        } else if (cell.type === 'plate_rack' && platesPlaced < targetPlates) {
          items[key] = makePlate({ dirty: false, count: 1 });
          platesPlaced += 1;
        }
      }
    }
    // Stack any remaining initial plates neatly onto the plate racks so every plate is visible in 3D!
    let rackIdx = 0;
    while (platesPlaced < targetPlates && parsed.plateRacks.length > 0) {
      const rack = parsed.plateRacks[rackIdx % parsed.plateRacks.length];
      const rKey = tileKey(rack.col, rack.row);
      if (items[rKey] && items[rKey].kind === 'plate') {
        items[rKey].count = getPlateCount(items[rKey]) + 1;
      } else {
        items[rKey] = makePlate({ dirty: false, count: 1 });
      }
      platesPlaced += 1;
      rackIdx += 1;
    }
    const plateStack = Math.max(0, targetPlates - platesPlaced);

    // Start with 2 appetizing orders right away
    const orders = [
      createOrder(lvl, 1, 0),
      createOrder(lvl, 2, lvl.recipes.length > 1 ? 1 : 0),
    ];

    return {
      levelIndex: idx,
      totalLevels: LEVELS.length,
      maxUnlockedLevel,
      completedLevels: completed,
      bestStars: { ...bestStars },
      roundStatus: 'playing', // 'playing' | 'finished'
      timeLeft: lvl.durationSec,
      durationSec: lvl.durationSec,
      score: 0,
      combo: 0,
      maxCombo: 0,
      servedCount: 0,
      failedOrders: 0,
      nextOrderId: 3,
      orderSeed: 2,
      orderSpawnTimer: lvl.orderIntervalSec * 0.65,
      orders,
      items,
      plateReturnQueue: [], // [{ remaining }]
      plateStack,
      dirtyPlateStack: 0,
      held: { 1: null, 2: null },
      chefs: {
        1: { x: parsed.spawn1.x, y: parsed.spawn1.y, facingX: 0, facingY: 1, moving: false },
        2: { x: parsed.spawn2.x, y: parsed.spawn2.y, facingX: 0, facingY: 1, moving: false },
      },
      sinkWash: {}, // key -> progressSec
      avatars: sanitizeAvatars(avatars),
      roundStats: null,
    };
  }

  function cloneItem(it) {
    if (!it) return null;
    if (it.kind === 'plate') {
      return makePlate({
        contents: it.contents || [],
        dirty: Boolean(it.dirty),
        count: getPlateCount(it),
        washedCount: it.washedCount || 0,
        underClean: it.underClean || 0,
      });
    }
    if (it.kind === 'pot') {
      return { kind: 'pot', ingredients: it.ingredients.slice(), cookSec: it.cookSec, state: it.state };
    }
    if (it.kind === 'pan') {
      return { kind: 'pan', ingredient: it.ingredient, cookSec: it.cookSec, state: it.state };
    }
    return { ...it };
  }

  function serializeKitchenState(kc) {
    const lvl = LEVELS[clampLevelIndex(kc.levelIndex)];
    const itemsCopy = {};
    for (const [k, v] of Object.entries(kc.items)) {
      if (v) itemsCopy[k] = cloneItem(v);
    }
    return {
      levelIndex: kc.levelIndex,
      totalLevels: LEVELS.length,
      maxUnlockedLevel: computeMaxUnlockedLevel(kc.completedLevels),
      levelName: lvl.name,
      levelSubtitle: lvl.subtitle,
      starTargets: lvl.starTargets.slice(),
      completedLevels: kc.completedLevels.slice(),
      bestStars: { ...kc.bestStars },
      roundStatus: kc.roundStatus,
      timeLeft: Math.max(0, Number(kc.timeLeft.toFixed(1))),
      durationSec: kc.durationSec,
      score: kc.score,
      combo: kc.combo,
      maxCombo: kc.maxCombo,
      servedCount: kc.servedCount,
      failedOrders: kc.failedOrders,
      orders: kc.orders.map((o) => ({
        id: o.id,
        recipeId: o.recipeId,
        remaining: Math.max(0, Number(o.remaining.toFixed(1))),
        maxTime: o.maxTime,
      })),
      items: itemsCopy,
      plateStack: kc.plateStack,
      dirtyPlateStack: kc.dirtyPlateStack || 0,
      held: {
        1: cloneItem(kc.held[1]),
        2: cloneItem(kc.held[2]),
      },
      sinkWash: { ...kc.sinkWash },
      avatars: sanitizeAvatars(kc.avatars),
      roundStats: kc.roundStats ? { ...kc.roundStats } : null,
    };
  }

  // Convert food item to canonical recipe key if platable
  function toPlateItemKey(item) {
    if (!item) return null;
    if (item.kind === 'food') {
      const meta = INGREDIENTS[item.ingredient];
      if (!meta) return null;
      if (item.state === 'raw' && meta.rawPlatable) return `raw:${item.ingredient}`;
      if (item.state === 'chopped' && meta.choppedPlatable) return `chopped:${item.ingredient}`;
      if (item.state === 'cooked') return `cooked:${item.ingredient}`;
    }
    return null;
  }

  // Find target tile right in front of chef
  function getFacingTile(x, y, facingX, facingY) {
    const rawFx = Number.isFinite(facingX) ? facingX : 0;
    const rawFy = Number.isFinite(facingY) ? facingY : 0;
    const len = Math.hypot(rawFx, rawFy);
    const nx = len > 0.001 ? rawFx / len : 0;
    const ny = len > 0.001 ? rawFy / len : 1;
    const probeX = x + nx * (TILE * 0.65);
    const probeY = y + ny * (TILE * 0.65);
    const col = Math.floor(probeX / TILE);
    const row = Math.floor((probeY - HUD_TOP_H) / TILE);
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return null;
    return { col, row };
  }

  function isChefNearTile(chef, col, row) {
    if (!chef) return true;
    const cx = col * TILE + TILE / 2;
    const cy = HUD_TOP_H + row * TILE + TILE / 2;
    return Math.hypot(chef.x - cx, chef.y - cy) <= TILE * 1.65;
  }

  // Smart Contextual Interact (Pick Up / Drop / Combine / Scoop / Serve / Trash / Floor Pickup)
  function performInteract(kc, chefColor, col, row) {
    if (!kc || kc.roundStatus !== 'playing') return { changed: false };
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return { changed: false };

    const parsed = parseLevelGrid(kc.levelIndex);
    const lvl = parsed.level;
    const cell = parsed.grid[row][col];
    if (!cell) return { changed: false };

    const key = tileKey(col, row);
    const held = kc.held[chefColor];
    const stationItem = kc.items[key] || null;

    // 0. WALKABLE FLOOR PICKUP (for thrown ingredients landed on the floor!)
    if (!cell.solid) {
      let targetKey = stationItem ? key : null;
      let targetCol = col;
      let targetRow = row;
      // Also allow picking up a floor item directly under the chef's feet
      if (!targetKey && kc.chefs && kc.chefs[chefColor]) {
        const sc = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(kc.chefs[chefColor].x / TILE)));
        const sr = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((kc.chefs[chefColor].y - HUD_TOP_H) / TILE)));
        const selfKey = tileKey(sc, sr);
        if (!parsed.grid[sr][sc].solid && kc.items[selfKey]) {
          targetKey = selfKey;
          targetCol = sc;
          targetRow = sr;
        }
      }
      if (!targetKey) return { changed: false };
      const floorItem = kc.items[targetKey];
      if (!held && floorItem) {
        kc.held[chefColor] = floorItem;
        delete kc.items[targetKey];
        return { changed: true, effect: 'pickup', col: targetCol, row: targetRow };
      }
      if (held && held.kind === 'plate' && !held.dirty && floorItem && floorItem.kind === 'food') {
        const fKey = toPlateItemKey(floorItem);
        if (fKey && canCombineIntoPlate(held.contents, fKey, lvl.recipes)) {
          held.contents.push(fKey);
          delete kc.items[targetKey];
          return { changed: true, effect: 'pickup', col: targetCol, row: targetRow };
        }
      }
      return { changed: false };
    }

    // 1. TRASH BIN
    if (cell.type === 'trash') {
      if (!held) return { changed: false };
      if (held.kind === 'plate') {
        if (held.contents.length > 0 && !held.dirty) {
          held.contents = [];
          return { changed: true, effect: 'trash', col, row };
        }
        return { changed: false };
      }
      if (held.kind === 'pot') {
        held.ingredients = [];
        held.cookSec = 0;
        held.state = 'empty';
        return { changed: true, effect: 'trash', col, row };
      }
      if (held.kind === 'pan') {
        held.ingredient = null;
        held.cookSec = 0;
        held.state = 'empty';
        return { changed: true, effect: 'trash', col, row };
      }
      kc.held[chefColor] = null;
      return { changed: true, effect: 'trash', col, row };
    }

    // 2. SERVING PASS (出餐口)
    if (cell.type === 'serve') {
      if (!held || held.kind !== 'plate' || held.dirty || held.contents.length === 0) {
        return { changed: false, notice: '请把做好的菜装进干净餐盘再出餐哦！' };
      }
      const recipe = matchRecipe(held.contents);
      if (!recipe) {
        return { changed: false, effect: 'wrong', notice: '这道菜还没配齐，看看顶部菜单吧！', col, row };
      }
      // Find earliest matching ticket (highest urgency!)
      let matchIdx = -1;
      for (let i = 0; i < kc.orders.length; i++) {
        if (kc.orders[i].recipeId === recipe.id) {
          matchIdx = i;
          break;
        }
      }
      if (matchIdx === -1) {
        return { changed: false, effect: 'wrong', notice: `当前订单里没有「${recipe.name}」哦~`, col, row };
      }

      const ticket = kc.orders[matchIdx];
      kc.orders.splice(matchIdx, 1);
      kc.combo += 1;
      kc.maxCombo = Math.max(kc.maxCombo, kc.combo);
      kc.servedCount += 1;

      const tip = Math.min(20, (kc.combo - 1) * 6);
      const speedBonus = ticket.remaining > ticket.maxTime * 0.55 ? 6 : 0;
      const earned = recipe.points + tip + speedBonus;
      kc.score += earned;

      // Consume plate & schedule plate return
      kc.held[chefColor] = null;
      kc.plateReturnQueue.push({ remaining: PLATE_RETURN_TIME });

      // Ensure at least 1 order stays on the rail immediately
      if (kc.orders.length === 0) {
        kc.orders.push(createOrder(lvl, kc.nextOrderId++, kc.orderSeed++));
      }

      return {
        changed: true,
        effect: 'serve_ok',
        recipeName: recipe.name,
        earned,
        combo: kc.combo,
        col,
        row,
      };
    }

    // 3. WASH SINK (洗碗池 — supports stacking dirty plates & batch continuous washing!)
    if (cell.type === 'sink') {
      // Drop or stack dirty plate(s) directly into the sink!
      if (held && isDirtyPlate(held)) {
        const addCnt = getPlateCount(held);
        if (!stationItem) {
          kc.items[key] = makePlate({ dirty: true, count: addCnt });
          kc.held[chefColor] = null;
          kc.sinkWash[key] = 0;
          return { changed: true, effect: 'drop', col, row };
        }
        if (isDirtyPlate(stationItem)) {
          stationItem.count = getPlateCount(stationItem) + addCnt;
          kc.held[chefColor] = null;
          return { changed: true, effect: 'drop', col, row };
        }
        if (isEmptyCleanPlate(stationItem)) {
          // Sink already has washed clean plates drying -> drop dirty plates in alongside them!
          const alreadyClean = getPlateCount(stationItem);
          kc.items[key] = makePlate({ dirty: true, count: addCnt, washedCount: alreadyClean });
          kc.held[chefColor] = null;
          kc.sinkWash[key] = 0;
          return { changed: true, effect: 'drop', col, row };
        }
      }

      // Holding clean empty plate(s) + sink has washed clean plate(s) -> scoop them onto your clean stack!
      if (held && isEmptyCleanPlate(held) && stationItem && stationItem.kind === 'plate') {
        if (!stationItem.dirty) {
          held.count = getPlateCount(held) + getPlateCount(stationItem);
          delete kc.items[key];
          delete kc.sinkWash[key];
          return { changed: true, effect: 'pickup', col, row };
        }
        if (stationItem.dirty && stationItem.washedCount > 0) {
          held.count = getPlateCount(held) + stationItem.washedCount;
          delete stationItem.washedCount;
          return { changed: true, effect: 'pickup', col, row };
        }
      }

      // Empty hands -> grab 1 sparkling clean plate off the washed stack (even while remaining dirty plates soak!)
      if (!held && stationItem && stationItem.kind === 'plate') {
        if (!stationItem.dirty) {
          const cnt = getPlateCount(stationItem);
          if (cnt > 1) {
            stationItem.count = cnt - 1;
            kc.held[chefColor] = makePlate({ dirty: false, count: 1 });
          } else {
            kc.held[chefColor] = stationItem;
            delete kc.items[key];
            delete kc.sinkWash[key];
          }
          return { changed: true, effect: 'pickup', col, row };
        }
        if (stationItem.dirty && stationItem.washedCount > 0) {
          stationItem.washedCount -= 1;
          if (stationItem.washedCount <= 0) delete stationItem.washedCount;
          kc.held[chefColor] = makePlate({ dirty: false, count: 1 });
          return { changed: true, effect: 'pickup', col, row };
        }
      }
      return { changed: false };
    }

    // 4. INGREDIENT CRATE
    if (cell.type === 'crate') {
      // If counter top of crate currently holds a dropped item, let empty hands pick it up first
      if (!held && stationItem) {
        kc.held[chefColor] = stationItem;
        delete kc.items[key];
        return { changed: true, effect: 'pickup', col, row };
      }
      if (!held) {
        kc.held[chefColor] = {
          kind: 'food',
          ingredient: cell.ingredient,
          state: 'raw',
          chopSec: 0,
        };
        return { changed: true, effect: 'pickup', col, row };
      }
      // Allow placing a plate/item on empty crate top if desired? Better: avoid cluttering crates unless combining!
      return { changed: false };
    }

    // 5. EMPTY STOVE BURNER (only accepts placing a Pot or Pan back onto the burner!)
    if ((cell.type === 'pot' || cell.type === 'pan') && !stationItem) {
      if (held && (held.kind === 'pot' || held.kind === 'pan')) {
        kc.items[key] = held;
        kc.held[chefColor] = null;
        const sizzling =
          (held.kind === 'pot' && (held.state === 'cooking' || held.state === 'cooked')) ||
          (held.kind === 'pan' && (held.state === 'cooking' || held.state === 'cooked'));
        return { changed: true, effect: sizzling ? 'sizzle' : 'drop', col, row };
      }
      return { changed: false };
    }

    // 6. TILE HOLDING A SOUP POT (works on stove OR on any counter! Empty hands picks up the pot!)
    if (stationItem && stationItem.kind === 'pot') {
      // Drop chopped pot-cookable food into pot (capacity 2)
      if (held && held.kind === 'food' && held.state === 'chopped') {
        const meta = INGREDIENTS[held.ingredient];
        if (meta && meta.potCookable && stationItem.state !== 'burnt' && stationItem.ingredients.length < 2) {
          stationItem.ingredients.push(held.ingredient);
          if (stationItem.ingredients.length === 2) {
            stationItem.state = 'cooking';
            stationItem.cookSec = Math.min(stationItem.cookSec, POT_COOK_TIME * 0.25);
          } else {
            stationItem.state = 'filling';
          }
          kc.held[chefColor] = null;
          return { changed: true, effect: 'sizzle', col, row };
        }
      }
      // Scoop finished soup straight onto held single clean empty plate!
      if (
        held &&
        held.kind === 'plate' &&
        !held.dirty &&
        getPlateCount(held) === 1 &&
        held.contents.length === 0 &&
        stationItem.state === 'cooked' &&
        stationItem.ingredients.length === 2
      ) {
        const sk = soupKeyFromIngredients(stationItem.ingredients);
        if (canCombineIntoPlate(held.contents, sk, lvl.recipes)) {
          held.contents.push(sk);
          stationItem.ingredients = [];
          stationItem.cookSec = 0;
          stationItem.state = 'empty';
          return { changed: true, effect: 'pickup', col, row };
        }
      }
      // Empty hands -> pick up the whole Soup Pot off stove or counter!
      if (!held) {
        kc.held[chefColor] = stationItem;
        delete kc.items[key];
        return { changed: true, effect: 'pickup', col, row };
      }
      return { changed: false };
    }

    // 7. TILE HOLDING A FRYING PAN (works on stove OR on any counter! Empty hands picks up the pan!)
    if (stationItem && stationItem.kind === 'pan') {
      // Put chopped pan-cookable ingredient (meat / shrimp) into empty pan
      if (held && held.kind === 'food' && held.state === 'chopped') {
        const meta = INGREDIENTS[held.ingredient];
        if (meta && meta.panCookable && stationItem.state === 'empty') {
          stationItem.ingredient = held.ingredient;
          stationItem.cookSec = 0;
          stationItem.state = 'cooking';
          kc.held[chefColor] = null;
          return { changed: true, effect: 'sizzle', col, row };
        }
      }
      // Scoop cooked patty/shrimp directly onto held single clean plate!
      if (
        held &&
        held.kind === 'plate' &&
        !held.dirty &&
        getPlateCount(held) === 1 &&
        stationItem.state === 'cooked' &&
        stationItem.ingredient
      ) {
        const foodKey = `cooked:${stationItem.ingredient}`;
        if (canCombineIntoPlate(held.contents, foodKey, lvl.recipes)) {
          held.contents.push(foodKey);
          stationItem.ingredient = null;
          stationItem.cookSec = 0;
          stationItem.state = 'empty';
          return { changed: true, effect: 'pickup', col, row };
        }
      }
      // Empty hands -> pick up the whole Frying Pan off stove or counter!
      if (!held) {
        kc.held[chefColor] = stationItem;
        delete kc.items[key];
        return { changed: true, effect: 'pickup', col, row };
      }
      return { changed: false };
    }

    // 8. HOLDING A POT OR PAN facing a plate or chopped food on counter/board!
    if (held && held.kind === 'pot') {
      // Pour cooked soup from held pot directly onto clean empty plate (or top of clean plate stack!)
      if (
        stationItem &&
        stationItem.kind === 'plate' &&
        !stationItem.dirty &&
        stationItem.contents.length === 0 &&
        held.state === 'cooked' &&
        held.ingredients.length === 2
      ) {
        const sk = soupKeyFromIngredients(held.ingredients);
        if (canCombineIntoPlate(stationItem.contents, sk, lvl.recipes)) {
          peelTopForPlating(stationItem);
          stationItem.contents.push(sk);
          held.ingredients = [];
          held.cookSec = 0;
          held.state = 'empty';
          return { changed: true, effect: 'drop', col, row };
        }
      }
      // Scoop chopped pot-cookable food off counter/board into held pot!
      if (
        stationItem &&
        stationItem.kind === 'food' &&
        stationItem.state === 'chopped' &&
        held.state !== 'burnt' &&
        held.ingredients.length < 2
      ) {
        const meta = INGREDIENTS[stationItem.ingredient];
        if (meta && meta.potCookable) {
          held.ingredients.push(stationItem.ingredient);
          if (held.ingredients.length === 2) {
            held.state = 'cooking';
            held.cookSec = Math.min(held.cookSec, POT_COOK_TIME * 0.25);
          } else {
            held.state = 'filling';
          }
          delete kc.items[key];
          return { changed: true, effect: 'pickup', col, row };
        }
      }
    }

    if (held && held.kind === 'pan') {
      // Slide cooked patty/shrimp from held pan directly onto compatible clean plate (or top of clean stack!)
      if (
        stationItem &&
        stationItem.kind === 'plate' &&
        !stationItem.dirty &&
        held.state === 'cooked' &&
        held.ingredient
      ) {
        const foodKey = `cooked:${held.ingredient}`;
        if (canCombineIntoPlate(stationItem.contents, foodKey, lvl.recipes)) {
          peelTopForPlating(stationItem);
          stationItem.contents.push(foodKey);
          held.ingredient = null;
          held.cookSec = 0;
          held.state = 'empty';
          return { changed: true, effect: 'drop', col, row };
        }
      }
      // Scoop chopped meat/shrimp off counter/board into empty held pan!
      if (
        stationItem &&
        stationItem.kind === 'food' &&
        stationItem.state === 'chopped' &&
        held.state === 'empty'
      ) {
        const meta = INGREDIENTS[stationItem.ingredient];
        if (meta && meta.panCookable) {
          held.ingredient = stationItem.ingredient;
          held.cookSec = 0;
          held.state = 'cooking';
          delete kc.items[key];
          return { changed: true, effect: 'pickup', col, row };
        }
      }
    }

    // 9. CUTTING BOARD, COUNTER, OR PLATE RACK (supports clean & dirty plate stacking!)
    // Case A0: Stacking clean empty plates onto clean empty plates on counter/rack!
    if (held && isEmptyCleanPlate(held) && stationItem && isEmptyCleanPlate(stationItem)) {
      stationItem.count = getPlateCount(stationItem) + getPlateCount(held);
      kc.held[chefColor] = null;
      return { changed: true, effect: 'drop', col, row };
    }

    // Case A1: Holding dirty plate(s) + more dirty plate(s) on rack/counter -> scoop them into one dirty stack!
    if (held && isDirtyPlate(held) && stationItem && isDirtyPlate(stationItem)) {
      held.count = getPlateCount(held) + getPlateCount(stationItem);
      delete kc.items[key];
      if (cell.type === 'plate_rack' && kc.dirtyPlateStack > 0) {
        const extra = kc.dirtyPlateStack;
        kc.dirtyPlateStack = 0;
        held.count += extra;
      }
      return { changed: true, effect: 'pickup', col, row };
    }

    // Case A: Combining held food onto a clean plate (or top of a clean plate stack) on counter/rack
    if (held && held.kind === 'food' && stationItem && stationItem.kind === 'plate' && !stationItem.dirty) {
      const fKey = toPlateItemKey(held);
      if (fKey && canCombineIntoPlate(stationItem.contents, fKey, lvl.recipes)) {
        peelTopForPlating(stationItem);
        stationItem.contents.push(fKey);
        kc.held[chefColor] = null;
        return { changed: true, effect: 'drop', col, row };
      }
    }

    // Case B: Combining food sitting on counter/cutting board onto a held single clean plate!
    if (
      held &&
      held.kind === 'plate' &&
      !held.dirty &&
      getPlateCount(held) === 1 &&
      stationItem &&
      stationItem.kind === 'food'
    ) {
      const fKey = toPlateItemKey(stationItem);
      if (fKey && canCombineIntoPlate(held.contents, fKey, lvl.recipes)) {
        held.contents.push(fKey);
        delete kc.items[key];
        return { changed: true, effect: 'pickup', col, row };
      }
    }

    // Case C: Combining two single clean plated dishes (transfer contents from one to another)
    if (
      held && held.kind === 'plate' && !held.dirty && getPlateCount(held) === 1 &&
      stationItem && stationItem.kind === 'plate' && !stationItem.dirty && getPlateCount(stationItem) === 1 &&
      held.contents.length > 0 && stationItem.contents.length > 0
    ) {
      let ok = true;
      const merged = stationItem.contents.slice();
      for (const itemKey of held.contents) {
        if (canCombineIntoPlate(merged, itemKey, lvl.recipes)) {
          merged.push(itemKey);
        } else {
          ok = false;
          break;
        }
      }
      if (ok) {
        stationItem.contents = merged;
        held.contents = [];
        return { changed: true, effect: 'drop', col, row };
      }
    }

    // Case D: Pick up from counter / cutting board / plate rack
    if (!held && stationItem) {
      // Plated dish sitting atop stacked clean plates -> pick up finished dish & reveal clean stack beneath!
      if (stationItem.kind === 'plate' && stationItem.underClean > 0) {
        const rest = stationItem.underClean;
        delete stationItem.underClean;
        kc.held[chefColor] = stationItem;
        kc.items[key] = makePlate({ dirty: false, count: rest });
        return { changed: true, effect: 'pickup', col, row };
      }
      // Clean empty plate stack -> peel 1 clean plate off the top so chef can plate immediately!
      if (isEmptyCleanPlate(stationItem) && getPlateCount(stationItem) > 1) {
        stationItem.count = getPlateCount(stationItem) - 1;
        kc.held[chefColor] = makePlate({ dirty: false, count: 1 });
        return { changed: true, effect: 'pickup', col, row };
      }
      // Dirty plate stack picks up the ENTIRE stack at once for effortless single-trip washing!
      kc.held[chefColor] = stationItem;
      delete kc.items[key];
      // If picking up from plate rack and there are queued stacked plates, surface them cleanly
      if (cell.type === 'plate_rack') {
        if (kc.plateStack > 0) {
          const cnt = kc.plateStack;
          kc.plateStack = 0;
          kc.items[key] = makePlate({ dirty: false, count: cnt });
        } else if (kc.dirtyPlateStack > 0) {
          const cnt = kc.dirtyPlateStack;
          kc.dirtyPlateStack = 0;
          kc.items[key] = makePlate({ dirty: true, count: cnt });
        }
      }
      return { changed: true, effect: 'pickup', col, row };
    }

    // Case E: Drop held item onto empty counter / cutting board / plate rack
    if (held && !stationItem) {
      kc.items[key] = held;
      kc.held[chefColor] = null;
      return { changed: true, effect: 'drop', col, row };
    }

    return { changed: false };
  }

  // Chop food on cutting board OR scrub dirty plate in sink!
  // Each action adds a snappy step (~0.42s of progress, 3 taps or short hold finishes cleanly!)
  function performWork(kc, chefColor, col, row, workDeltaSec = 0.42) {
    if (!kc || kc.roundStatus !== 'playing') return { changed: false };
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return { changed: false };

    const parsed = parseLevelGrid(kc.levelIndex);
    const cell = parsed.grid[row][col];
    if (!cell) return { changed: false };
    const key = tileKey(col, row);
    const stationItem = kc.items[key];
    if (!stationItem) return { changed: false };

    // 1. Chopping on Cutting Board
    if (cell.type === 'cutting' && stationItem.kind === 'food' && stationItem.state === 'raw') {
      const meta = INGREDIENTS[stationItem.ingredient];
      if (!meta || !meta.choppable) return { changed: false };

      stationItem.chopSec = Math.min(CHOP_TIME, (stationItem.chopSec || 0) + workDeltaSec);
      const finished = stationItem.chopSec >= CHOP_TIME - 0.001;
      if (finished) {
        stationItem.state = 'chopped';
        stationItem.chopSec = CHOP_TIME;
      }
      return {
        changed: true,
        effect: finished ? 'chop_done' : 'chop',
        ingredient: stationItem.ingredient,
        col,
        row,
      };
    }

    // 2. Washing dirty plate(s) in Wash Sink — supports stacked batch continuous dishwashing!
    if (cell.type === 'sink' && stationItem.kind === 'plate' && stationItem.dirty) {
      const prev = kc.sinkWash[key] || 0;
      const next = Math.min(WASH_TIME, prev + workDeltaSec);
      kc.sinkWash[key] = next;
      const finished = next >= WASH_TIME - 0.001;
      if (finished) {
        const remainingDirty = getPlateCount(stationItem) - 1;
        const washedNow = (stationItem.washedCount || 0) + 1;
        if (remainingDirty > 0) {
          stationItem.count = remainingDirty;
          stationItem.washedCount = washedNow;
          kc.sinkWash[key] = 0;
        } else {
          stationItem.dirty = false;
          stationItem.count = washedNow;
          delete stationItem.washedCount;
          delete kc.sinkWash[key];
        }
        return {
          changed: true,
          effect: 'wash_done',
          remainingDirty,
          washedCount: washedNow,
          col,
          row,
        };
      }
      return {
        changed: true,
        effect: 'wash',
        col,
        row,
      };
    }

    return { changed: false };
  }

  function canPotAcceptFood(pot, food) {
    if (!pot || pot.kind !== 'pot' || !food || food.kind !== 'food') return false;
    if (food.state !== 'chopped') return false;
    const meta = INGREDIENTS[food.ingredient];
    return Boolean(meta && meta.potCookable && pot.state !== 'burnt' && pot.ingredients.length < 2);
  }

  function canPanAcceptFood(pan, food) {
    if (!pan || pan.kind !== 'pan' || !food || food.kind !== 'food') return false;
    if (food.state !== 'chopped') return false;
    const meta = INGREDIENTS[food.ingredient];
    return Boolean(meta && meta.panCookable && pan.state === 'empty');
  }

  function canPlateAcceptFood(plate, food, allowedRecipeIds) {
    if (!plate || plate.kind !== 'plate' || plate.dirty || !food || food.kind !== 'food') return false;
    const fKey = toPlateItemKey(food);
    return Boolean(fKey && canCombineIntoPlate(plate.contents, fKey, allowedRecipeIds));
  }

  // Pure read-only throw target resolver shared by both `predictThrowTarget` (live 2.5D aim lock UI)
  // and `performThrow` (authoritative throw execution) so preview and actual landing always match!
  function resolveThrowPlan(kc, chefColor, fromX, fromY, facingX, facingY) {
    if (!kc || kc.roundStatus !== 'playing') return null;
    const held = kc.held ? kc.held[chefColor] : null;
    if (!held || held.kind !== 'food') return null;

    const parsed = parseLevelGrid(kc.levelIndex);
    const lvl = parsed.level;
    const rawFx = Number.isFinite(facingX) ? facingX : 0;
    const rawFy = Number.isFinite(facingY) ? facingY : 0;
    const len = Math.hypot(rawFx, rawFy);
    const nx = len > 0.001 ? rawFx / len : 0;
    const ny = len > 0.001 ? rawFy / len : 1;
    const startX = Number.isFinite(fromX) ? fromX : (kc.chefs?.[chefColor]?.x ?? WORLD_W / 2);
    const startY = Number.isFinite(fromY) ? fromY : (kc.chefs?.[chefColor]?.y ?? WORLD_H / 2);

    const otherColor = chefColor === 1 ? 2 : 1;
    const otherChef = kc.chefs ? kc.chefs[otherColor] : null;
    const otherHeld = kc.held ? kc.held[otherColor] : null;

    // 1. PASS 1: Magnetic Aim-Lock onto compatible Pots, Pans, and Plates
    //    (anywhere on stoves, counters, islands, racks, floor, OR held in partner's hands!)
    //    plus empty-handed mid-air catch by partner!
    const MAX_MAGNET_DIST = TILE * 5.8;
    const MIN_MAGNET_DIST = TILE * 0.40;
    const MAX_PERP = TILE * 0.90;
    const MIN_COS = 0.76;

    let bestMagnet = null;
    const considerMagnet = (cand, maxDist, maxPerp, minCos, priorityBonus) => {
      const dx = cand.toX - startX;
      const dy = cand.toY - startY;
      const dist = Math.hypot(dx, dy);
      if (dist < MIN_MAGNET_DIST || dist > maxDist) return;
      const proj = dx * nx + dy * ny;
      if (proj < MIN_MAGNET_DIST) return;
      const perp = Math.abs(dx * -ny + dy * nx);
      const cos = proj / dist;
      if (perp > maxPerp || cos < minCos) return;
      const score = perp * 2.1 + proj * 0.16 + priorityBonus;
      if (!bestMagnet || score < bestMagnet.score) {
        bestMagnet = { ...cand, score, locked: true };
      }
    };

    // 1A. Scan all items sitting on ANY station, counter, island, rack, or floor!
    for (const [key, existing] of Object.entries(kc.items || {})) {
      if (!existing) continue;
      const [col, row] = key.split(',').map(Number);
      if (!Number.isInteger(col) || !Number.isInteger(row)) continue;
      const tx = col * TILE + TILE / 2;
      const ty = HUD_TOP_H + row * TILE + TILE / 2;

      if (canPotAcceptFood(existing, held)) {
        considerMagnet(
          { effect: 'throw_dunk', lockedKind: 'pot', col, row, toX: tx, toY: ty },
          MAX_MAGNET_DIST,
          MAX_PERP,
          MIN_COS,
          -14
        );
      } else if (canPanAcceptFood(existing, held)) {
        considerMagnet(
          { effect: 'throw_dunk', lockedKind: 'pan', col, row, toX: tx, toY: ty },
          MAX_MAGNET_DIST,
          MAX_PERP,
          MIN_COS,
          -14
        );
      } else if (canPlateAcceptFood(existing, held, lvl.recipes)) {
        considerMagnet(
          { effect: 'throw_plate', lockedKind: 'plate', col, row, toX: tx, toY: ty },
          MAX_MAGNET_DIST,
          MAX_PERP,
          MIN_COS,
          -12
        );
      }
    }

    // 1B. Check partner chef (holding compatible pot/pan/plate OR empty-handed mid-air catch!)
    if (otherChef && Number.isFinite(otherChef.x) && Number.isFinite(otherChef.y)) {
      if (canPotAcceptFood(otherHeld, held) || canPanAcceptFood(otherHeld, held)) {
        considerMagnet(
          {
            effect: 'throw_dunk',
            lockedKind: otherHeld.kind,
            catcherColor: otherColor,
            toX: otherChef.x,
            toY: otherChef.y,
          },
          TILE * 5.2,
          MAX_PERP,
          MIN_COS,
          -16
        );
      } else if (getPlateCount(otherHeld) === 1 && canPlateAcceptFood(otherHeld, held, lvl.recipes)) {
        considerMagnet(
          {
            effect: 'throw_plate',
            lockedKind: 'plate',
            catcherColor: otherColor,
            toX: otherChef.x,
            toY: otherChef.y,
          },
          TILE * 5.2,
          MAX_PERP,
          MIN_COS,
          -14
        );
      } else if (!otherHeld) {
        considerMagnet(
          {
            effect: 'throw_catch',
            lockedKind: 'partner',
            catcherColor: otherColor,
            toX: otherChef.x,
            toY: otherChef.y,
          },
          TILE * 3.8,
          TILE * 0.68,
          0.84,
          -8
        );
      }
    }

    if (bestMagnet) {
      return { ...bestMagnet, startX, startY };
    }

    // 2. PASS 2: Raw choppable veggies/meat gently magnet-snap onto an empty Cutting Board in front!
    if (held.state === 'raw' && INGREDIENTS[held.ingredient]?.choppable) {
      let bestBoard = null;
      for (let row = 0; row < GRID_ROWS; row++) {
        for (let col = 0; col < GRID_COLS; col++) {
          const cell = parsed.grid[row][col];
          if (!cell || cell.type !== 'cutting') continue;
          if (kc.items[tileKey(col, row)]) continue;
          const tx = col * TILE + TILE / 2;
          const ty = HUD_TOP_H + row * TILE + TILE / 2;
          const dx = tx - startX;
          const dy = ty - startY;
          const dist = Math.hypot(dx, dy);
          const proj = dx * nx + dy * ny;
          if (proj < TILE * 0.5 || dist > TILE * 4.6) continue;
          const perp = Math.abs(dx * -ny + dy * nx);
          const cos = proj / dist;
          if (perp > TILE * 0.72 || cos < 0.84) continue;
          const score = perp * 2.0 + proj * 0.16;
          if (!bestBoard || score < bestBoard.score) {
            bestBoard = {
              effect: 'throw_land',
              lockedKind: 'cutting',
              locked: true,
              col,
              row,
              toX: tx,
              toY: ty,
              score,
              startX,
              startY,
            };
          }
        }
      }
      if (bestBoard) return bestBoard;
    }

    // 3. PASS 3: Standard parabolic arc landing (trash, empty counter/board/rack, or open floor)
    const sampleDistances = [
      TILE * 3.1,
      TILE * 2.6,
      TILE * 2.1,
      TILE * 1.6,
      TILE * 1.15,
      TILE * 0.75,
    ];
    const visited = new Set();

    for (const d of sampleDistances) {
      const px = startX + nx * d;
      const py = startY + ny * d;
      const col = Math.floor(px / TILE);
      const row = Math.floor((py - HUD_TOP_H) / TILE);
      if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) continue;
      const tk = tileKey(col, row);
      if (visited.has(tk)) continue;
      visited.add(tk);

      const cell = parsed.grid[row][col];
      if (!cell) continue;
      const existing = kc.items[tk] || null;
      const tx = col * TILE + TILE / 2;
      const ty = HUD_TOP_H + row * TILE + TILE / 2;

      if (cell.type === 'trash') {
        return { effect: 'throw_trash', locked: false, col, row, toX: tx, toY: ty, startX, startY };
      }
      if ((cell.type === 'counter' || cell.type === 'cutting' || cell.type === 'plate_rack') && !existing) {
        return { effect: 'throw_land', locked: false, col, row, toX: tx, toY: ty, startX, startY };
      }
      if (!cell.solid && !existing) {
        return { effect: 'throw_land', locked: false, col, row, toX: tx, toY: ty, startX, startY };
      }
    }

    return null;
  }

  function predictThrowTarget(kc, chefColor, fromX, fromY, facingX, facingY) {
    return resolveThrowPlan(kc, chefColor, fromX, fromY, facingX, facingY);
  }

  // Overcooked-style Throw! Toss held food in a parabolic arc over counters/dividers:
  // - Magnetic slam-dunk straight into any compatible pot, frying pan, or clean plate (even moved or held by partner!)
  // - Partner with empty hands catches it mid-air!
  // - Raw choppable food can toss cleanly onto an empty cutting board, counter, or open floor!
  function performThrow(kc, chefColor, fromX, fromY, facingX, facingY) {
    if (!kc || kc.roundStatus !== 'playing') return { changed: false };
    const held = kc.held[chefColor];
    if (!held) return { changed: false };
    if (held.kind !== 'food') {
      return { changed: false, notice: '锅和餐盘不能扔哦，放台子上或直接盛盘吧~' };
    }

    const plan = resolveThrowPlan(kc, chefColor, fromX, fromY, facingX, facingY);
    if (!plan) {
      if (held.state === 'raw' && INGREDIENTS[held.ingredient]?.choppable) {
        return { changed: false, notice: '先在砧板上切好，就能直接扔进锅里或盘子里啦！' };
      }
      return { changed: false, notice: '前方没有空位可以接住哦，换个方向扔吧！' };
    }

    const thrownSnapshot = cloneItem(held);
    const applyIntoContainer = (target) => {
      if (target.kind === 'pot') {
        target.ingredients.push(held.ingredient);
        if (target.ingredients.length === 2) {
          target.state = 'cooking';
          target.cookSec = Math.min(target.cookSec, POT_COOK_TIME * 0.25);
        } else {
          target.state = 'filling';
        }
      } else if (target.kind === 'pan') {
        target.ingredient = held.ingredient;
        target.cookSec = 0;
        target.state = 'cooking';
      } else if (target.kind === 'plate') {
        const fKey = toPlateItemKey(held);
        if (fKey) {
          peelTopForPlating(target);
          target.contents.push(fKey);
        }
      }
    };

    if (plan.catcherColor) {
      if (plan.effect === 'throw_catch') {
        kc.held[plan.catcherColor] = held;
      } else if (plan.effect === 'throw_dunk' || plan.effect === 'throw_plate') {
        const partnerItem = kc.held[plan.catcherColor];
        if (!partnerItem) return { changed: false };
        applyIntoContainer(partnerItem);
      }
      kc.held[chefColor] = null;
      return {
        changed: true,
        effect: plan.effect,
        lockedKind: plan.lockedKind || null,
        item: thrownSnapshot,
        fromX: plan.startX,
        fromY: plan.startY,
        toX: plan.toX,
        toY: plan.toY,
        catcherColor: plan.catcherColor,
      };
    }

    const key = tileKey(plan.col, plan.row);
    if (plan.effect === 'throw_dunk' || plan.effect === 'throw_plate') {
      const existing = kc.items[key];
      if (!existing) return { changed: false };
      applyIntoContainer(existing);
      kc.held[chefColor] = null;
    } else if (plan.effect === 'throw_trash') {
      kc.held[chefColor] = null;
    } else {
      kc.items[key] = held;
      kc.held[chefColor] = null;
    }

    return {
      changed: true,
      effect: plan.effect,
      lockedKind: plan.lockedKind || null,
      col: plan.col,
      row: plan.row,
      item: thrownSnapshot,
      fromX: plan.startX,
      fromY: plan.startY,
      toX: plan.toX,
      toY: plan.toY,
    };
  }

  // Advance kitchen simulation by dt seconds (called by server tick in 2P or client loop in solo)
  function stepKitchenSimulation(kc, dt) {
    if (!kc || kc.roundStatus !== 'playing') return { events: [] };
    const parsed = parseLevelGrid(kc.levelIndex);
    const lvl = parsed.level;
    const events = [];

    // 1. Countdown clock
    kc.timeLeft = Math.max(0, kc.timeLeft - dt);

    // 2. Advance pots & pans cooking ONLY while sitting on a stove burner ('pot' or 'pan' tile)!
    // Picking up a pot/pan or setting it on a counter immediately pauses cooking & prevents burning!
    for (const [key, item] of Object.entries(kc.items)) {
      if (!item) continue;
      const [colStr, rowStr] = key.split(',');
      const cell = parsed.grid[Number(rowStr)]?.[Number(colStr)];
      const onStove = Boolean(cell && (cell.type === 'pot' || cell.type === 'pan'));
      if (!onStove) continue;

      if (item.kind === 'pot' && (item.state === 'cooking' || item.state === 'cooked')) {
        const prevState = item.state;
        const prevWarn = item.cookSec >= BURN_WARN_TIME;
        item.cookSec += dt;
        if (item.cookSec >= BURN_FAIL_TIME) {
          item.state = 'burnt';
          events.push({ kind: 'burnt', key });
        } else if (item.cookSec >= POT_COOK_TIME) {
          item.state = 'cooked';
          if (prevState === 'cooking') events.push({ kind: 'cook_done', key });
          if (!prevWarn && item.cookSec >= BURN_WARN_TIME) events.push({ kind: 'burn_warn', key });
        }
      } else if (item.kind === 'pan' && (item.state === 'cooking' || item.state === 'cooked')) {
        const prevState = item.state;
        const prevWarn = item.cookSec >= BURN_WARN_TIME;
        item.cookSec += dt;
        if (item.cookSec >= BURN_FAIL_TIME) {
          item.state = 'burnt';
          events.push({ kind: 'burnt', key });
        } else if (item.cookSec >= PAN_COOK_TIME) {
          item.state = 'cooked';
          if (prevState === 'cooking') events.push({ kind: 'cook_done', key });
          if (!prevWarn && item.cookSec >= BURN_WARN_TIME) events.push({ kind: 'burn_warn', key });
        }
      }
    }

    // 3. Advance plate return queue — visibly stack returned plates onto matching racks!
    for (let i = kc.plateReturnQueue.length - 1; i >= 0; i--) {
      kc.plateReturnQueue[i].remaining -= dt;
      if (kc.plateReturnQueue[i].remaining <= 0) {
        kc.plateReturnQueue.splice(i, 1);
        const isDirty = Boolean(lvl.dirtyPlates);
        let placed = false;
        // First try stacking onto a rack already holding matching empty clean/dirty plates
        for (const rack of parsed.plateRacks) {
          const rKey = tileKey(rack.col, rack.row);
          const existing = kc.items[rKey];
          if (existing && (isDirty ? isDirtyPlate(existing) : isEmptyCleanPlate(existing))) {
            existing.count = getPlateCount(existing) + 1;
            placed = true;
            break;
          }
        }
        // Otherwise place onto an empty plate rack
        if (!placed) {
          for (const rack of parsed.plateRacks) {
            const rKey = tileKey(rack.col, rack.row);
            if (!kc.items[rKey]) {
              kc.items[rKey] = makePlate({ dirty: isDirty, count: 1 });
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          if (isDirty) kc.dirtyPlateStack = (kc.dirtyPlateStack || 0) + 1;
          else kc.plateStack += 1;
        }
      }
    }

    // 4. Advance order tickets & spawn new orders
    for (let i = kc.orders.length - 1; i >= 0; i--) {
      kc.orders[i].remaining -= dt;
      if (kc.orders[i].remaining <= 0) {
        kc.orders.splice(i, 1);
        kc.combo = 0;
        kc.failedOrders += 1;
        kc.score = Math.max(0, kc.score - 10);
        events.push({ kind: 'order_expired' });
      }
    }

    kc.orderSpawnTimer -= dt;
    if (kc.orders.length === 0 || (kc.orderSpawnTimer <= 0 && kc.orders.length < MAX_ACTIVE_ORDERS)) {
      kc.orders.push(createOrder(lvl, kc.nextOrderId++, kc.orderSeed++));
      kc.orderSpawnTimer = lvl.orderIntervalSec;
    }

    // 5. Check round end
    if (kc.timeLeft <= 0) {
      kc.roundStatus = 'finished';
      const stars = computeStars(kc.score, kc.levelIndex);
      if (stars >= 1) {
        if (!kc.completedLevels.includes(kc.levelIndex)) {
          kc.completedLevels.push(kc.levelIndex);
          kc.completedLevels.sort((a, b) => a - b);
        }
        kc.bestStars[kc.levelIndex] = Math.max(kc.bestStars[kc.levelIndex] || 0, stars);
      }
      kc.maxUnlockedLevel = computeMaxUnlockedLevel(kc.completedLevels);
      kc.roundStats = {
        score: kc.score,
        stars,
        servedCount: kc.servedCount,
        maxCombo: kc.maxCombo,
        failedOrders: kc.failedOrders,
        passed: stars >= 1,
      };
      events.push({ kind: 'round_finished', stats: kc.roundStats });
    }

    return { events };
  }

  const api = {
    WORLD_W,
    WORLD_H,
    HUD_TOP_H,
    GRID_COLS,
    GRID_ROWS,
    TILE,
    CHOP_TIME,
    WASH_TIME,
    POT_COOK_TIME,
    PAN_COOK_TIME,
    BURN_WARN_TIME,
    BURN_FAIL_TIME,
    INGREDIENTS,
    RECIPES,
    LEVELS,
    AVATARS,
    DEFAULT_AVATARS,
    sanitizeAvatarId,
    sanitizeAvatars,
    clampLevelIndex,
    computeMaxUnlockedLevel,
    computeStars,
    tileKey,
    parseLevelGrid,
    matchRecipe,
    canCombineIntoPlate,
    getFacingTile,
    isChefNearTile,
    createInitialKitchenState,
    serializeKitchenState,
    performInteract,
    performWork,
    predictThrowTarget,
    performThrow,
    stepKitchenSimulation,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.KitchenCore = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
