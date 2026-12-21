#!/usr/bin/env bash
# Measures what Código mode's `claude` costs the plan on fixed tasks, so a change to its flags
# is kept only when the number goes down. The `/usage` percentage moves in whole steps, too
# coarse to compare two setups; this sums the tokens each request reported, weighted by list
# price relative to fresh input, and counts the API requests by source from the debug log
# (a background call shows up there even when the transcript leaves it out).
#
#   scripts/bench-tokens.sh <config>... [-- <repo>]
#
# Configs are named sets of extra flags, env and settings (see `config` below). Every run uses
# a throwaway worktree of the repo's HEAD, so the tasks always see the same files. It spends
# real plan usage: about 1–3% of a Pro 5-hour window per config with the default model.
#
# Env: BENCH_MODEL (default sonnet; the comparison is what matters, not the model),
#      BENCH_TASKS (default "find review followup"), BENCH_OUT (default a temp dir).
set -euo pipefail

configs=()
while [ $# -gt 0 ] && [ "$1" != "--" ]; do configs+=("$1"); shift; done
[ "${1:-}" = "--" ] && shift
repo=$(git -C "${1:-.}" rev-parse --show-toplevel)
[ ${#configs[@]} -gt 0 ] || { echo "usage: $0 <config>... [-- <repo>]" >&2; exit 2; }

model=${BENCH_MODEL:-sonnet}
# A cache read's price as a share of fresh input (CHANGELOG pricing): 0.05 on Opus and Sonnet
# 5.5 and 5.6, 0.025 on Fable 5.2. Others (Haiku 5.5 has no published read price, older models) keep
# the long-standing 0.1, which overweighs reads rather than hides them.
case $model in
  opus|sonnet|*opus-5-[56]*|*sonnet-5-[56]*) cr_share=0.05 ;;
  fable|*fable-5-2*) cr_share=0.025 ;;
  *) cr_share=0.1 ;;
esac
tasks=${BENCH_TASKS:-find review followup}
out=${BENCH_OUT:-$(mktemp -d)}
mkdir -p "$out"

# The same terse line Facet appends in Código enxuto (`TERSE` in src/claude.rs).
terse="Reply short and direct: no preamble, filler, pleasantries or recap of what you just did; fragments are fine. Code, commands and errors stay exact. Reply in the user's language."

batch="Work in few round trips: send independent reads, searches and commands together as parallel tool calls in one message, and read whole relevant regions at once instead of many small slices. Every extra round trip re-reads the whole conversation."

explore="For a search that spans many files, hand it to the Explore subagent and keep only its summary; do small, targeted lookups yourself."

# Turns of each task, one JSON line per turn, sent with a pause so each turn finishes first.
prompts() {
  case $1 in
    find) echo "Onde o projeto decide os argumentos com que o claude é iniciado no modo Código? Responda com arquivo:linha e 2 linhas de explicação." ;;
    explain) echo "Explique como uma mensagem do usuário vai da interface até o claude e volta como resposta, passando pelos arquivos envolvidos." ;;
    # The whole backend: the agent reads it itself, or Facet hands it over in the prompt.
    projreview) echo "Revise o backend Rust (todos os arquivos em src/) procurando bugs reais. Liste no máximo 5, uma linha cada, com arquivo:linha." ;;
    projreviewpack) echo "@pack src/*.rs Revise o backend Rust abaixo procurando bugs reais. Os arquivos já estão aqui; abra outro só se precisar. Liste no máximo 5, uma linha cada, com arquivo:linha." ;;
    review) echo "Revise src/chat.rs e src/store.rs procurando bugs reais. Liste no máximo 3, uma linha cada, com arquivo:linha." ;;
    followup)
      echo "Como o histórico de conversas é gravado? 3 linhas."
      echo "E onde a conversa é apagada? arquivo:linha."
      echo "ok" ;;
    *) echo "unknown task $1" >&2; exit 2 ;;
  esac
}

