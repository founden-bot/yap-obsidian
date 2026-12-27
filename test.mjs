#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const textMod = await import(path.join(here, ".test-text.mjs"));
const accountMod = await import(path.join(here, ".test-account.mjs"));

const {
  polish,
  applyWords,
  addWord,
  writeMine,
  extractVaultWords,
  applyWikilinks,
  smartSpace,
  formatTimestamp,
  formatTranscriptMarkdown,
  formatTranscriptCallout,
} = textMod;

const { readLease, hasActivePro, isFreeTrial, sendSignInCode, verifySignInCode, refreshAccount, getPlansUrl } = accountMod;

// 1. Polish tests
assert.equal(polish("um hello world"), "Hello world.");
assert.equal(polish("uh i think so"), "I think so.");
assert.equal(polish("[BLANK_AUDIO] test note"), "Test note.");
assert.equal(
  polish("first line new paragraph second line question mark", { applyCommands: true }),
  "First line.\n\nSecond line?"
);
assert.equal(polish("already finished!"), "Already finished!");

// 2. Custom words & saved texts tests
const words = addWord([], "Krstić", "Kirstitsch");
assert.ok(words && words.length === 1);
const words2 = addWord(words, "PostgreSQL", "post gres");
assert.equal(applyWords("We met Kirstitsch to review post gres.", words2), "We met Krstić to review PostgreSQL.");
assert.equal(
  writeMine("insert meeting template please", {
    words: words2,
    texts: [{ name: "meeting template", text: "## Notes\n- Attendees:\n- Actions:" }],
  }),
  "insert ## Notes\n- Attendees:\n- Actions: please"
);
assert.equal(
  writeMine("Meeting template.", {
    words: words2,
    texts: [{ name: "meeting template", text: "## Notes\n- Actions:" }],
  }),
  "## Notes\n- Actions:"
);

// 3. Vault vocabulary & [[wikilinks]] tests
const vaultWords = extractVaultWords(
  ["2026-12-25", "Index", "Notes", "Dr. Elena Vasquez", "Project Chimera", "in2comp", "ok"],
  ["Elena Vasquez", "Home"]
);
assert.deepEqual(
  vaultWords.map((w) => w.word),
  ["Dr. Elena Vasquez", "Project Chimera", "in2comp", "Elena Vasquez"]
);
assert.equal(
  applyWords("Spoke with elena vasquez about in 2 comp today.", vaultWords),
  "Spoke with Elena Vasquez about in2comp today."
);
assert.equal(
  applyWords("Spoke with Elena Vasquez about Project Chimera.", vaultWords),
  "Spoke with Elena Vasquez about Project Chimera."
);
assert.equal(
  applyWikilinks(
    "Met Elena Vasquez on Project Chimera (see [[Project Chimera]] and `Project Chimera`).",
    ["Elena Vasquez", "Project Chimera"]
  ),
  "Met [[Elena Vasquez]] on [[Project Chimera]] (see [[Project Chimera]] and `Project Chimera`)."
);

// 4. Smart spacing & transcript markdown formatting
assert.equal(smartSpace(".", "Next sentence."), " Next sentence.");
assert.equal(smartSpace(" ", "Next sentence."), "Next sentence.");
assert.equal(smartSpace("(", "inside"), "inside");
assert.equal(smartSpace("", "Start."), "Start.");
assert.equal(formatTimestamp(0), "00:00");
assert.equal(formatTimestamp(125), "02:05");
assert.equal(formatTimestamp(3661), "1:01:01");

const md = formatTranscriptMarkdown(
  "interview.m4a",
  [
    { startSec: 0, text: "First answer." },
    { startSec: 28, text: "Second answer." },
  ],
  { includeTimestamps: true, truncatedAtMinutes: 10 }
);
assert.ok(md.includes("# Transcript: interview.m4a"));
assert.ok(md.includes("Source: ![[interview.m4a]]"));
assert.ok(md.includes("**[00:00]** First answer."));
assert.ok(md.includes("**[00:28]** Second answer."));
assert.ok(md.includes("Stopped at 10 minutes"));
assert.ok(md.includes("https://yapapp.cc/obsidian?utm_source=obsidian&utm_medium=plugin&utm_campaign=obsidian-plugin&from=plugin#pro"));

