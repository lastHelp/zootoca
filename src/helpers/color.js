// Colors as 0xRRGGBB numbers, so they can be blended channel by channel.

export const mixColors = (from, to, t) => {
  const mixChannel = (shift) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * t) << shift;
  };
  return mixChannel(16) | mixChannel(8) | mixChannel(0);
};

// The gray of the same brightness (0.299 R + 0.587 G + 0.114 B).
export const toGrayscale = (color) => {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  return (gray << 16) | (gray << 8) | gray;
};

// Channel by channel, as a tint does: white leaves a color as it is,
// anything darker darkens it.
export const multiplyColors = (first, second) => {
  const multiplyChannel = (shift) => {
    const a = (first >> shift) & 0xff;
    const b = (second >> shift) & 0xff;
    return Math.round((a * b) / 255) << shift;
  };
  return multiplyChannel(16) | multiplyChannel(8) | multiplyChannel(0);
};
