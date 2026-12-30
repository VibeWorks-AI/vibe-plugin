#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { StringDecoder } = require("node:string_decoder");
const { configDir, post, readLink, READ_MARKER } = require("./session-pulse.js");

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;
const LEDGER_VERSION = 1;
const LOCK_STALE_MS = 2 * 60 * 1000;
const CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_FOLDER_DEPTH = 5;
const SESSIONS_PER_SEND = 50;
const MAX_TOKENS_IN_A_DAY = 1000000000;
const MOST_REFUSALS_IN_A_RUN = 20;
const SESSION_ID = /^[\w.:-]{1,120}$/;
const COUNTED_FIELDS = ["input_tokens", "cache_creation_input_tokens", "output_tokens"];

async function main() {
  const link = readLink();
  if (!link) return;
  fs.mkdirSync(link.tokenDir, { recursive: true });
  const lock = path.join(link.tokenDir, "lock");
  if (!takeLock(lock)) return;
  try {
    const now = Date.now();
    const ledgerFile = path.join(link.tokenDir, "ledger.json");
    const ledger = readLedger(ledgerFile);
    const firstDay = dayOf(now - WINDOW_DAYS * DAY_MS);
    dropOldDays(ledger, firstDay);
    for (const file of sessionFiles(path.join(configDir(), "projects"), now - WINDOW_DAYS * DAY_MS)) {
      countNewLines(ledger, file, firstDay, dayOf(now + DAY_MS));
      touch(lock);
    }
    saveLedger(ledgerFile, ledger);
    await sendChanges(link, ledger, () => {
      saveLedger(ledgerFile, ledger);
      touch(lock);
    });
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

function takeLock(lock) {
  for (const attempt of [1, 2]) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      return true;
    } catch (_error) {
      try {
        if (attempt === 2 || Date.now() - fs.statSync(lock).mtimeMs < LOCK_STALE_MS) return false;
        fs.rmSync(lock, { force: true });
      } catch (_gone) {
      }
    }
  }
  return false;
}

function touch(lock) {
  try {
    fs.utimesSync(lock, new Date(), new Date());
  } catch (_error) {
  }
}

function readLedger(file) {
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    if (kept.version === LEDGER_VERSION) {
      return {
        version: LEDGER_VERSION,
        files: new Map(Object.entries(kept.files)),
        messages: new Map(Object.entries(kept.messages)),
        refused: new Map(Object.entries(kept.refused)),
        seen: new Map(Object.entries(kept.seen)),
        sent: new Map(Object.entries(kept.sent)),
        sentTo: kept.sentTo,
      };
    }
  } catch (_error) {
  }
  return {
    version: LEDGER_VERSION,
    files: new Map(),
    messages: new Map(),
    refused: new Map(),
    seen: new Map(),
    sent: new Map(),
    sentTo: null,
  };
}

function saveLedger(file, ledger) {
  const body = {
    version: ledger.version,
    files: Object.fromEntries(ledger.files),
    messages: Object.fromEntries(ledger.messages),
    refused: Object.fromEntries(ledger.refused),
    seen: Object.fromEntries(ledger.seen),
    sent: Object.fromEntries(ledger.sent),
    sentTo: ledger.sentTo,
  };
  const draft = `${file}.draft`;
  fs.writeFileSync(draft, JSON.stringify(body));
  fs.renameSync(draft, file);
}

function dropOldDays(ledger, firstDay) {
  for (const [id, [_session, day]] of ledger.messages) if (day < firstDay) ledger.messages.delete(id);
  for (const [session, day] of ledger.seen) if (day < firstDay) ledger.seen.delete(session);
  for (const key of ledger.sent.keys()) if (key.slice(0, 10) < firstDay) ledger.sent.delete(key);
  for (const key of ledger.refused.keys()) if (key.slice(0, 10) < firstDay) ledger.refused.delete(key);
  for (const file of ledger.files.keys()) if (!fs.existsSync(file)) ledger.files.delete(file);
}

function sessionFiles(folder, cutoff, depth = 0) {
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch (_error) {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory() && depth < MAX_FOLDER_DEPTH) files.push(...sessionFiles(file, cutoff, depth + 1));
    if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
    try {
      const { birthtimeMs, mtimeMs, size } = fs.statSync(file);
      if (mtimeMs >= cutoff) files.push({ birthtimeMs, file, size });
    } catch (_error) {
    }
  }
  if (depth > 0) return files;
  return files.sort((left, right) => left.birthtimeMs - right.birthtimeMs || (left.file < right.file ? -1 : 1));
}