assert.equal(
  formatTranscriptCallout("memo.m4a", [{ startSec: 0, text: "One." }, { startSec: 20, text: " " }, { startSec: 41, text: "Two." }], { includeTimestamps: true }),
  "> [!quote]+ Transcript: memo.m4a\n> **[00:00]** One.\n>\n> **[00:41]** Two."
);

// 4b. Long recordings are cut in a pause, and silence is never sent to the model
const { pieceEnds, isSilent } = await import(path.join(here, ".test-engine.mjs"));
const RATE = 16_000;
const talk = new Float32Array(70 * RATE).map((_, i) => 0.2 * Math.sin(i / 9));
talk.fill(0, 21 * RATE, 21.4 * RATE);
talk.fill(0, 45 * RATE, 45.4 * RATE);
const ends = pieceEnds(talk, talk.length).map((at) => at / RATE);
assert.equal(ends.length, 3);
assert.ok(ends[0] > 21 && ends[0] < 21.4, `first cut in the pause, not at ${ends[0]}`);
assert.ok(ends[1] > 45 && ends[1] < 45.4, `second cut in the pause, not at ${ends[1]}`);
assert.equal(ends[2], 70);
assert.deepEqual(pieceEnds(talk, 10 * RATE), [10 * RATE]);
assert.equal(isSilent(new Float32Array(RATE)), true);
assert.equal(isSilent(talk), false);

// 4c. Obsidian's workers carry Node's process: the worker hides it before the speech library starts
const { SPEECH_WORKER_SOURCE } = await import(path.join(here, ".test-worker.mjs"));
assert.ok(SPEECH_WORKER_SOURCE.startsWith('try{Object.defineProperty(globalThis,"process"'));

