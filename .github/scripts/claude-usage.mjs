/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// node claude-usage.mjs log <execution file>
// node claude-usage.mjs footer <execution file> < comment.md > comment-with-footer.md
//
// See "Usage of the Workflow Agent" in AGENTS.md for what it reports and why
// the execution file is treated as untrusted.

import { readFileSync } from "node:fs";

const marker = "<!-- claude-usage -->";

const [mode, executionFile] = process.argv.slice(2);

if (!["log", "footer"].includes(mode) || !executionFile) {
  console.error("Usage: claude-usage.mjs log|footer <execution file>");
  process.exit(2);
}

function readMessages(path) {
  try {
    const messages = JSON.parse(readFileSync(path, "utf-8"));

    return Array.isArray(messages) ? messages.filter((message) => message && typeof message === "object") : [];
  } catch {
    return [];
  }
}

const number = (value) => (Number.isFinite(value) ? value : 0);
const text = (value, max = 100) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const cost = (value) => {
  const rounded = Math.round(number(value) * 10000) / 10000;

  return rounded === 0 && number(value) > 0 ? "<0.0001" : String(rounded);
};

const time = (seconds) =>
  Number.isFinite(seconds) ? `${new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : "unknown";

const windowName = (name) =>
  text(name, 40)
    .replace(/^five_hour/, "5h")
    .replace(/^seven_day/, "7d")
    .replace(/_/g, " ");

/**
 * The windows of the subscription in a rate_limit_event: all of them in `unifiedWindows`, as Claude Code
 * reports them, or the one the event is about, as the types of the Agent SDK describe it.
 */
function windowsOf(info) {
  if (info.unifiedWindows && typeof info.unifiedWindows === "object") {
    return Object.entries(info.unifiedWindows).map(([name, window]) => ({ name, ...window }));
  }

  return info.rateLimitType ? [{ name: info.rateLimitType, ...info }] : [];
}

function planLines(info, withLeft) {
  const lines = windowsOf(info).map((window) => {
    const used = Math.round(number(window.utilization) * 100);
    const left = withLeft ? `, ${100 - used}% left` : "";
    const status = window.status && window.status !== "allowed" ? ` (${text(window.status, 40)})` : "";

    return `${windowName(window.name)}: ${used}% used${left}, resets ${time(window.resetsAt)}${status}`;
  });

  if (info.isUsingOverage === true) {
    lines.push("using extra usage");
  }

  return lines;
}

function runSummary(result) {
  const reason = result.terminal_reason ? ` (${text(result.terminal_reason, 40)})` : "";
  const apiError = result.api_error_status ? `, API error ${text(result.api_error_status, 10)}` : "";
  const seconds = Math.floor(number(result.duration_ms) / 1000);

  return `Agent run: ${text(result.subtype || "unknown", 40)}${reason}${apiError}, ${number(result.num_turns)} turns, ${seconds} s`;
}

function modelLines(result) {
  return Object.entries(result.modelUsage ?? {}).map(
    ([model, usage]) =>
      `${text(model)}: ${number(usage.inputTokens)} input, ${number(usage.cacheReadInputTokens)} cache read, ` +
      `${number(usage.cacheCreationInputTokens)} cache write, ${number(usage.outputTokens)} output tokens, ` +
      `$${cost(usage.costUSD)} at API prices`,
  );
}

const messages = readMessages(executionFile);
const result = messages.findLast((message) => message.type === "result");
const limits = messages
  .filter((message) => message.type === "rate_limit_event" && message.rate_limit_info)
  .map((message) => message.rate_limit_info);
const first = limits.at(0);
const last = limits.length > 1 ? limits.at(-1) : undefined;

if (mode === "log") {
  const lines = [];

  // The event as it came, too: it holds the limits only, and shows which windows
  // the session reported when the lines above leave one out.
  const raw = (info) => `raw: ${JSON.stringify(info).slice(0, 1000)}`;

  lines.push("Plan usage at the start of the agent:");
  lines.push(...(first ? [...planLines(first, true), raw(first)] : ["(not reported)"]).map((line) => `  ${line}`));
  lines.push("Plan usage at the end of the agent:");
  lines.push(
    ...(last ? [...planLines(last, true), raw(last)] : ["(no later report during the run)"]).map((line) => `  ${line}`),
  );

  if (result) {
    lines.push(runSummary(result));
    lines.push(...modelLines(result).map((line) => `  ${line}`));

    const usage = messages.findLast((message) => message.type === "assistant" && !message.parent_tool_use_id)?.message
      ?.usage;

    if (usage) {
      const context =
        number(usage.input_tokens) + number(usage.cache_read_input_tokens) + number(usage.cache_creation_input_tokens);

      lines.push(`  context of the last request: ${context} tokens`);
    }
  } else {
    lines.push("Agent run: no result");
  }

  console.log(lines.join("\n"));
} else {
  // A footer of an earlier run of this step is replaced, not repeated
  const body = readFileSync(0, "utf-8")
    .replace(new RegExp(`\\s*${marker}\\s*<sub>[^\\n]*</sub>\\s*$`), "")
    .replace(/\s+$/, "");

  const items = [
    ...(result ? [runSummary(result), ...modelLines(result)] : []),
    ...(first ? planLines(first, false).map((line) => `plan at the start: ${line}`) : []),
    ...(last ? planLines(last, false).map((line) => `plan at the end: ${line}`) : []),
  ];

  // The values come from a file that the agent could write: none of them may
  // turn into Markdown, HTML or math, as $ starts math on GitHub.
  const footer = items.map((item) => item.replace(/([\\$*_`<>[\]~|@#])/g, "\\$1")).join(" | ");

  process.stdout.write(footer ? `${body}\n\n${marker}\n<sub>${footer}</sub>\n` : `${body}\n`);
}
