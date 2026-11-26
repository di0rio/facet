//! Line icons drawn with the painter, so the app ships no icon font. Each one fits the
//! rect it gets, like an SVG viewBox.

use eframe::egui::{Color32, Mesh, Painter, Rect, Shape, Stroke, StrokeKind, pos2, vec2};

const WIDTH: f32 = 1.5;

pub type Icon = fn(&Painter, Rect, Color32);

pub fn plus(p: &Painter, r: Rect, c: Color32) {
    let s = Stroke::new(WIDTH, c);
    let m = r.center();
    let k = r.width() * 0.3;
    p.line_segment([m - vec2(k, 0.0), m + vec2(k, 0.0)], s);
    p.line_segment([m - vec2(0.0, k), m + vec2(0.0, k)], s);
}

pub fn arrow_up(p: &Painter, r: Rect, c: Color32) {
    let s = Stroke::new(WIDTH, c);
    let m = r.center();
    let k = r.width() * 0.28;
    let tip = m - vec2(0.0, k);
    p.line_segment([m + vec2(0.0, k), tip], s);
    p.line_segment([tip, tip + vec2(-k * 0.75, k * 0.75)], s);
    p.line_segment([tip, tip + vec2(k * 0.75, k * 0.75)], s);
}

pub fn sidebar(p: &Painter, r: Rect, c: Color32) {
    let s = Stroke::new(WIDTH, c);
    let b = Rect::from_center_size(r.center(), r.size() * 0.7);
    p.rect_stroke(b, 3.0, s, StrokeKind::Inside);
    let x = b.left() + b.width() * 0.36;
    p.line_segment([pos2(x, b.top()), pos2(x, b.bottom())], s);
}

pub fn gear(p: &Painter, r: Rect, c: Color32) {
    let s = Stroke::new(WIDTH, c);
    let m = r.center();
    let unit = r.width() * 0.5;
    p.circle_stroke(m, unit * 0.32, s);
    for i in 0..8 {
        let a = i as f32 / 8.0 * std::f32::consts::TAU;
        let dir = vec2(a.cos(), a.sin());
        p.line_segment([m + dir * unit * 0.55, m + dir * unit * 0.8], s);
    }
}

/// Four-point star with Google's four colors at the tips, like the sparkle prism puts
/// next to the greeting and the model name.
pub fn sparkle(p: &Painter, r: Rect) {
    const TIPS: [Color32; 4] = [
        Color32::from_rgb(66, 133, 244),
        Color32::from_rgb(234, 67, 53),
        Color32::from_rgb(251, 188, 4),
        Color32::from_rgb(52, 168, 83),
    ];
    let m = r.center();
    let outer = r.width() * 0.5;
    let inner = outer * 0.3;
    let mut mesh = Mesh::default();
    mesh.colored_vertex(m, Color32::from_rgb(170, 190, 255));
    for i in 0..8 {
        let a = i as f32 / 8.0 * std::f32::consts::TAU - std::f32::consts::FRAC_PI_2;
        let (radius, color) = if i % 2 == 0 {
            (outer, TIPS[i / 2])
        } else {
            (inner, TIPS[i / 2].lerp_to_gamma(TIPS[(i / 2 + 1) % 4], 0.5))
        };
        mesh.colored_vertex(m + vec2(a.cos(), a.sin()) * radius, color);
    }
    for i in 0..8u32 {
        mesh.add_triangle(0, 1 + i, 1 + (i + 1) % 8);
    }
    p.add(Shape::mesh(mesh));
}
