mod agents;
mod icons;
mod look;

use agents::Agent;
use eframe::egui::{
    self, Align, Align2, Color32, CornerRadius, FontId, Layout, Margin, Rect, RichText, Sense,
    Stroke, pos2, vec2,
};
use icons::Icon;
use look::{Palette, Tokens, alpha};

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Facet")
            .with_inner_size([1180.0, 760.0])
            .with_min_inner_size([760.0, 520.0]),
        ..Default::default()
    };
    eframe::run_native("Facet", options, Box::new(|cc| Ok(Box::new(App::new(cc)))))
}

struct App {
    palette: Palette,
    agent: Agent,
    draft: String,
    sidebar_open: bool,
    appearance_open: bool,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let palette = Palette::Obsidian;
        look::install_fonts(&cc.egui_ctx);
        look::apply(&cc.egui_ctx, palette);
        Self {
            palette,
            agent: Agent::Claude,
            draft: String::new(),
            sidebar_open: true,
            appearance_open: false,
        }
    }

    fn sidebar(&mut self, ui: &mut egui::Ui, ctx: &egui::Context, t: &Tokens) {
        ui.horizontal(|ui| {
            ui.add_space(6.0);
            ui.label(RichText::new("Facet").family(look::semibold()).size(15.0));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if icon_button(ui, t, icons::sidebar, "Recolher barra lateral", true).clicked() {
                    self.sidebar_open = false;
                }
            });
        });
        ui.add_space(12.0);
        if row_button(ui, t, &icons::plus, "Nova conversa", false).clicked() {
            self.draft.clear();
        }
        ui.add_space(16.0);
        ui.horizontal(|ui| {
            ui.add_space(10.0);
            ui.label(RichText::new("Conversas").size(12.0).color(look::weak(t)));
        });
        ui.horizontal(|ui| {
            ui.add_space(10.0);
            ui.label(
                RichText::new("Nenhuma conversa ainda")
                    .size(13.0)
                    .color(alpha(t.foreground, 0.4)),
            );
        });

        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
            let open = self.appearance_open;
            if row_button(ui, t, &icons::gear, "Aparência", open).clicked() {
                self.appearance_open = !open;
            }
            ui.add_space(2.0);
            ui.separator();
            if !self.appearance_open {
                return;
            }
            let mut picked = self.palette;
            for palette in Palette::ALL.iter().rev() {
                let swatch = palette.tokens();
                let draw = move |p: &egui::Painter, r: Rect, _: Color32| {
                    // Half background, half accent: shows the palette at a glance.
                    let m = r.center();
                    p.circle_filled(m, 7.0, swatch.background);
                    p.circle_stroke(m, 7.0, Stroke::new(1.0, alpha(swatch.foreground, 0.25)));
                    p.circle_filled(m + vec2(2.5, 2.5), 3.0, swatch.primary);
                };
                if row_button(ui, t, &draw, palette.label(), picked == *palette).clicked() {
                    picked = *palette;
                }
            }
            ui.horizontal(|ui| {
                ui.add_space(10.0);
                ui.label(RichText::new("Paleta").size(12.0).color(look::weak(t)));
            });
            if picked != self.palette {
                self.palette = picked;
                look::apply(ctx, picked);
                // Panels already drawn this frame used the old tokens; redraw so the whole
                // window switches together.
                ctx.request_repaint();
            }
        });
    }

    fn main_area(&mut self, ui: &mut egui::Ui, t: &Tokens) {
        let full = ui.max_rect();
        let aura_center = pos2(full.center().x, full.top() + full.height() * 0.56);
        look::paint_aura(ui.painter(), aura_center, full.width().min(1200.0) * 0.6, t);

        ui.allocate_ui_with_layout(
            vec2(full.width(), 48.0),
            Layout::left_to_right(Align::Center),
            |ui| {
                ui.add_space(14.0);
                if !self.sidebar_open
                    && icon_button(ui, t, icons::sidebar, "Abrir barra lateral", true).clicked()
                {
                    self.sidebar_open = true;
                }
                ui.label(
                    RichText::new("Nova conversa")
                        .size(13.0)
                        .color(look::weak(t)),
                );
            },
        );

        let space = ui.available_height();
        ui.vertical_centered(|ui| {
            ui.add_space((space * 0.32 - 70.0).max(24.0));
            greeting(ui, t);
            ui.add_space(6.0);
            ui.label(
                RichText::new("Como posso ajudar?")
                    .family(look::medium())
                    .size(30.0)
                    .color(t.foreground),
            );
            ui.add_space(28.0);
            let width = (ui.available_width() - 64.0).clamp(320.0, 780.0);
            ui.allocate_ui_with_layout(vec2(width, 0.0), Layout::top_down(Align::Min), |ui| {
                ui.set_width(width);
                composer(ui, &mut self.agent, &mut self.draft, t);
            });
        });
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

        if self.sidebar_open {
            egui::Panel::left("sidebar")
                .resizable(false)
                .exact_size(264.0)
                .frame(
                    egui::Frame::new()
                        .fill(t.sidebar)
                        .stroke(Stroke::new(1.0, t.border))
                        .inner_margin(Margin::symmetric(10, 14)),
                )
                .show(ui, |ui| self.sidebar(ui, &ctx, &t));
        }

        egui::CentralPanel::default()
            .frame(egui::Frame::new().fill(t.background))
            .show(ui, |ui| self.main_area(ui, &t));
    }
}

