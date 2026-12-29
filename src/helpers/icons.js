// Small pictures for SpawnBar tokens - each one draws into `graphics`
// around its origin, sized to fit inside a hexagon of `radius`.

// A lizard's foreleg: a gecko-like hand - a round palm with five long
// splayed toes ending in round pads - on a bent, sprawled arm, all tilted
// as if reaching forward.
export function drawLizardFoot(graphics, radius, color = 0xffffff) {
  const size = radius * 0.58;
  const tilt = 0.35; // radians, leaning forward
  // Points below are in units of `size`, before the tilt; the offset
  // centers the hand together with its arm.
  const point = (x, y) => [
    (x * Math.cos(tilt) - y * Math.sin(tilt) + 0.3) * size,
    (x * Math.sin(tilt) + y * Math.cos(tilt) - 0.38) * size,
  ];

  const palm = [0, 0.35];

  // The arm, sprawled the way a lizard's is: the upper arm comes in from
  // the side to a rounded elbow below the hand, and the forearm rises from
  // there into the palm - thick round-capped strokes, so every end and the
  // elbow bend come out rounded.
  const elbow = point(-0.1, 1.05);
  graphics
    .moveTo(...point(-0.95, 1.05))
    .lineTo(...elbow)
    .stroke({ width: size * 0.42, color, cap: "round" });
  graphics
    .moveTo(...elbow)
    .lineTo(...point(...palm))
    .stroke({ width: size * 0.36, color, cap: "round" });

  const toes = [
    { angle: -158, length: 0.6 },
    { angle: -128, length: 0.78 },
    { angle: -92, length: 0.86 },
    { angle: -56, length: 0.8 },
    { angle: -24, length: 0.64 },
  ];
  toes.forEach(({ angle, length }) => {
    const radians = (angle * Math.PI) / 180;
    const tip = point(
      palm[0] + Math.cos(radians) * length,
      palm[1] + Math.sin(radians) * length,
    );
    graphics
      .moveTo(...point(...palm))
      .lineTo(...tip)
      .stroke({ width: size * 0.17, color, cap: "round" });
    graphics.circle(...tip, size * 0.15).fill({ color });
  });

  // The palm is an ellipse tilted with the hand - drawn as a polygon,
  // since Graphics.ellipse() can't be rotated.
  const palmOutline = [];
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    palmOutline.push(
      ...point(
        palm[0] + Math.cos(angle) * 0.36,
        palm[1] + Math.sin(angle) * 0.3,
      ),
    );
  }
  graphics.poly(palmOutline).fill({ color });
}

// A far-seeing eye: an almond-shaped eye looking right, with a dark iris
// and a slit pupil, its gaze spreading out ahead of it in a fan of rays.
export function drawEye(graphics, radius, color = 0xffffff) {
  const size = radius * 0.6;
  // The eye sits left of center, leaving room for the rays on its right.
  const eyeX = -0.5 * size;
  const irisX = eyeX + 0.1 * size;

  // The rays fan out from just ahead of the eye - the outer ones fainter.
  const rays = [
    { angle: -0.45, alpha: 0.5 },
    { angle: -0.15, alpha: 0.85 },
    { angle: 0.15, alpha: 0.85 },
    { angle: 0.45, alpha: 0.5 },
  ];
  const rayOriginX = eyeX + 0.4 * size;
  rays.forEach(({ angle, alpha }) => {
    graphics
      .moveTo(
        rayOriginX + Math.cos(angle) * 0.35 * size,
        Math.sin(angle) * 0.35 * size,
      )
      .lineTo(
        rayOriginX + Math.cos(angle) * 1.3 * size,
        Math.sin(angle) * 1.3 * size,
      )
      .stroke({ width: size * 0.09, color, alpha, cap: "round" });
  });

  graphics
    .moveTo(eyeX - 0.55 * size, 0)
    .quadraticCurveTo(eyeX, -size * 0.62, eyeX + 0.55 * size, 0)
    .quadraticCurveTo(eyeX, size * 0.62, eyeX - 0.55 * size, 0)
    .closePath()
    .fill({ color });
  graphics.circle(irisX, 0, size * 0.22).fill({ color: 0x404040 });
  // A slit with pointed ends.
  graphics
    .moveTo(irisX, -size * 0.21)
    .quadraticCurveTo(irisX + size * 0.06, 0, irisX, size * 0.21)
    .quadraticCurveTo(irisX - size * 0.06, 0, irisX, -size * 0.21)
    .closePath()
    .fill({ color: 0x000000 });
}

// A lizard's tail: the rear of its body at the top (cut square, the rest
// of it off the icon; no legs) - round hips narrowing into the tail - and
// the tail running on from it in an S down to a thin tip, in segments:
// rings of scales, the gaps between them left uncut, so it's all in
// `color`.
export function drawTail(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const bodyX = -0.3;
  // Points below are in units of `size`.
  const point = (x, y) => [x * size, y * size];

  // The body: down each side from the cut, out round the hips and in to
  // the tail's base, which it overlaps a little - no seam.
  graphics
    .moveTo(...point(bodyX - 0.22, -1))
    .quadraticCurveTo(
      ...point(bodyX - 0.38, -0.62),
      ...point(bodyX - 0.12, -0.36),
    )
    .lineTo(...point(bodyX + 0.12, -0.36))
    .quadraticCurveTo(...point(bodyX + 0.38, -0.62), ...point(bodyX + 0.22, -1))
    .closePath()
    .fill({ color });

  // The tail's midline, a cubic curve, from inside the body's rear end to
  // the tip (bottom right), setting off straight down.
  const curve = [
    [bodyX, -0.45],
    [bodyX, 0.15],
    [0.8, -0.05],
    [0.3, 0.82],
  ];
  const at = (t) =>
    [0, 1].map(
      (axis) =>
        ((1 - t) ** 3 * curve[0][axis] +
          3 * (1 - t) ** 2 * t * curve[1][axis] +
          3 * (1 - t) * t ** 2 * curve[2][axis] +
          t ** 3 * curve[3][axis]) *
        size,
    );
  const halfWidth = (t) => size * (0.03 + 0.11 * (1 - t) ** 1.1);
  // The two edges, square to the midline at t.
  const across = (t) => {
    const [x, y] = at(t);
    const [aheadX, aheadY] = at(Math.min(t + 0.01, 1));
    const [behindX, behindY] = at(Math.max(t - 0.01, 0));
    const length = Math.hypot(aheadX - behindX, aheadY - behindY) || 1;
    const nx = (-(aheadY - behindY) / length) * halfWidth(t);
    const ny = ((aheadX - behindX) / length) * halfWidth(t);
    return [
      [x - nx, y - ny],
      [x + nx, y + ny],
    ];
  };

  // Where the segments meet, and how much of the midline each gap takes -
  // the first one runs on from the body, no gap.
  const rings = [0, 0.26, 0.42, 0.57, 0.72, 1];
  const gap = 0.018;
  for (let i = 0; i + 1 < rings.length; i += 1) {
    const from = rings[i] + (i > 0 ? gap : 0);
    const to = rings[i + 1] - (i + 2 < rings.length ? gap : 0);
    const left = [];
    const right = [];
    for (let step = 0; step <= 8; step += 1) {
      const [l, r] = across(from + ((to - from) * step) / 8);
      left.push(...l);
      right.unshift(...r);
    }
    graphics.poly([...left, ...right]).fill({ color });
  }
  // A round tip.
  graphics.circle(...at(1), halfWidth(1)).fill({ color });
}

