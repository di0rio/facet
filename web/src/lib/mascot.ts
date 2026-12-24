// Pixel mascot that sits on the composer's top edge, after prism's companions: canvas pixel art,
// a discrete clock, states tied to what the agent is doing, drag and drop. One pet per agent.
// Claude's is Clawd, from the grid inside the `claude` binary; Codex's follows OpenAI's pet; the
// others have no official mascot and are Facet's own. Sprites are layers (body, legs, eyes, arms,
// props), so every state comes out of one drawing per pet. One per pane: createMascot() per
// composer, destroy() when the pane closes.
import { outfitFor } from "./seasons";

export type Mascot = ReturnType<typeof createMascot>;

// Sprite format: rows of text, one char per cell, "." is empty; `pal` maps chars to colours.
type Rows = string[];
type XY = [number, number];
/** A sprite cell: position and palette char. */
type Cell = [number, number, string];
/** A drawn pixel: position, colour (undefined: skipped), alpha. */
type Px = [number, number, string | undefined, number, boolean?];
type Pet = {
  pal: Record<string, string>;
  body: Rows;
  legs: (string | Rows)[];
  eyes: XY[];
  eye: string;
  shut: string;
  /** Colour behind the pupils of a pet with big eyes; closed or happy, they are only lines. */
  iris?: string;
  arms?: { down: XY[]; up: XY[]; c: string };
  book: number;
  bookX?: number;
  /** The row where the head starts, when ears or a tuft stand over it: hats sit there. */
  crown?: number;
  float?: boolean;
  decor?: (t: number) => Cell[];
  work?: (t: number) => Cell[];
  workProp?: (t: number) => Cell[];
};
type Outfit = { pal: Record<string, string>; sink: number; rows: Rows };
type Fx = { work?: string; burst?: string | null; idle?: { kind: string; start: number } | null; rest?: boolean };

