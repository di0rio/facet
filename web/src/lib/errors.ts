// The Rust side (src/*.rs) answers its errors and a few notices in English. They are translated
// here, at the edge, by matching the whole string: anything else (git, gh, a CLI's own words) is
// third-party text and passes through untouched.
import { LANG } from "./i18n";

// English template as src/*.rs writes it -> Portuguese. Specific templates come before the
// generic ones they would also match. Never add the `facet:untrusted-project:` prefix: the UI
// compares it.
const ENTRIES: [string, string][] = [
  // accounts and sign-in
  ["give the account a name", "Dê um nome à conta"],
  ["the main account cannot be renamed", "A conta principal não pode ser renomeada"],
  ["the main account cannot be removed", "A conta principal não pode ser removida"],
  ["this account no longer exists", "Essa conta não existe mais"],
  ["this agent signs in from its own terminal", "Esse agente faz login pelo próprio terminal"],
  [
    "Claude's main account signs in from its own terminal",
    "A conta principal do Claude faz login pelo próprio terminal",
  ],
  ["a sign-in is already in progress", "Já há um login em andamento"],
  ["the sign-in finished, but the credential was not found", "O login terminou, mas a credencial não foi encontrada"],
  ["Gemini did not offer a Google sign-in", "O Gemini não ofereceu login com o Google"],
  // starting and talking to the CLIs
  [
    "could not start `{cmd}` ({e}). Is it installed and on PATH?",
    "Não foi possível iniciar o `{cmd}` ({e}). Ele está instalado e no PATH?",
  ],
  ["could not start `{cmd}` ({e})", "Não foi possível iniciar o `{cmd}` ({e})"],
  ["could not start `{cmd}`: {e}", "Não foi possível iniciar o `{cmd}`: {e}"],
  [
    "`{name}` did not respond: {e}\n\nIf you have not signed in yet, run `{login}` in a terminal and send again.",
    "O `{name}` não respondeu: {e}\n\nSe você ainda não fez login, rode `{login}` em um terminal e envie de novo.",
  ],
  ["`{cmd}` did not answer", "O `{cmd}` não respondeu"],
  ["`claude` exited without replying", "O `claude` encerrou sem responder"],
  ["`claude` exited", "O `claude` encerrou"],
  ["`claude` took too long", "O `claude` demorou demais"],
  [
    "`claude` gave no answer. Is Claude Code up to date?",
    "O `claude` não respondeu nada. O Claude Code está atualizado?",
  ],
  ["could not send the message to `claude`", "Não foi possível enviar a mensagem ao `claude`"],
  ["Claude ended with an error", "O Claude terminou com erro"],
  ["the agent exited; send again", "O agente encerrou; envie de novo"],
  ["the session has ended", "A sessão terminou"],
  ["wait for the reply to finish", "Espere a resposta terminar"],
  ["nothing to summarize yet", "Ainda não há nada para resumir"],
  ["only Claude summarizes its own session", "Só o Claude resume a própria sessão"],
  ["only Claude has Remote Control", "Só o Claude tem Remote Control"],
  [
    "send a message here first, then turn Remote Control on",
    "Envie uma mensagem aqui primeiro e depois ligue o Remote Control",
  ],
  ["claude.ai did not answer in time", "O claude.ai não respondeu a tempo"],
  ["Remote Control was refused", "O Remote Control foi recusado"],
  ["Remote Control was disconnected", "O Remote Control foi desconectado"],
  [
    "The earlier context could not be restored; the chat goes on without it.",
    "Não foi possível recuperar o contexto anterior; a conversa continua sem ele.",
  ],
  ["unknown agent: {agent}", "Agente desconhecido: {agent}"],
  // attachments and mentions
  ["this agent does not accept images", "Esse agente não aceita imagens"],
  ["this agent does not accept PDF ({name})", "Esse agente não aceita PDF ({name})"],
  ["could not read the attachment {name}", "Não foi possível ler o anexo {name}"],
  ["{name} is not a text file", "{name} não é um arquivo de texto"],
  ["{path} is over {size} KB", "{path} passa de {size} KB"],
  // chats and import
  ["chat not found", "Conversa não encontrada"],
  ["The chat was not deleted. {e}", "A conversa não foi apagada. {e}"],
  ["Downloads folder not found", "Pasta Downloads não encontrada"],
  ["this agent can't be imported yet", "Ainda não dá para importar desse agente"],
  // subagents, skills, files
  ["a name, when to use it and the instructions are needed", "Faltam o nome, quando usar e as instruções"],
  ['"{name}" cannot be an agent\'s name', '"{name}" não pode ser nome de agente'],
  ["there is already an agent called {name}", "Já existe um agente chamado {name}"],
  ["no agent called {name} was found", "Nenhum agente chamado {name} foi encontrado"],
  ["too many files called {name}", "Há arquivos demais chamados {name}"],
  ["could not write the definition of {name}", "Não foi possível gravar a definição de {name}"],
  ["could not write a file", "Não foi possível gravar um arquivo"],
  ["the skill {name} is not installed", "A skill {name} não está instalada"],
  ["the home folder was not found", "A pasta pessoal não foi encontrada"],
  ["could not find the home folder", "Não foi possível encontrar a pasta pessoal"],
  ["invalid snapshot", "Snapshot inválido"],
  // projects, git, gh
  ["the folder {dir} no longer exists", "A pasta {dir} não existe mais"],
  ["the folder {dir} does not exist", "A pasta {dir} não existe"],
  ["not a project folder", "Não é uma pasta de projeto"],
  ["path outside the project", "Caminho fora do projeto"],
  [
    "could not run git ({e}). Is it installed and on PATH?",
    "Não foi possível rodar o git ({e}). Ele está instalado e no PATH?",
  ],
  [
    "this folder is not a git repository; turn off the worktree",
    "Essa pasta não é um repositório git; desligue a worktree",
  ],
  ["could not build the worktree path", "Não foi possível montar o caminho da worktree"],
  ["could not create the worktree: {e}", "Não foi possível criar a worktree: {e}"],
  [
    "The worktree has uncommitted changes. Commit or discard them and try again.",
    "A worktree tem mudanças sem commit. Faça commit ou descarte e tente de novo.",
  ],
  ["could not remove the worktree: {e}", "Não foi possível remover a worktree: {e}"],
  ["could not remove {path}: {e}", "Não foi possível remover {path}: {e}"],
  ["this chat has no worktree", "Essa conversa não tem worktree"],
  ["empty commit message", "Mensagem de commit vazia"],
  ["no branch is checked out here", "Nenhuma branch em uso aqui"],
  ["this repository has no remote", "Esse repositório não tem remoto"],
  ["could not run gh ({e})", "Não foi possível rodar o gh ({e})"],
  ["gh is not installed", "O gh não está instalado"],
  ["unexpected answer from gh", "Resposta inesperada do gh"],
  ["empty title", "Título vazio"],
  ["the log is empty", "O log está vazio"],
  ["The branch was pushed, but gh failed: {e}", "A branch foi enviada, mas o gh falhou: {e}"],
  // links, editor, terminal
  ["not a web link: {url}", "Não é um link da web: {url}"],
  ["unknown editor", "Editor desconhecido"],
  ["editor not found", "Editor não encontrado"],
  ["could not open the terminal: {e}", "Não foi possível abrir o terminal: {e}"],
];

type Pattern = { re: RegExp; names: string[]; pt: string };
let patterns: Pattern[] | undefined;

function compile([en, pt]: [string, string]): Pattern {
  const names: string[] = [];
  // Odd pieces of the split are placeholder names; the rest is literal text.
  const source = en
    .split(/\{(\w+)\}/)
    .map((piece, i) => {
      if (i % 2 === 0) return piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(piece);
      return "([\\s\\S]*?)";
    })
    .join("");
  return { re: new RegExp(`^${source}$`), names, pt };
}

export function toPt(text: string): string {
  patterns ??= ENTRIES.map(compile);
  for (const { re, names, pt } of patterns) {
    const found = re.exec(text);
    if (!found) continue;
    return pt.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = found[names.indexOf(name) + 1] ?? "";
      // `e` is often one of our own messages wrapped in another.
      return name === "e" ? toPt(value) : value;
    });
  }
  return text;
}

export const backendError = (text: string) => (LANG === "pt" ? toPt(text) : text);
