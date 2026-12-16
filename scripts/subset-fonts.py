#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools[woff]==4.69.1"]
# ///
"""Cuts Geist and Geist Mono down to what the app (web/) and the landing (apps/site/) draw.

Each font becomes two files: a core that is preloaded, and the rest, behind unicode-range, which the
browser only fetches when a character needs it. Run it again after changing UI text in a language
with new letters, a font weight, or an OpenType feature: `scripts/subset-fonts.py`. Letters missing
from the core still draw right, from the second file; they only cost its download.

The sources in scripts/fonts/ are whole: 1.900 is Vercel's release, which the app ships; 1.800 and
1.701 are the versions on Google Fonts, which the landing has always used.
"""

import io
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts/fonts"

ASCII = set(range(0x20, 0x7F))
LATIN1 = set(range(0xA0, 0x100))
# Punctuation that agents write all the time, and the UI's own symbols.
PUNCT = {ord(c) for c in "–—‘’“”•…→↑−≈"}

# The app shows whatever the agents write. Two letters only kern when they come from the same file, and
# an accent only lands on its letter then, so what mixes with ASCII inside a word stays with it:
# the combining accents (macOS file names are full of them), the fraction slash and, in the sans,
# which kerns, the letters of Polish, Czech, Turkish... The two separators draw nothing.
MIXES = set(range(0x300, 0x370)) | {0x2044, 0x2028, 0x2029}
LATIN_A = set(range(0x100, 0x180))

# The landing's characters that are not ASCII (both languages). → is not here on purpose: Google's
# files never had it, so it has always come from the fallback font.
LANDING = {ord(c) for c in "·Éáãçéêíóôõàú“”… "}

# What Google Fonts serves for these families (its subsets' unicode-range, merged). The landing keeps
# to it, or characters that have always come from the fallback would change face.
LATIN = "0-FF,131,152-153,2BB-2BC,2C6,2DA,2DC,304,308,329,2000-206F,20AC,2122,2191,2193,2212,2215,FEFF,FFFD"
LATIN_EXT = "100-2BA,2BD-2C5,2C7-2CC,2CE-2D7,2DD-2FF,304,308,329,1D00-1DBF,1E00-1E9F,1EF2-1EFF,2020,20A0-20AB,20AD-20C4,2113,2C60-2C7F,A720-A7FF"
VIETNAMESE = "102-103,110-111,128-129,168-169,1A0-1A1,1AF-1B0,300-301,303-304,308-309,323,329,1EA0-1EF9,20AB"
CYRILLIC = "301,400-45F,490-491,4B0-4B1,2116,460-52F,1C80-1C8A,20B4,2DE0-2DFF,A640-A69F,FE2E-FE2F"
BOX = "2000-2001,2004-2008,200A,23B8-23BD,2500-259F"


def ranges(spec: str) -> set[int]:
    out: set[int] = set()
    for part in spec.split(","):
        lo, _, hi = part.partition("-")
        out |= set(range(int(lo, 16), int(hi or lo, 16) + 1))
    return out


def css_range(chars: set[int]) -> str:
    runs: list[list[int]] = []
    for c in sorted(chars):
        if runs and c == runs[-1][1] + 1:
            runs[-1][1] = c
        else:
            runs.append([c, c])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in runs)


# What text gets without asking, plus tabular-nums where the CSS asks. Everything else in the fonts
# (stylistic sets, small figures, case forms, discretionary ligatures) has no rule that turns it on.
DEFAULT = ["ccmp", "locl", "mark", "mkmk", "kern", "liga", "frac", "numr", "dnom"]


def cut(source: str, out: Path, weights: tuple[int, int] | int, chars: set[int], features: list[str]) -> set[int]:
    font = TTFont(SRC / source)
    chars = chars & set(font.getBestCmap())
    font = instantiateVariableFont(font, {"wght": weights})
    buf = io.BytesIO()
    font.save(buf)
    buf.seek(0)
    opt = subset.Options()
    opt.layout_features = features
    opt.flavor = "woff2"
    opt.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # 13 and 14: the OFL travels with the file
    opt.notdef_outline = True
    font = subset.load_font(buf, opt)
    s = subset.Subsetter(opt)
    s.populate(unicodes=chars)
    s.subset(font)
    subset.save_font(font, out, opt)
    print(f"{out.relative_to(ROOT)}  {out.stat().st_size:>6} bytes  {len(chars)} characters")
    return chars


def pair(source, stem: Path, weights, core, whole, features):
    """The two files, and their unicode-ranges: together, exactly the characters of `whole`."""
    have = set(TTFont(SRC / source).getBestCmap()) & whole
    a = cut(source, stem.with_name(stem.name + "-core.woff2"), weights, core & have, features)
    b = cut(source, stem.with_name(stem.name + "-extended.woff2"), weights, have - core, features)
    return css_range(a), css_range(b)


def put(path: Path, marks: dict[str, str]):
    """Writes each range between its markers, so the CSS can't drift from the files."""
    text = path.read_text()
    for name, value in marks.items():
        text, n = re.subn(rf"(/\* {name} \*/)[^;\n\"]*", lambda m: f"{m[1]} {value}", text)
        assert n == 1, f"{path}: marker {name}"
    path.write_text(text)


everything = set(range(0x110000))
app = ROOT / "web/public/fonts"
# 400 to 900: a bold word in a markdown heading (600) is `bolder`, which is 900.
sans = pair("geist-1.900.woff2", app / "Geist", (400, 900), ASCII | LATIN1 | PUNCT | MIXES | LATIN_A, everything, [*DEFAULT, "tnum"])
mono = pair("geist-mono-1.900.woff2", app / "GeistMono", (400, 900), ASCII | LATIN1 | PUNCT | MIXES, everything, DEFAULT)
put(ROOT / "web/src/styles/fonts.css", {"sans-core": sans[0], "sans-extended": sans[1], "mono-core": mono[0], "mono-extended": mono[1]})

site = ROOT / "apps/site/src/fonts"
google = ranges(LATIN) | ranges(LATIN_EXT) | ranges(VIETNAMESE) | ranges(CYRILLIC)
no_frac = [f for f in DEFAULT if f not in ("frac", "numr", "dnom")]
# 400, 500 and 600 are the only weights there, but ending the axis at 600 rounds the outlines in between
# and moves pixels; 900 is a drawn master, so that cut is exact. Its code is all 400: no axis at all.
sans = pair("geist-1.800.woff2", site / "Geist", (400, 900), ASCII | LANDING, google, [*no_frac, "tnum"])
mono = pair("geist-mono-1.701.woff2", site / "GeistMono", 400, ASCII | LANDING, google | ranges(BOX), no_frac)
for name, value in {"sans-core": sans[0], "sans-extended": sans[1], "mono-core": mono[0], "mono-extended": mono[1]}.items():
    f = site / "index.ts"
    text, n = re.subn(rf'(value:\s*)"[^"]*"(,\s*\}},\s*\], // {name}\n)', lambda m: f'{m[1]}"{value}"{m[2]}', f.read_text())
    assert n == 1, name
    f.write_text(text)
