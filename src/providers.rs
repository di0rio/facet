//! The services the app tracks. No collector fetches data yet; each one lands in the
//! phase listed in docs/PLANO.md, so the UI shows the limit windows empty until then.

pub struct Provider {
    pub name: &'static str,
    /// How the user signs in; shown on the card so setup is obvious.
    pub login: &'static str,
    /// Plan phase in which this collector gets implemented.
    pub phase: u8,
    /// Limit windows the service exposes, in display order.
    pub windows: &'static [&'static str],
}

pub const ALL: [Provider; 5] = [
    Provider {
        name: "Claude",
        login: "claude login",
        phase: 2,
        windows: &["Sessão 5h", "Semanal"],
    },
    Provider {
        name: "ChatGPT / Codex",
        login: "codex login",
        phase: 3,
        windows: &["Sessão 5h", "Semanal"],
    },
    Provider {
        name: "Google AI / Antigravity",
        login: "Antigravity aberto",
        phase: 5,
        windows: &["Gemini 5h", "Claude e GPT 5h", "Semanal"],
    },
    Provider {
        name: "GitHub Copilot",
        login: "GitHub device flow",
        phase: 5,
        windows: &["Premium requests", "Chat"],
    },
    Provider {
        name: "Cursor",
        login: "cookie de sessão",
        phase: 5,
        windows: &["Ciclo atual"],
    },
];
