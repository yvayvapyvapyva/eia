// Надстройки модели auto/granta.glb (Lada Granta, бесплатный мод BBMods для BeamNG).
window.CAR_MODEL = {
  name: 'Лада Гранта',
  fileBytes: 14698028,
  wheels: { node: '^wheel', minR: 0.2 },
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'bbmgranta_steer', axis: 'Y', turns: 1.5 },
  indicators: { pattern: '__no_indicator__', sideByPosition: true, xEps: 0.05 },
  plates: { pattern: '__no_plate__', digits: '^__no_digits__$', text: 'КОЛЕСО', color: '#12b312', flipY: true },
  glass: 'windscreen|window|glass|backlight',
  engine: 'engine|block|motor|intake|exhaust_manifold',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  eye: { aboveWheel: 0.19, belowGlass: 0.1, forwardOfWheel: 0.5, driverSideK: 0.3 },
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 10.5 },
};
