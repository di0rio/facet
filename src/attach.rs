//! Files attached to a prompt. They travel as content blocks, never as paths: chat mode
//! gives the agents no file tools, and the files may not exist on disk anyway (pastes).

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Clone, Deserialize)]
pub struct Attachment {
    pub name: String,
    pub mime: String,
    pub data_base64: String,
}

impl Attachment {
    /// What the history keeps: the decoded size, not the bytes.
    pub fn meta(&self) -> crate::store::AttachmentMeta {
        let b = self.data_base64.as_bytes();
        let pad = b.iter().rev().take_while(|&&c| c == b'=').count();
        crate::store::AttachmentMeta {
            name: self.name.clone(),
            mime: self.mime.clone(),
            size: (b.len() / 4 * 3).saturating_sub(pad) as u64,
        }
    }
}

/// An agent-neutral piece of a prompt; each backend maps it to its own block type.
#[derive(Debug, PartialEq)]
pub enum Part {
    Text(String),
    Image { mime: String, data: String },
    Pdf { name: String, data: String },
}

const IMAGES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/// The prompt text first, then one part per attachment. Anything that is not an image or
/// a PDF is inlined as text, so a file that is not UTF-8 is refused here.
pub fn parts(text: &str, attachments: &[Attachment]) -> Result<Vec<Part>, String> {
    let mut parts = Vec::new();
    if !text.is_empty() {
        parts.push(Part::Text(text.to_owned()));
    }
    for a in attachments {
        let data = a.data_base64.clone();
        parts.push(if IMAGES.contains(&a.mime.as_str()) {
            Part::Image {
                mime: a.mime.clone(),
                data,
            }
        } else if a.mime == "application/pdf" {
            Part::Pdf {
                name: a.name.clone(),
                data,
            }
        } else {
            let bytes = STANDARD
                .decode(&data)
                .map_err(|_| format!("não consegui ler o anexo {}", a.name))?;
            let body = String::from_utf8(bytes)
                .map_err(|_| format!("{} não é um arquivo de texto", a.name))?;
            Part::Text(format!("Arquivo: {}\n```\n{body}\n```", a.name))
        });
    }
    Ok(parts)
}

/// Claude's stream-json user message content: a plain string when there is nothing attached.
pub fn claude_content(text: &str, attachments: &[Attachment]) -> Result<Value, String> {
    if attachments.is_empty() {
        return Ok(Value::String(text.to_owned()));
    }
    let blocks = parts(text, attachments)?
        .into_iter()
        .map(|p| match p {
            Part::Text(text) => json!({ "type": "text", "text": text }),
            Part::Image { mime, data } => json!({
                "type": "image",
                "source": { "type": "base64", "media_type": mime, "data": data },
            }),
            Part::Pdf { data, .. } => json!({
                "type": "document",
                "source": { "type": "base64", "media_type": "application/pdf", "data": data },
            }),
        })
        .collect();
    Ok(Value::Array(blocks))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn att(name: &str, mime: &str, bytes: &[u8]) -> Attachment {
        Attachment {
            name: name.into(),
            mime: mime.into(),
            data_base64: STANDARD.encode(bytes),
        }
    }

    #[test]
    fn plain_text_stays_a_string() {
        assert_eq!(claude_content("oi", &[]).unwrap(), json!("oi"));
    }

    #[test]
    fn claude_blocks() {
        let atts = [
            att("a.png", "image/png", b"png"),
            att("b.pdf", "application/pdf", b"pdf"),
            att("c.rs", "text/x-rust", b"fn main() {}"),
        ];
        let v = claude_content("veja", &atts).unwrap();
        assert_eq!(v[0], json!({ "type": "text", "text": "veja" }));
        assert_eq!(v[1]["type"], "image");
        assert_eq!(v[1]["source"]["media_type"], "image/png");
        assert_eq!(v[1]["source"]["data"], STANDARD.encode(b"png"));
        assert_eq!(v[2]["type"], "document");
        assert_eq!(v[2]["source"]["media_type"], "application/pdf");
        assert_eq!(v[3]["text"], "Arquivo: c.rs\n```\nfn main() {}\n```");
    }

    #[test]
    fn binary_file_is_refused() {
        let err = parts(
            "",
            &[att("x.bin", "application/octet-stream", &[0xff, 0xfe])],
        );
        assert!(err.is_err());
    }
}