// Swimming: a lizard paddling under water - its body just under the
// surface (a wave across the top), head and snout to the right, its arm
// reaching down and back off its shoulder, the webbed hand pushing the
// water away behind it in a trail of bubbles.
export function drawSwimming(graphics, radius, color = 0xffffff) {
  const size = radius * 0.6;
  const point = (x, y) => [x * size, y * size];

  drawWave(graphics, size, color, {
    y: -1.05,
    from: -0.5,
    to: 0.5,
    amp: 0.06,
    width: 0.09,
  });

  // The body: along its back from where it trails off down-left, up over
  // the head to the snout, and back along its throat and belly.
  graphics
    .moveTo(...point(-0.67, -0.27))
    .quadraticCurveTo(...point(-0.35, -0.53), ...point(0.05, -0.55))
    .lineTo(...point(0.4, -0.57))
    .quadraticCurveTo(...point(0.5, -0.81), ...point(0.75, -0.81))
    .quadraticCurveTo(...point(1.03, -0.78), ...point(1.03, -0.65))
    .quadraticCurveTo(...point(1.01, -0.51), ...point(0.7, -0.49))
    .quadraticCurveTo(...point(0.53, -0.35), ...point(0.25, -0.31))
    .lineTo(...point(-0.67, -0.27))
    .closePath()
    .fill({ color });

  // The arm down off the shoulder, and its webbed hand.
  drawLine(graphics, size, color, [0.2, -0.45], [0.05, 0.1], 0.2);
  drawWebbedHand(graphics, size, color, {
    palm: [0, 0.15],
    heading: Math.PI * 0.78,
    reach: 0.72,
  });

  // Bubbles trailing behind the hand.
  [
    [-0.8, 0.15, 0.08],
    [-0.9, 0.48, 0.06],
    [-0.55, 0.72, 0.065],
    [-0.95, 0.8, 0.04],
  ].forEach(([x, y, r]) =>
    graphics.circle(x * size, y * size, r * size).fill({ color }),
  );
}

// Sea swimming: a fin cutting through the water - curved, its tip
// sweeping forward (left), its back edge hollowed - with a wave running
// along its foot.
export function drawSeaSwimming(graphics, radius, color = 0xffffff) {
  const size = radius * 0.6;
  const point = (x, y) => [x * size, y * size];
  // In units of `size`: up the hollow back edge to the tip, then round
  // the curved front edge down to the water.
  graphics
    .moveTo(...point(-0.49, 0.49))
    .quadraticCurveTo(...point(-0.45, -0.31), ...point(-0.87, -0.56))
    .bezierCurveTo(
      ...point(-0.2, -0.89),
      ...point(0.63, -0.53),
      ...point(0.69, 0.44),
    )
    .closePath()
    .fill({ color });
  drawWave(graphics, size, color, {
    y: 0.47,
    from: -0.98,
    to: 0.99,
    amp: -0.08,
    waves: 4,
    width: 0.1,
  });
}

// Flying: a gliding lizard seen from above - head up, tail down, and out of
// its flanks two round wings spread wide, each a fan of rib-stiffened
// segments with gaps between (all in `color`).
export function drawFly(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const point = (x, y) => [x * size, y * size];
  // Body: head, trunk, and a long thin tail.
  graphics
    .ellipse(...point(0, -0.72), 0.13 * size, 0.17 * size)
    .fill({ color });
  graphics.ellipse(...point(0, -0.2), 0.13 * size, 0.42 * size).fill({ color });
  graphics
    .moveTo(...point(0, 0.15))
    .quadraticCurveTo(...point(0.05, 0.6), ...point(-0.08, 0.95))
    .stroke({ width: size * 0.08, color, cap: "round" });
  // Each wing: rib segments fanned from straight out to back.
  const segments = 4;
  [-1, 1].forEach((side) => {
    for (let i = 0; i < segments; i += 1) {
      const a0 = -0.25 + (1.1 * i) / segments + 0.04;
      const a1 = -0.25 + (1.1 * (i + 1)) / segments - 0.04;
      const reach = (a) => 0.78 * (0.8 + 0.2 * Math.cos((a - 0.3) * 2));
      const rootY = -0.42 + 0.42 * (i / segments);
      const rootY2 = -0.42 + 0.42 * ((i + 1) / segments);
      graphics
        .moveTo(...point(side * 0.08, rootY))
        .lineTo(
          ...point(
            side * (0.08 + Math.cos(a0) * reach(a0)),
            rootY + Math.sin(a0) * reach(a0),
          ),
        )
        .quadraticCurveTo(
          ...point(
            side * (0.08 + Math.cos((a0 + a1) / 2) * reach(a0) * 1.08),
            (rootY + rootY2) / 2 + Math.sin((a0 + a1) / 2) * reach(a0) * 1.08,
          ),
          ...point(
            side * (0.08 + Math.cos(a1) * reach(a1)),
            rootY2 + Math.sin(a1) * reach(a1),
          ),
        )
        .lineTo(...point(side * 0.08, rootY2))
        .closePath()
        .fill({ color });
    }
  });
}

// Climbing: sharp claws in the rock - a jagged rock below, and a hand
// coming down onto it from above, its long hooked claws sunk into the
// rock's top (all in `color`).
export function drawClimbing(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const point = (x, y) => [x * size, y * size];
  // The rock: a jagged crest across, down to the bottom.
  graphics
    .moveTo(...point(-0.95, 0.85))
    .lineTo(...point(-0.85, 0.25))
    .lineTo(...point(-0.55, 0.05))
    .lineTo(...point(-0.3, 0.2))
    .lineTo(...point(0.05, -0.02))
    .lineTo(...point(0.35, 0.18))
    .lineTo(...point(0.62, 0.02))
    .lineTo(...point(0.9, 0.3))
    .lineTo(...point(0.95, 0.85))
    .closePath()
    .fill({ color });
  // The hand: a palm up top, an arm going off up and to the right.
  graphics
    .moveTo(...point(0.05, -0.55))
    .lineTo(...point(0.55, -0.95))
    .stroke({ width: size * 0.22, color, cap: "round" });
  graphics.circle(...point(0.0, -0.52), size * 0.2).fill({ color });
  // Fingers fanned down to the rock, each ending in a claw hooked into it
  // - a gap left at the rock's edge so each hook shows.
  [
    { x: -0.45, bend: -1 },
    { x: -0.15, bend: -1 },
    { x: 0.15, bend: 1 },
    { x: 0.42, bend: 1 },
  ].forEach(({ x, bend }) => {
    graphics
      .moveTo(...point(0, -0.5))
      .lineTo(...point(x, -0.22))
      .stroke({ width: size * 0.12, color, cap: "round" });
    graphics
      .moveTo(...point(x, -0.22))
      .quadraticCurveTo(
        ...point(x + bend * 0.05, -0.02),
        ...point(x - bend * 0.08, 0.1),
      )
      .stroke({ width: size * 0.08, color, cap: "round" });
  });
}