/// Sparkle plus "Olá", centered as one unit like prism's greeting row.
fn greeting(ui: &mut egui::Ui, t: &Tokens) {
    let font = FontId::proportional(16.0);
    let color = look::weak(t);
    let galley = ui.painter().layout_no_wrap("Olá".to_owned(), font, color);
    let icon = 20.0;
    let gap = 8.0;
    let total = icon + gap + galley.size().x;
    let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 24.0), Sense::hover());
    let left = rect.center().x - total / 2.0;
    let icon_rect =
        Rect::from_center_size(pos2(left + icon / 2.0, rect.center().y), vec2(icon, icon));
    icons::sparkle(ui.painter(), icon_rect);
    let text_pos = pos2(left + icon + gap, rect.center().y - galley.size().y / 2.0);
    ui.painter().galley(text_pos, galley, color);
}

fn composer(ui: &mut egui::Ui, agent: &mut Agent, draft: &mut String, t: &Tokens) {
    let shadow_alpha = if t.dark { 110 } else { 22 };
    let response = egui::Frame::new()
        .fill(t.card)
        .stroke(Stroke::new(1.0, t.border))
        .corner_radius(CornerRadius::same(look::RADIUS_COMPOSER))
        .inner_margin(Margin {
            left: 16,
            right: 12,
            top: 14,
            bottom: 12,
        })
        .shadow(egui::Shadow {
            offset: [0, 14],
            blur: 40,
            spread: 0,
            color: Color32::from_black_alpha(shadow_alpha),
        })
        .show(ui, |ui| {
            // Cap the height so a long or pasted draft scrolls instead of pushing the
            // rest of the window off screen.
            egui::ScrollArea::vertical()
                .max_height(200.0)
                .show(ui, |ui| {
                    ui.add(
                        egui::TextEdit::multiline(draft)
                            .hint_text(
                                RichText::new("Pergunte qualquer coisa…")
                                    .color(alpha(t.foreground, 0.38)),
                            )
                            .font(FontId::proportional(15.0))
                            .desired_rows(2)
                            .desired_width(f32::INFINITY)
                            .frame(egui::Frame::NONE),
                    );
                });
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                // Attachments land in phase 4; keep the control visible so the layout
                // matches prism, but say why it does nothing yet.
                icon_button(ui, t, icons::plus, "Anexos chegam na fase 4.", false);
                ui.add_space(4.0);
                agent_switch(ui, agent, t);
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    send_button(ui, t);
                });
            });
        });

    // Thin light edge along the top, the "lit glass" rim prism puts on raised surfaces.
    if t.dark {
        let r = response.response.rect;
        let inset = look::RADIUS_COMPOSER as f32;
        ui.painter().line_segment(
            [
                pos2(r.left() + inset, r.top() + 1.0),
                pos2(r.right() - inset, r.top() + 1.0),
            ],
            Stroke::new(1.0, alpha(Color32::WHITE, 0.07)),
        );
    }
}

