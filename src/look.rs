//! Visual tokens. Values come from obsidian-prism's style.css (the `--background`,
//! `--sidebar`, `--card`, `--border`, `--muted`, `--foreground` and `--primary` of each
//! palette), so the app reads as the same family without copying any of its code.

use std::sync::Arc;

use eframe::egui::{
    self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Mesh, Pos2, Stroke,
    TextStyle, vec2,
};

/// Prism uses 13px on floating surfaces (menus, toasts) and 8px on nav buttons; the home
/// composer is rounder.
pub const RADIUS_SURFACE: u8 = 13;
pub const RADIUS_CONTROL: u8 = 8;
pub const RADIUS_COMPOSER: u8 = 18;

const MEDIUM: &str = "inter-medium";
const SEMIBOLD: &str = "inter-semibold";

pub fn medium() -> FontFamily {
    FontFamily::Name(MEDIUM.into())
}

pub fn semibold() -> FontFamily {
    FontFamily::Name(SEMIBOLD.into())
}

/// Same color at lower opacity. Prism builds hover and selected fills this way, so they
/// work on every palette without extra tokens.
pub fn alpha(c: Color32, a: f32) -> Color32 {
    c.gamma_multiply(a)
}

/// Inter is the first font in prism's stack that is free to ship (Google Sans is not).
/// Each weight is a separate family because egui has no font-weight axis.
pub fn install_fonts(ctx: &egui::Context) {
    let mut fonts = FontDefinitions::default();
    let faces: [(&str, &'static [u8]); 3] = [
        ("inter", include_bytes!("../assets/fonts/Inter-Regular.ttf")),
        (MEDIUM, include_bytes!("../assets/fonts/Inter-Medium.ttf")),
        (
            SEMIBOLD,
            include_bytes!("../assets/fonts/Inter-SemiBold.ttf"),
        ),
    ];
    for (name, bytes) in faces {
        fonts
            .font_data
            .insert(name.into(), Arc::new(FontData::from_static(bytes)));
    }
    // Keep egui's defaults as fallback for glyphs Inter lacks (emoji, symbols).
    let fallback = fonts
        .families
        .get(&FontFamily::Proportional)
        .cloned()
        .unwrap_or_default();
    fonts.families.insert(
        FontFamily::Proportional,
        [vec!["inter".into()], fallback.clone()].concat(),
    );
    for name in [MEDIUM, SEMIBOLD] {
        fonts.families.insert(
            FontFamily::Name(name.into()),
            [vec![name.into()], fallback.clone()].concat(),
        );
    }
    ctx.set_fonts(fonts);
}

/// Soft radial glow behind the home composer, like prism's dark aura. Concentric rings
/// with falling alpha approximate a smooth falloff without a shader.
pub fn paint_aura(painter: &egui::Painter, center: Pos2, radius: f32, t: &Tokens) {
    const SEGMENTS: usize = 96;
    // (radius fraction, opacity) from the center out; the last ring must be fully clear.
    let stops = [
        (0.0, 1.0),
        (0.3, 0.75),
        (0.6, 0.32),
        (0.82, 0.1),
        (1.0, 0.0),
    ];
    let strength = if t.dark { 0.36 } else { 0.18 };
    let mut mesh = Mesh::default();
    for (fraction, opacity) in stops {
        let color = alpha(t.primary, strength * opacity);
        for i in 0..SEGMENTS {
            let angle = i as f32 / SEGMENTS as f32 * std::f32::consts::TAU;
            // Squash vertically: prism's glow is wider than it is tall.
            let offset = vec2(angle.cos(), angle.sin() * 0.62) * radius * fraction;
            mesh.colored_vertex(center + offset, color);
        }
    }
    for ring in 0..stops.len() as u32 - 1 {
        let inner = ring * SEGMENTS as u32;
        let outer = inner + SEGMENTS as u32;
        for i in 0..SEGMENTS as u32 {
            let next = (i + 1) % SEGMENTS as u32;
            mesh.add_triangle(inner + i, outer + i, outer + next);
            mesh.add_triangle(inner + i, outer + next, inner + next);
        }
    }
    painter.add(egui::Shape::mesh(mesh));
}

#[derive(Clone, Copy, PartialEq, Eq)]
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

    ctx.all_styles_mut(|style| {
        style.visuals = v.clone();
        style.text_styles = [
            (TextStyle::Body, FontId::proportional(14.0)),
            (TextStyle::Button, FontId::proportional(14.0)),
            (TextStyle::Small, FontId::proportional(12.0)),
            (TextStyle::Heading, FontId::new(15.0, medium())),
            (TextStyle::Monospace, FontId::monospace(13.0)),
        ]
        .into();
        let s = &mut style.spacing;
        s.item_spacing = vec2(8.0, 6.0);
        s.button_padding = vec2(10.0, 5.0);
        s.interact_size.y = 28.0;
    });
}
