// Надстройки модели auto/logan.glb (Renault Logan Style 1.6L Facelift, МКПП).
window.CAR_MODEL = {
  name: 'Renault Logan Style 1.6 (M)',
  fileBytes: 30790884,
  wheels: { node: '^wheel', minR: 0.2 },
  rideRaise: 0,
  cabinNight: 1.2,
  steering: { pivot: '^__no_steering_pivot__$', mesh: 'logan_steer_facelift', axisVec: [0.008, 0.214, 0.978], centerVec: [0.3012, 0.8487, -0.4759], turns: 1.5 },
  indicators: { pattern: '__no_indicator__', material: '^gle_signal_[lr]$', sideByPosition: false, leftPattern: 'gle_signal_l$', hideMeshes: false, exclude: 'mirror|fender', xEps: 0.05 },
  plates: { pattern: '__no_plate__', digits: '^__no_digits__$', text: 'КОЛЕСО', color: '#12b312', flipY: true },
  glass: 'windshield|backlight|doorglass|headlightglass|taillightglass',
  engine: 'engine',
  doors: 'door_',
  excludeWidth: 'wheel|mirror|slipstream|exhaust',
  excludeBody: 'wheel|mirror|slipstream|exhaust|steering',
  eye: { aboveWheel: 0.19, belowGlass: 0.1, forwardOfWheel: 0.5, driverSideK: 0.3 },
  physics: { maxSpeedKmh: 10, accel: 3.5, reverseAccel: 3.5, brake: 24, turnDiameter: 10.5 },
};
