function terrainHeight(terrain, x, y) {
  const cellX = Math.floor(x), cellY = Math.floor(y);
  const dx = x - cellX, dy = y - cellY;
  const topLeft = terrain[cellY][cellX];
  const topRight = terrain[cellY][cellX + 1];
  const bottomLeft = terrain[cellY + 1][cellX];
  const bottomRight = terrain[cellY + 1][cellX + 1];
  return dx >= dy
    ? topLeft + dx * (topRight - topLeft) + dy * (bottomRight - topRight)
    : topLeft + dy * (bottomLeft - topLeft) + dx * (bottomRight - bottomLeft);
}

if (typeof module !== "undefined") module.exports = { terrainHeight };
