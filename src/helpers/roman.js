const NUMERALS = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

// `value` (a whole number, 1 and up) in Roman numerals: 4 -> "IV".
export function toRoman(value) {
  let rest = Math.max(1, Math.floor(value));
  let result = "";
  NUMERALS.forEach(([amount, numeral]) => {
    while (rest >= amount) {
      result += numeral;
      rest -= amount;
    }
  });
  return result;
}
