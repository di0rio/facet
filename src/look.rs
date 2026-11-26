//! Visual tokens. Values come from obsidian-prism's style.css (the `--background`,
//! `--sidebar`, `--card`, `--border`, `--muted`, `--foreground` and `--primary` of each
//! palette), so the app reads as the same family without copying any of its code.

use eframe::egui::{self, Color32, CornerRadius, Stroke};

/// Prism uses 13px on floating surfaces (menus, toasts) and 8px on nav buttons.
pub const RADIUS_SURFACE: u8 = 13;
pub const RADIUS_CONTROL: u8 = 8;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Palette {
    Obsidian,
    Warm,
    Crystal,
    Alabaster,
}

#[derive(Clone, Copy)]
pub struct Tokens {
    pub dark: bool,
    pub background: Color32,
    pub sidebar: Color32,
    pub card: Color32,
    pub border: Color32,
    pub muted: Color32,
    pub foreground: Color32,
    pub primary: Color32,
}

const fn hex(rgb: u32) -> Color32 {
    Color32::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8)
}

/// Prism borders are translucent (`rgba(r,g,b,a)`); egui wants alpha as 0-255.
const fn rgba(r: u8, g: u8, b: u8, a: f32) -> Color32 {
    Color32::from_rgba_unmultiplied_const(r, g, b, (a * 255.0) as u8)
}

impl Palette {
    pub const ALL: [Palette; 4] = [Self::Obsidian, Self::Warm, Self::Crystal, Self::Alabaster];

    pub fn label(self) -> &'static str {
        match self {
            Self::Obsidian => "Obsidian",
            Self::Warm => "Warm",
            Self::Crystal => "Crystal",
            Self::Alabaster => "Alabaster",
        }
    }

    pub fn tokens(self) -> Tokens {
        match self {
            Self::Obsidian => Tokens {
                dark: true,
                background: hex(0x0B0B0E),
                sidebar: hex(0x09090B),
                card: hex(0x141418),
                border: rgba(218, 228, 255, 0.052),
                muted: hex(0x141418),
                foreground: hex(0xF2F2F5),
                primary: hex(0x669DF6),
            },
            Self::Warm => Tokens {
                dark: true,
                background: hex(0x141413),
                sidebar: hex(0x10100F),
                card: hex(0x1B1A18),
                border: rgba(245, 240, 230, 0.056),
                muted: hex(0x1B1A18),
                foreground: hex(0xF2EFE9),
                primary: hex(0xD97757),
            },
            Self::Crystal => Tokens {
                dark: false,
                background: hex(0xF4F7FB),
                sidebar: hex(0xE8EEF6),
                card: hex(0xFFFFFF),
                border: rgba(15, 23, 42, 0.11),
                muted: hex(0xECF1F9),
                foreground: hex(0x0F172A),
                primary: hex(0x2563EB),
            },
            Self::Alabaster => Tokens {
                dark: false,
                background: hex(0xF6F4EE),
                sidebar: hex(0xEBE6DC),
                card: hex(0xFFFFFF),
                border: rgba(42, 32, 20, 0.115),
                muted: hex(0xF1EEE6),
                foreground: hex(0x1C1814),
                primary: hex(0xC25934),
            },
        }
    }
}

/// Muted text: prism has no dedicated token, so derive it from the foreground to keep
/// it right in every palette.
pub fn weak(t: &Tokens) -> Color32 {
    t.foreground.gamma_multiply(0.6)
}

pub fn apply(ctx: &egui::Context, palette: Palette) {
    let t = palette.tokens();
    let mut v = if t.dark {
        egui::Visuals::dark()
    } else {
        egui::Visuals::light()
    };
    v.panel_fill = t.background;
    // Tooltips and popups use the window fill, stroke and radius.
    v.window_fill = t.card;
    v.faint_bg_color = t.card;
    v.extreme_bg_color = t.muted;
    v.window_stroke = Stroke::new(1.0, t.border);
    v.window_corner_radius = CornerRadius::same(RADIUS_SURFACE);
    v.menu_corner_radius = CornerRadius::same(RADIUS_SURFACE);
    v.override_text_color = Some(t.foreground);
    v.weak_text_color = Some(weak(&t));
    v.selection.bg_fill = t.primary.gamma_multiply(0.35);
    v.selection.stroke = Stroke::new(1.0, t.primary);

    let w = &mut v.widgets;
    w.noninteractive.bg_stroke = Stroke::new(1.0, t.border);
    for state in [&mut w.inactive, &mut w.hovered, &mut w.active, &mut w.open] {
        state.corner_radius = CornerRadius::same(RADIUS_CONTROL);
        state.expansion = 0.0;
    }
    // `RichText::strong()` takes its color from the active widget state, which defaults to
    // pure black/white; pin it to the palette foreground.
    w.active.fg_stroke = Stroke::new(1.0, t.foreground);

    ctx.all_styles_mut(|style| style.visuals = v.clone());
}
