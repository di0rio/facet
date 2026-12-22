//! Skills on demand. Chat runs the agents lean (no user skills loaded), so Facet offers the
//! installed ones itself: the list costs nothing, and a skill's text is only sent to the agent
//! in the message that asks for it (`/name`).

use serde::Serialize;
use std::path::{Path, PathBuf};

/// Where skills live, in priority order when two folders hold the same name.
const SOURCES: [(&str, &str); 3] = [
    ("claude", ".claude/skills"),
    ("agents", ".agents/skills"),
    ("codex", ".codex/skills"),
];

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub name: String,
    pub description: String,
    pub source: &'static str,
    /// Has scripts or reference files, which only a tool-using (Código) session can open.
    pub uses_files: bool,
}

/// `name` and `description` from the `---` block at the top of a SKILL.md. Values may be
/// quoted or a `>`/`|` block continued on indented lines.
fn frontmatter(text: &str) -> Option<(String, String)> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    let (mut name, mut description) = (None, None);
    let mut key = "";
    for line in lines {
        if line.trim() == "---" {
            break;
        }
        if line.starts_with([' ', '\t']) {
            // Continuation of a block scalar.
            let slot = match key {
                "name" => &mut name,
                "description" => &mut description,
                _ => continue,
            };
            let slot: &mut String = slot.get_or_insert_with(String::new);
            if !slot.is_empty() {
                slot.push(' ');
            }
            slot.push_str(line.trim());
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            key = "";
            continue;
        };
        let v = v.trim();
        let v = if matches!(v, ">" | ">-" | "|" | "|-") {
            ""
        } else {
            v.trim_matches(|c| c == '"' || c == '\'')
        };
        key = match k.trim() {
            "name" => {
                name = Some(v.to_owned());
                "name"
            }
            "description" => {
                description = Some(v.to_owned());
                "description"
            }
            _ => "",
        };
    }
    let name = name.filter(|n| !n.is_empty())?;
    Some((name, description.unwrap_or_default()))
}

/// The SKILL.md text without its frontmatter.
fn body(text: &str) -> &str {
    let text = text.trim_start_matches('\u{feff}');
    let Some(rest) = text.strip_prefix("---") else {
        return text.trim();
    };
    match rest.find("\n---") {
        Some(i) => rest[i + 4..].trim(),
        None => text.trim(),
    }
}

fn skill_dirs(home: &Path) -> Vec<(&'static str, PathBuf)> {
    SOURCES.iter().map(|(s, d)| (*s, home.join(d))).collect()
}