// A shell: a tortoise from above - its head, legs and tail peeking out
// from under a domed shell, the shell in scutes with gaps between them (so
// they show in one `color`): a rim of plates round the edge, a column of
// three down the middle and two a side between.
export function drawShell(graphics, radius, color = 0xffffff) {
  const size = radius * 0.6;
  const point = (x, y) => [x * size, y * size];
  const halfWidth = 0.7;
  const halfLength = 0.85;
  const gap = 0.045;
  // The oval at `k` of the way out, `angle` round from the front.
  const oval = (angle, k) =>
    point(Math.sin(angle) * halfWidth * k, -Math.cos(angle) * halfLength * k);

  // Head, legs and tail, under the shell.
  graphics.ellipse(...point(0, -0.98), 0.17 * size, 0.2 * size).fill({ color });
  [
    [-0.6, -0.55],
    [0.6, -0.55],
    [-0.62, 0.55],
    [0.62, 0.55],
  ].forEach(([x, y]) =>
    graphics.circle(...point(x * 1.15, y * 1.12), 0.15 * size).fill({ color }),
  );
  graphics
    .moveTo(...point(0, 0.8))
    .lineTo(...point(0.06, 1.05))
    .stroke({ width: size * 0.12, color, cap: "round" });

  // The rim: 14 plates in a ring, a gap between each two.
  const plates = 14;
  const inner = 0.78;
  for (let i = 0; i < plates; i += 1) {
    const from = (i / plates) * Math.PI * 2 + gap;
    const to = ((i + 1) / plates) * Math.PI * 2 - gap;
    const steps = 6;
    graphics.moveTo(...oval(from, 1));
    for (let j = 1; j <= steps; j += 1) {
      graphics.lineTo(...oval(from + ((to - from) * j) / steps, 1));
    }
    for (let j = steps; j >= 0; j -= 1) {
      graphics.lineTo(...oval(from + ((to - from) * j) / steps, inner + 0.03));
    }
    graphics.closePath().fill({ color });
  }

  // Inside the rim: a column of three hexagons down the middle and two
  // plates a side - each its own shape, gaps left between.
  const column = 0.2;
  const rows = [-0.62, -0.2, 0.2, 0.62];
  for (let r = 0; r < 3; r += 1) {
    const top = rows[r] + gap;
    const bottom = rows[r + 1] - gap;
    const middle = (top + bottom) / 2;
    graphics
      .moveTo(...point(-column * 0.7, top))
      .lineTo(...point(column * 0.7, top))
      .lineTo(...point(column, middle))
      .lineTo(...point(column * 0.7, bottom))
      .lineTo(...point(-column * 0.7, bottom))
      .lineTo(...point(-column, middle))
      .closePath()
      .fill({ color });
  }
  [-1, 1].forEach((side) => {
    [
      [-0.62, 0],
      [0, 0.62],
    ].forEach(([top, bottom]) => {
      const from = top + gap;
      const to = bottom - gap;
      // Out from the column to just inside the rim, following its curve.
      const edgeX = (y) =>
        halfWidth *
          inner *
          Math.sqrt(Math.max(0, 1 - (y / (halfLength * inner)) ** 2)) -
        gap;
      graphics.moveTo(...point(side * (column + gap), from));
      for (let j = 0; j <= 6; j += 1) {
        const y = from + ((to - from) * j) / 6;
        graphics.lineTo(...point(side * edgeX(y), y));
      }
      graphics
        .lineTo(...point(side * (column + gap), to))
        .closePath()
        .fill({ color });
    });
  });
}

// Sniffing: a lizard's head from above, its forked tongue flicked out
// ahead of it, and arcs of scent closing in on it (all in `color`).
export function drawSniffing(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const point = (x, y) => [x * size, y * size];
  // The head, snout up, and its neck going off the bottom.
  graphics
    .moveTo(...point(-0.32, 0.95))
    .lineTo(...point(-0.3, 0.45))
    .quadraticCurveTo(...point(-0.42, 0.05), ...point(-0.1, -0.2))
    .lineTo(...point(0.1, -0.2))
    .quadraticCurveTo(...point(0.42, 0.05), ...point(0.3, 0.45))
    .lineTo(...point(0.32, 0.95))
    .closePath()
    .fill({ color });
  // The tongue: a stem out of the snout, forking into two tines.
  graphics
    .moveTo(...point(0, -0.18))
    .lineTo(...point(0, -0.5))
    .stroke({ width: size * 0.1, color, cap: "round" });
  [-1, 1].forEach((side) =>
    graphics
      .moveTo(...point(0, -0.5))
      .lineTo(...point(side * 0.16, -0.78))
      .stroke({ width: size * 0.08, color, cap: "round" }),
  );
  // Scent, closing in: arcs round the tongue's tip, out ahead.
  [0.55, 0.85].forEach((reach) => {
    const from = -Math.PI / 2 - 0.75;
    const to = -Math.PI / 2 + 0.75;
    graphics
      .moveTo(
        Math.cos(from) * reach * size,
        (-0.45 + Math.sin(from) * reach) * size,
      )
      .arc(0, -0.45 * size, reach * size, from, to)
      .stroke({ width: size * 0.09, color, cap: "round" });
  });
}

// A point `t` (0..1) along the quadratic curve p0 -> (c) -> p1.
const quadAt = (p0, c, p1, t) => {
  const s = 1 - t;
  return [
    s * s * p0[0] + 2 * s * t * c[0] + t * t * p1[0],
    s * s * p0[1] + 2 * s * t * c[1] + t * t * p1[1],
  ];
};

// A body along `curve` (t 0..1 -> [x, y]) tapering from `from` to `to`
// thick (radii) - overlapping dots, so it reads as one smooth shape.
function drawTapered(graphics, size, curve, from, to, color, steps = 28) {
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const [x, y] = curve(t);
    graphics
      .circle(x * size, y * size, (from + (to - from) * t) * size)
      .fill({ color });
  }
}

// The ground's surface at `y`, broken by the burrow's entrance between
// `gapFrom` and `gapTo`.
function drawSurface(graphics, size, y, gapFrom, gapTo, color) {
  [
    [-0.95, gapFrom],
    [gapTo, 0.95],
  ].forEach(([from, to]) =>
    graphics
      .moveTo(from * size, y * size)
      .lineTo(to * size, y * size)
      .stroke({ width: size * 0.1, color, cap: "round" }),
  );
}

