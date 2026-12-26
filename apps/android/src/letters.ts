import type { Measure } from "./shared";

// Widths of the letters from space to ~, in hundredths of their size, from the
// app's own font files. A drawing cannot ask how wide its text will be.
const figure = [
  19, 32, 40, 59, 53, 74, 60, 24, 33, 33, 42, 54, 26, 29, 26, 33, 57, 38, 49,
  49, 52, 51, 51, 45, 51, 51, 26, 26, 54, 54, 54, 49, 79, 58, 56, 59, 62, 51,
  47, 65, 63, 28, 50, 59, 47, 82, 63, 66, 55, 66, 57, 51, 48, 59, 57, 86, 59,
  56, 50, 37, 35, 37, 46, 48, 38, 52, 56, 49, 56, 51, 33, 56, 54, 26, 26, 52,
  25, 82, 54, 54, 56, 56, 38, 44, 36, 54, 49, 71, 48, 48, 43, 36, 29, 36, 54,
];
const text = [
  22, 35, 39, 66, 61, 85, 68, 23, 35, 35, 45, 58, 27, 34, 27, 36, 66, 41, 55,
  56, 61, 58, 58, 51, 58, 58, 27, 27, 58, 58, 58, 53, 89, 69, 63, 73, 72, 58,
  55, 79, 73, 29, 56, 67, 54, 92, 73, 82, 61, 82, 63, 58, 57, 68, 67, 98, 68,
  65, 59, 40, 38, 40, 50, 56, 45, 58, 63, 56, 63, 58, 39, 63, 60, 26, 26, 56,
  26, 93, 60, 61, 63, 63, 42, 50, 40, 60, 55, 80, 53, 55, 50, 40, 29, 40, 58,
];
// Letters of other scripts count as full squares and their vowel signs as less,
// so their text can turn out smaller but never too wide.
export const measure: Measure = (value, px, family) => {
  const widths = family === "figure" ? figure : text;
  let sum = 0;
  for (const letter of value.normalize("NFC"))
    sum += /\p{Mn}/u.test(letter)
      ? 0
      : /\p{M}/u.test(letter)
        ? 60
        : // An accent does not make a letter wider.
          (widths[letter.normalize("NFD").codePointAt(0)! - 32] ?? 100);
  return (sum * px) / 100;
};