// 5. Account lease & offline tests
const makeLease = (payload) =>
  `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
const now = Date.UTC(2026, 11, 25, 16, 0, 0);
const activeLease = readLease(
  makeLease({
    kind: "lease",
    allowed: true,
    issuedAt: now - 3600_000,
    expiresAt: now + 3600_000,
    until: now + 30 * 86400_000,
  })
);
assert.ok(activeLease);
assert.equal(hasActivePro({ token: "a".repeat(64), email: "u@example.com", lease: activeLease, checkAgainAt: now }, now), true);

// A sign-in from before the site signed the offline end: 7 days from issuedAt, never past until
const offlineGraceLease = readLease(
  makeLease({
    kind: "lease",
    allowed: true,
    issuedAt: now - 2 * 86400_000,
    expiresAt: now - 3600_000,
    until: now + 10 * 86400_000,
  })
);
assert.equal(hasActivePro({ token: "a".repeat(64), email: "u@example.com", lease: offlineGraceLease, checkAgainAt: now }, now), true);

// Expired past 7-day offline window
const staleLease = readLease(
  makeLease({
    kind: "lease",
    allowed: true,
    issuedAt: now - 8 * 86400_000,
    expiresAt: now - 3600_000,
    until: now + 10 * 86400_000,
  })
);
assert.equal(hasActivePro({ token: "a".repeat(64), email: "u@example.com", lease: staleLease, checkAgainAt: now }, now), false);

// The site signs how long Pro works without a connection: a year for a plan paid once, never past a plan's end
const leaseFor = (payload) => ({ token: "a".repeat(64), email: "u@example.com", lease: readLease(makeLease({ kind: "lease", allowed: true, issuedAt: now, expiresAt: now + 86400_000, ...payload })), checkAgainAt: now });
const forGood = leaseFor({ state: "pro", until: now + 86400_000, offlineUntil: now + 365 * 86400_000 });
assert.equal(hasActivePro(forGood, now + 60 * 86400_000), true, "paid once: still Pro after 60 days offline");
assert.equal(hasActivePro(forGood, now + 366 * 86400_000), false);
const monthly = leaseFor({ state: "pro", until: now + 20 * 86400_000, offlineUntil: now + 20 * 86400_000 });
assert.equal(hasActivePro(monthly, now + 19 * 86400_000), true, "a plan: Pro until its end, offline too");
assert.equal(hasActivePro(monthly, now + 21 * 86400_000), false);

const freeTrialLease = readLease(
  makeLease({
    kind: "lease",
    allowed: true,
    state: "free",
    issuedAt: now,
    expiresAt: now + 86400_000,
    until: now + 7 * 86400_000,
  })
);
assert.equal(
  isFreeTrial({ token: "a".repeat(64), email: "u@example.com", lease: freeTrialLease, checkAgainAt: now }, now),
  true
);
assert.equal(
  isFreeTrial({ token: "a".repeat(64), email: "u@example.com", lease: activeLease, checkAgainAt: now }, now),
  false
);

// Mocked HTTP sign-in flow
const calls = [];
const mockPost = async (url, body, token) => {
  calls.push({ url, body, token });
  if (url.endsWith("/api/account/code")) return { status: 200, json: { ok: true } };
  if (url.endsWith("/api/account/verify")) {
    return {
      status: 200,
      json: {
        email: body.email,
        lease: makeLease({ kind: "lease", allowed: true, expiresAt: now + 86400_000, issuedAt: now, until: now + 30 * 86400_000 }),
        checkAgainAt: now + 12 * 3600_000,
        free: "started",
      },
    };
  }
  if (url.endsWith("/api/desktop/license")) {
    return {
      status: 200,
      json: {
        lease: makeLease({ kind: "lease", allowed: true, expiresAt: now + 86400_000, issuedAt: now, until: now + 30 * 86400_000 }),
        checkAgainAt: now + 12 * 3600_000,
      },
    };
  }
  if (url.endsWith("/api/desktop/link")) {
    return { status: 200, json: { url: "https://yapapp.cc/app?token=abc" } };
  }
  return { status: 404, json: {} };
};

await sendSignInCode("writer@example.com", mockPost);
const verified = await verifySignInCode("writer@example.com", "123456", mockPost);
assert.equal(verified.account.email, "writer@example.com");
assert.equal(verified.account.token.length, 64);
assert.equal(hasActivePro(verified.account, now), true);
const refreshed = await refreshAccount(verified.account, mockPost);
assert.ok(refreshed && hasActivePro(refreshed, now));
const link = await getPlansUrl(verified.account, "https://yapapp.cc/pricing", mockPost, "obsidian");
assert.equal(link, "https://yapapp.cc/app?token=abc");
assert.deepEqual(calls.at(-1).body, { action: "plugin_pro", plugin: "obsidian" });
assert.equal(calls.length, 4);

// 6. Manifest, versions, README, and build artifacts checks
const manifest = JSON.parse(fs.readFileSync(path.join(here, "manifest.json"), "utf8"));
const versions = JSON.parse(fs.readFileSync(path.join(here, "versions.json"), "utf8"));
const readme = fs.readFileSync(path.join(here, "README.md"), "utf8");
assert.equal(manifest.id, "yap-voice-dictation");
assert.ok(!/obsidian/i.test(manifest.id) && !/obsidian/i.test(manifest.name));
assert.ok(!/plugin/i.test(manifest.id) && !/plugin/i.test(manifest.name));
assert.ok(manifest.description.endsWith("."));
assert.ok(manifest.description.length <= 250);
assert.equal(versions[manifest.version], manifest.minAppVersion);
assert.ok(!readme.includes("\u2014"), "README must not contain em-dashes");
assert.ok(fs.existsSync(path.join(here, "main.js")));
assert.ok(fs.existsSync(path.join(here, "styles.css")));
assert.ok(fs.existsSync(path.join(here, `yap-obsidian-${manifest.version}.zip`)));

// Clean temporary test bundles
for (const name of ["text", "account", "engine", "worker"]) fs.rmSync(path.join(here, `.test-${name}.mjs`), { force: true });

console.log("All Yap for Obsidian unit and compliance tests passed.");