// Burrowing: digging hard, in cross-section - the ground's surface, a heap
// by the burrow's entrance and dirt flying up out of it, the tunnel's two
// walls curving down and away, and a snake-like body worming down it in
// waves, head first (all in `color`).
export function drawBurrowing(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const point = (x, y) => [x * size, y * size];
  drawSurface(graphics, size, -0.3, -0.62, -0.18, color);
  graphics
    .moveTo(...point(-0.18, -0.3))
    .quadraticCurveTo(...point(0.1, -0.72), ...point(0.42, -0.3))
    .closePath()
    .fill({ color });
  [
    [-0.62, 0.22],
    [-0.18, -0.12],
  ].forEach(([x, bend]) =>
    graphics
      .moveTo(...point(x, -0.3))
      .quadraticCurveTo(
        ...point(x - 0.05, 0.6 + bend),
        ...point(0.85, 0.65 + bend * 0.6),
      )
      .stroke({ width: size * 0.08, color, cap: "round" }),
  );
  const body = (t) => {
    const [x, y] = quadAt([-0.4, -0.15], [-0.45, 0.48], [0.3, 0.64], t);
    return [x + Math.sin(t * Math.PI * 3) * 0.05, y];
  };
  drawTapered(graphics, size, body, 0.05, 0.1, color);
  [
    [-0.72, -0.62, 0.07],
    [-0.45, -0.85, 0.09],
    [-0.15, -0.95, 0.06],
    [-0.88, -0.38, 0.05],
  ].forEach(([x, y, r]) =>
    graphics.circle(...point(x, y), r * size).fill({ color }),
  );
}

// A lizard from above, as [x, y] corners: its right half of the body from
// the snout down to the tail's tip (x = 0 is its midline) and the bent
// middles of its forelegs and hind legs - out, then forward or back.
const LIZARD_BODY = [
  [0, -0.97],
  [0.1, -0.93],
  [0.15, -0.8],
  [0.12, -0.62],
  [0.2, -0.52],
  [0.23, -0.3],
  [0.2, 0],
  [0.17, 0.25],
  [0.12, 0.5],
  [0.06, 0.75],
  [0, 1],
];
const LIZARD_LEGS = [
  [
    [0.2, -0.46],
    [0.52, -0.36],
    [0.7, -0.58],
  ],
  [
    [0.17, 0.3],
    [0.5, 0.22],
    [0.66, 0.44],
  ],
];

// The outline of a limb along the bent line `line`, `half` thick each
// side, as corners.
function thickLine(line, half) {
  const normals = line.map((point, i) => {
    const before = line[Math.max(i - 1, 0)];
    const after = line[Math.min(i + 1, line.length - 1)];
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy) || 1;
    return [-dy / length, dx / length];
  });
  return [
    ...line.map(([x, y], i) => [
      x + normals[i][0] * half,
      y + normals[i][1] * half,
    ]),
    ...line
      .map(([x, y], i) => [x - normals[i][0] * half, y - normals[i][1] * half])
      .reverse(),
  ];
}

// Adds the lizard's shapes to the path on `graphics` (to fill, or to cut
// from something filled), in units of `size`: its right half (`sides` 1),
// left half (-1) or all of it (0) - and only down to `until` (of its
// length, -1..1; its hind legs only if that's past its hips).
function addLizard(graphics, size, sides = 0, until = 1) {
  const polygon = (corners) => {
    graphics.moveTo(corners[0][0] * size, corners[0][1] * size);
    corners.slice(1).forEach(([x, y]) => graphics.lineTo(x * size, y * size));
    graphics.closePath();
  };
  let body = LIZARD_BODY.filter(([, y]) => y <= until);
  if (until < 1) {
    const next = LIZARD_BODY[body.length];
    const last = body[body.length - 1];
    const k = (until - last[1]) / (next[1] - last[1]);
    body = [...body, [last[0] + (next[0] - last[0]) * k, until]];
  }
  const mirror = (corners) => corners.map(([x, y]) => [-x, y]);
  if (sides === 0) polygon([...body, ...mirror(body).reverse()]);
  else polygon(sides > 0 ? body : mirror(body));
  LIZARD_LEGS.forEach((line) => {
    if (line[0][1] > until) return;
    const leg = thickLine(line, 0.055);
    if (sides >= 0) polygon(leg);
    if (sides <= 0) polygon(mirror(leg));
  });
  return graphics;
}

// How wide (half) the lizard's body is at `y` - between LIZARD_BODY's
// corners.
function lizardHalfWidth(y) {
  const i = LIZARD_BODY.findIndex(([, cornerY]) => cornerY >= y);
  if (i <= 0) return LIZARD_BODY[Math.max(i, 0)][0];
  const [x0, y0] = LIZARD_BODY[i - 1];
  const [x1, y1] = LIZARD_BODY[i];
  return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
}

// Strokes dashes along the corners of a path: dash i is `pattern(i)[0]`
// long, the gap after it `pattern(i)[1]` - in units of `size`.
function strokeDashes(graphics, size, corners, color, width, pattern) {
  let index = 0;
  let drawing = true;
  let left = pattern(0)[0];
  for (let k = 0; k < corners.length - 1; k += 1) {
    const [x0, y0] = corners[k];
    const [x1, y1] = corners[k + 1];
    const length = Math.hypot(x1 - x0, y1 - y0);
    let at = 0;
    while (at < length - 1e-9) {
      const step = Math.min(left, length - at);
      if (drawing) {
        const from = at / length;
        const to = (at + step) / length;
        graphics
          .moveTo(
            (x0 + (x1 - x0) * from) * size,
            (y0 + (y1 - y0) * from) * size,
          )
          .lineTo((x0 + (x1 - x0) * to) * size, (y0 + (y1 - y0) * to) * size)
          .stroke({ width: size * width, color, cap: "round" });
      }
      at += step;
      left -= step;
      if (left <= 1e-9) {
        drawing = !drawing;
        if (drawing) index += 1;
        left = pattern(index)[drawing ? 0 : 1];
      }
    }
  }
}

// Camouflage: a lizard from above fading into the ground - solid down to
// its shoulders (head, forelegs), the rest of it only a dashed outline, the
// dashes shorter and the gaps longer toward the tail's tip (all in
// `color`).
export function drawCamouflage(graphics, radius, color = 0xffffff) {
  const size = radius * 0.72;
  addLizard(graphics, size, 0, -0.12).fill({ color });
  const pattern = (i) => [Math.max(0.03, 0.11 - 0.009 * i), 0.045 + 0.014 * i];
  const body = LIZARD_BODY.filter(([, y]) => y >= -0.12);
  const edge = (side) => [
    [side * lizardHalfWidth(-0.12), -0.12],
    ...body.slice(0).map(([x, y]) => [side * x, y]),
  ];
  strokeDashes(graphics, size, edge(1), color, 0.05, pattern);
  strokeDashes(graphics, size, edge(-1), color, 0.05, pattern);
  // The hind legs, outlined the same way.
  [-1, 1].forEach((side) => {
    const leg = thickLine(LIZARD_LEGS[1], 0.055).map(([x, y]) => [side * x, y]);
    strokeDashes(graphics, size, [...leg, leg[0]], color, 0.04, pattern);
  });
}

