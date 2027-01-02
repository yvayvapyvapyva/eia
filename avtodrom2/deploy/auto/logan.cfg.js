// Надстройки модели auto/logan.glb (Renault Logan Style 1.6L Facelift, МКПП).
window.CAR_MODEL = {
  name: 'Renault Logan Style 1.6 (M)',
  fileBytes: 9570788,
  wheels: { node: '^wheel', minR: 0.2 },
  rideRaise: 0,
  spec: {
    length: 4.359, width: 1.733, height: 1.517,
    wheelbase: 2.634, trackFront: 1.497, trackRear: 1.486,
    tire: '185/65 R15', wheelRadius: 0.31075, tireWidth: 0.185,
    turnDiameter: 10.5,
  },
  cabinNight: 1.2,
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'logan_steer_facelift', axisVec: [0.0081, 0.2235, 0.9747], centerVec: [0.3108, 0.8968, -0.4807], turns: 1.5 },
  indicators: { pattern: '__no_indicator__', material: '^gle_signal_[lr]$', sideByPosition: false, leftPattern: 'gle_signal_l$', hideMeshes: false, exclude: 'mirror|fender', xEps: 0.05 },
  plates: { pattern: '^logan_plate$', digits: '^__no_digits__$', text: '985', color: '#111111', fontWeight: '500', strokeWidth: 0, textScale: 1, maxHeight: 1.08, flipY: true },
  glass: 'windshield|backlight|doorglass|headlightglass|taillightglass',
  engine: 'engine',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 10.5 },
};
