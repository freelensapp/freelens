#!/usr/bin/env bash
# A PreToolUse and MessageDisplay hook of the workflow agents: prints one line
# per tool call, and the text of each message of the agent, to the log of the
# job, in place of the full JSON output of the action, which shows every
# message, the empty ones of thinking, token usage and tool results included.
#
# Claude Code keeps the output of a hook to itself, so the text is written to
# the stdout of the script of the runner's step that runs the action, which is
# the log. It must never go to the stdout of the Claude Code CLI or of the SDK
# around it: those are the pipes of the SDK's own JSON stream.

input=$(cat)

# Without a terminal the hook runs once per message, with all of its text. The
# ": " also keeps a line that starts with "::" from being a command of the
# runner, for which a carriage return ends a line too.
message_text() {
  yq -p json -r '.delta // ""' <<<"$input" 2>/dev/null |
    tr '\r' '\n' |
    sed -e '/^[[:space:]]*$/d' -e 's/^/: /'
}

# \Q...\E quotes the working directory for the regular expression; an empty
# one would make the pattern a bare "/" and strip every slash.
tool_line() {
  yq -p json -o json -r '
    .tool_name as $tool | (.tool_input // {}) as $in | (.cwd // "") as $cwd |
    (
      (
        if $tool == "Bash" then $in.command
        elif $in | has("file_path") then $in.file_path
        elif $in | has("notebook_path") then $in.notebook_path
        elif $tool == "Grep" or $tool == "Glob" then $in.pattern + " " + ($in.path // "")
        elif $tool == "Agent" or $tool == "Task" then $in.description
        elif $tool == "WebFetch" then $in.url
        elif $tool == "WebSearch" then $in.query
        elif $tool == "TodoWrite" then [$in.todos[]? | select(.status == "in_progress") | .content] | .[0]
        else ""
        end
      ) // "" | sub("\s+"; " ") | sub(" $"; "")
      | (if $cwd != "" then sub("\Q" + $cwd + "/\E"; "") else . end) | .[0:300]
    ) as $what |
    (($in.description // "") | sub("\s+"; " ") | .[0:120]) as $description |
    (if $description != "" and $description != $what then "# " + $description + "\n" else "" end) +
    if $tool == "Bash" then "$ " + $what else "> " + $tool + (if $what != "" then ": " + $what else "" end) end
  ' <<<"$input" 2>/dev/null
}

case "$(yq -p json -r '.hook_event_name // ""' <<<"$input" 2>/dev/null)" in
  MessageDisplay) text=$(message_text) ;;
  *) text=$(tool_line) ;;
esac
[[ -n $text ]] || exit 0

# An escape character of the text itself would change the colors of the log. It
# goes first, as removing one from the middle of a "##[" would restore it.
text=${text//$'\e'/}

# The runner takes "##[" for a command anywhere in a line.
text=${text//"##["/"## ["}

# The markers are gray.
gray=$'\e[90m'
reset=$'\e[0m'
text=$(sed -E "s/^([#\$>:]) /${gray}\\1${reset} /" <<<"$text")

# The nearest ancestor that is the script of a step of the runner, or the
# entry point of the action, which that script replaces with exec. On a runner
# without /proc nothing matches, and nothing is printed.
pid=$$
while [[ -n $pid && $pid -gt 1 ]]; do
  if tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -qE '/_temp/[^ ]*\.sh|/src/entrypoints/run\.ts'; then
    printf '%s\n' "$text" >"/proc/$pid/fd/1" 2>/dev/null
    break
  fi
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done

exit 0