// Predator: a lizard's head in profile, jaws wide open, snout to the right -
// a row of sharp, curved teeth down from the upper jaw and another up from
// the lower one, interlocking, and the eye cut out of the skull (all in
// `color`).
export function drawPredator(graphics, radius, color = 0xffffff) {
  const size = radius * 0.7;
  const point = (x, y) => [x * size, y * size];
  // The upper jaw and skull: along the top to the snout's tip, back
  // along the inside of the mouth.
  graphics
    .moveTo(...point(-0.88, 0.02))
    .lineTo(...point(-0.84, -0.5))
    .quadraticCurveTo(...point(-0.55, -0.78), ...point(-0.1, -0.66))
    .quadraticCurveTo(...point(0.5, -0.5), ...point(0.95, -0.3))
    .lineTo(...point(0.96, -0.16))
    .lineTo(...point(0.7, -0.12))
    .lineTo(...point(-0.55, -0.1))
    .closePath()
    .fill({ color });
  // The lower jaw, hinged at the back, open below it.
  graphics
    .moveTo(...point(-0.82, 0.12))
    .lineTo(...point(0.88, 0.52))
    .lineTo(...point(0.9, 0.66))
    .quadraticCurveTo(...point(0.1, 0.78), ...point(-0.66, 0.56))
    .quadraticCurveTo(...point(-0.92, 0.38), ...point(-0.82, 0.12))
    .closePath()
    .fill({ color });
  // Teeth: slim and sharp, tips hooked back toward the throat - the back
  // edge near straight, the front one bowed out.
  const tooth = (x, y, direction, length) =>
    graphics
      .moveTo(...point(x - 0.06, y))
      .quadraticCurveTo(
        ...point(x - 0.07, y + direction * length * 0.5),
        ...point(x - 0.1, y + direction * length),
      )
      .quadraticCurveTo(
        ...point(x + 0.08, y + direction * length * 0.55),
        ...point(x + 0.06, y),
      )
      .closePath()
      .fill({ color });
  // Upper teeth hang from the inside edge of the upper jaw...
  [-0.05, 0.22, 0.46, 0.68, 0.87].forEach((x, i) =>
    tooth(x, -0.115, 1, 0.15 + 0.02 * i),
  );
  // ...lower ones rise from the lower jaw, between them.
  [0.1, 0.36, 0.6, 0.79].forEach((x) => {
    const edge = 0.12 + ((x + 0.82) / 1.7) * 0.4;
    tooth(x, edge, -1, 0.14 + 0.03 * x);
  });
  graphics.circle(...point(-0.36, -0.4), size * 0.08).cut();
}

// A bone - a shaft, a knob pair at each end - into `graphics`: its middle
// at (x, y), `length` long, `lean` radians off level, `grow` fatter all
// round (for the gap cut round it). `point` scales a point to the icon.
const addBone = (graphics, point, size, x, y, length, lean, grow = 0) => {
  const along = (u, v) =>
    point(
      x + u * Math.cos(lean) - v * Math.sin(lean),
      y + u * Math.sin(lean) + v * Math.cos(lean),
    );
  const half = length / 2;
  const width = 0.09 + grow;
  graphics
    .moveTo(...along(-half, -width))
    .lineTo(...along(half, -width))
    .lineTo(...along(half, width))
    .lineTo(...along(-half, width))
    .closePath();
  [-1, 1].forEach((end) =>
    [-1, 1].forEach((side) =>
      graphics.circle(...along(end * half, side * 0.13), size * (0.12 + grow)),
    ),
  );
};

// A lizard's head in profile, facing right, mouth shut on a bone: the bone
// crosswise at the snout, `lean` radians off level.
const drawProfileWithBone = (graphics, radius, color, lean) => {
  const size = radius * 0.7;
  const point = (x, y) => [x * size, y * size];
  graphics
    .moveTo(...point(-0.95, 0.02))
    .quadraticCurveTo(...point(-1.0, -0.62), ...point(-0.2, -0.6))
    .quadraticCurveTo(...point(0.5, -0.58), ...point(0.95, -0.22))
    .lineTo(...point(0.98, 0.1))
    .quadraticCurveTo(...point(0.5, 0.42), ...point(-0.5, 0.5))
    .quadraticCurveTo(...point(-0.95, 0.44), ...point(-0.95, 0.02))
    .closePath()
    .fill({ color });
  graphics.circle(...point(-0.3, -0.25), size * 0.11).cut();
  // The mouth line, from the jaw's corner to the snout.
  graphics
    .moveTo(...point(-0.35, 0.12))
    .lineTo(...point(0.98, 0.04))
    .lineTo(...point(0.98, 0.1))
    .lineTo(...point(-0.35, 0.18))
    .closePath()
    .cut();
  addBone(graphics, point, size, 0.6, 0.08, 1.5, lean, 0.07);
  graphics.cut();
  addBone(graphics, point, size, 0.6, 0.08, 1.5, lean);
  graphics.fill({ color });
};

// Scavenger: a lizard's head in profile, its jaws shut on a bone held
// crosswise - all in `color`.
export function drawScavenger(graphics, radius, color = 0xffffff) {
  drawProfileWithBone(graphics, radius, color, Math.PI / 2 - 0.12);
}

// Venom: a big drop of poison, a skull cut out of it (its eyes put back), all
// in `color`.
export function drawVenom(graphics, radius, color = 0xffffff) {
  const size = radius * 0.72;
  const point = (x, y) => [x * size, y * size];
  graphics
    .moveTo(...point(0, -0.98))
    .bezierCurveTo(
      ...point(0.35, -0.5),
      ...point(0.7, -0.12),
      ...point(0.7, 0.28),
    )
    .bezierCurveTo(...point(0.7, 0.68), ...point(0.38, 0.92), ...point(0, 0.92))
    .bezierCurveTo(
      ...point(-0.38, 0.92),
      ...point(-0.7, 0.68),
      ...point(-0.7, 0.28),
    )
    .bezierCurveTo(
      ...point(-0.7, -0.12),
      ...point(-0.35, -0.5),
      ...point(0, -0.98),
    )
    .closePath()
    .fill({ color });
  // The skull: a cranium and a jaw.
  graphics.circle(...point(0, 0.14), size * 0.34).cut();
  graphics.rect(...point(-0.17, 0.3), size * 0.34, size * 0.36).cut();
  // Eye sockets and a nose - the drop's own color again.
  [-1, 1].forEach((side) =>
    graphics.circle(...point(side * 0.14, 0.14), size * 0.08).fill({ color }),
  );
  graphics
    .moveTo(...point(0, 0.26))
    .lineTo(...point(-0.05, 0.38))
    .lineTo(...point(0.05, 0.38))
    .closePath()
    .fill({ color });
}