# The user's global instructions plus the terse line, as Código enxuto writes them.
facet_instructions() {
  local f="$out/instructions.md"
  { cat "$HOME/.claude/CLAUDE.md" "$HOME"/.claude/rules/*.md 2>/dev/null; printf '\n%s\n' "$terse"; } > "$f"
  echo "$f"
}

# Sets `args` (extra CLI flags), `envs` (KEY=VALUE) and `settings` (JSON for --settings).
# Every config runs lean (as Código enxuto) except `terminal`: plain `claude -p` with the
# user's whole setup, the closest scripted stand-in for the interactive terminal.
config() {
  args=() envs=() settings='{}' lean=1
  local append=$terse
  case $1 in
    base) ;;
    terminal) lean=0 append= ;;
    facet5m) config facet; envs+=(CLAUDE_CODE_PROMPT_CACHE_TTL=5m); return ;;
    facet) append=
           args=(--append-system-prompt-file "$(facet_instructions)")
           local ag
           ag=$(ls -t "$HOME"/.local/share/app.facet.desktop/lean/*/agents.json 2>/dev/null | head -1 || true)
           [ -n "$ag" ] && args+=(--agents "$ag")
           mapfile -t envs < <(jq -r '.env // {} | to_entries[] | "\(.key)=\(.value)"' "$HOME/.claude/settings.json" 2>/dev/null) ;;
    batch) append="$terse $batch" ;;
    caps) settings='{"bashOutputMaxChars":12000}' ;;
    quiet) envs=(CLAUDE_CODE_DISABLE_AUTO_MEMORY=1)
           settings='{"autoDreamEnabled":false,"precomputeCompactionEnabled":false}' ;;
    explore) append="$terse $explore" ;;
    ttl5m) envs=(CLAUDE_CODE_PROMPT_CACHE_TTL=5m) ;;
    econ) append="$terse $batch"
          envs=(CLAUDE_CODE_DISABLE_AUTO_MEMORY=1)
          settings='{"bashOutputMaxChars":12000,"autoDreamEnabled":false,"precomputeCompactionEnabled":false}' ;;
    *) echo "unknown config $1" >&2; exit 2 ;;
  esac
  [ -n "$append" ] && args+=(--append-system-prompt "$append")
  if [ "$lean" = 1 ]; then
    args+=(--strict-mcp-config --setting-sources project,local --disable-slash-commands
      --thinking-display summarized --settings "$settings")
  fi
  return 0
}

wt=$(mktemp -d)
git -C "$repo" worktree add -q --detach "$wt" HEAD
trap 'git -C "$repo" worktree remove --force "$wt"' EXIT

printf '%-9s %-9s %6s %8s %9s %6s %8s %9s  %s\n' config task calls cw cr out weighted fresh_in sources
for c in "${configs[@]}"; do
  config "$c"
  for t in $tasks; do
    log="$out/$c-$t.debug" res="$out/$c-$t.jsonl"
    rm -f "$log"
    : > "$res"
    {
      # Next turn only after the previous one ended: closing stdin mid-turn would cut it short.
      n=0
      while IFS= read -r p; do
        # "@pack <glob> <text>": the text, then every matching file with its path, in one prompt.
        if [[ $p == @pack* ]]; then
          read -r _ glob p <<<"$p"
          p=$(cd "$wt" && { printf '%s\n' "$p"; for f in $glob; do printf '\n=== %s ===\n' "$f"; cat "$f"; done; })
        fi
        # Through stdin: a packed prompt is bigger than one command-line argument may be.
        printf '%s' "$p" | jq -Rsc '{type:"user",message:{role:"user",content:.}}'
        n=$((n + 1))
        for _ in $(seq 600); do
          [ "$(grep -c '"type":"result"' "$res" || true)" -ge "$n" ] && break
          sleep 1
        done
      done < <(prompts "$t")
    } | (cd "$wt" && env "${envs[@]}" timeout 900 claude -p \
          --input-format stream-json --output-format stream-json --verbose \
          --model "$model" --permission-mode auto \
          --debug-file "$log" "${args[@]}") > "$res" 2>/dev/null || true
    # Per-turn usage, summed; 1-hour cache writes cost 2x fresh input, 5-minute ones 1.25x,
    # reads `cr_share` and output 5x (list price ratios).
    jq -rs --arg c "$c" --arg t "$t" --argjson crs "$cr_share" '
      [ .[] | select(.type=="result") | .usage ] as $u
      | ($u|map(.input_tokens)|add // 0) as $in
      | ($u|map(.cache_creation.ephemeral_1h_input_tokens // 0)|add // 0) as $w1
      | ($u|map(.cache_creation.ephemeral_5m_input_tokens // 0)|add // 0) as $w5
      | ($u|map(.cache_read_input_tokens)|add // 0) as $cr
      | ($u|map(.output_tokens)|add // 0) as $o
      | [$c, $t, ($w1+$w5), $cr, $o, ($in + 2*$w1 + 1.25*$w5 + $crs*$cr + 5*$o | floor), ($in+$w1+$w5)]
      | @tsv' "$res" | while IFS=$'\t' read -r cc tt cw cr o w fresh; do
        calls=$(grep -c '\[API REQUEST\] /v1/messages' "$log" 2>/dev/null || echo 0)
        src=$(grep -o 'API REQUEST\] /v1/messages.*source=[a-z_:]*' "$log" 2>/dev/null \
          | sed 's/.*source=//' | sort | uniq -c | awk '{printf "%s=%s ", $2, $1}')
        printf '%-9s %-9s %6s %8s %9s %6s %8s %9s  %s\n' "$cc" "$tt" "$calls" "$cw" "$cr" "$o" "$w" "$fresh" "$src"
      done
  done
done
echo "raw output: $out" >&2
