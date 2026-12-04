// ASTRAL MORTAR: Solar Hearth · Sovereign Edition — Lore, Cast, 15 Chapters, Codex, Workshop & Pacts
window.GAME_DATA = (() => {
  const SPICES = {
    hibiscus: { id: 'hibiscus', name: 'Ruby Hibiscus', short: 'HIB', color: '#ff4d7d', glow: '#ff9ab5', icon: '🌺' },
    suya:     { id: 'suya',     name: 'Golden Suya-Turmeric', short: 'SUY', color: '#ffb703', glow: '#ffe184', icon: '✦' },
    cacao:    { id: 'cacao',    name: 'Velvet Cacao-Kola', short: 'CAC', color: '#b478ff', glow: '#dfc4ff', icon: '◆' },
    moringa:  { id: 'moringa',  name: 'Emerald Moringa-Baobab', short: 'MOR', color: '#2ec4b6', glow: '#8ef5eb', icon: '❖' },
    glaze:    { id: 'glaze',    name: '2x Honey-Glass Glaze', short: 'GLZ', color: '#ff9f1c', glow: '#fff0b3', icon: '✧' },
  };

  const CAST = {
    zuri:    { id: 'zuri',    img: 'p_zuri',    name: 'Queen-Consort Zuri',         title: 'Crown Patron of the Sun Terrace', boss: false, accent: '#f4c455' },
    kwame:   { id: 'kwame',   img: 'p_kwame',   name: 'Kinetic Alchemist Kwame',    title: 'Master of Resonant Ore',          boss: false, accent: '#b978ff' },
    nia:     { id: 'nia',     img: 'p_nia',     name: 'Botanist Nia',               title: 'Keeper of the Baobab Groves',     boss: false, accent: '#2ec4b6' },
    chidi:   { id: 'chidi',   img: 'p_chidi',   name: 'Sky-Chef Chidi',             title: 'Veteran of the Cloud Galleys',    boss: false, accent: '#ff9c42' },
    tunde:   { id: 'tunde',   img: 'p_tunde',   name: 'Elder Tunde',                title: 'Hibiscus Sommelier',              boss: false, accent: '#ff4d7d' },
    amina:   { id: 'amina',   img: 'p_amina',   name: 'Lady Amina',                 title: 'Envoy of the Golden Dune',        boss: false, accent: '#ffd166' },
    jabari:  { id: 'jabari',  img: 'p_jabari',  name: 'Airship Capt. Jabari',       title: 'Commander of the Wind-Skiffs',    boss: false, accent: '#7ec8e3' },
    malik:   { id: 'malik',   img: 'p_malik',   name: 'Griot-Archivist Malik',      title: 'Royal Critic & Chronicler',       boss: false, accent: '#f4c455' },
    sade:    { id: 'sade',    img: 'p_sade',    name: 'Duchess Sade',               title: 'Patroness of High Amber',         boss: false, accent: '#ff6b9d' },
    makena:  { id: 'makena',  img: 'p_makena',  name: 'Matriarch Makena',           title: 'High Council · Hearth Warden',    boss: true,  accent: '#ff9f1c' },
    yaa:     { id: 'yaa',     img: 'p_yaa',     name: 'Spear-Maiden Yaa',           title: 'High Council · Kinetic Vanguard', boss: true,  accent: '#ff4d7d' },
    kandake: { id: 'kandake', img: 'p_kandake', name: 'Empress Kandake',            title: 'High Council · Solar Sovereign',  boss: true,  accent: '#f4c455' },
    oya:     { id: 'oya',     img: 'p_oya',     name: 'Oracle Oya',                 title: 'High Council · Storm & Spice',    boss: true,  accent: '#b978ff' },
    mansa:   { id: 'mansa',   img: 'p_mansa',   name: 'Grandmaster Mansa',          title: 'Supreme Pan-African Grandmaster', boss: true,  accent: '#ffe399' },
  };

  const CHAPTERS = [
    {
      id: 1, name: 'Dawn Over the Iroko Hearth', region: 'Accra Sky-Terrace',
      host: 'zuri', patrons: ['zuri', 'chidi', 'nia'],
      spices: ['hibiscus', 'suya'], goal: 6, time: 75,
      mechanics: ['mortar', 'smart_shot'],
      dialogue: [
        { who: 'zuri', text: 'Welcome to the Royal Solar Hearth, Chef Amara. Tonight the savannah skyline watches your pestle.' },
        { who: 'amara', text: 'On the 120 BPM pulse, Your Grace! Kibo has the plasma-lantern lit and the starlight dough is warm.' },
        { who: 'zuri', text: 'Strike on the golden beat for Silky Solar Fufu, then serve through the hanging spice sifters!' },
      ],
    },
    {
      id: 2, name: 'Amber Honey-Glass Alchemy', region: 'Kumasi Kinetic Foundry',
      host: 'kwame', patrons: ['kwame', 'zuri', 'amina'],
      spices: ['hibiscus', 'suya', 'cacao'], goal: 7, time: 80,
      mechanics: ['mortar', 'glaze', 'crowns'],
      dialogue: [
        { who: 'kwame', text: 'Fascinating! If you arc spiced fufu through a SECOND distinct sifter, it spins a 2x Honey-Glass Glaze!' },
        { who: 'amara', text: 'A crackling baobab-honey crystal shell—and it satisfies any royal glaze order!' },
      ],
    },
    {
      id: 3, name: 'Trial of the Hearth Warden', region: 'High Council Pavilion I',
      host: 'makena', patrons: ['makena'], boss: true, bossHp: 5,
      spices: ['hibiscus', 'suya', 'cacao'], goal: 5, time: 95,
      mechanics: ['boss', 'djembe', 'partition', 'orbs'],
      dialogue: [
        { who: 'makena', text: 'Enough warm-ups, apprentice. My Ndebele Hard-Light Partition halts lazy flat throws!' },
        { who: 'amara', text: 'Then I will bank off the Royal Djembe Drum—DUM!! VAULT!—straight over your barricade!' },
        { who: 'makena', text: 'Deflect my Kinetic Rhythm Orbs if you dare. Show the High Council your cadence!' },
      ],
    },
    {
      id: 4, name: 'Baobab Canopy Botanicals', region: 'Dakar Sky-Gardens',
      host: 'nia', patrons: ['nia', 'tunde', 'chidi'],
      spices: ['hibiscus', 'moringa', 'suya'], goal: 8, time: 85,
      mechanics: ['crowns', 'harmony', 'updraft'],
      dialogue: [
        { who: 'nia', text: 'Geothermal updrafts are rising through the conservatory. Ride them to snatch Golden Mango crowns!' },
        { who: 'amara', text: 'And plating neighboring calabashes quickly sparks a Calabash Harmony chain!' },
      ],
    },
    {
      id: 5, name: 'The Hibiscus Sommelier', region: 'Lagos Floating Promenade',
      host: 'tunde', patrons: ['tunde', 'sade', 'malik'],
      spices: ['hibiscus', 'cacao', 'moringa'], goal: 8, time: 85,
      mechanics: ['vip', 'harmony', 'pulleys'],
      dialogue: [
        { who: 'tunde', text: 'Our ruby bissap tea is steeped to perfection. Watch the swaying Sky-Port Pulley sifters overhead.' },
        { who: 'amara', text: 'And Royal Griot-Critic Malik brought his 2x gold tray—every curve must sing!' },
      ],
    },
    {
      id: 6, name: 'Mag-Lev Express Service', region: 'Nairobi Monorail Spire',
      host: 'amina', patrons: ['amina', 'kwame', 'jabari'],
      spices: ['suya', 'cacao', 'moringa'], goal: 9, time: 90,
      mechanics: ['maglev', 'skewers', 'crowns'],
      dialogue: [
        { who: 'amina', text: 'Two non-overlapping Mag-Lev tracks now glide across the counter, plus Suya & Plantain Skewer rails above!' },
        { who: 'amara', text: 'Manual slingshot drag-aim or smart bank-shots—I will thread every single lane!' },
      ],
    },
    {
      id: 7, name: 'Sky-Vulture Raid Over Rift', region: 'Addis Cloud-Port',
      host: 'jabari', patrons: ['jabari', 'chidi', 'nia'],
      spices: ['hibiscus', 'suya', 'moringa'], goal: 9, time: 90,
      mechanics: ['drones', 'updraft', 'hover_dash', 'autoturbine'],
      dialogue: [
        { who: 'jabari', text: 'Scavenger Sky-Vulture Drones are diving for your dough! Jump-parry [W] or blast them with Perfect shockwaves!' },
        { who: 'amara', text: 'If a dish drops, my Kente-Hover Slide Dash [S] will scoop it right off the deck!' },
      ],
    },
    {
      id: 8, name: 'Vanguard of the Kinetic Spear', region: 'High Council Pavilion II',
      host: 'yaa', patrons: ['yaa'], boss: true, bossHp: 6,
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 6, time: 100,
      mechanics: ['boss', 'djembe', 'partition', 'orbs', 'drones'],
      dialogue: [
        { who: 'yaa', text: 'Chef Amara! Precision without velocity is fragile. Vault the partition and counter my spear-orbs!' },
        { who: 'amara', text: 'Charge the Solaris Gauge to 80%—then witness my Grand Encore!' },
      ],
    },
    {
      id: 9, name: 'Chronicles of the Royal Critic', region: 'Timbuktu Star-Archive',
      host: 'malik', patrons: ['malik', 'sade', 'tunde'],
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 10, time: 92,
      mechanics: ['vip', 'maglev', 'pulleys', 'totem'],
      dialogue: [
        { who: 'malik', text: 'Tonight I record your artistry in the Pan-African Codex. Spot the wobbling Golden Sankofa Totem for a royal windfall!' },
        { who: 'amara', text: 'Honey-glass glazes and Sankofa bank shots—ready your stylus, Griot Malik!' },
      ],
    },
    {
      id: 10, name: 'Court of Empress Kandake', region: 'Meroe Solar Pyramid',
      host: 'kandake', patrons: ['kandake'], boss: true, bossHp: 7,
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 7, time: 105,
      mechanics: ['boss', 'djembe', 'partition', 'orbs', 'pulleys', 'crowns'],
      dialogue: [
        { who: 'kandake', text: 'Many chefs reach the pyramid steps; few satisfy an Empress under swaying golden sifters.' },
        { who: 'amara', text: 'Every beat is a vow, Empress Kandake. Let the Royal Djembe speak!' },
      ],
    },
    {
      id: 11, name: 'Turbine Symphony at Dusk', region: 'Kigali Solar Terrace',
      host: 'chidi', patrons: ['chidi', 'kwame', 'amina'],
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 10, time: 92,
      mechanics: ['autoturbine', 'skewers', 'maglev', 'harmony'],
      dialogue: [
        { who: 'chidi', text: 'We mounted a Solar-Turbine Auto Pestle on the second mortar! Sync your rhythm to its golden beat.' },
        { who: 'amara', text: 'Dual-mortar harmony at 120 BPM—let us make the whole terrace dance!' },
      ],
    },
    {
      id: 12, name: 'Duchess of High Amber', region: 'Zanzibar Spice Spire',
      host: 'sade', patrons: ['sade', 'zuri', 'malik'],
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 11, time: 95,
      mechanics: ['vip', 'updraft', 'drones', 'pulleys', 'totem'],
      dialogue: [
        { who: 'sade', text: 'Only double-glazed starlight dishes and flawless crowns will impress my entourage tonight.' },
        { who: 'amara', text: 'Double-sifter honey-glass coming right up, Duchess!' },
      ],
    },
    {
      id: 13, name: 'Tempest of Oracle Oya', region: 'Oyo Storm Observatory',
      host: 'oya', patrons: ['oya'], boss: true, bossHp: 8,
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 8, time: 110,
      mechanics: ['boss', 'djembe', 'partition', 'orbs', 'updraft', 'drones'],
      dialogue: [
        { who: 'oya', text: 'The winds of the rift bend every arc, child of the mortar. Can your rhythm outshine the storm?' },
        { who: 'amara', text: 'My Sovereign Perfect strikes pierce any wind! Come, Oracle Oya!' },
      ],
    },
    {
      id: 14, name: 'Pan-African Gala Convergence', region: 'Great Zimbabwe Sky-Citadel',
      host: 'zuri', patrons: ['zuri', 'kwame', 'nia', 'tunde', 'malik'],
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 12, time: 100,
      mechanics: ['vip', 'maglev', 'skewers', 'autoturbine', 'drones', 'totem', 'crowns'],
      dialogue: [
        { who: 'zuri', text: 'Every envoy of the continent has gathered for the Eve of the Grandmaster. Show them everything!' },
        { who: 'amara', text: 'Kibo, Nyota—full solar resonance! Let us light up the citadel!' },
      ],
    },
    {
      id: 15, name: 'Sovereign of the Astral Mortar', region: 'Grand Baobab Observatory',
      host: 'mansa', patrons: ['mansa'], boss: true, bossHp: 9,
      spices: ['hibiscus', 'suya', 'cacao', 'moringa'], goal: 9, time: 120,
      mechanics: ['boss', 'djembe', 'partition', 'orbs', 'pulleys', 'updraft', 'drones', 'totem'],
      dialogue: [
        { who: 'mansa', text: 'At last you stand beneath the Sacred Baobab Dome, Chef Amara. The crown of the Guild awaits.' },
        { who: 'amara', text: 'From the first iroko thud to this astral stage—every dish carries the warmth of home!' },
        { who: 'mansa', text: 'Then strike the 120 BPM heart of the continent! Begin the Sovereign Showdown!' },
      ],
    },
  ];

  // 12-Recipe Royal Pan-African Codex
  const CODEX = [
    { id: 'c_hib',  name: 'Bissap Starlight Fufu',       req: 'hibiscus',     glaze: false, crown: false, desc: 'Silky starlight fufu dusted in tart ruby hibiscus petals.' },
    { id: 'c_suy',  name: 'Golden Suya Hearth-Cake',     req: 'suya',         glaze: false, crown: false, desc: 'Warm roasted suya-turmeric spice over kinetic-pounded dough.' },
    { id: 'c_cac',  name: 'Velvet Cacao-Kola Medallion', req: 'cacao',        glaze: false, crown: false, desc: 'Deep dark cacao and energizing kola-nut astral glaze.' },
    { id: 'c_mor',  name: 'Emerald Baobab Cloud',        req: 'moringa',      glaze: false, crown: false, desc: 'Luminous moringa leaf and tangy baobab nectar.' },
    { id: 'c_ghib', name: 'Ruby Honey-Glass Crown',      req: 'hibiscus',     glaze: true,  crown: false, desc: 'Double-sifted caramelized amber crystal over ruby hibiscus.' },
    { id: 'c_gsuy', name: 'Solar Suya Brittle',          req: 'suya',         glaze: true,  crown: false, desc: 'Crackling 2x baobab-honey shell sealing golden suya heat.' },
    { id: 'c_gcac', name: 'Obsidian Kola Confection',    req: 'cacao',        glaze: true,  crown: false, desc: 'Mirror-sheen amber honey-glass over velvet cacao-kola.' },
    { id: 'c_gmor', name: 'Savannah Jade Ambrosia',      req: 'moringa',      glaze: true,  crown: false, desc: 'Crystallized emerald baobab honey-glass delicacy.' },
    { id: 'c_mng',  name: 'Mango-Crowned Sovereign',     req: 'any',          glaze: false, crown: true,  desc: 'Topped mid-flight with a Whole Golden Mango crown.' },
    { id: 'c_hrm',  name: 'Calabash Harmony Platter',    req: 'harmony',      glaze: false, crown: false, desc: 'Served in rapid harmonic resonance with a neighboring tray.' },
    { id: 'c_djm',  name: 'Royal Djembe Vault-Soufflé',  req: 'djembe',       glaze: false, crown: false, desc: 'Acoustic-aerated over a Ndebele Partition via Djembe bounce.' },
    { id: 'c_enc',  name: 'Solaris Grand Encore',        req: 'encore',       glaze: true,  crown: true,  desc: 'Blessed beneath the Baobab Observatory in full Sovereign Encore.' },
  ];

  // Kibo's Workshop: 4 Sovereign Tools, 4 Pavilion Decor, 4 Regalia/Familiars
  const WORKSHOP = {
    tools: [
      { id: 't_pestle',  name: 'Rose-Gold Kinetic Pestle', cost: 280, desc: 'Widens Sovereign Perfect beat window by +14ms & boosts shockwave radius.' },
      { id: 't_djembe',  name: 'Resonant Djembe Rim',      cost: 340, desc: 'Mortar rim & Djembe bounces grant +35% speed & +120 Style bonus.' },
      { id: 't_sifter',  name: 'Holo-Sifter Magnet',       cost: 420, desc: 'Gently curves passing dishes into spice baskets for effortless 2x Glazes.' },
      { id: 't_paddle',  name: 'Solar Paddle Thruster',    cost: 520, desc: 'Increases paddle drive precision & Solaris Gauge gain by +25%.' },
    ],
    decor: [
      { id: 'd_lantern', name: 'Adinkra Brass Lanterns',   cost: 220, desc: 'Warm golden lantern glow extends patron patience by +18%.' },
      { id: 'd_ndebele', name: 'Ndebele Light-Mosaic',     cost: 300, desc: 'Adds +15% score bonus to every Calabash Harmony Pairing.' },
      { id: 'd_baobab',  name: 'Astral Baobab Bonsai',     cost: 380, desc: 'Drifts extra golden acacia petals & spawns +15% more Golden Crowns.' },
      { id: 'd_samovar', name: 'Royal Bissap Samovar',     cost: 460, desc: 'Refills +1 Heart whenever you trigger a Solaris Encore.' },
    ],
    regalia: [
      { id: 'r_sash',    name: '24k Kente Royal Sash',     cost: 320, desc: 'Start every chapter with 30% Solaris Gauge already charged.' },
      { id: 'r_nyota',   name: 'Nyota · Astral Sunbird',   cost: 480, desc: 'Unlocks floating Astral Sunbird familiar who auto-stuns drones & catches crowns!' },
      { id: 'r_lantern', name: 'Kibo Plasma-Lantern+',     cost: 400, desc: 'Kibo auto-recovers 1 dropped dish every 12 seconds!' },
      { id: 'r_chrono',  name: 'Obsidian Chrono-Bracelet', cost: 580, desc: 'Adds +12s chapter timer & +12% gold cowries earned.' },
    ],
  };

  const PACTS = [
    { id: 'turbo',  name: 'Turbo Mag-Rails', mult: 0.25, icon: '⚡', desc: 'Counter tracks, pulleys & drones move 35% faster (+25% score/gold).' },
    { id: 'glass',  name: '1-HP Glass Hearth', mult: 0.30, icon: '◈', desc: 'Max 1 Heart — pure flawless mastery (+30% score/gold).' },
    { id: 'strict', name: 'Strict Beat Mask', mult: 0.25, icon: '♪', desc: 'Sovereign Perfect window tightened by 30% (+25% score/gold).' },
    { id: 'rush',   name: 'Double Rush Mask', mult: 0.20, icon: '🔥', desc: 'Orders arrive faster with tighter patience (+20% score/gold).' },
  ];

  const DIFFICULTIES = {
    mild:      { id: 'mild',      name: 'Mild',      perfectMs: 56, hearts: 5, speed: 0.85, mult: 0.85 },
    sovereign: { id: 'sovereign', name: 'Sovereign', perfectMs: 38, hearts: 4, speed: 1.00, mult: 1.00 },
    eclipse:   { id: 'eclipse',   name: 'Eclipse',   perfectMs: 28, hearts: 3, speed: 1.18, mult: 1.35 },
  };

  return { SPICES, CAST, CHAPTERS, CODEX, WORKSHOP, PACTS, DIFFICULTIES };
})();
