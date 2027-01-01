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
      subtitle: '火娃踏熔岩、冰娃渡冰池，双人配合升降梯登顶',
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
      subtitle: '各走冰火专属长廊，推石箱压按钮开启顶层石门',
      fireSpawn: { x: 62, y: 506 },
      waterSpawn: { x: 118, y: 506 },
      fireDoor: { x: 786, y: 122, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 858, y: 122, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 + central toxic pit
        { x: 24, y: 546, w: 356, h: 30 },
        { x: 380, y: 558, w: 96, h: 18 },
        { x: 476, y: 546, w: 460, h: 30 },
        // Bottom-right stairs
        { x: 826, y: 472, w: 110, h: 22 },
        // Tier 2: Left wide lava channel, Center hub, Right wide water channel
        { x: 24, y: 398, w: 120, h: 24 },
        { x: 144, y: 410, w: 200, h: 12 },
        { x: 344, y: 398, w: 224, h: 24 },
        { x: 568, y: 410, w: 200, h: 12 },
        { x: 768, y: 398, w: 168, h: 24 },
        // Step up from center hub to Tier 3
        { x: 412, y: 326, w: 100, h: 20 },
        // Tier 3 (crate pushes right onto green button!)
        { x: 24, y: 254, w: 540, h: 24 },
        // Left step to Top Tier
        { x: 24, y: 182, w: 104, h: 20 },
        // Top Summit Tier
        { x: 154, y: 182, w: 782, h: 24 },
      ],
      hazards: [
        { type: 'poison', x: 380, y: 548, w: 96, h: 12 },
        { type: 'lava', x: 144, y: 400, w: 200, h: 12 },
        { type: 'water', x: 568, y: 400, w: 200, h: 12 },
      ],
      movers: [
        // Bridge over right water channel (activated by lever on far-left lava side, OR fireboy crosses via Tier 1->right stairs->bridge!)
        // Even better: Bridge starts over right water channel when lever on Tier 1 right is flipped so Fireboy crosses right channel cleanly!
        {
          id: 'bridge_r',
          color: '#d96b38',
          w: 196,
          h: 16,
          restX: 570,
          restY: 328,
          activeX: 570,
          activeY: 396,
          speed: 170,
          triggers: ['lev_water_bridge'],
        },
        // Summit stone gate guarding the twin doors (held open by pushing crate onto btn_crate OR partner holding btn_help)
        {
          id: 'gate_top',
          color: '#3aa374',
          w: 24,
          h: 158,
          restX: 720,
          restY: 24,
          activeX: 720,
          activeY: -126,
          speed: 185,
          triggers: ['btn_crate', 'btn_help'],
        },
      ],
      buttons: [
        { id: 'btn_crate', color: '#3aa374', x: 460, y: 244, w: 48, h: 10 },
        { id: 'btn_help', color: '#3aa374', x: 632, y: 172, w: 46, h: 10 },
      ],
      levers: [
        // On Tier 2 right ledge (Watergirl crosses water easily and flips this so Fireboy can cross too, or either flips on right ledge!)
        { id: 'lev_water_bridge', color: '#d96b38', x: 800, y: 398 },
      ],
      crates: [
        { id: 'crate_1', x: 256, y: 218, w: 36, h: 36 },
      ],
      gems: [
        { id: 'l2_f1', type: 'fire', x: 210, y: 366 },
        { id: 'l2_f2', type: 'fire', x: 280, y: 366 },
        { id: 'l2_w1', type: 'water', x: 630, y: 366 },
        { id: 'l2_w2', type: 'water', x: 704, y: 366 },
        { id: 'l2_f3', type: 'fire', x: 350, y: 146 },
        { id: 'l2_w3', type: 'water', x: 460, y: 146 },
      ],
    },

    // ==================== LEVEL 3: 升降机关塔 ====================
    {
      id: 3,
      name: '升降机关塔',
      subtitle: '左右双升降梯协同接力，互相送彼此登上高台',
      fireSpawn: { x: 420, y: 506 },
      waterSpawn: { x: 510, y: 506 },
      fireDoor: { x: 416, y: 120, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 498, y: 120, w: DOOR_W, h: DOOR_H },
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
        // Center stepping platform
        { x: 446, y: 354, w: 68, h: 20 },
        // Upper-Left & Upper-Right ledges
        { x: 190, y: 262, w: 170, h: 24 },
        { x: 600, y: 262, w: 170, h: 24 },
        // Summit Sanctuary Platform (center top)
        { x: 356, y: 180, w: 248, h: 24 },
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
          restY: 544,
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
          restY: 544,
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
      levers: [],
      crates: [],
      gems: [
        { id: 'l3_f1', type: 'fire', x: 220, y: 512 },
        { id: 'l3_w1', type: 'water', x: 740, y: 512 },
        { id: 'l3_f2', type: 'fire', x: 300, y: 366 },
        { id: 'l3_w2', type: 'water', x: 660, y: 366 },
        { id: 'l3_f3', type: 'fire', x: 222, y: 226 },
        { id: 'l3_w3', type: 'water', x: 738, y: 226 },
      ],
    },

    // ==================== LEVEL 4: 推箱渡毒沼 ====================
    {
      id: 4,
      name: '推箱渡毒沼',
      subtitle: '推石箱压住开关架起毒沼大桥，拉杆连桥接力登顶',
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
        { x: 24, y: 472, w: 96, h: 20 },
        { x: 196, y: 400, w: 170, h: 24 },
        // Right stairs up to Tier 2 right
        { x: 824, y: 472, w: 112, h: 22 },
        { x: 590, y: 400, w: 234, h: 24 },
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
          activeY: 542,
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
        { id: 'btn_mid_lift', color: '#e59a28', x: 644, y: 390, w: 46, h: 10 },
        { id: 'btn_top_lift', color: '#e59a28', x: 252, y: 236, w: 46, h: 10 },
      ],
      levers: [
        { id: 'lev_bridge', color: '#9b59b6', x: 240, y: 400 },
      ],
      crates: [
        { id: 'crate_swamp', x: 190, y: 510, w: 36, h: 36 },
      ],
      gems: [
        { id: 'l4_f1', type: 'fire', x: 294, y: 364 },
        { id: 'l4_w1', type: 'water', x: 740, y: 364 },
        { id: 'l4_f2', type: 'fire', x: 408, y: 212 },
        { id: 'l4_w2', type: 'water', x: 588, y: 212 },
        { id: 'l4_f3', type: 'fire', x: 454, y: 506 },
        { id: 'l4_w3', type: 'water', x: 510, y: 506 },
      ],
    },

    // ==================== LEVEL 5: 神殿终章 ====================
    {
      id: 5,
      name: '神殿终章',
      subtitle: '冰火毒沼、推箱开门、协作升降梯与顶层拉杆终极试炼',
      fireSpawn: { x: 60, y: 506 },
      waterSpawn: { x: 118, y: 506 },
      fireDoor: { x: 792, y: 98, w: DOOR_W, h: DOOR_H },
      waterDoor: { x: 862, y: 98, w: DOOR_W, h: DOOR_H },
      solids: [
        ...outerWalls(),
        // Tier 1 gauntlet
        { x: 24, y: 546, w: 206, h: 30 },
        { x: 230, y: 558, w: 100, h: 18 },
        { x: 330, y: 546, w: 120, h: 30 },
        { x: 450, y: 558, w: 100, h: 18 },
        { x: 550, y: 546, w: 120, h: 30 },
        { x: 670, y: 558, w: 96, h: 18 },
        { x: 766, y: 546, w: 170, h: 30 },
        // Right step up to Tier 2
        { x: 834, y: 472, w: 102, h: 20 },
        // Tier 2 (crate + gate button + elevator button)
        { x: 208, y: 400, w: 626, h: 24 },
        // Tier 3 (elemental ponds + right climb)
        { x: 208, y: 274, w: 212, h: 24 },
        { x: 420, y: 286, w: 110, h: 12 },
        { x: 530, y: 274, w: 60, h: 24 },
        { x: 590, y: 286, w: 110, h: 12 },
        { x: 700, y: 274, w: 236, h: 24 },
        // Right step to Tier 4
        { x: 834, y: 210, w: 102, h: 20 },
        // Tier 4 Summit Sanctuary
        { x: 280, y: 158, w: 656, h: 24 },
      ],
      hazards: [
        { type: 'lava', x: 230, y: 548, w: 100, h: 12 },
        { type: 'water', x: 450, y: 548, w: 100, h: 12 },
        { type: 'poison', x: 670, y: 548, w: 96, h: 12 },
        { type: 'lava', x: 420, y: 276, w: 110, h: 12 },
        { type: 'water', x: 590, y: 276, w: 110, h: 12 },
      ],
      movers: [
        // Cooperative elevator on left (rests at Tier 3 = 274, lowers to Tier 2 = 400 when orange buttons pressed)
        {
          id: 'elev_mid',
          color: '#e59a28',
          w: 148,
          h: 20,
          restX: 40,
          restY: 274,
          activeX: 40,
          activeY: 400,
          speed: 145,
          triggers: ['btn_t2_elev', 'btn_t3_elev'],
        },
        // Tier 3 security gate (retracts cleanly into right wall when crate_5 presses btn_crate5 on Tier 2)
        {
          id: 'gate_t3',
          color: '#3aa374',
          w: 20,
          h: 92,
          restX: 740,
          restY: 182,
          activeX: 938,
          activeY: 182,
          speed: 210,
          triggers: ['btn_crate5'],
        },
        // Final Gate guarding twin doors on Tier 4 (opened by summit lever on Tier 4 left)
        {
          id: 'gate_final',
          color: '#3498db',
          w: 22,
          h: 134,
          restX: 730,
          restY: 24,
          activeX: 730,
          activeY: -104,
          speed: 175,
          triggers: ['lev_summit'],
        },
      ],
      buttons: [
        { id: 'btn_t2_elev', color: '#e59a28', x: 300, y: 390, w: 46, h: 10 },
        { id: 'btn_t3_elev', color: '#e59a28', x: 246, y: 264, w: 46, h: 10 },
        { id: 'btn_crate5', color: '#3aa374', x: 676, y: 390, w: 48, h: 10 },
      ],
      levers: [
        { id: 'lev_summit', color: '#3498db', x: 334, y: 158 },
      ],
      crates: [
        { id: 'crate_5', x: 520, y: 364, w: 36, h: 36 },
      ],
      gems: [
        { id: 'l5_f1', type: 'fire', x: 280, y: 514 },
        { id: 'l5_w1', type: 'water', x: 500, y: 514 },
        { id: 'l5_f2', type: 'fire', x: 430, y: 364 },
        { id: 'l5_w2', type: 'water', x: 610, y: 364 },
        { id: 'l5_f3', type: 'fire', x: 475, y: 240 },
        { id: 'l5_w3', type: 'water', x: 645, y: 240 },
        { id: 'l5_f4', type: 'fire', x: 500, y: 122 },
        { id: 'l5_w4', type: 'water', x: 600, y: 122 },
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
