// Надстройки модели auto/x55.glb (MVM X55 / Chery Tiggo 4).
window.CAR_MODEL = {
  name: 'MVM X55',
  fileBytes: 18403888,
  wheels: { node: '^wheel', minR: 0.2 },
  rideRaise: 0,
  spec: {
    length: 4.318, width: 1.830, height: 1.662,
    wheelbase: 2.610, trackFront: 1.550, trackRear: 1.550,
    tire: '215/60 R17', wheelRadius: 0.3449, tireWidth: 0.215,
    turnDiameter: 11.0,
  },
  cabinNight: 1,
  // Руль — отдельный меш с запечённым наклоном колонки; пивот создаётся в рантайме.
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'creta_steering_wheel', axisVec: [0, 0.4933, 0.8699], centerVec: [0.3559, 1.0301, -0.3576], turns: 1.5 },
  // Поворотники — примитивы с материалами creta_l/creta_r в фарах, фонарях и зеркалах.
  indicators: { pattern: '__no_indicator__', material: '^creta_[lr]$', sideByPosition: false, leftPattern: 'creta_l$', hideMeshes: false, exclude: 'mirror', xEps: 0.05 },
  plates: { pattern: '__no_plate__', digits: '^__no_digits__$', text: 'КОЛЕСО', color: '#12b312', flipY: true },
  glass: 'windshield|doorglass|tailgateglass|glass',
  engine: 'engine|motor',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 11.0 },
};
