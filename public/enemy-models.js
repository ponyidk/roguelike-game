function createEnemyModel(type, simplified = false) {
  const vertices = [], faces = [];

  function ellipsoid(x, y, z, rx, ry, rz, color, options = {}) {
    const segments = simplified ? (options.detail ? 4 : 6) : (options.detail ? 6 : 8);
    const bands = simplified ? (options.detail ? 2 : 3) : (options.detail ? 3 : 4);
    const start = vertices.length;
    for (let band = 0; band <= bands; band++) {
      const latitude = -Math.PI / 2 + Math.PI * band / bands;
      for (let segment = 0; segment < segments; segment++) {
        const longitude = Math.PI * 2 * segment / segments;
        vertices.push({
          x: x + rx * Math.cos(latitude) * Math.cos(longitude),
          y: y + ry * Math.cos(latitude) * Math.sin(longitude),
          z: z + rz * Math.sin(latitude),
          part: options.part || ""
        });
      }
    }
    for (let band = 0; band < bands; band++) for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      const a = start + band * segments + segment, b = start + band * segments + next;
      const c = start + (band + 1) * segments + next, d = start + (band + 1) * segments + segment;
      const indices = band === 0 ? [a, c, d] : band === bands - 1 ? [a, b, c] : [a, b, c, d];
      const p = vertices[indices[0]], q = vertices[indices[1]], r = vertices[indices[2]];
      const u = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
      const v = { x: r.x - p.x, y: r.y - p.y, z: r.z - p.z };
      const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
      const length = Math.hypot(normal.x, normal.y, normal.z);
      normal.x /= length; normal.y /= length; normal.z /= length;
      const light = Math.max(0, normal.x * -0.35 + normal.y * 0.45 + normal.z * 0.82);
      const brightness = 0.68 + light * 0.38;
      const channels = color.match(/\w\w/g).map(channel => Math.min(255, Math.round(parseInt(channel, 16) * brightness)));
      const litColor = `rgb(${channels.join(",")})`;
      faces.push({ indices, normal, color: litColor, detail: !!options.detail });
    }
  }

  const palettes = {
    sprout: { body: "8ccd76", light: "b5e394", dark: "578e55", accent: "f4b4c5" },
    cloud: { body: "9ccbe8", light: "d3eff5", dark: "6e9fc9", accent: "f6c2d5" },
    brute: { body: "b882c2", light: "ddb4df", dark: "855696", accent: "f2d89f" },
    miniboss: { body: "e09a63", light: "ffe0a2", dark: "a15d49", accent: "fff0ae" },
    boss: { body: "c78b51", light: "e5b878", dark: "744237", accent: "f5d9b1" }
  };
  const palette = palettes[type];
  if (!palette) throw new Error(`Unknown enemy type: ${type}`);

  if (type === "boss") {
    ellipsoid(-0.2, 0, 0.1, 0.13, 0.15, 0.1, palette.dark, { part: "left" });
    ellipsoid(0.2, 0, 0.1, 0.13, 0.15, 0.1, palette.dark, { part: "right" });
    ellipsoid(-0.4, 0, 0.43, 0.12, 0.13, 0.16, palette.body, { part: "right" });
    ellipsoid(0.4, 0, 0.43, 0.12, 0.13, 0.16, palette.body, { part: "left" });
    ellipsoid(0, 0, 0.53, 0.43, 0.14, 0.43, palette.body);
    for (const [x, z] of [[-0.22, 0.72], [0, 0.82], [0.23, 0.72], [-0.25, 0.4], [0.25, 0.4], [0, 0.26]]) {
      const front = 0.14 * Math.sqrt(1 - (x / 0.43) ** 2 - ((z - 0.53) / 0.43) ** 2);
      ellipsoid(x, front, z, 0.045, 0.025, 0.045, palette.dark, { detail: true });
    }
    for (const x of [-0.13, 0.13]) {
      ellipsoid(x, 0.135, 0.58, 0.065, 0.027, 0.075, palette.accent, { detail: true });
      ellipsoid(x, 0.161, 0.58, 0.031, 0.018, 0.044, "392735", { detail: true });
      ellipsoid(x - 0.009, 0.179, 0.6, 0.011, 0.008, 0.014, "ffffff", { detail: true });
    }
    ellipsoid(0, 0.145, 0.43, 0.09, 0.02, 0.025, palette.dark, { detail: true });
  } else {
    ellipsoid(-0.16, 0.02, 0.1, 0.12, 0.15, 0.1, palette.dark, { part: "left" });
    ellipsoid(0.16, 0.02, 0.1, 0.12, 0.15, 0.1, palette.dark, { part: "right" });
    ellipsoid(-0.29, 0, 0.4, 0.1, 0.12, 0.16, palette.body, { part: "right" });
    ellipsoid(0.29, 0, 0.4, 0.1, 0.12, 0.16, palette.body, { part: "left" });
    ellipsoid(0, 0, 0.39, 0.29, 0.23, 0.32, palette.body);
    ellipsoid(0, 0.19, 0.36, 0.17, 0.06, 0.17, palette.light, { detail: true });
    ellipsoid(0, 0.02, 0.67, 0.28, 0.24, 0.24, palette.body);
    if (type === "sprout") {
      ellipsoid(-0.11, 0, 0.91, 0.15, 0.08, 0.09, palette.dark);
      ellipsoid(0.1, 0.01, 0.95, 0.1, 0.07, 0.12, palette.light);
    } else if (type === "cloud") {
      ellipsoid(-0.19, -0.01, 0.82, 0.13, 0.13, 0.13, palette.light);
      ellipsoid(0.02, -0.02, 0.9, 0.15, 0.13, 0.12, palette.light);
      ellipsoid(0.2, -0.01, 0.82, 0.12, 0.12, 0.12, palette.light);
    } else {
      ellipsoid(-0.2, 0, 0.91, 0.07, 0.07, 0.17, palette.accent);
      ellipsoid(0.2, 0, 0.91, 0.07, 0.07, 0.17, palette.accent);
    }
    for (const x of [-0.12, 0.12]) {
      ellipsoid(x, 0.235, 0.69, 0.061, 0.035, 0.075, "fff4ea", { detail: true });
      ellipsoid(x, 0.269, 0.69, 0.033, 0.021, 0.052, "49354e", { detail: true });
      ellipsoid(x - 0.01, 0.29, 0.713, 0.012, 0.009, 0.015, "ffffff", { detail: true });
      ellipsoid(x * 1.5, 0.22, 0.58, 0.045, 0.018, 0.024, palette.accent, { detail: true });
    }
    ellipsoid(0, 0.264, 0.6, 0.043, 0.018, 0.018, "79556b", { detail: true });
  }
  return { vertices, faces };
}

if (typeof module !== "undefined") module.exports = { createEnemyModel };
