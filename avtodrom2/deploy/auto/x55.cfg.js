// Надстройки модели auto/x55.glb (MVM X55 / Chery Tiggo 4).
window.CAR_MODEL = {
  name: 'MVM X55',
  fileBytes: 18276464,
  wheels: { node: '^wheel', minR: 0.2 },
  rideRaise: 0,
  cabinNight: 1,
  // Руль — отдельный меш с запечённым наклоном колонки; пивот создаётся в рантайме.
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'creta_steering_wheel', axisVec: [0, 0.474, 0.881], centerVec: [0.3563, 0.9961, -0.3648], turns: 1.5 },
  // Поворотники — примитивы с материалами creta_l/creta_r в фарах, фонарях и зеркалах.
  indicators: { pattern: '__no_indicator__', material: '^creta_[lr]$', sideByPosition: false, leftPattern: 'creta_l$', hideMeshes: false, exclude: 'mirror', xEps: 0.05 },
  plates: { pattern: '__no_plate__', digits: '^__no_digits__$', text: 'КОЛЕСО', color: '#12b312', flipY: true },
  glass: 'windshield|doorglass|tailgateglass|glass',
  engine: 'engine|motor',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  eye: { aboveWheel: 0.19, belowGlass: 0.1, forwardOfWheel: 0.5, driverSideK: 0.3 },
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 10.5 },
};
