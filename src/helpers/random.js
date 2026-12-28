// Small seeded PRNG (mulberry32): the same seed always gives the same
// sequence of numbers in [0, 1). random.getState() is where it has got to -
// createRandom(thatState) goes on from there (see MapScenario's save).
export const createRandom = (seed) => {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  random.getState = () => state;
  return random;
};
