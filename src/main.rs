mod agents;
mod look;

use agents::Agent;
use eframe::egui::{self, CornerRadius, Margin, RichText, Stroke};
use look::{Palette, Tokens};

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Facet")
            .with_inner_size([1100.0, 720.0])
            .with_min_inner_size([720.0, 480.0]),
        ..Default::default()
    };
    eframe::run_native("Facet", options, Box::new(|cc| Ok(Box::new(App::new(cc)))))
}

struct App {
    palette: Palette,
    agent: Agent,
    draft: String,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let palette = Palette::Obsidian;
        look::apply(&cc.egui_ctx, palette);
        Self {
            palette,
            agent: Agent::Claude,
            draft: String::new(),
        }
    }
}

impl eframe::App for App {
    // eframe clears to dark gray by default; translucent prism borders that fall between
    // panels blend over it and show as near-black lines in the light palettes.
    fn clear_color(&self, visuals: &egui::Visuals) -> [f32; 4] {
        visuals.panel_fill.to_normalized_gamma_f32()
    }

    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let t = self.palette.tokens();
        let ctx = ui.ctx().clone();

        egui::Panel::left("sidebar")
            .resizable(false)
            .exact_size(240.0)
            .frame(
                egui::Frame::new()
                    .fill(t.sidebar)
                    .stroke(Stroke::new(1.0, t.border))
                    .inner_margin(Margin::same(16)),
            )
            .show(ui, |ui| {
                ui.label(RichText::new("Facet").size(17.0).strong());
                ui.add_space(20.0);
                ui.label(RichText::new("Conversas").color(look::weak(&t)));
                ui.add_space(4.0);
                ui.label(RichText::new("Nenhuma conversa ainda").color(look::weak(&t)));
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

        egui::Panel::bottom("composer")
            .resizable(false)
            .frame(
                egui::Frame::new()
                    .fill(t.background)
                    .inner_margin(Margin::symmetric(24, 16)),
            )
            .show(ui, |ui| composer(ui, &mut self.agent, &mut self.draft, &t));

        egui::CentralPanel::default()
            .frame(egui::Frame::new().fill(t.background))
            .show(ui, |ui| {
                ui.vertical_centered(|ui| {
                    ui.add_space(ui.available_height() * 0.38);
                    ui.label(RichText::new("Comece uma conversa").size(20.0).strong());
                    ui.add_space(6.0);
                    ui.label(
                        RichText::new("Claude, Codex e Gemini pelas CLIs oficiais.")
                            .color(look::weak(&t)),
                    );
                });
            });
    }
}

fn composer(ui: &mut egui::Ui, agent: &mut Agent, draft: &mut String, t: &Tokens) {
    egui::Frame::new()
        .fill(t.card)
        .stroke(Stroke::new(1.0, t.border))
        .corner_radius(CornerRadius::same(look::RADIUS_SURFACE))
        .inner_margin(Margin::same(12))
        .show(ui, |ui| {
            // Cap the height so a long or pasted draft scrolls instead of pushing the
            // conversation and the send row off screen.
            egui::ScrollArea::vertical()
                .max_height(200.0)
                .show(ui, |ui| {
                    ui.add(
                        egui::TextEdit::multiline(draft)
                            .hint_text(format!("Mensagem para {}", agent.label()))
                            .desired_rows(3)
                            .desired_width(f32::INFINITY)
                            .frame(egui::Frame::NONE),
                    );
                });
            ui.add_space(8.0);
            ui.horizontal(|ui| {
                egui::ComboBox::from_id_salt("agent")
                    .selected_text(agent.label())
                    .show_ui(ui, |ui| {
                        for a in Agent::ALL {
                            ui.selectable_value(agent, a, a.label());
                        }
                    });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    // Disabled until phase 1 wires the ACP client; a working-looking button
                    // that drops the message would be worse.
                    ui.add_enabled(false, egui::Button::new("Enviar"))
                        .on_disabled_hover_text("O envio chega na fase 1 (conexão ACP).");
                });
            });
        });
}
