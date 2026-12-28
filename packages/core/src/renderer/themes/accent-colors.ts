/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// =============================================================================
// Accent color guidelines
// =============================================================================
// An accent is not only a background. It replaces `primary` and `blue` of the
// active theme too (see accentKeys of active.injectable.ts), which color links,
// active items and other text on the main background, and the text on the
// accent takes white or dark (#1e2124), whichever reads better (see
// getTextColorOnAccent). An option has to work in both roles, in both theme
// types, as one list serves the dark and the light accent alike.
//
// Status colors
// -------------
// The accent must never read as a status. The status colors of the built-in
// theme are saturated:
//
//     colorError                #ce3933  (dark)   #c1342e  (light)
//     colorSoftError            #e85555  (dark)   #ce1c1c  (light)   (buttonAccentBackground is #e85555 in both)
//     colorWarning              #ff9800  (dark)   #985a00  (light)
//     colorSuccess              #43a047  (dark)   #206923  (light)
//     colorOk                   #4caf50  (dark)   #2c772f  (light)
//     golden                    #ffc63d  (also, close to it, badgeBackgroundColor)
//
// None of them is below 35% saturation in HSL. An option whose hue is within
// 15° of the hue of one of them (the reds, oranges, yellows and greens) is
// therefore a muted tone, at 30% saturation or less: it reads as a tint of the
// hue, like the icon color of the same name, rather than as the signal. Its
// lightness then follows from the contrast rules below. The cool options are
// free to be saturated, but keep 15° away from the hue of every status color.
//
// Gray is a neutral option, with a hint of the cool tone of the theme's own
// grays. Like every other option, it differs from the gray backgrounds by its
// lightness, which the contrast rules below guarantee.
//
// Contrast
// --------
// Tests check every option for:
//
//   - the text on the accent: the WCAG AA contrast of 4.5:1 with white or with
//     dark text;
//   - the accent as text on mainBackground of the built-in theme, #1e2124 in
//     dark and #f1f1f1 in light: at least 2:1 in both, and 3:1 (WCAG non-text
//     contrast) in both for the muted options. A tone with white text reaches
//     3:1 on both when its relative luminance is between 0.146 and 0.183, and
//     one with dark text between 0.244 and 0.259.
//
// Keep enough hue, lightness or saturation distance from the other options
// that the swatches stay easy to tell apart in the picker, and give an option
// that matches an icon color (components/avatar/icon-colors.ts) the name and
// the hue of that icon color, so that a cluster's icon and accent can match.
// =============================================================================

export interface AccentColorOption {
  value: string;
  label: string;
}

/**
 * The accents offered in the preferences and in the settings of a cluster, in the order of the
 * hues of the icon colors, from red to pink, and gray last.
 */
export const accentColorOptions: AccentColorOption[] = [
  { value: "#a55a5a", label: "Red" },
  { value: "#926b4f", label: "Orange" },
  { value: "#777341", label: "Olive" },
  { value: "#4d8051", label: "Green" },
  { value: "#00a7a0", label: "Teal" },
  { value: "#00bcd4", label: "Cyan" },
  { value: "#29b6f6", label: "Sky" },
  { value: "#2196f3", label: "Blue" },
  { value: "#5c6bc0", label: "Indigo" },
  { value: "#7c4dff", label: "Violet" },
  { value: "#9c27b0", label: "Purple" },
  { value: "#b39ddb", label: "Lavender" },
  { value: "#d81b60", label: "Pink" },
  { value: "#f06292", label: "Rose" },
  { value: "#6c757d", label: "Gray" },
];

const textColorsOnAccent = ["#ffffff", "#1e2124"] as const;

const parseHexColor = (color: string): [number, number, number] | undefined => {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);

  if (!match) {
    return undefined;
  }

  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];

  return [0, 2, 4].map((offset) => Number.parseInt(digits.slice(offset, offset + 2), 16)) as [number, number, number];
};

const getRelativeLuminance = ([red, green, blue]: [number, number, number]) => {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * The contrast ratio of two hex colors, as WCAG defines it, or `undefined` when either is not a
 * `#rgb` or `#rrggbb` color.
 */
export const getContrastRatio = (first: string, second: string): number | undefined => {
  const firstRgb = parseHexColor(first);
  const secondRgb = parseHexColor(second);

  if (!firstRgb || !secondRgb) {
    return undefined;
  }

  const [lighter, darker] = [getRelativeLuminance(firstRgb), getRelativeLuminance(secondRgb)].sort((a, b) => b - a);

  return (lighter + 0.05) / (darker + 0.05);
};

/**
 * White or dark text, whichever contrasts better with the accent. Falls back to white for a value
 * that is not a hex color, such as one edited by hand in the preferences file.
 */
export const getTextColorOnAccent = (accentColor: string): string => {
  const [white, dark] = textColorsOnAccent;
  const onWhite = getContrastRatio(accentColor, white);
  const onDark = getContrastRatio(accentColor, dark);

  if (onWhite === undefined || onDark === undefined) {
    return white;
  }

  return onDark > onWhite ? dark : white;
};
