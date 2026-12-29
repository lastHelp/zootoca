import { FEATURES } from "../class/lizard.js";
import { SERVICE_TOKENS } from "../settings.js";

// Packing helpers for saved parts (see core/memento.js).

// One letter per feature, by FEATURES' order - add new features at its end
// (or bump SAVE_VERSION), or older saves read the wrong ones.
const FEATURE_LIST = Object.values(FEATURES);
const CODE_BASE = 97; // "a"

// A service token (see SERVICE_TOKENS) - a token's, a stone's piece - has
// a letter of its own (`code`, upper case), apart from the features'.
const SERVICE_LIST = Object.values(SERVICE_TOKENS);

export const featureCode = (feature) =>
  feature.code ??
  String.fromCharCode(CODE_BASE + FEATURE_LIST.indexOf(feature));

export const featureOfCode = (code) =>
  SERVICE_LIST.find((service) => service.code === code) ??
  FEATURE_LIST[code.charCodeAt(0) - CODE_BASE] ??
  null;

export const packFeatures = (features) => features.map(featureCode).join("");

export const unpackFeatures = (codes = "") =>
  [...codes].map(featureOfCode).filter(Boolean);

export const packFeatureIds = (ids) =>
  packFeatures(ids.map((id) => FEATURE_LIST.find((f) => f.id === id)));

export const unpackFeatureIds = (codes) =>
  unpackFeatures(codes).map((feature) => feature.id);

// A set of indices out of `count` (e.g. the tiles seen) as a bitmap in
// base64 - one character per 6 tiles.
export const packBits = (has, count) => {
  const bytes = new Uint8Array(Math.ceil(count / 8));
  for (let i = 0; i < count; i += 1) {
    if (has(i)) bytes[i >> 3] |= 1 << (i & 7);
  }
  // "A" is six zero bits - the unseen tiles at the end take no room.
  return btoa(String.fromCharCode(...bytes)).replace(/=*$/, "").replace(/A+$/, "");
};

export const unpackBits = (packed = "") => {
  // Back to whole base64 quads - the missing ones were zeros.
  const bytes = atob(packed.padEnd(Math.ceil(packed.length / 4) * 4, "A"));
  const indices = [];
  for (let i = 0; i < bytes.length * 8; i += 1) {
    if (bytes.charCodeAt(i >> 3) & (1 << (i & 7))) indices.push(i);
  }
  return indices;
};

// Only the entries of `values` that differ from `base`, flat: [gap, value,
// gap, value, ...] - each gap is how many indices on from the last one, so
// the numbers stay small.
export const packDiff = (values, base, same = (a, b) => a === b) => {
  const packed = [];
  let last = -1;
  values.forEach((value, index) => {
    if (same(value, base[index])) return;
    packed.push(index - last, value);
    last = index;
  });
  return packed;
};

// packDiff back: calls apply(index, value) for each entry.
export const unpackDiff = (packed = [], apply) => {
  let index = -1;
  for (let i = 0; i < packed.length; i += 2) {
    index += packed[i];
    apply(index, packed[i + 1]);
  }
};

// Drops trailing zeros/falsy defaults off a packed record.
export const trimTail = (record) => {
  let end = record.length;
  while (end > 0 && !record[end - 1]) end -= 1;
  return record.slice(0, end);
};