// Fat reserve: a jar with a lid, a bug kept in it - food put by - the bug
// cut out of the jar, all in `color`.
export function drawFatReserve(graphics, radius, color = 0xffffff) {
  const size = radius * 0.72;
  const point = (x, y) => [x * size, y * size];
  graphics
    .roundRect(...point(-0.42, -0.98), size * 0.84, size * 0.26, size * 0.06)
    .fill({ color });
  graphics
    .moveTo(...point(-0.32, -0.66))
    .lineTo(...point(0.32, -0.66))
    .quadraticCurveTo(...point(0.72, -0.5), ...point(0.72, 0.1))
    .lineTo(...point(0.72, 0.75))
    .quadraticCurveTo(...point(0.72, 0.95), ...point(0.5, 0.95))
    .lineTo(...point(-0.5, 0.95))
    .quadraticCurveTo(...point(-0.72, 0.95), ...point(-0.72, 0.75))
    .lineTo(...point(-0.72, 0.1))
    .quadraticCurveTo(...point(-0.72, -0.5), ...point(-0.32, -0.66))
    .closePath()
    .fill({ color });
  // The bug, seen from above: body, head, legs and feelers - each cut out
  // on its own, none touching another.
  const line = ([x1, y1], [x2, y2], width) => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const nx = (-(y2 - y1) / length) * (width / 2);
    const ny = ((x2 - x1) / length) * (width / 2);
    graphics
      .poly([
        ...point(x1 + nx, y1 + ny),
        ...point(x2 + nx, y2 + ny),
        ...point(x2 - nx, y2 - ny),
        ...point(x1 - nx, y1 - ny),
      ])
      .cut();
  };
  graphics.ellipse(...point(0, 0.3), size * 0.21, size * 0.33).cut();
  graphics.circle(...point(0, -0.16), size * 0.12).cut();
  [-1, 1].forEach((side) => {
    [
      [0.1, -0.1],
      [0.3, 0],
      [0.5, 0.12],
    ].forEach(([y, dy]) => line([side * 0.25, y], [side * 0.46, y + dy], 0.07));
    line([side * 0.07, -0.32], [side * 0.2, -0.47], 0.05);
  });
}

// A lizard from above, head up, as one outline (units of the icon's size):
// head, body, four short legs, a tail curling right - for drawShedding.
const SHED_LIZARD = [
  [0, -1],
  [0.13, -0.86],
  [0.12, -0.62],
  [0.08, -0.54],
  [0.18, -0.46],
  [0.42, -0.56],
  [0.46, -0.48],
  [0.22, -0.32],
  [0.22, 0.1],
  [0.44, 0.06],
  [0.48, 0.14],
  [0.22, 0.28],
  [0.12, 0.42],
  [0.16, 0.62],
  [0.34, 0.8],
  [0.5, 0.82],
  [0.36, 0.92],
  [0.1, 0.8],
  [-0.02, 0.5],
  [-0.12, 0.42],
  [-0.22, 0.28],
  [-0.48, 0.14],
  [-0.44, 0.06],
  [-0.22, 0.1],
  [-0.22, -0.32],
  [-0.46, -0.48],
  [-0.42, -0.56],
  [-0.18, -0.46],
  [-0.08, -0.54],
  [-0.12, -0.62],
  [-0.13, -0.86],
];

// Shedding: a lizard stepping out of its old skin - the skin left behind,
// down and to the left, a dotted outline of it; the lizard itself solid,
// all in `color`.
export function drawShedding(graphics, radius, color = 0xffffff) {
  const size = radius * 0.76;
  const point = (x, y) => [x * size, y * size];
  const placed = (dx, dy, scale) =>
    SHED_LIZARD.map(([x, y]) => [x * scale + dx, y * scale + dy]);
  // The old skin: a dot every half of each edge.
  const skin = placed(-0.3, 0.24, 0.78);
  skin.forEach(([x1, y1], index) => {
    const [x2, y2] = skin[(index + 1) % skin.length];
    graphics.circle(...point(x1, y1), size * 0.035).fill({ color });
    graphics
      .circle(...point((x1 + x2) / 2, (y1 + y2) / 2), size * 0.035)
      .fill({ color });
  });
  graphics
    .poly(placed(0.22, -0.16, 0.78).flatMap(([x, y]) => point(x, y)))
    .fill({ color });
}

// Reduction (a service token, see SERVICE_TOKENS): a strand of DNA - two
// strands winding round each other, joined by rungs - its lower half rubbed
// out to dots, an eraser at the end of it: a feature taken off, all in
// `color`.
export function drawReduction(graphics, radius, color = 0xffffff) {
  const size = radius * 0.8;
  const point = (x, y) => [x * size, y * size];
  const centerX = -0.2;
  const top = -0.9;
  const bottom = 0.9;
  const middle = 0.05;
  const width = 0.34;
  const turns = 1.5;
  // Strand `side` (1 or -1) at `t` (0 top .. 1 bottom).
  const strandAt = (side, t) => [
    centerX + side * width * Math.sin(t * turns * Math.PI * 2),
    top + (bottom - top) * t,
  ];
  const middleT = (middle - top) / (bottom - top);
  // The upper half whole: its rungs first, so the strands' lines cover
  // their ends.
  const rungs = 5;
  for (let rung = 1; rung < rungs; rung += 1) {
    const t = (rung / rungs) * middleT;
    const [x1, y] = strandAt(1, t);
    const [x2] = strandAt(-1, t);
    if (Math.abs(x1 - x2) < 0.12) continue;
    graphics
      .moveTo(...point(x1, y))
      .lineTo(...point(x2, y))
      .stroke({ width: size * 0.07, color, cap: "round" });
  }
  const samples = 20;
  [1, -1].forEach((side) => {
    graphics.moveTo(...point(...strandAt(side, 0)));
    for (let i = 1; i <= samples; i += 1) {
      graphics.lineTo(...point(...strandAt(side, (i / samples) * middleT)));
    }
    graphics.stroke({ width: size * 0.13, color, cap: "round", join: "round" });
    // The lower half rubbed out: dots where the strand was.
    const dots = 7;
    for (let i = 1; i <= dots; i += 1) {
      const t = middleT + ((1 - middleT) * i) / (dots + 1);
      graphics
        .circle(...point(...strandAt(side, t)), size * 0.05)
        .fill({ color });
    }
  });
  // The eraser, tilted, down at the right - a band round it cut out.
  const turn = -0.7;
  const placed = (x, y) => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return point(0.48 + x * cos - y * sin, 0.6 + x * sin + y * cos);
  };
  graphics
    .poly([
      ...placed(-0.22, -0.13),
      ...placed(0.22, -0.13),
      ...placed(0.22, 0.13),
      ...placed(-0.22, 0.13),
    ])
    .fill({ color });
  graphics
    .poly([
      ...placed(-0.07, -0.11),
      ...placed(-0.04, -0.11),
      ...placed(-0.04, 0.11),
      ...placed(-0.07, 0.11),
    ])
    .cut();
}

