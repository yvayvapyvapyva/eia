// Надстройки модели auto/granta.glb (Lada Granta).
window.CAR_MODEL = {
  name: 'Лада Гранта',
  fileBytes: 17563412,
  wheels: { node: '^wheel', minR: 0.2 },
  rideRaise: 0,
  spec: {
    length: 4.268, width: 1.700, height: 1.500,
    wheelbase: 2.476, trackFront: 1.430, trackRear: 1.414,
    tire: '185/55 R15', wheelRadius: 0.29225, tireWidth: 0.185,
    turnDiameter: 10.6,
  },
  cabinNight: 4,
  // Готового пивота в модели нет — рантайм создаст его по центру руля;
  // axisVec — ось наклона рулевой колонки в осях кузова.
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'bbmgranta_steer', axisVec: [0, 0.3748, 0.9271], turns: 1.5 },
  // Поворотники — примитивы с материалами bbmgranta_signal_L/R внутри оптики.
  indicators: { pattern: '__no_indicator__', material: '^bbmgranta_signal_[lr]', sideByPosition: false, leftPattern: 'signal_l', hideMeshes: false, xEps: 0.05 },
  plates: { pattern: '__no_plate__', digits: '^__no_digits__$', text: 'КОЛЕСО', color: '#12b312', flipY: true },
  glass: 'windshield|windscreen|window|glass|backlight',
  engine: 'engine|block|motor|intake|exhaust_manifold',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 10.6 },
};