/// Segmented pill to pick the agent, in the spot where prism shows its mode toggle.
fn agent_switch(ui: &mut egui::Ui, agent: &mut Agent, t: &Tokens) {
    egui::Frame::new()
        .fill(alpha(t.foreground, 0.05))
        .corner_radius(CornerRadius::same(255))
        .inner_margin(Margin::same(3))
        .show(ui, |ui| {
            ui.spacing_mut().item_spacing.x = 2.0;
            ui.horizontal(|ui| {
                for a in Agent::ALL {
                    let selected = *agent == a;
                    let font = FontId::new(13.0, look::medium());
                    let color = if selected {
                        t.foreground
                    } else {
                        look::weak(t)
                    };
                    let galley = ui
                        .painter()
                        .layout_no_wrap(a.label().to_owned(), font, color);
                    let size = vec2(galley.size().x + 22.0, 26.0);
                    let (rect, resp) = ui.allocate_exact_size(size, Sense::click());
                    let fill = if selected {
                        alpha(t.foreground, 0.11)
                    } else if resp.hovered() {
                        alpha(t.foreground, 0.05)
                    } else {
                        Color32::TRANSPARENT
                    };
                    ui.painter()
                        .rect_filled(rect, CornerRadius::same(255), fill);
                    ui.painter()
                        .galley(rect.center() - galley.size() / 2.0, galley, color);
                    if resp
                        .on_hover_cursor(egui::CursorIcon::PointingHand)
                        .clicked()
                    {
                        *agent = a;
                    }
                }
            });
        });
}

fn send_button(ui: &mut egui::Ui, t: &Tokens) {
    let (rect, resp) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
    ui.painter()
        .circle_filled(rect.center(), 16.0, alpha(t.foreground, 0.1));
    icons::arrow_up(
        ui.painter(),
        Rect::from_center_size(rect.center(), vec2(18.0, 18.0)),
        alpha(t.foreground, 0.45),
    );
    resp.on_hover_text("O envio chega na fase 1 (conexão ACP).");
}

fn icon_button(
    ui: &mut egui::Ui,
    t: &Tokens,
    icon: Icon,
    tip: &str,
    enabled: bool,
) -> egui::Response {
    let sense = if enabled {
        Sense::click()
    } else {
        Sense::hover()
    };
    let (rect, resp) = ui.allocate_exact_size(vec2(28.0, 28.0), sense);
    if enabled && resp.hovered() {
        ui.painter().rect_filled(
            rect,
            CornerRadius::same(look::RADIUS_CONTROL),
            alpha(t.foreground, 0.06),
        );
    }
    let color = if !enabled {
        alpha(t.foreground, 0.3)
    } else if resp.hovered() {
        t.foreground
    } else {
        look::weak(t)
    };
    icon(
        ui.painter(),
        Rect::from_center_size(rect.center(), vec2(16.0, 16.0)),
        color,
    );
    let resp = resp.on_hover_text(tip);
    if enabled {
        resp.on_hover_cursor(egui::CursorIcon::PointingHand)
    } else {
        resp
    }
}

/// Full-width sidebar row: icon, label, hover and selected fills, like prism's nav rows.
fn row_button(
    ui: &mut egui::Ui,
    t: &Tokens,
    icon: &dyn Fn(&egui::Painter, Rect, Color32),
    label: &str,
    selected: bool,
) -> egui::Response {
    let (rect, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 32.0), Sense::click());
    let fill = if selected {
        alpha(t.foreground, 0.08)
    } else if resp.hovered() {
        alpha(t.foreground, 0.05)
    } else {
        Color32::TRANSPARENT
    };
    ui.painter()
        .rect_filled(rect, CornerRadius::same(look::RADIUS_CONTROL), fill);
    let color = if selected || resp.hovered() {
        t.foreground
    } else {
        alpha(t.foreground, 0.78)
    };
    let icon_rect =
        Rect::from_center_size(pos2(rect.left() + 19.0, rect.center().y), vec2(16.0, 16.0));
    icon(ui.painter(), icon_rect, color);
    ui.painter().text(
        pos2(icon_rect.right() + 11.0, rect.center().y),
        Align2::LEFT_CENTER,
        label,
        FontId::proportional(14.0),
        color,
    );
    resp.on_hover_cursor(egui::CursorIcon::PointingHand)
}