// A leaf: a pointed oval tilted up to the right, with a midrib and a dark
// outline so it stays readable on green forest as well as on pale sand.
export function drawLeaf(graphics, radius, color = 0x7bd13f) {
  const size = radius * 0.5;
  const tipX = size * 0.7;
  const tipY = -size * 0.7;
  const baseX = -tipX;
  const baseY = -tipY;
  graphics
    .moveTo(baseX, baseY)
    .quadraticCurveTo(-size * 0.9, -size * 0.9, tipX, tipY)
    .quadraticCurveTo(size * 0.9, size * 0.9, baseX, baseY)
    .closePath()
    .fill({ color })
    .stroke({ width: Math.max(1, size * 0.14), color: 0x24521a });
  graphics
    .moveTo(baseX - size * 0.25, baseY + size * 0.25)
    .lineTo(tipX * 0.7, tipY * 0.7)
    .stroke({ width: Math.max(1, size * 0.1), color: 0x24521a, cap: "round" });
}

// A boot, seen from the side, toe to the right: the shaft rising from the
// heel, the foot running forward into a rounded toe cap, a thick sole under
// it all and a cuff band round the top - plain shapes, so it still reads at
// a few pixels across (the steps badge, see StepsBadge).
export function drawBoot(graphics, radius, color = 0xffffff) {
  const size = radius * 0.62;
  const point = (x, y) => [x * size, y * size];
  // The upper: down the back of the shaft to the heel, along the sole to
  // the toe, round the toe cap, back over the instep and up the front of
  // the shaft.
  graphics
    .moveTo(...point(-0.55, -1))
    .lineTo(...point(-0.6, 0.62))
    .lineTo(...point(0.78, 0.62))
    .quadraticCurveTo(...point(1.02, 0.6), ...point(1, 0.3))
    .quadraticCurveTo(...point(0.95, 0.02), ...point(0.45, -0.02))
    .lineTo(...point(0.08, -0.12))
    .lineTo(...point(0.1, -1))
    .closePath()
    .fill({ color });
  // The sole, a little longer than the foot at both ends, with a heel
  // block under the back.
  graphics
    .roundRect(...point(-0.68, 0.62), 1.76 * size, 0.24 * size, 0.08 * size)
    .fill({ color });
  // The cuff: a band a little wider than the shaft round its top.
  graphics
    .roundRect(...point(-0.64, -1.12), 0.84 * size, 0.24 * size, 0.06 * size)
    .fill({ color });
}

// A webbed hand, in units of `size`: the palm at `palm`, five toes fanned
// around `heading` (radians), `reach` long, with skin stretched between
// them nearly up to their pads, dipping in a little toward the palm
// between each two - a full fan, so the webs still show at a token's size.
function drawWebbedHand(graphics, size, color, { palm, heading, reach }) {
  const point = (x, y) => [x * size, y * size];
  const spread = 1.9;
  const toes = [0.72, 0.92, 1, 0.92, 0.72].map((length, i) => {
    const angle = heading - spread / 2 + (spread * i) / 4;
    const along = (share) => [
      palm[0] + Math.cos(angle) * reach * length * share,
      palm[1] + Math.sin(angle) * reach * length * share,
    ];
    return { tip: along(1), web: along(0.85) };
  });
  graphics.moveTo(...point(...palm));
  toes.forEach(({ web }, i) => {
    if (i === 0) {
      graphics.lineTo(...point(...web));
      return;
    }
    const previous = toes[i - 1].web;
    const dip = [0, 1].map(
      (axis) =>
        (previous[axis] + web[axis]) / 2 +
        (palm[axis] - (previous[axis] + web[axis]) / 2) * 0.22,
    );
    graphics.quadraticCurveTo(...point(...dip), ...point(...web));
  });
  graphics.closePath().fill({ color });
  graphics.circle(...point(...palm), size * 0.19).fill({ color });
  toes.forEach(({ tip }) => {
    graphics
      .moveTo(...point(...palm))
      .lineTo(...point(...tip))
      .stroke({ width: size * 0.1, color, cap: "round" });
    graphics.circle(...point(...tip), size * 0.085).fill({ color });
  });
}

// A wavy line across from `from` to `to` (x) at `y`, in units of `size`.
function drawWave(
  graphics,
  size,
  color,
  { y, from, to, amp = 0.08, waves = 2.5, width = 0.12 },
) {
  for (let i = 0; i <= 30; i += 1) {
    const x = from + ((to - from) * i) / 30;
    const waveY =
      y + Math.sin(((x - from) / (to - from)) * Math.PI * 2 * waves) * amp;
    if (i === 0) graphics.moveTo(x * size, waveY * size);
    else graphics.lineTo(x * size, waveY * size);
  }
  graphics.stroke({ width: size * width, color, cap: "round", join: "round" });
}

// A straight stroke between two points, in units of `size`.
function drawLine(graphics, size, color, from, to, width) {
  graphics
    .moveTo(from[0] * size, from[1] * size)
    .lineTo(to[0] * size, to[1] * size)
    .stroke({ width: size * width, color, cap: "round" });
}

