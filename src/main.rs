mod look;
mod providers;

use eframe::egui::{self, CornerRadius, Margin, RichText, Stroke};
use look::{Palette, Tokens};
use providers::Provider;

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Usage Vial")
            .with_inner_size([980.0, 660.0])
            .with_min_inner_size([640.0, 420.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Usage Vial",
        options,
        Box::new(|cc| Ok(Box::new(App::new(cc)))),
    )
}

struct App {
    palette: Palette,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let palette = Palette::Obsidian;
        look::apply(&cc.egui_ctx, palette);
        Self { palette }
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let t = self.palette.tokens();
        let ctx = ui.ctx().clone();

        egui::Panel::left("sidebar")
            .resizable(false)
            .exact_size(220.0)
            .frame(
                egui::Frame::new()
                    .fill(t.sidebar)
                    .stroke(Stroke::new(1.0, t.border))
                    .inner_margin(Margin::same(16)),
            )
            .show(ui, |ui| {
                ui.label(RichText::new("Usage Vial").size(17.0).strong());
                ui.add_space(16.0);
                for p in &providers::ALL {
                    ui.label(p.name);
                }
                ui.with_layout(egui::Layout::bottom_up(egui::Align::Min), |ui| {
                    let mut picked = self.palette;
                    for palette in Palette::ALL.iter().rev() {
                        ui.selectable_value(&mut picked, *palette, palette.label());
                    }
                    ui.label(RichText::new("Paleta").color(look::weak(&t)));
                    if picked != self.palette {
                        self.palette = picked;
                        look::apply(&ctx, picked);
                        // Panels already drawn this frame used the old tokens; redraw so the
                        // whole window switches together.
                        ctx.request_repaint();
                    }
                });
            });

        egui::CentralPanel::default()
            .frame(
                egui::Frame::new()
                    .fill(t.background)
                    .inner_margin(Margin::same(24)),
            )
            .show(ui, |ui| {
                egui::ScrollArea::vertical().show(ui, |ui| {
                    for p in &providers::ALL {
                        card(ui, p, &t);
                        ui.add_space(12.0);
                    }
                });
            });
    }
}

fn card(ui: &mut egui::Ui, p: &Provider, t: &Tokens) {
    egui::Frame::new()
        .fill(t.card)
        .stroke(Stroke::new(1.0, t.border))
        .corner_radius(CornerRadius::same(look::RADIUS_SURFACE))
        .inner_margin(Margin::same(16))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(RichText::new(p.name).size(15.0).strong());
            ui.label(
                RichText::new(format!("Login: {} · coletor na fase {}", p.login, p.phase))
                    .color(look::weak(t)),
            );
            ui.add_space(10.0);
            for window in p.windows {
                // No collector yet, so every window renders empty instead of with made-up numbers.
                vial(ui, window, None, t);
                ui.add_space(8.0);
            }
        });
}

/// Horizontal usage bar. `used` is a 0.0-1.0 fraction; `None` means no data yet.
fn vial(ui: &mut egui::Ui, label: &str, used: Option<f32>, t: &Tokens) {
    ui.horizontal(|ui| {
        ui.label(label);
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let value = used.map_or("—".to_owned(), |u| format!("{:.0}%", u * 100.0));
            ui.label(RichText::new(value).color(look::weak(t)));
        });
    });
    let (rect, _) =
        ui.allocate_exact_size(egui::vec2(ui.available_width(), 8.0), egui::Sense::hover());
    let radius = CornerRadius::same(4);
    let painter = ui.painter();
    painter.rect_filled(rect, radius, t.muted);
    if let Some(u) = used.filter(|u| u.is_finite()) {
        let mut fill = rect;
        fill.set_width(rect.width() * u.clamp(0.0, 1.0));
        painter.rect_filled(fill, radius, t.primary);
    }
}