fn list_in(dirs: &[(&'static str, PathBuf)]) -> Vec<Skill> {
    let mut found: Vec<Skill> = Vec::new();
    for (source, dir) in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        let mut batch: Vec<Skill> = entries
            .flatten()
            .filter_map(|e| {
                let folder = e.path();
                let text = std::fs::read_to_string(folder.join("SKILL.md")).ok()?;
                let (name, description) = frontmatter(&text)?;
                Some(Skill {
                    name,
                    description,
                    source,
                    uses_files: folder.join("scripts").is_dir()
                        || folder.join("references").is_dir(),
                })
            })
            .collect();
        batch.sort_by(|a, b| a.name.cmp(&b.name));
        found.extend(batch);
    }
    // First source wins; the same skill is often linked into several folders.
    let mut seen = std::collections::HashSet::new();
    found.retain(|s| seen.insert(s.name.clone()));
    found
}

/// The skill's text, found by the `name` in its frontmatter (the folder may be called
/// something else).
fn read_in(dirs: &[(&'static str, PathBuf)], name: &str) -> Option<String> {
    for (_, dir) in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        for e in entries.flatten() {
            let Ok(text) = std::fs::read_to_string(e.path().join("SKILL.md")) else {
                continue;
            };
            if frontmatter(&text).is_some_and(|(n, _)| n == name) {
                return Some(body(&text).to_owned());
            }
        }
    }
    None
}

#[tauri::command]
pub fn skills_list() -> Vec<Skill> {
    crate::agents::home()
        .map(|h| list_in(&skill_dirs(&h)))
        .unwrap_or_default()
}

/// What `send` puts in front of the user's text for a skill that has not been sent yet.
pub fn skill_get(name: &str) -> Result<String, String> {
    let home = crate::agents::home().ok_or("could not find the home folder")?;
    read_in(&skill_dirs(&home), name).ok_or_else(|| format!("the skill {name} is not installed"))
}

/// `<skill name="x">…</skill>` blocks followed by the user's text. A skill in `again` is still
/// in the agent's context, so it gets a pointer instead of its text: a bare `/name` read as an
/// unknown command (slash commands are off) and the agent said the skill was not installed.
pub fn with_skills(skills: &[(String, String)], again: &[String], text: &str) -> String {
    let mut out = String::new();
    for (name, body) in skills {
        out.push_str(&format!("<skill name=\"{name}\">\n{body}\n</skill>\n\n"));
    }
    for name in again {
        out.push_str(&format!(
            "<skill name=\"{name}\">Sent earlier in this conversation: follow it again.</skill>\n\n"
        ));
    }
    out.push_str(text);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_reads_plain_quoted_and_block_values() {
        let plain = "---\nname: caveman\ndescription: Terse mode\n---\nbody";
        assert_eq!(
            frontmatter(plain),
            Some(("caveman".into(), "Terse mode".into()))
        );
        let quoted = "---\nname: \"pdf\"\ndescription: 'Read: PDFs'\nother: x\n---\n";
        assert_eq!(
            frontmatter(quoted),
            Some(("pdf".into(), "Read: PDFs".into()))
        );
        let block =
            "---\nname: x\ndescription: >\n  first line\n  second line\nlicense: MIT\n---\n";
        assert_eq!(
            frontmatter(block),
            Some(("x".into(), "first line second line".into()))
        );
        assert_eq!(frontmatter("no frontmatter"), None);
        assert_eq!(frontmatter("---\ndescription: only\n---\n"), None);
    }

    #[test]
    fn body_drops_the_frontmatter() {
        assert_eq!(body("---\nname: a\n---\n\nHello\nworld\n"), "Hello\nworld");
        assert_eq!(body("just text"), "just text");
    }

    #[test]
    fn injection_wraps_each_skill_before_the_text() {
        let s = [("caveman".to_owned(), "Fale curto.".to_owned())];
        assert_eq!(
            with_skills(&s, &[], "oi"),
            "<skill name=\"caveman\">\nFale curto.\n</skill>\n\noi"
        );
        assert_eq!(with_skills(&[], &[], "oi"), "oi");
        assert_eq!(
            with_skills(&[], &["pdf".to_owned()], "oi"),
            "<skill name=\"pdf\">Sent earlier in this conversation: follow it again.</skill>\n\noi"
        );
    }

    #[test]
    fn lists_by_frontmatter_name_dedupes_and_flags_files() {
        let root = std::env::temp_dir().join(format!("facet-skills-{}", std::process::id()));
        let (a, b) = (root.join("a"), root.join("b"));
        for (dir, folder, name) in [(&a, "one", "same"), (&a, "two", "other"), (&b, "x", "same")] {
            std::fs::create_dir_all(dir.join(folder)).unwrap();
            std::fs::write(
                dir.join(folder).join("SKILL.md"),
                format!("---\nname: {name}\ndescription: d\n---\ntexto {folder}"),
            )
            .unwrap();
        }
        std::fs::create_dir_all(a.join("two").join("scripts")).unwrap();
        let dirs = [("claude", a), ("agents", b)];
        let list = list_in(&dirs);
        assert_eq!(list.len(), 2);
        let same = list.iter().find(|s| s.name == "same").unwrap();
        assert_eq!((same.source, same.uses_files), ("claude", false));
        assert!(list.iter().find(|s| s.name == "other").unwrap().uses_files);
        assert_eq!(read_in(&dirs, "same").as_deref(), Some("texto one"));
        assert_eq!(read_in(&dirs, "nope"), None);
        std::fs::remove_dir_all(&root).ok();
    }
}
