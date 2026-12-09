// Which seasonal outfit the pet wears on a date (mascot.js draws it). In its own file so
// tests/seasons.test.js can run it under node, without the canvas mascot.js builds on load.
"use strict";

// Easter Sunday (anonymous Gregorian algorithm): Carnival and Holy Week move with it.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(y, month - 1, ((h + l - 7 * m + 114) % 31) + 1);
}

// The outfit for a local date, or null. Checked on every draw, so it changes at midnight with
// the app open.
function outfitFor(now) {
  const y = now.getFullYear(), mo = now.getMonth() + 1, d = now.getDate();
  const today = new Date(y, mo - 1, d);
  const fromEaster = Math.round((today - easter(y)) / 86_400_000);
  if (fromEaster >= -50 && fromEaster <= -46) return "carnival"; // Saturday to Ash Wednesday
  if (fromEaster >= -6 && fromEaster <= 0) return "easter";
  if ((mo === 12 && d === 31) || (mo === 1 && d === 1)) return "newyear";
  if (mo === 12 && d <= 26) return "christmas";
  if (mo === 10 && d >= 25) return "halloween";
  if (mo === 6) return "junina";
  return null;
}

if (typeof module === "object") module.exports = { easter, outfitFor };