// `px` is CSS pixels per sprite cell (3 like prism). The landing asks for bigger integers so large pets
// are drawn at real size instead of CSS-scaled, which blurs them.
export function createMascot({ px: PX = 3 }: { px?: number } = {}) {
  // 16 columns of pet plus room around it for props (tail, cursor, sparks, "z"s); feet on the
  // canvas's bottom edge, which sits on the composer's.
  const COLS = 26;
  const ROWS = 22;
  const OX = 5;
  const TICK = 100;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  // Shared prop colours.
  const C: Record<string, string> = {
    W: "#F2EFE9",
    L: "#A8A29A",
    K: "#7A746C",
    R: "#FF6B5E",
    B: "#8CCBFF",
    Y: "#FFE3A1",
    G: "#9AA3AE",
    Z: "#F2EFE9",
    A: "#F5B84A",
    N: "#6BD68A",
    P: "#FF7A9C",
  };

  // Small props shared by every pet. Each state has a few of them and one is drawn at random per
  // turn (or per idle moment), so the pet doesn't repeat the same gesture all day.
  const GLYPH = {
    gearA: ["G...G", ".GGG.", ".G.G.", ".GGG.", "G...G"],
    gearB: ["..G..", ".GGG.", "GG.GG", ".GGG.", "..G.."],
    bulbOn: [".AAA.", "AYWYA", "AYWYA", ".AYA.", ".LLL.", ".KKK."],
    bulbOff: [".AAA.", "AYYYA", "AYYYA", ".AYA.", ".LLL.", ".KKK."],
    question: [".WW.", "W..W", "...W", "..W.", "....", "..W."],
    note: ["..W", "..W", "WWW", "WW."],
    check: ["....N", "...NN", "N.NN.", "NNN..", ".N..."],
    cross: ["R...R", ".R.R.", "..R..", ".R.R.", "R...R"],
    heart: [".P.P.", "PPPPP", "PPPPP", ".PPP.", "..P.."],
  };
  const WORK = ["gear", "bulb", "question", "keys"];
  const IDLE = ["look", "stretch", "hop", "wave", "note"];
  const HAPPY = ["sparkle", "check", "confetti"];
  const ERROR = ["angry", "sweat", "cross"];
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

  const PETS: Record<string, Pet> = {
    claude: {
      pal: { c: "#D77757", o: "#0E0E0D" },
      // Official grid from the claude binary; arms live in the arms layer so they can go up.
      body: [
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
        "..cccccccccccc..",
      ],
      legs: [
        ["...c.c....c.c...", "...c.c....c.c..."],
        ["...c.c....c.c...", "..........c.c..."],
        ["...c.c....c.c...", "...c.c.........."],
      ],
      eyes: [
        [4, 2],
        [11, 2],
      ],
      eye: "o",
      shut: "o",
      arms: {
        down: [
          [0, 4],
          [1, 4],
          [0, 5],
          [1, 5],
          [14, 4],
          [15, 4],
          [14, 5],
          [15, 5],
        ],
        up: [
          [0, 1],
          [0, 2],
          [1, 3],
          [1, 4],
          [15, 1],
          [15, 2],
          [14, 3],
          [14, 4],
        ],
        c: "c",
      },
      book: 5,
    },
    codex: {
      pal: {
        b: "#5B7CFA",
        s: "#3D57CC",
        q: "#9AB0FF",
        v: "#131833",
        t: "#BFEFFF",
        e: "#7FE3FF",
        a: "#7FE3FF",
        d: "#2E3D8F",
        p: "#8CA0FF",
      },
      body: [
        "................",
        ".......b........",
        "..bbbbbbbbbbbb..",
        ".bqqbbbbbbbbbbb.",
        ".bvvvvvvvvvvvvb.",
        ".bvvvvvvvvvvvvb.",
        ".bvvvvvvvvvvvvb.",
        ".bvvvvvvvvvvvvb.",
        "..bbbbbbbbbbbb..",
        "....ssssssss....",
        "....bbbbbbbb....",
        "....btbbbbbb....",
        "....bbtbbbbb....",
        "....btbttbbb....",
        "....ssssssss....",
      ],
      legs: ["....ss....ss....", "..........ss....", "....ss.........."],
      eyes: [
        [4, 5],
        [11, 5],
      ],
      eye: "e",
      shut: "e",
      arms: {
        down: [
          [3, 11],
          [3, 12],
          [12, 11],
          [12, 12],
        ],
        up: [
          [3, 9],
          [3, 10],
          [12, 9],
          [12, 10],
        ],
        c: "b",
      },
      book: 10,
      decor: (t) => [[7, 0, t % 12 < 6 ? "a" : "d"]],
      work: (t) =>
        t % 4 < 2
          ? []
          : [
              [7, 13, "b"],
              [8, 13, "b"],
            ],
    },
    gemini: {
      pal: {
        b: "#4285F4",
        q: "#8AB4F8",
        m: "#6F78E8",
        n: "#9B72CB",
        o: "#0E1430",
        w: "#E8F0FE",
        k: "#A8C7FA",
        s: "#5B4BA8",
      },
      body: [
        "................",
        "................",
        "................",
        "....bbbbbbbb....",
        "..bqqbbbbbbbbb..",
        ".bqbbbbbbbbbbbb.",
        ".bbbbbbbbbbbbbb.",
        ".bbbbbbbbbbbbbb.",
        ".mmmmmmmmmmmmmm.",
        ".mmmmmmmmmmmmmm.",
        ".nnnnnnnnnnnnnn.",
      ],
      legs: [".nn.nnn..nnn.nn.", "..nnn..nn..nnn..", "..nnn..nn..nnn.."],
      float: true,
      eyes: [
        [4, 6],
        [11, 6],
      ],
      eye: "o",
      shut: "o",
      arms: {
        down: [
          [0, 8],
          [15, 8],
        ],
        up: [
          [0, 5],
          [0, 6],
          [15, 5],
          [15, 6],
        ],
        c: "m",
      },
      book: 9,
      decor: (t) => {
        const big = t % 10 < 6;
        const star: Cell[] = big
          ? [
              [7, 0, "k"],
              [6, 1, "k"],
              [7, 1, "w"],
              [8, 1, "k"],
              [7, 2, "k"],
            ]
          : [
              [7, 1, "w"],
              [7, 0, "k"],
              [7, 2, "k"],
            ];
        const twin: Cell[] =
          (t + 5) % 10 < 4
            ? [
                [18, 3, "w"],
                [17, 4, "k"],
                [18, 4, "w"],
                [19, 4, "k"],
                [18, 5, "w"],
              ]
            : [[18, 4, "k"]];
        return star.concat(twin);
      },
    },
    // A smoky cat: lit from above so it reads on a dark window, with big eyes and white paws.
    grok: {
      pal: {
        g: "#4A4A58",
        k: "#717184",
        s: "#33333E",
        p: "#F0A0B8",
        w: "#F4F2F0",
        o: "#15151A",
        n: "#F07F9F",
        e: "#C9F26B",
      },
      body: [
        "..k..........k..",
        ".kgk........kgk.",
        ".kpgk......kgpk.",
        ".kppgkkkkkkgppk.",
        ".kggggsggsggggk.",
        "kgggggsggsgggggk",
        "gggggggggggggggg",
        "gggggggggggggggg",
        "gggggggggggggggg",
        "ggggggwnnwgggggg",
        ".ggggwwwwwwgggg.",
        "..ssggwwwwggss..",
        "...ggwwwwwwgg...",
        "...ggwwwwwwgg...",
      ],
      legs: ["...www....www...", "..........www...", "...www.........."],
      eyes: [
        [3, 6],
        [12, 6],
      ],
      eye: "o",
      shut: "w",
      iris: "e",
      crown: 3,
      arms: {
        down: [
          [3, 12],
          [3, 13],
          [12, 12],
          [12, 13],
        ],
        up: [
          [1, 11],
          [2, 12],
          [14, 11],
          [13, 12],
        ],
        c: "k",
      },
      book: 10,
      // The tail: thick, up along its side, the tip swaying.
      decor: (t) => {
        const sway = [0, 0, 1, 1, 1, 0, 0, 0][Math.floor(t / 3) % 8];
        const tail: Cell[] = [];
        const at = (x: number, y: number, c: string) => tail.push([x, y, c], [x + 1, y, c]);
        at(13, 13, "s");
        at(15, 13, "g");
        at(16, 12, "g");
        at(17, 11, "g");
        at(17, 10, "g");
        at(17 + sway, 9, "k");
        at(17 + sway, 8, "w");
        return tail;
      },
    },
    // A mouse, for the pointer: it keeps the arrow it works with.
    cursor: {
      pal: { g: "#F54E00", q: "#FF7B3D", s: "#B83A00", p: "#FFD0B5", n: "#26251E", o: "#14120B", w: "#F7F7F4" },
      body: [
        "..qqq......qqq..",
        ".qqqqq....qqqqq.",
        ".qpppq....qpppq.",
        ".qpppqggggqpppq.",
        ".qqqggggggggqqq.",
        "...gggggggggg...",
        "..gggggggggggg..",
        "..gggggggggggg..",
        "..gpggggggggpg..",
        "..gggwwnnwwggg..",
        "...ggwwwwwwgg...",
        "...sswwwwwwss...",
      ],
      legs: ["....pp....pp....", "..........pp....", "....pp.........."],
      eyes: [
        [5, 6],
        [10, 6],
      ],
      eye: "o",
      shut: "o",
      crown: 4,
      arms: {
        down: [
          [2, 10],
          [13, 10],
        ],
        up: [
          [1, 7],
          [1, 8],
          [14, 7],
          [14, 8],
        ],
        c: "q",
      },
      book: 9,
      decor: (t) => {
        const w = Math.floor(t / 4) % 2;
        return [
          [13, 11, "p"],
          [14, 11, "p"],
          [15, 11, "p"],
          [16, 11, "p"],
          [16, 10, "p"],
          [17, 10, "p"],
          [17 + w, 9, "p"],
          [17 + w, 8, "p"],
        ];
      },
      workProp: (t) => {
        const press = t % 6 < 2 ? 1 : 0;
        const ax = 16 + press,
          ay = 1 + press;
        const arrow = ["w...", "ww..", "wqw.", "wqqw", "ww..", "w..."];
        const cells: Cell[] = [];
        arrow.forEach((r, y) => {
          [...r].forEach((ch, x) => {
            if (ch !== ".") cells.push([ax + x, ay + y, ch]);
          });
        });
        if (press) cells.push([ax - 1, ay - 1, "q"], [ax - 2, ay, "q"], [ax, ay - 2, "q"]);
        return cells;
      },
    },
    // A rubber duck, the one code is explained to. It quacks while it works.
    opencode: {
      pal: { g: "#F7CB4D", q: "#FFE79A", s: "#D9A02B", b: "#F5853B", k: "#B9551C", w: "#FFF3C9", o: "#2A2110" },
      body: [
        "........gg......",
        ".......gg.......",
        "....gggggggg....",
        "...gqqggggggg...",
        "...gqgggggggg...",
        "...gggggggggg...",
        "...gggggggggg...",
        "...ggbbbbbbgg...",
        "...gbbbbbbbbg...",
        "....ggkkkkgg....",
        "..gggggggggggg..",
        ".gggwwwwwwwwggg.",
        ".sggwwwwwwwwggs.",
        "..ssswwwwwwsss..",
      ],
      legs: ["....bbb..bbb....", ".........bbb....", "....bbb........."],
      eyes: [
        [5, 5],
        [10, 5],
      ],
      eye: "o",
      shut: "o",
      crown: 2,
      arms: {
        down: [
          [0, 11],
          [0, 12],
          [15, 11],
          [15, 12],
        ],
        up: [
          [0, 9],
          [0, 10],
          [15, 9],
          [15, 10],
        ],
        c: "g",
      },
      book: 10,
      work: (t) =>
        t % 6 < 3
          ? []
          : [
              [6, 9, "k"],
              [7, 9, "k"],
              [8, 9, "k"],
              [9, 9, "k"],
              [5, 10, "b"],
              [6, 10, "b"],
              [7, 10, "b"],
              [8, 10, "b"],
              [9, 10, "b"],
              [10, 10, "b"],
            ],
    },
  };
  // Seasonal outfits: one drawing each, centred on the top row of whichever pet wears it, so a new
  // outfit doesn't need six versions. `sink` rows overlap the head, so the brim sits on it.
  const OUTFITS: Record<string, Outfit> = {
    christmas: {
      pal: { r: "#D63A3A", d: "#A32525", w: "#F2EFE9" },
      sink: 1,
      rows: ["..........ww", "........rrww", "......rrrd..", "....rrrrrd..", "...rrrrrrrd.", "wwwwwwwwwwww"],
    },
    newyear: {
      pal: { y: "#FFE3A1", g: "#F5C451", b: "#5B7CFA" },
      sink: 0,
      rows: ["..y..", ".yyy.", "..g..", ".gbg.", ".bgb.", "gbgbg"],
    },
    halloween: {
      pal: { k: "#2A2238", o: "#F28C28", h: "#3E3352" },
      sink: 1,
      rows: [
        "........kk..",
        ".......kkk..",
        "......kkh...",
        ".....kkkh...",
        "....kkkkh...",
        "...ooooooo..",
        "kkkkkkkkkkkk",
      ],
    },
    carnival: {
      pal: { p: "#E85DB0", y: "#FFD34D", g: "#4CC38A", b: "#4DA3FF", o: "#F28C28" },
      sink: 0,
      rows: ["p...y...g", "p.b.y.o.g", ".pbyyyog.", "ooooooooo"],
    },
    easter: {
      pal: { w: "#F2EFE9", p: "#F4A7B9" },
      sink: 0,
      rows: [".ww....ww.", ".wp....pw.", ".wp....pw.", ".wp....pw.", ".ww....ww."],
    },
    junina: {
      pal: { s: "#E2B85C", d: "#B98A22", r: "#D63A3A" },
      sink: 1,
      rows: ["....ssss....", "...ssssds...", "...rrrrrr...", "ssssssssssss"],
    },
  };

  let outfitDay = "";
  let outfitNow: string | null = null;
  function outfit() {
    if (document.documentElement.dataset.outfits === "off") return null;
    const now = new Date();
    const day = now.toDateString();
    if (day !== outfitDay) {
      outfitDay = day;
      outfitNow = outfitFor(now);
    }
    return (outfitNow && OUTFITS[outfitNow]) || null;
  }

  // Middle column of the pet's top row: hats and dizzy stars line up on it.
  function headCenter(pet: Pet) {
    const row = pet.body[pet.crown ?? firstRow(pet)];
    return (row.search(/[^.]/) + row.length - 1 - [...row].reverse().join("").search(/[^.]/)) / 2;
  }

  function outfitCells(pet: Pet, o: Outfit, dy: number): Px[] {
    // Between tall ears the head starts lower than the pet does.
    const top = pet.crown ?? firstRow(pet);
    const x0 = Math.round(headCenter(pet) + 0.5 - o.rows[0].length / 2);
    const y0 = top + dy - o.rows.length + o.sink;
    return rowsToCells(o.rows, y0, x0).map((c) => [c[0], c[1], o.pal[c[2]], 1]);
  }

  // Eye shapes, drawn on top of the body at each anchor; side is -1 for the left eye, 1 for the right.
  function eyeCells(kind: string, x: number, y: number, side: number): XY[] {
    switch (kind) {
      case "down":
        return [
          [x, y + 1],
          [x, y + 2],
        ];
      case "shut":
        return side < 0
          ? [
              [x - 1, y + 1],
              [x, y + 1],
            ]
          : [
              [x, y + 1],
              [x + 1, y + 1],
            ];
      case "happy":
        return [
          [x - 1, y + 1],
          [x, y],
          [x + 1, y + 1],
        ];
      case "angry":
        return side < 0
          ? [
              [x - 1, y - 1],
              [x, y],
              [x, y + 1],
            ]
          : [
              [x + 1, y - 1],
              [x, y],
              [x, y + 1],
            ];
      case "wide":
        return [
          [x, y],
          [x, y + 1],
          [x + side, y],
          [x + side, y + 1],
        ];
      default:
        return [
          [x, y],
          [x, y + 1],
        ];
    }
  }

  function rowsToCells(rows: Rows, dy = 0, dx = 0): Cell[] {
    const out: Cell[] = [];
    rows.forEach((r, y) => {
      [...r].forEach((ch, x) => {
        if (ch !== ".") out.push([x + dx, y + dy, ch]);
      });
    });
    return out;
  }

  // Builds one frame: a list of [x, y, colour, alpha] in sprite space plus the whole-sprite offset.
  // `fx` picks the variant of the state: { work, burst, idle: { kind, start } }.
  function frame(pet: Pet, state: string, t: number, seed: number, fx: Fx = {}) {
    const H = pet.body.length;
    const rowsOf = (L: string | Rows) => (Array.isArray(L) ? L : [L]);
    const legH = rowsOf(pet.legs[0]).length;
    let ox = 0,
      oy = 0;
    let eye = "open",
      dx = 0,
      legs = 0,
      arms = "down",
      sit = false;
    const props: Px[] = [];
    const still = reduced.matches;

    const blinkAt = (t + seed * 11) % 41;
    const blink = !still && (blinkAt === 0 || blinkAt === 3);

    const top = firstRow(pet);
    const o = outfit();
    const glyph = (rows: Rows, y: number, x: number, col?: string, a = 1) =>
      rowsToCells(rows, y, x).forEach((c) => {
        props.push([c[0], c[1], C[c[2]] || col, a]);
      });

    if (state === "idle") {
      dx = still ? 0 : [0, 1, 0, -1][Math.floor((t + seed * 17) / 26) % 4];
      if (blink) eye = "shut";
      if (pet.float && !still) legs = Math.floor(t / 4) % 2 ? 1 : 0;
      const k = fx.idle && !still ? t - fx.idle.start : -1;
      if (k >= 0) {
        const kind = fx.idle?.kind;
        if (kind === "look") dx = k < 12 ? -1 : 1;
        else if (kind === "stretch") {
          arms = "up";
          eye = "shut";
          oy = k > 3 && k < 18 ? -1 : 0;
        } else if (kind === "hop") oy = [0, -1, -2, -2, -1, 0, 0, 0][k % 8];
        else if (kind === "wave") {
          arms = k % 4 < 2 ? "up" : "down";
          eye = "happy";
        } else if (kind === "note") {
          eye = "happy";
          for (let i = 0; i < 2; i++) {
            const life = (k + i * 10) % 20;
            glyph(GLYPH.note, top - 1 - Math.floor(life / 3), 16 + Math.floor(life / 7), C.W, 1 - life / 20);
          }
        }
      }
    } else if (state === "reading") {
      eye = blink ? "shut" : "down";
      oy = !still && Math.floor(t / 3) % 2 ? 1 : 0;
      const by = pet.book,
        bx = pet.bookX ?? 4;
      const turn = !still && Math.floor(t / 9) % 2;
      const book = turn ? ["WWWKKWWW", "WLWKKWLW", "WWWKKWWW"] : ["WWWKKWWW", "WLLKKLLW", "WWWKKWWW"];
      rowsToCells(book, by, bx).forEach((c) => {
        props.push([c[0], c[1], C[c[2]], 1, true]);
      });
    } else if (state === "working") {
      dx = 1;
      if (blink) eye = "shut";
      legs = still ? 0 : [1, 0, 2, 0][Math.floor(t / 2) % 4];
      // A pet's own prop (Cursor's arrow) stands in for the gear.
      const kind = fx.work || "gear";
      const tt = still ? 0 : t;
      if (kind === "gear" && pet.workProp)
        props.push(...pet.workProp(tt).map((c): Px => [c[0], c[1], pet.pal[c[2]] || c[2], 1]));
      else if (kind === "gear") glyph(Math.floor(tt / 2) % 2 ? GLYPH.gearB : GLYPH.gearA, 0, 16);
      else if (kind === "bulb") glyph(tt % 6 < 4 ? GLYPH.bulbOn : GLYPH.bulbOff, 0, 16);
      else if (kind === "question") glyph(GLYPH.question, tt % 8 < 4 ? 0 : 1, 16);
      else if (kind === "keys") {
        eye = blink ? "shut" : "down";
        const key = 17 + (Math.floor(tt / 2) % 3);
        glyph(["KKKKK", "KLLLK"], H - 2, 16);
        props.push([key, H - 1, C.W, 1]);
      }
    } else if (state === "happy") {
      eye = "happy";
      arms = "up";
      const k = t % 8;
      oy = still ? 0 : [0, -1, -3, -4, -3, -1, 0, 0][k];
      const kind = fx.burst || "sparkle";
      if (kind === "sparkle") {
        const on = (i: number) => still || (t + i * 3) % 6 < 3;
        [
          [-2, 3],
          [17, 2],
          [-1, 10],
          [18, 9],
        ].forEach(([x, y], i) => {
          if (on(i))
            props.push(
              [x, y, C.Y, 1],
              [x - 1, y, C.Y, 0.7],
              [x + 1, y, C.Y, 0.7],
              [x, y - 1, C.Y, 0.7],
              [x, y + 1, C.Y, 0.7],
            );
          else props.push([x, y, C.Y, 0.8]);
        });
      } else if (kind === "check") glyph(GLYPH.check, top, 16);
      else if (kind === "confetti") {
        const cols = [C.R, C.Y, C.B, C.N, C.P];
        for (let i = 0; i < 10; i++) {
          const fallen = still ? 4 : (t + i * 5) % 14;
          props.push([((i * 7 + 3) % 24) - 4, top - 4 + fallen, cols[i % 5], 1 - fallen / 16]);
        }
      }
    } else if (state === "error") {
      eye = "angry";
      const k = t % 24;
      ox = !still && k < 6 ? [1, -1, 1, -1, 1, 0][k] : 0;
      const kind = fx.burst || "angry";
      if (kind === "angry") {
        [
          [0, 0],
          [0, 1],
          [0, 2],
          [0, 4],
        ].forEach(([x, y]) => {
          props.push([17 + x, top + y - 1, C.R, 1]);
        });
        const sw = !still ? (t % 16) / 16 : 0;
        props.push(
          [-1, pet.eyes[0][1] + Math.floor(sw * 3), C.B, 1 - sw * 0.6],
          [-1, pet.eyes[0][1] + 1 + Math.floor(sw * 3), C.B, 0.7 - sw * 0.5],
        );
      } else if (kind === "sweat") {
        // Embarrassed rather than angry: no shake, a big drop sliding down the side of the head.
        eye = "down";
        ox = 0;
        const d = still ? 0 : Math.floor((t % 18) / 3);
        glyph([".B.", "BBB", "BWB", ".B."], top + d, 15, C.B, 1 - d / 8);
      } else if (kind === "cross") {
        if (still || t % 6 < 4) glyph(GLYPH.cross, top, 16);
      }
    } else if (state === "sleeping") {
      eye = "shut";
      sit = true;
      const held = still || !!fx.rest;
      for (let i = 0; i < 2; i++) {
        const life = held ? 6 : (t + i * 9) % 18;
        const zx = 15 + Math.floor(life / 6),
          zy = top - 1 - Math.floor(life / 3);
        const a = held ? 1 : 1 - life / 18;
        const z = i === 0 ? ["ZZZZ", "..Z.", ".Z..", "ZZZZ"] : ["ZZ", "ZZ"];
        rowsToCells(z, zy, zx).forEach((c) => {
          props.push([c[0], c[1], C.Z, a]);
        });
      }
    } else if (state === "love") {
      // Put down gently after a drag.
      eye = "happy";
      const life = still ? 4 : t % 16;
      glyph(GLYPH.heart, top - 1 - Math.floor(life / 3), 16, C.P, 1 - life / 18);
    } else if (state === "dizzy") {
      // Thrown hard: wobbles with stars circling over its head.
      eye = "shut";
      ox = still ? 0 : [1, 0, -1, 0][Math.floor(t / 2) % 4];
      const cx = headCenter(pet);
      for (let i = 0; i < 3; i++) {
        const ang = (still ? 0 : t * 0.5) + (i * Math.PI * 2) / 3;
        // Above the hat when there is one, or the stars spin inside it.
        // Tall pets (Bit) have no room above a hat: the orbit stays inside the canvas.
        const over = Math.max(top - 2 - (o ? o.rows.length - o.sink : 0), H + legH - ROWS + 2);
        props.push([Math.round(cx + 5 * Math.cos(ang)), Math.round(over + 1.5 * Math.sin(ang)), C.Y, 1]);
      }
    } else if (state === "dangle") {
      eye = "wide";
      oy = -3;
      ox = still ? 0 : [0, 1, 0, -1][Math.floor(t / 3) % 4];
    }

    const cells = [];
    const P = pet.pal;
    const bodyDy = sit ? legH : 0;
    rowsToCells(pet.body, bodyDy).forEach((c) => {
      cells.push([c[0], c[1], P[c[2]], 1]);
    });
    // With an outfit on, decor above the head (Duo's star, Bit's antenna light) would poke through it.
    const head = o ? top : -Infinity;
    if (pet.decor)
      pet.decor(still ? 0 : t).forEach((c) => {
        c[1] >= head && cells.push([c[0], c[1] + bodyDy, P[c[2]], 1]);
      });
    if (state === "working" && pet.work)
      pet.work(t).forEach((c) => {
        cells.push([c[0], c[1], P[c[2]], 1]);
      });

    // Legs sit under the body; sitting hides them, dangling stretches them.
    if (!sit) {
      if (state === "dangle") {
        const f = still ? 0 : Math.floor(t / 2) % 2;
        const a = rowsOf(f ? pet.legs[2] : pet.legs[0]),
          b = rowsOf(f ? pet.legs[1] : pet.legs[0]);
        rowsToCells([...a, b[b.length - 1]], H).forEach((c) => {
          cells.push([c[0], c[1], P[c[2]], 1]);
        });
      } else {
        rowsToCells(rowsOf(pet.legs[legs]), H).forEach((c) => {
          cells.push([c[0], c[1], P[c[2]], 1]);
        });
      }
    }

    if (pet.arms) {
      const set = arms === "up" || state === "dangle" ? pet.arms.up : pet.arms.down;
      const c = P[pet.arms.c];
      set.forEach(([x, y]) => {
        cells.push([x, y + bodyDy, c, 1]);
      });
    }

    pet.eyes.forEach(([x, y], i) => {
      const side = i === 0 ? -1 : 1;
      const iris = pet.iris && eye !== "shut" && eye !== "happy" ? P[pet.iris] : null;
      const lines = eye === "shut" || (pet.iris && !iris); // no iris behind them to stand out from
      const col = lines ? P[pet.shut] : P[pet.eye];
      if (iris) for (let c = 0; c < 9; c++) cells.push([x - 1 + (c % 3), y + bodyDy + Math.floor(c / 3), iris, 1]);
      eyeCells(eye, x + (eye === "open" ? dx : 0), y + bodyDy, side).forEach(([ex, ey]) => {
        cells.push([ex, ey, col, 1]);
      });
      if (iris) cells.push([x - 1, y + bodyDy, C.W, 1]); // the light in them
    });

    if (o) cells.push(...outfitCells(pet, o, bodyDy));

    const high = Math.min(...cells.map((c) => c[1])); // the pet and its hat, not the props
    props.forEach((p) => {
      cells.push(p);
    });
    return { cells, ox, oy, h: H + legH, high };
  }

  function firstRow(pet: Pet) {
    return pet.body.findIndex((r) => /[^.]/.test(r));
  }

  const SLEEP_AFTER = 60_000;
  const SNORE = 36; // ticks of floating Zs (two cycles) before the clock stops

  const canvas = document.createElement("canvas");
  canvas.className = "mascot";
  canvas.setAttribute("aria-hidden", "true");
  canvas.title = "Arraste para brincar";
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D; // a fresh canvas always has one

  let agent = "";
  let pet = PETS.claude;
  let swapAnims: Animation[] = []; // running swap animations, cancelled when the agent changes again
  let swapping = false;
  let offscreen = false; // out of view: no clock, see setVisible
  let squash: Animation | null = null; // landing squash, one at a time
  let state = "idle"; // idle | reading | working | sleeping: what the agent is doing
  let burst: string | null = null; // happy | error | love | dizzy, for `burstLeft` ticks
  let burstLeft = 0;
  const fx: Fx = { work: "gear", burst: null, idle: null }; // which variant of each state is showing
  let nextIdle = 60; // tick of the next idle gesture
  // Ends any gesture and waits 8–20s for the next.
  function restIdle() {
    fx.idle = null;
    nextIdle = tick + 80 + Math.floor(Math.random() * 120);
  }
  let tick = 0;
  let sleptAt = 0; // tick the Zs started floating
  let lastActivity = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Drag offset from the resting spot; y <= 0 means above the composer's edge.
  const pos = { x: 0, y: 0 };
  let vx = 0; // px/ms
  let vy = 0;
  let dragging: { x: number; y: number } | null = null;
  let samples: { x: number; y: number; t: number }[] = []; // last pointermove samples, to estimate the throw velocity
  let raf = 0;
  let bounds = [0, 0];
  const G = 0.005; // px/ms²

  // PX bitmap pixels per sprite cell, scaled by CSS with
  // `image-rendering: pixelated`. Always an integer: sizing the bitmap by devicePixelRatio broke
  // at the app zoom (Ctrl +/-), where a fractional dpr*PX left seams between cells, and a dpr read
  // at creation went stale when the zoom changed later.
  function size() {
    canvas.width = COLS * PX;
    canvas.height = ROWS * PX;
    ctx.scale(PX, PX); // draw() works in cells
    canvas.style.width = `${COLS * PX}px`;
    canvas.style.height = `${ROWS * PX}px`;
  }

  const shown = () => (dragging ? "dangle" : burst || state);

  let painted = ""; // the frame on the canvas: most ticks (idle, reduced motion) change nothing
  // Asleep long enough: one still frame and no clock, or the Zs would keep the CPU awake for good.
  const dozed = () => state === "sleeping" && !burst && !dragging && tick - sleptAt >= SNORE;

  function draw() {
    fx.rest = dozed();
    const f = frame(pet, shown(), tick, 1, fx);
    const key = JSON.stringify(f);
    if (key === painted) return;
    painted = key;
    ctx.clearRect(0, 0, COLS, ROWS);
    const top = ROWS - f.h;
    // A jump never lifts the pet's highest pixel (a tall pet's hat) off the canvas: it jumps lower.
    if (f.oy < 0) f.oy = Math.min(0, Math.max(f.oy, -(top + f.high))); // never pushed down
    // No CSS `filter` for an outline or a shadow: WebKitGTK paints a filtered canvas's empty buffer
    // as a dark block in the window's corner whenever it repaints that corner.
    for (const [x, y, col, a] of f.cells) {
      if (!col) continue;
      ctx.globalAlpha = a ?? 1;
      ctx.fillStyle = col;
      ctx.fillRect(OX + x + f.ox, top + y + f.oy, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // One discrete clock, like prism's.
  function schedule() {
    clearTimeout(timer);
    // frame() holds still under reduced motion. Hidden (setting off): no clock at all.
    if (swapping || offscreen || document.hidden || document.documentElement.dataset.mascot === "off") return;
    if (dozed()) return;
    timer = setTimeout(step, TICK);
  }

  function step() {
    tick++;
    if (burst && --burstLeft <= 0) burst = null;
    // Now and then, an idle pet does something on its own for ~2.5s.
    if (fx.idle && tick - fx.idle.start > 25) restIdle();
    if (!fx.idle && state === "idle" && !burst && !dragging && tick >= nextIdle) {
      const kinds = pet.arms ? IDLE : IDLE.filter((k) => k !== "stretch" && k !== "wave");
      fx.idle = { kind: pick(kinds), start: tick };
    }
    if (state === "idle" && performance.now() - lastActivity > SLEEP_AFTER) {
      state = "sleeping";
      sleptAt = tick;
    }
    draw();
    schedule();
  }

  function setState(next: string) {
    if (next === state) return;
    // Drops a half-done gesture and restarts the wait: after a long turn (stopped, so no burst)
    // the old deadline is long past and a gesture would fire the moment the pet is idle again.
    restIdle();
    const slept = state === "sleeping";
    state = next;
    draw();
    if (slept) schedule(); // the clock may have stopped
  }

  // A turn's end shows for a moment (2.4s), then the pet goes back to what it was doing.
  function flash(kind: string) {
    burst = kind;
    burstLeft = 24;
    fx.burst = kind === "happy" ? pick(HAPPY) : kind === "error" ? pick(ERROR) : null;
    restIdle();
    lastActivity = performance.now();
    if (state === "sleeping") state = "idle";
    draw();
    schedule();
  }

  function wake() {
    lastActivity = performance.now();
    if (state === "sleeping") setState("idle");
  }

  // Something changed around a sleeping pet (window back, theme, agent): it snores a little again.
  function stir() {
    sleptAt = tick;
    schedule();
  }

  function place() {
    canvas.style.translate = `${pos.x}px ${pos.y}px`;
  }

  // Horizontal limits that keep the mascot over the composer, wherever it was dropped.
  function limits() {
    const host = canvas.parentElement?.getBoundingClientRect();
    if (!host) return bounds;
    const r = canvas.getBoundingClientRect();
    const restLeft = r.left - pos.x;
    return [host.left + 8 - restLeft, host.right - 8 - r.width - restLeft];
  }

  // Time-based so the fall feels the same at 60 and 144 Hz.
  let last = 0;
  function fall(t: number) {
    raf = 0;
    if (dragging) return;
    const dt = last ? Math.min(t - last, 32) : 16;
    last = t;
    vy += G * dt;
    pos.y += vy * dt;
    pos.x += vx * dt;
    vx *= 0.9 ** (dt / 16); // friction
    let landed = 0;
    if (pos.y >= 0) {
      pos.y = 0;
      if (Math.abs(vy) > 0.24) {
        landed = Math.abs(vy);
        vy = -vy * 0.35; // a small bounce, then rest
      } else vy = 0;
    }
    const [lo, hi] = bounds;
    const edge = Math.min(Math.max(pos.x, lo), hi);
    if (edge !== pos.x) {
      if ((pos.x < lo && vx < 0) || (pos.x > hi && vx > 0)) vx = -vx * 0.5; // bounce off the edge
      pos.x += (edge - pos.x) * (1 - Math.exp(-dt / 90)); // and ease back in, no snap
    }
    place();
    if (landed > 0.3 && !reduced.matches) {
      squash?.cancel(); // consecutive bounces restart from rest, not from a half-squashed frame
      // Harder landing, deeper squash.
      squash = canvas.animate([{ scale: `1 ${1 - Math.min(0.16, landed * 0.3)}` }, { scale: "1 1" }], {
        duration: 180,
        easing: "cubic-bezier(.34,1.4,.64,1)",
      });
    }
    const settled = pos.y === 0 && vy === 0 && Math.abs(vx) < 0.01 && Math.abs(edge - pos.x) < 0.5;
    if (settled) {
      pos.x = edge;
      return place();
    }
    raf = requestAnimationFrame(fall);
  }

  // Four accent pixels burst from the body when the new pet lands. They follow the drag offset
  // and remove themselves, so they never outlive their animation (cancel() fires oncancel too).
  function sparks() {
    const host = canvas.parentElement;
    if (!host) return [];
    const cx = canvas.offsetLeft + pos.x + canvas.offsetWidth / 2;
    const cy = canvas.offsetTop + pos.y + canvas.offsetHeight * 0.6;
    return [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].map(([dx, dy]) => {
      const el = document.createElement("span");
      el.className = "mascot-spark";
      el.style.width = el.style.height = `${PX}px`;
      el.style.left = `${cx - PX / 2}px`;
      el.style.top = `${cy - PX / 2}px`;
      host.append(el);
      const a = el.animate(
        [
          { transform: "translate(0, 0)", opacity: 1 },
          { transform: `translate(${(dx * 16 * PX) / 3}px, ${(dy * 14 * PX) / 3}px) scale(.5)`, opacity: 0 },
        ],
        { duration: 260, delay: 60, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" },
      );
      a.onfinish = a.oncancel = () => el.remove();
      return a;
    });
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation(); // the composer would grab focus for the textarea
    cancelAnimationFrame(raf); // no second loop when grabbed mid-fall
    raf = 0;
    canvas.setPointerCapture(e.pointerId);
    dragging = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    samples = [];
    canvas.classList.add("held");
    wake();
    draw(); // dangling
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    pos.x = e.clientX - dragging.x;
    pos.y = Math.min(0, e.clientY - dragging.y);
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (samples.length > 5) samples.shift();
    place();
  });
  const drop = () => {
    if (!dragging) return;
    dragging = null;
    canvas.classList.remove("held");
    draw();
    vx = vy = 0;
    const a = samples[0];
    const b = samples[samples.length - 1];
    // Held still before letting go means no throw.
    if (b && b.t > a.t && performance.now() - b.t < 80) {
      const cap = (v: number) => Math.max(-1.5, Math.min(1.5, v));
      vx = cap((b.x - a.x) / (b.t - a.t));
      vy = Math.max(-1.1, cap((b.y - a.y) / (b.t - a.t))); // upward cap: it must stay on screen
    }
    // Only after a real drag, and not mid-turn: a click would cover reading/working with a heart.
    if (samples.length > 1 && (state === "idle" || state === "sleeping"))
      flash(Math.hypot(vx, vy) > 0.8 ? "dizzy" : "love");
    bounds = limits();
    last = 0;
    if (reduced.matches) {
      pos.y = 0;
      pos.x = Math.min(Math.max(pos.x, bounds[0]), bounds[1]);
      vx = vy = 0;
      return place();
    }
    raf = requestAnimationFrame(fall);
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", drop);
  document.addEventListener("visibilitychange", stir);
  const watch = new MutationObserver(() => {
    if (!swapping) draw(); // the outfits switch changes the sprite; mid-swap, apply() redraws
    stir();
  });
  watch.observe(document.documentElement, { attributeFilter: ["data-mascot", "data-outfits"] });

  size();
  draw();

  return {
    mount(host: HTMLElement) {
      host.append(canvas);
      schedule();
    },
    // First call sets the sprite; later ones squash and shrink out, swap while invisible,
    // then pop in with a spring overshoot and a few sparks (~440ms, in step with the theme fade).
    setAgent(name: string) {
      if (name === agent) return;
      const first = !agent;
      agent = name;
      if (swapping) return; // still shrinking out: the pending apply() picks up the latest agent
      // Mid pop-in: shrink out from the frame on screen, not from full size (that was a visible flash).
      const now = getComputedStyle(canvas);
      const from = { transform: now.transform, opacity: now.opacity };
      swapAnims.forEach((a) => {
        a.cancel();
      });
      swapAnims = [];
      const apply = () => {
        swapping = false;
        pet = PETS[agent] || PETS.claude; // the latest pick, even if it changed meanwhile
        canvas.dataset.pet = agent; // not data-agent: the theme's [data-agent] selectors would match the canvas too
        draw();
        stir();
      };
      if (first) return apply();
      swapping = true;
      clearTimeout(timer);
      // `transform` only: drag uses the separate `translate` and the landing squash `scale`, so they compose.
      const reduce = reduced.matches;
      const out = canvas.animate(
        reduce
          ? [{ opacity: from.opacity }, { opacity: 0 }]
          : [
              from,
              { transform: "scale(1.06, .86)", opacity: 1, offset: 0.4 }, // anticipation
              { transform: "translateY(4px) scale(.6)", opacity: 0 },
            ],
        { duration: reduce ? 80 : 170, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" },
      );
      swapAnims = [out];
      out.onfinish = () => {
        apply();
        const pop = canvas.animate(
          reduce
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { transform: "translateY(6px) scale(.6)", opacity: 0 },
                { transform: "translateY(-1px) scale(1.06)", opacity: 1, offset: 0.55 },
                { transform: "none", opacity: 1 },
              ],
          { duration: reduce ? 120 : 270, easing: "cubic-bezier(.22, 1, .36, 1)" },
        );
        swapAnims = [pop];
        out.cancel(); // pop covers the same frames, so no flash of the old state
        if (!reduce) swapAnims.push(...sparks());
      };
    },
    // While a reply comes in; `working` while a tool runs in it.
    setReading(on: boolean) {
      if (on) burst = null; // a new message right after the last turn ended
      wake();
      setState(on ? "reading" : "idle");
    },
    setWorking(on: boolean) {
      if (on && state === "reading") fx.work = pick(WORK); // a new prop for each tool run
      if (state === "reading" || state === "working") setState(on ? "working" : "reading");
    },
    // The landing has two dozen pets and shows a few at a time: the others stop their clock.
    setVisible(on: boolean) {
      if (offscreen === !on) return;
      offscreen = !on;
      if (on) lastActivity = performance.now(); // nobody saw it wait, so it doesn't turn up asleep
      stir();
    },
    happy: () => flash("happy"),
    error: () => flash("error"),
    activity: wake,
    destroy() {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      swapAnims.forEach((a) => {
        a.cancel();
      });
      document.removeEventListener("visibilitychange", stir);
      watch.disconnect();
      canvas.remove();
    },
  };
}
