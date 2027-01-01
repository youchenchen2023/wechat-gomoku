'use strict';

(function attachFirewaterLevels(global) {
  const WORLD_W = 960;
  const WORLD_H = 600;
  const CHAR_W = 24;
  const CHAR_H = 38;
  const DOOR_W = 44;
  const DOOR_H = 60;

  function outerWalls() {
    return [
      { x: 0, y: 0, w: WORLD_W, h: 24 },
      { x: 0, y: 0, w: 24, h: WORLD_H },
      { x: WORLD_W - 24, y: 0, w: 24, h: WORLD_H },
      { x: 0, y: WORLD_H - 24, w: WORLD_W, h: 24 },
    ];
  }

  const LEVELS = [
    // ==================== LEVEL 1: 初入神殿 ====================
    {
      id: 1,
      name: '初入神殿',
      subtitle: '火娃踏熔岩、冰娃渡冰池，巧用弹跳垫与升降梯登顶',
      fireSpawn: { x: 64, y: 506 },
      waterSpawn: { x: 126, y: 506 },
      fireDoor: { x: 780, y: 196, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 854, y: 196, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 floor + pool basins
        { x: 24, y: 546, w: 246, h: 30 },
        { x: 270, y: 558, w: 110, h: 18 },
        { x: 380, y: 546, w: 160, h: 30 },
        { x: 540, y: 558, w: 110, h: 18 },
        { x: 650, y: 546, w: 286, h: 30 },
        // Right stairs
        { x: 822, y: 472, w: 114, h: 22 },
        // Tier 2 walkway + poison basin
        { x: 210, y: 400, w: 260, h: 24 },
        { x: 470, y: 412, w: 90, h: 12 },
        { x: 560, y: 400, w: 262, h: 24 },
        // Tier 3 summit walkway + elemental basins
        { x: 204, y: 256, w: 226, h: 24 },
        { x: 430, y: 268, w: 90, h: 12 },
        { x: 520, y: 256, w: 70, h: 24 },
        { x: 590, y: 268, w: 90, h: 12 },
        { x: 680, y: 256, w: 256, h: 24 },
      ],
      hazards: [
        { type: 'lava', x: 270, y: 548, w: 110, h: 12 },
        { type: 'water', x: 540, y: 548, w: 110, h: 12 },
        { type: 'poison', x: 470, y: 402, w: 90, h: 12 },
        { type: 'lava', x: 430, y: 258, w: 90, h: 12 },
        { type: 'water', x: 590, y: 258, w: 90, h: 12 },
      ],
      movers: [
        {
          id: 'elev1',
          color: '#e59a28',
          w: 146,
          h: 20,
          restX: 40,
          restY: 256,
          activeX: 40,
          activeY: 400,
          speed: 145,
          triggers: ['btn_a1', 'btn_a2'],
        },
      ],
      buttons: [
        { id: 'btn_a1', color: '#e59a28', x: 300, y: 390, w: 46, h: 10 },
        { id: 'btn_a2', color: '#e59a28', x: 248, y: 246, w: 46, h: 10 },
      ],
      levers: [],
      crates: [],
      springs: [
        // Optional bouncy shortcut up toward Tier 2 right
        { id: 'sp_l1', x: 756, y: 534, w: 46, h: 12, power: 635, color: '#e8b931' },
      ],
      fans: [],
      portals: [],
      conveyors: [],
      gems: [
        { id: 'l1_f1', type: 'fire', x: 325, y: 514 },
        { id: 'l1_w1', type: 'water', x: 595, y: 514 },
        { id: 'l1_f2', type: 'fire', x: 475, y: 222 },
        { id: 'l1_w2', type: 'water', x: 635, y: 222 },
      ],
    },

    // ==================== LEVEL 2: 冰火双道 ====================
    {
      id: 2,
      name: '冰火双道',
      subtitle: '弹跳登台、拉杆架桥渡冰水，传送带运箱压开关启顶门',
      fireSpawn: { x: 62, y: 506 },
      waterSpawn: { x: 118, y: 506 },
      fireDoor: { x: 786, y: 84, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 858, y: 84, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 + central toxic pit
        { x: 24, y: 546, w: 356, h: 30 },
        { x: 380, y: 558, w: 96, h: 18 },
        { x: 476, y: 546, w: 460, h: 30 },
        // Bottom-right stairs (open sky above x=826..936!)
        { x: 826, y: 472, w: 110, h: 22 },
        // Tier 2: Left lava channel, Center hub, Right water channel, Right ledge ending at 826
        { x: 24, y: 398, w: 120, h: 24 },
        { x: 144, y: 410, w: 200, h: 12 },
        { x: 344, y: 398, w: 192, h: 24 },
        { x: 536, y: 410, w: 200, h: 12 },
        { x: 736, y: 398, w: 90, h: 24 },
        // Step up from center hub to Tier 3 (open sky to right of Tier 3 x=460!)
        { x: 468, y: 332, w: 68, h: 20 },
        // Tier 3 split cleanly around flush conveyor (x=282..394); 100px headroom under Top Summit!
        { x: 24, y: 266, w: 258, h: 22 },
        { x: 394, y: 266, w: 66, h: 22 },
        // Left step in wide open shaft (x=24..132, 180px open sky above; 54px hop to Top Summit!)
        { x: 24, y: 204, w: 108, h: 20 },
        // Top Summit Tier (starts at 186 so shaft 24..186 is completely open!)
        { x: 186, y: 144, w: 750, h: 22 },
      ],
      hazards: [
        { type: 'poison', x: 380, y: 548, w: 96, h: 12 },
        { type: 'lava', x: 144, y: 400, w: 200, h: 12 },
        { type: 'water', x: 536, y: 400, w: 200, h: 12 },
      ],
      movers: [
        // Bridge over right water channel (tucked underneath when resting, rises flush to 398 when flipped!)
        {
          id: 'bridge_r',
          color: '#d96b38',
          w: 196,
          h: 16,
          restX: 538,
          restY: 444,
          activeX: 538,
          activeY: 398,
          speed: 170,
          triggers: ['lev_water_bridge'],
        },
        // Summit stone gate guarding the twin doors (opened by crate on btn_crate OR partner on btn_help)
        {
          id: 'gate_top',
          color: '#3aa374',
          w: 24,
          h: 120,
          restX: 720,
          restY: 24,
          activeX: 720,
          activeY: -90,
          speed: 185,
          triggers: ['btn_crate', 'btn_help'],
        },
      ],
      buttons: [
        { id: 'btn_crate', color: '#3aa374', x: 222, y: 256, w: 48, h: 10 },
        { id: 'btn_help', color: '#3aa374', x: 632, y: 134, w: 46, h: 10 },
      ],
      levers: [
        { id: 'lev_water_bridge', color: '#d96b38', x: 782, y: 398 },
      ],
      crates: [
        { id: 'crate_1', x: 406, y: 230, w: 36, h: 36 },
      ],
      springs: [
        { id: 'sp_l2', x: 760, y: 534, w: 46, h: 12, power: 635, color: '#e8b931' },
      ],
      fans: [],
      portals: [],
      conveyors: [
        // Stone conveyor glides crate_1 smoothly left right onto btn_crate once nudged!
        { id: 'conv_l2', x: 282, y: 266, w: 112, h: 20, speed: -60, color: '#d99b38', reverseTriggers: [] },
      ],
      gems: [
        { id: 'l2_f1', type: 'fire', x: 210, y: 366 },
        { id: 'l2_f2', type: 'fire', x: 280, y: 366 },
        { id: 'l2_w1', type: 'water', x: 604, y: 366 },
        { id: 'l2_w2', type: 'water', x: 676, y: 366 },
        { id: 'l2_f3', type: 'fire', x: 350, y: 108 },
        { id: 'l2_w3', type: 'water', x: 460, y: 108 },
      ],
    },

    // ==================== LEVEL 3: 升降机关塔 ====================
    {
      id: 3,
      name: '升降机关塔',
      subtitle: '双升降梯接力、紫晶传送阵穿塔，拉杆开启中央上升风道',
      fireSpawn: { x: 420, y: 506 },
      waterSpawn: { x: 510, y: 506 },
      fireDoor: { x: 416, y: 130, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 498, y: 130, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Bottom full platform with left lava & right water pools
        { x: 24, y: 546, w: 146, h: 30 },
        { x: 170, y: 558, w: 100, h: 18 },
        { x: 270, y: 546, w: 420, h: 30 },
        { x: 690, y: 558, w: 100, h: 18 },
        { x: 790, y: 546, w: 146, h: 30 },
        // Mid-Left & Mid-Right ledges
        { x: 190, y: 400, w: 230, h: 24 },
        { x: 540, y: 400, w: 230, h: 24 },
        // Center stepping platform (houses wind fan vent!)
        { x: 444, y: 354, w: 72, h: 20 },
        // Upper-Left & Upper-Right ledges
        { x: 190, y: 262, w: 170, h: 24 },
        { x: 600, y: 262, w: 170, h: 24 },
        // Summit Sanctuary Platform (72px comfortable jump up from 262, clear edges!)
        { x: 370, y: 190, w: 220, h: 24 },
      ],
      hazards: [
        { type: 'lava', x: 170, y: 548, w: 100, h: 12 },
        { type: 'water', x: 690, y: 548, w: 100, h: 12 },
      ],
      movers: [
        {
          id: 'elev_left',
          color: '#e59a28',
          w: 132,
          h: 20,
          restX: 40,
          restY: 546,
          activeX: 40,
          activeY: 262,
          speed: 145,
          triggers: ['btn_o1', 'btn_o2'],
        },
        {
          id: 'elev_right',
          color: '#3498db',
          w: 132,
          h: 20,
          restX: 788,
          restY: 546,
          activeX: 788,
          activeY: 262,
          speed: 145,
          triggers: ['btn_b1', 'btn_b2'],
        },
      ],
      buttons: [
        { id: 'btn_o1', color: '#e59a28', x: 310, y: 536, w: 46, h: 10 },
        { id: 'btn_b1', color: '#3498db', x: 604, y: 536, w: 46, h: 10 },
        { id: 'btn_o2', color: '#e59a28', x: 650, y: 252, w: 46, h: 10 },
        { id: 'btn_b2', color: '#3498db', x: 262, y: 252, w: 46, h: 10 },
      ],
      levers: [
        { id: 'lev_wind3', color: '#45d9b5', x: 726, y: 400 },
      ],
      crates: [],
      springs: [],
      fans: [
        // Central wind column activated by lev_wind3 (lifts players from center step straight up to Upper ledges!)
        { id: 'fan_l3', x: 452, y: 214, w: 56, h: 140, force: 2550, maxUpVy: 340, color: '#45d9b5', triggers: ['lev_wind3'] },
      ],
      portals: [
        // Paired amethyst portals linking Mid-Left <-> Mid-Right across the tower
        { id: 'pt_l3', ax: 364, ay: 348, bx: 562, by: 348, w: 34, h: 52, color: '#a66bff', triggers: [] },
      ],
      conveyors: [],
      gems: [
        { id: 'l3_f1', type: 'fire', x: 220, y: 512 },
        { id: 'l3_w1', type: 'water', x: 740, y: 512 },
        { id: 'l3_f2', type: 'fire', x: 280, y: 366 },
        { id: 'l3_w2', type: 'water', x: 660, y: 366 },
        { id: 'l3_f3', type: 'fire', x: 222, y: 226 },
        { id: 'l3_w3', type: 'water', x: 738, y: 226 },
      ],
    },

    // ==================== LEVEL 4: 推箱渡毒沼 ====================
    {
      id: 4,
      name: '推箱渡毒沼',
      subtitle: '推箱架毒沼桥，巧用传送门、传送带与弹跳垫协作登顶',
      fireSpawn: { x: 64, y: 506 },
      waterSpawn: { x: 120, y: 506 },
      fireDoor: { x: 786, y: 186, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 856, y: 186, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Bottom floor with wide 220px toxic swamp in the middle
        { x: 24, y: 546, w: 326, h: 30 },
        { x: 350, y: 558, w: 220, h: 18 },
        { x: 570, y: 546, w: 366, h: 30 },
        // Left stairs up to Tier 2 left
        { x: 24, y: 472, w: 152, h: 20 },
        { x: 196, y: 400, w: 170, h: 24 },
        // Right stairs up to Tier 2 right
        { x: 824, y: 472, w: 112, h: 22 },
        // Tier 2 right split cleanly around conveyor (706..824)
        { x: 590, y: 400, w: 116, h: 24 },
        // Top Summit Platform + elemental basins
        { x: 204, y: 246, w: 156, h: 24 },
        { x: 360, y: 258, w: 96, h: 12 },
        { x: 456, y: 246, w: 84, h: 24 },
        { x: 540, y: 258, w: 96, h: 12 },
        { x: 636, y: 246, w: 300, h: 24 },
      ],
      hazards: [
        { type: 'poison', x: 350, y: 548, w: 220, h: 12 },
        { type: 'lava', x: 360, y: 248, w: 96, h: 12 },
        { type: 'water', x: 540, y: 248, w: 96, h: 12 },
      ],
      movers: [
        // Swamp bridge activated by pushing crate_swamp onto btn_swamp
        {
          id: 'swamp_bridge',
          color: '#3aa374',
          w: 220,
          h: 18,
          restX: 350,
          restY: 472,
          activeX: 350,
          activeY: 546,
          speed: 170,
          triggers: ['btn_swamp'],
        },
        // Middle sky bridge connecting Tier 2 Left & Right (activated by Purple Lever on Tier 2 Left)
        {
          id: 'mid_bridge',
          color: '#9b59b6',
          w: 224,
          h: 18,
          restX: 366,
          restY: 326,
          activeX: 366,
          activeY: 400,
          speed: 170,
          triggers: ['lev_bridge'],
        },
        // Left Elevator from Tier 2 (400) up to Top Summit (246), rests at top & lowers when Orange buttons pressed
        {
          id: 'elev_top',
          color: '#e59a28',
          w: 146,
          h: 20,
          restX: 40,
          restY: 246,
          activeX: 40,
          activeY: 400,
          speed: 145,
          triggers: ['btn_mid_lift', 'btn_top_lift'],
        },
      ],
      buttons: [
        { id: 'btn_swamp', color: '#3aa374', x: 266, y: 536, w: 48, h: 10 },
        { id: 'btn_mid_lift', color: '#e59a28', x: 626, y: 390, w: 46, h: 10 },
        { id: 'btn_top_lift', color: '#e59a28', x: 252, y: 236, w: 46, h: 10 },
      ],
      levers: [
        { id: 'lev_bridge', color: '#9b59b6', x: 240, y: 400 },
      ],
      crates: [
        { id: 'crate_swamp', x: 190, y: 510, w: 36, h: 36 },
      ],
      springs: [
        { id: 'sp_l4', x: 758, y: 534, w: 46, h: 12, power: 635, color: '#e8b931' },
      ],
      fans: [],
      portals: [
        // Unlocks once lev_bridge is flipped: fast express warp between Bottom-Right & Tier 2 Left!
        { id: 'pt_l4', ax: 874, ay: 494, bx: 318, by: 348, w: 34, h: 52, color: '#9b59b6', triggers: ['lev_bridge'] },
      ],
      conveyors: [
        // Speeds players smoothly left toward the elevator switch & sky bridge
        { id: 'conv_l4', x: 706, y: 400, w: 118, h: 20, speed: -78, color: '#d99b38', reverseTriggers: [] },
      ],
      gems: [
        { id: 'l4_f1', type: 'fire', x: 290, y: 364 },
        { id: 'l4_w1', type: 'water', x: 748, y: 364 },
        { id: 'l4_f2', type: 'fire', x: 408, y: 212 },
        { id: 'l4_w2', type: 'water', x: 588, y: 212 },
        { id: 'l4_f3', type: 'fire', x: 454, y: 506 },
        { id: 'l4_w3', type: 'water', x: 510, y: 506 },
      ],
    },

    // ==================== LEVEL 5: 风门秘殿 (NEW CONTRAPTION SHOWCASE!) ====================
    {
      id: 5,
      name: '风门秘殿',
      subtitle: '双风道升空、紫晶传送阵、巡逻浮台、传送带运箱与双锁金门',
      fireSpawn: { x: 56, y: 506 },
      waterSpawn: { x: 112, y: 506 },
      fireDoor: { x: 262, y: 78, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 332, y: 78, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 floor: lava pit, central reversible conveyor island, water pit, right wind vent bay
        { x: 24, y: 546, w: 246, h: 30 },
        { x: 270, y: 558, w: 96, h: 18 },
        { x: 366, y: 546, w: 26, h: 30 },
        { x: 514, y: 546, w: 26, h: 30 },
        { x: 540, y: 558, w: 96, h: 18 },
        { x: 636, y: 546, w: 300, h: 30 },
        // Tier 2 Left (wind vent bay + lever + portal A) & Tier 2 Right (landing from right wind fan)
        { x: 24, y: 402, w: 346, h: 22 },
        { x: 644, y: 402, w: 204, h: 22 },
        // Tier 3 Left (crate + flush conveyor + green button; 100px headroom under Top Summit!) & Tier 3 Right
        { x: 140, y: 258, w: 120, h: 22 },
        { x: 446, y: 258, w: 74, h: 22 },
        { x: 660, y: 258, w: 276, h: 22 },
        // Top Summit Sanctuary (starts at 230, ends at 640 so right spring at 678 has 100% open sky!)
        { x: 230, y: 138, w: 410, h: 20 },
      ],
      hazards: [
        { type: 'lava', x: 270, y: 548, w: 96, h: 12 },
        { type: 'water', x: 540, y: 548, w: 96, h: 12 },
      ],
      movers: [
        // Auto-patrolling rune floating platform ferrying players smoothly across Tier 2 chasm!
        {
          id: 'patrol_t2_5',
          color: '#4ecdc4',
          w: 112,
          h: 18,
          restX: 382,
          restY: 402,
          activeX: 520,
          activeY: 402,
          speed: 110,
          oscillate: true,
          period: 4.6,
          triggers: [],
        },
        // Purple sky bridge connecting Tier 3 Left & Right (opened by lev_bridge5 on Tier 3 Right)
        {
          id: 'bridge_t3_5',
          color: '#9b59b6',
          w: 140,
          h: 18,
          restX: 520,
          restY: 320,
          activeX: 520,
          activeY: 258,
          speed: 175,
          triggers: ['lev_bridge5'],
        },
        // Dual-Lock Golden Vault Gate (requires BOTH crate on btn_gate5 AND lev_bridge5 flipped!)
        {
          id: 'gate_vault5',
          color: '#f0b93c',
          w: 24,
          h: 114,
          restX: 422,
          restY: 24,
          activeX: 422,
          activeY: -86,
          speed: 175,
          requireAll: true,
          triggers: ['btn_gate5', 'lev_bridge5'],
        },
      ],
      buttons: [
        { id: 'btn_gate5', color: '#3aa374', x: 454, y: 248, w: 48, h: 10 },
      ],
      levers: [
        { id: 'lev_fan5', color: '#45d9b5', x: 222, y: 402 },
        { id: 'lev_bridge5', color: '#9b59b6', x: 760, y: 258 },
      ],
      crates: [
        { id: 'crate_5a', x: 182, y: 222, w: 36, h: 36 },
      ],
      springs: [
        // Open-sky spring bounces players gracefully up onto Top Summit (dy=120px, power=660 -> 170px apex!)
        { id: 'sp_summit5', x: 678, y: 246, w: 48, h: 12, power: 660, color: '#e8b931' },
      ],
      fans: [
        // Always-on right wind shaft carries both players smoothly up to Tier 2 Right
        { id: 'fan_r5', x: 862, y: 352, w: 62, h: 194, force: 2650, maxUpVy: 355, color: '#45d9b5', triggers: [] },
        // Triggered left wind shaft (activated by lev_fan5) lifts players smoothly up to Tier 3 Left
        { id: 'fan_l5', x: 46, y: 206, w: 66, h: 196, force: 2650, maxUpVy: 355, color: '#45d9b5', triggers: ['lev_fan5'] },
      ],
      portals: [
        // Paired rune teleporter linking Tier 2 Left <-> Tier 3 Right
        { id: 'pt_l5', ax: 314, ay: 350, bx: 856, by: 206, w: 34, h: 52, color: '#a66bff', triggers: [] },
      ],
      conveyors: [
        // Tier 1 center stone conveyor (reverses when lev_fan5 is flipped!)
        { id: 'conv_t1_5', x: 392, y: 546, w: 122, h: 20, speed: 82, color: '#d99b38', reverseTriggers: ['lev_fan5'] },
        // Tier 3 crate delivery conveyor glides crate_5a right straight onto btn_gate5!
        { id: 'conv_t3_5', x: 260, y: 258, w: 186, h: 20, speed: 74, color: '#3aa374', reverseTriggers: [] },
      ],
      gems: [
        { id: 'l5_f1', type: 'fire', x: 318, y: 514 },
        { id: 'l5_w1', type: 'water', x: 588, y: 514 },
        { id: 'l5_f2', type: 'fire', x: 468, y: 356 },
        { id: 'l5_w2', type: 'water', x: 536, y: 356 },
        { id: 'l5_f3', type: 'fire', x: 562, y: 218 },
        { id: 'l5_w3', type: 'water', x: 618, y: 218 },
        { id: 'l5_f4', type: 'fire', x: 492, y: 102 },
        { id: 'l5_w4', type: 'water', x: 568, y: 102 },
      ],
    },

    // ==================== LEVEL 6: 神殿终章 ====================
    {
      id: 6,
      name: '神殿终章',
      subtitle: '全机关终极试炼：传送带运箱、协作升降梯、秘道传送与双锁圣门',
      fireSpawn: { x: 60, y: 506 },
      waterSpawn: { x: 118, y: 506 },
      fireDoor: { x: 298, y: 84, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 368, y: 84, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 gauntlet (120px clearance under Tier 2)
        { x: 24, y: 546, w: 206, h: 30 },
        { x: 230, y: 558, w: 100, h: 18 },
        { x: 330, y: 546, w: 120, h: 30 },
        { x: 450, y: 558, w: 100, h: 18 },
        { x: 550, y: 546, w: 120, h: 30 },
        { x: 670, y: 558, w: 96, h: 18 },
        { x: 766, y: 546, w: 170, h: 30 },
        // Right step up to Tier 2 (open sky above x=834..936!)
        { x: 834, y: 474, w: 102, h: 20 },
        // Tier 2 split cleanly around crate conveyor (558..668)
        { x: 208, y: 404, w: 350, h: 22 },
        { x: 668, y: 404, w: 166, h: 22 },
        // Tier 3 (114px clearance under Tier 4 so jumping over lava & water ponds has generous arc!)
        { x: 208, y: 280, w: 212, h: 22 },
        { x: 420, y: 292, w: 100, h: 10 },
        { x: 520, y: 280, w: 70, h: 22 },
        { x: 590, y: 292, w: 100, h: 10 },
        { x: 690, y: 280, w: 246, h: 22 },
        // Right step to Tier 4 (100% open sky above x=834..936 because Tier 4 ends at 830!)
        { x: 834, y: 212, w: 102, h: 20 },
        // Tier 4 Summit Sanctuary (ends at 830; lever on right, dual-lock gate + twin doors on left!)
        { x: 276, y: 144, w: 554, h: 22 },
      ],
      hazards: [
        { type: 'lava', x: 230, y: 548, w: 100, h: 12 },
        { type: 'water', x: 450, y: 548, w: 100, h: 12 },
        { type: 'poison', x: 670, y: 548, w: 96, h: 12 },
        { type: 'lava', x: 420, y: 282, w: 100, h: 12 },
        { type: 'water', x: 590, y: 282, w: 100, h: 12 },
      ],
      movers: [
        // Cooperative elevator on left (rests flush at Tier 3 = 280, lowers flush to Tier 2 = 404)
        {
          id: 'elev_mid',
          color: '#e59a28',
          w: 148,
          h: 20,
          restX: 40,
          restY: 280,
          activeX: 40,
          activeY: 404,
          speed: 145,
          triggers: ['btn_t2_elev', 'btn_t3_elev'],
        },
        // Tier 3 security gate (retracts cleanly into right wall when crate_5 presses btn_crate5 on Tier 2)
        {
          id: 'gate_t3',
          color: '#3aa374',
          w: 20,
          h: 114,
          restX: 740,
          restY: 166,
          activeX: 938,
          activeY: 166,
          speed: 210,
          triggers: ['btn_crate5'],
        },
        // Final Dual-Lock Vault Gate guarding twin doors (requires crate on btn_crate5 AND lev_summit!)
        {
          id: 'gate_final',
          color: '#f0b93c',
          w: 22,
          h: 120,
          restX: 446,
          restY: 24,
          activeX: 446,
          activeY: -90,
          speed: 175,
          requireAll: true,
          triggers: ['btn_crate5', 'lev_summit'],
        },
      ],
      buttons: [
        { id: 'btn_t2_elev', color: '#e59a28', x: 300, y: 394, w: 46, h: 10 },
        { id: 'btn_t3_elev', color: '#e59a28', x: 246, y: 270, w: 46, h: 10 },
        { id: 'btn_crate5', color: '#3aa374', x: 676, y: 394, w: 48, h: 10 },
      ],
      levers: [
        { id: 'lev_summit', color: '#3498db', x: 734, y: 144 },
      ],
      crates: [
        { id: 'crate_5', x: 492, y: 368, w: 36, h: 36 },
      ],
      springs: [
        { id: 'sp_l6', x: 774, y: 534, w: 46, h: 12, power: 635, color: '#e8b931' },
      ],
      fans: [],
      portals: [
        // Bonus express portal linking Tier 3 Left <-> Tier 4 Right once crate unlocks btn_crate5!
        { id: 'pt_l6', ax: 350, ay: 228, bx: 782, by: 92, w: 34, h: 52, color: '#3aa374', triggers: ['btn_crate5'] },
      ],
      conveyors: [
        { id: 'conv_l6', x: 558, y: 404, w: 110, h: 20, speed: 64, color: '#d99b38', reverseTriggers: [] },
      ],
      gems: [
        { id: 'l6_f1', type: 'fire', x: 280, y: 514 },
        { id: 'l6_w1', type: 'water', x: 500, y: 514 },
        { id: 'l6_f2', type: 'fire', x: 430, y: 368 },
        { id: 'l6_w2', type: 'water', x: 610, y: 368 },
        { id: 'l6_f3', type: 'fire', x: 470, y: 244 },
        { id: 'l6_w3', type: 'water', x: 640, y: 244 },
        { id: 'l6_f4', type: 'fire', x: 540, y: 108 },
        { id: 'l6_w4', type: 'water', x: 630, y: 108 },
      ],
    },
  ];

  const api = {
    WORLD_W,
    WORLD_H,
    CHAR_W,
    CHAR_H,
    DOOR_W,
    DOOR_H,
    LEVELS,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.FirewaterLevels = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