function countNewLines(ledger, { file, size }, firstDay, lastDay) {
  const before = ledger.files.get(file) || { offset: 0, ours: false };
  if (before.offset === size) return;
  const progress = before.offset > size ? { offset: 0, ours: false } : { ...before };
  let handle;
  try {
    handle = fs.openSync(file, "r");
  } catch (_error) {
    return;
  }
  try {
    const chunk = Buffer.alloc(CHUNK_BYTES);
    const decoder = new StringDecoder("utf8");
    let position = progress.offset;
    let rest = "";
    let read;
    while ((read = fs.readSync(handle, chunk, 0, CHUNK_BYTES, position)) > 0) {
      const lastBreak = chunk.lastIndexOf(10, read - 1);
      if (lastBreak >= 0) progress.offset = position + lastBreak + 1;
      position += read;
      const lines = (rest + decoder.write(chunk.subarray(0, read))).split("\n");
      rest = lines.pop();
      for (const line of lines) countLine(ledger, progress, line, path.basename(file, ".jsonl"), firstDay, lastDay);
    }
    ledger.files.set(file, progress);
  } catch (_error) {
  } finally {
    fs.closeSync(handle);
  }
}

function countLine(ledger, progress, raw, fileSession, firstDay, lastDay) {
  if (raw.includes(READ_MARKER) && raw.includes('"user"') && !progress.started) progress.ours = true;
  if (!raw.includes('"usage"')) return;
  let line;
  try {
    line = JSON.parse(raw);
  } catch (_error) {
    return;
  }
  if (!line || line.type !== "assistant" || !line.message || !line.message.usage) return;
  progress.started = true;
  const at = Date.parse(line.timestamp);
  const id = line.message.id || line.requestId || line.uuid;
  const session = typeof line.sessionId === "string" && line.sessionId.trim() ? line.sessionId : fileSession;
  if (!Number.isFinite(at) || !id || !SESSION_ID.test(session)) return;
  const day = dayOf(at);
  const tokens = usedTokens(line.message.usage);
  if (day < firstDay || day > lastDay || tokens === 0) return;
  if (!ledger.seen.has(session) || day < ledger.seen.get(session)) ledger.seen.set(session, day);
  if (progress.ours) return;
  const key = shortHash(String(id));
  const claimed = ledger.messages.get(key);
  if (!claimed) ledger.messages.set(key, [session, day, tokens]);
  else if (tokens > claimed[2]) claimed[2] = tokens;
}

function usedTokens(usage) {
  return COUNTED_FIELDS.map((field) => usage[field])
    .filter((count) => Number.isSafeInteger(count) && count > 0)
    .reduce((sum, count) => sum + count, 0);
}

function changedDays(ledger) {
  const today = dayOf(Date.now());
  const firstDay = dayOf(Date.now() - WINDOW_DAYS * DAY_MS);
  const lastDay = dayOf(Date.now() + DAY_MS);
  const totals = new Map();
  for (const [session, day] of ledger.seen) totals.set(`${day} ${session}`, 0);
  for (const [session, day, tokens] of ledger.messages.values()) {
    const key = `${day} ${session}`;
    totals.set(key, Math.min((totals.get(key) || 0) + tokens, MAX_TOKENS_IN_A_DAY));
  }
  return [...totals]
    .map(([key, tokens]) => ({ day: key.slice(0, 10), key, session: key.slice(11), tokens }))
    .filter(({ day, key, tokens }) => {
      const sendable = day >= firstDay && day <= lastDay && ledger.refused.get(key) !== today;
      return sendable && ledger.sent.get(key) !== tokens;
    });
}

function groupBySession(changes) {
  const sessions = new Map();
  for (const change of changes) {
    if (!sessions.has(change.session)) sessions.set(change.session, []);
    sessions.get(change.session).push(change);
  }
  return [...sessions.values()];
}

async function sendChanges(link, ledger, afterSend) {
  const sentTo = shortHash(`${link.url} ${link.token}`);
  if (ledger.sentTo !== sentTo) {
    ledger.refused.clear();
    ledger.sent.clear();
    ledger.sentTo = sentTo;
  }
  const sessions = groupBySession(changedDays(ledger));
  const waiting = [];
  while (sessions.length > 0) waiting.push(sessions.splice(0, SESSIONS_PER_SEND).flat());
  let refusals = 0;
  while (waiting.length > 0 && refusals < MOST_REFUSALS_IN_A_RUN) {
    const changes = waiting.shift();
    const body = groupBySession(changes).map((days) => ({
      session_id: days[0].session,
      days: days.map(({ day, tokens }) => ({ day, tokens })),
    }));
    const status = await post(link, "/webhooks/claude-code/tokens", { sessions: body });
    if (status === 200) {
      for (const { key, tokens } of changes) ledger.sent.set(key, tokens);
    } else if (status === 422 && changes.length > 1) {
      const half = Math.ceil(changes.length / 2);
      waiting.unshift(changes.slice(0, half), changes.slice(half));
    } else if (status === 422) {
      ledger.refused.set(changes[0].key, dayOf(Date.now()));
      refusals += 1;
    } else {
      return;
    }
    afterSend();
  }
}

function dayOf(at) {
  return new Date(at).toISOString().slice(0, 10);
}

function shortHash(value) {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 20);
}

if (require.main === module) {
  main().then(
    () => {},
    () => {}
  );
}