// A leafhopper (Cicadellidae) seen from above, head up: a slim wedge of
// folded wings with red stripes, a yellow head with dark eyes, short legs
// and antennae. Drawn like a sticker - dark outlines over a pale halo - so
// it stands out on every terrain, from light shallows and sand to dark
// forest and deep sea.
export function drawLeafhopper(graphics, radius) {
  const size = radius * 0.5;
  // Coordinates below are in units of size, -1..1 from tail to head;
  // squeezed across to the slim build of a leafhopper.
  const at = (x, y) => [x * size * 0.78, y * size];
  const ink = 0x1b1b26;
  const halo = { color: 0xfff8e6, alpha: 0.9 };
  const round = { cap: "round", join: "round" };

  const traceLimbs = (g) => {
    [
      [-0.15, -0.85, -0.36, -1.08], // antennae
      [-0.3, -0.22, -0.66, -0.36], // legs, front to back
      [-0.32, 0.02, -0.7, 0.06],
      [-0.3, 0.26, -0.66, 0.5],
    ].forEach(([x1, y1, x2, y2]) => {
      g.moveTo(...at(x1, y1)).lineTo(...at(x2, y2));
      g.moveTo(...at(-x1, y1)).lineTo(...at(-x2, y2));
    });
    return g;
  };
  const traceWings = (g) =>
    g
      .moveTo(...at(-0.48, -0.32))
      .bezierCurveTo(...at(-0.52, 0.3), ...at(-0.3, 0.8), ...at(0, 1))
      .bezierCurveTo(...at(0.3, 0.8), ...at(0.52, 0.3), ...at(0.48, -0.32))
      .closePath();
  const traceHead = (g) =>
    g
      .moveTo(...at(-0.48, -0.32))
      .lineTo(...at(-0.48, -0.55))
      .bezierCurveTo(...at(-0.3, -0.92), ...at(0.3, -0.92), ...at(0.48, -0.55))
      .lineTo(...at(0.48, -0.32))
      .closePath();

  // The halo: everything traced once more, wide and pale, underneath.
  traceLimbs(graphics).stroke({ width: size * 0.34, ...halo, ...round });
  traceWings(graphics)
    .fill(halo)
    .stroke({ width: size * 0.4, ...halo, ...round });
  traceHead(graphics)
    .fill(halo)
    .stroke({ width: size * 0.4, ...halo, ...round });

  traceLimbs(graphics).stroke({ width: size * 0.1, color: ink, ...round });
  traceWings(graphics).fill({ color: 0x2aa7c9 });
  // Two red stripes across each wing, mirrored.
  [
    [-0.1, -0.2, -0.46, 0.12, -0.47, 0.3, -0.08, -0.04],
    [-0.06, 0.34, -0.36, 0.62, -0.28, 0.72, -0.04, 0.5],
  ].forEach((stripe) => {
    [1, -1].forEach((side) => {
      const points = [];
      for (let index = 0; index < stripe.length; index += 2) {
        points.push(...at(stripe[index] * side, stripe[index + 1]));
      }
      graphics.poly(points).fill({ color: 0xe8343a });
    });
  });
  graphics
    .moveTo(...at(0, -0.32))
    .lineTo(...at(0, 1))
    .stroke({ width: Math.max(1, size * 0.07), color: ink });
  traceWings(graphics).stroke({
    width: Math.max(1, size * 0.1),
    color: ink,
    ...round,
  });
  traceHead(graphics)
    .fill({ color: 0xf5d33a })
    .stroke({ width: Math.max(1, size * 0.1), color: ink, ...round });
  [-1, 1].forEach((side) => {
    graphics
      .ellipse(...at(0.37 * side, -0.6), size * 0.13 * 0.78, size * 0.11)
      .fill({ color: ink });
  });
}

// A deer tick (Ixodes) seen from above, mouthparts up: a red-orange body
// with a black shield (scutum) over its front, a black head, eight bent
// black legs. With `halo` drawn like the leafhopper - a pale sticker edge
// so it stands out on any terrain; without, for one sitting on a lizard.
export function drawTick(graphics, radius, { halo = true } = {}) {
  const size = radius * 0.5;
  const at = (x, y) => [x * size, y * size];
  const ink = 0x1b1b26;
  const round = { cap: "round", join: "round" };
  // Each leg: where it leaves the body, its knee, its foot - right side.
  const legs = [
    [0.28, -0.3, 0.6, -0.52, 0.7, -0.86],
    [0.33, -0.12, 0.76, -0.24, 0.93, -0.52],
    [0.34, 0.08, 0.8, 0.14, 0.97, 0.4],
    [0.3, 0.3, 0.64, 0.5, 0.74, 0.86],
  ];
  const traceLegs = (g) => {
    legs.forEach(([x1, y1, x2, y2, x3, y3]) => {
      [1, -1].forEach((side) => {
        g.moveTo(...at(x1 * side, y1))
          .lineTo(...at(x2 * side, y2))
          .lineTo(...at(x3 * side, y3));
      });
    });
    return g;
  };
  const traceHead = (g) =>
    g
      .moveTo(...at(-0.12, -0.42))
      .lineTo(...at(-0.09, -0.72))
      .lineTo(...at(0.09, -0.72))
      .lineTo(...at(0.12, -0.42))
      .closePath();
  const traceBody = (g) => g.ellipse(...at(0, 0.12), 0.4 * size, 0.54 * size);

  if (halo) {
    const pale = { color: 0xfff8e6, alpha: 0.92 };
    traceLegs(graphics).stroke({ width: size * 0.36, ...pale, ...round });
    traceBody(graphics)
      .fill(pale)
      .stroke({ width: size * 0.36, ...pale, ...round });
    traceHead(graphics)
      .fill(pale)
      .stroke({ width: size * 0.36, ...pale, ...round });
  }
  traceLegs(graphics).stroke({
    width: Math.max(1, size * 0.1),
    color: ink,
    ...round,
  });
  traceHead(graphics).fill({ color: ink });
  traceBody(graphics)
    .fill({ color: 0xd2452b })
    .stroke({ width: Math.max(1, size * 0.1), color: ink });
  graphics
    .moveTo(...at(-0.34, -0.2))
    .quadraticCurveTo(...at(-0.3, 0.12), ...at(0, 0.16))
    .quadraticCurveTo(...at(0.3, 0.12), ...at(0.34, -0.2))
    .quadraticCurveTo(...at(0.2, -0.44), ...at(0, -0.44))
    .quadraticCurveTo(...at(-0.2, -0.44), ...at(-0.34, -0.2))
    .closePath()
    .fill({ color: ink });
  graphics
    .ellipse(...at(-0.12, -0.22), 0.07 * size, 0.05 * size)
    .fill({ color: 0xffffff, alpha: 0.4 });
}

// The tick in one color, for carving into a stone token (see the lizard
// property screen): its legs and head solid, its body an outline with the
// shield filled in.
export function drawTickGlyph(graphics, radius, color = 0xffffff) {
  const size = radius * 0.5;
  const at = (x, y) => [x * size, y * size];
  const round = { cap: "round", join: "round" };
  [
    [0.28, -0.3, 0.6, -0.52, 0.7, -0.86],
    [0.33, -0.12, 0.76, -0.24, 0.93, -0.52],
    [0.34, 0.08, 0.8, 0.14, 0.97, 0.4],
    [0.3, 0.3, 0.64, 0.5, 0.74, 0.86],
  ].forEach(([x1, y1, x2, y2, x3, y3]) => {
    [1, -1].forEach((side) => {
      graphics
        .moveTo(...at(x1 * side, y1))
        .lineTo(...at(x2 * side, y2))
        .lineTo(...at(x3 * side, y3));
    });
  });
  graphics.stroke({ width: size * 0.1, color, ...round });
  graphics
    .moveTo(...at(-0.12, -0.42))
    .lineTo(...at(-0.09, -0.72))
    .lineTo(...at(0.09, -0.72))
    .lineTo(...at(0.12, -0.42))
    .closePath()
    .fill({ color });
  graphics
    .ellipse(...at(0, 0.12), 0.4 * size, 0.54 * size)
    .stroke({ width: size * 0.1, color });
  graphics
    .moveTo(...at(-0.34, -0.2))
    .quadraticCurveTo(...at(-0.3, 0.12), ...at(0, 0.16))
    .quadraticCurveTo(...at(0.3, 0.12), ...at(0.34, -0.2))
    .quadraticCurveTo(...at(0.2, -0.44), ...at(0, -0.44))
    .quadraticCurveTo(...at(-0.2, -0.44), ...at(-0.34, -0.2))
    .closePath()
    .fill({ color });
}
