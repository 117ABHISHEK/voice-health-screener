/*
 * Offline pipeline test for the voice-health-screener server.
 *
 * Drives the real callHandler state machine (setupCallWebSocket) end to end
 * with global fetch mocked to return Sarvam-shaped responses — no network and
 * no API key required. Run with:  npm test   (from the server/ directory)
 *
 * Covers the behaviours this project is judged on: greeting, turn-taking,
 * conversation state, report generation, and every failure path (silence,
 * STT failure, TTS failure, empty call, report-generation failure).
 */

import assert from "node:assert";
import { EventEmitter } from "node:events";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(__dirname, "../src/websocket/callHandler.js");

// --- Sarvam mock -----------------------------------------------------------

const MOCK = {
  sttQueue: [],
  sttFail: false,
  ttsFail: false,
  chatFail: false,
  fakeAudio: "QUJDRA==", // stand-in base64 WAV clip
};

const jsonResponse = (data) => ({
  ok: true,
  status: 200,
  statusText: "OK",
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const errorResponse = (status = 500) => ({
  ok: false,
  status,
  statusText: "Server Error",
  json: async () => ({}),
  text: async () => "simulated upstream failure",
});

globalThis.fetch = async (url, options = {}) => {
  const u = String(url);

  if (u.includes("/speech-to-text")) {
    if (MOCK.sttFail) return errorResponse(503);
    return jsonResponse({ transcript: MOCK.sttQueue.length ? MOCK.sttQueue.shift() : "" });
  }

  if (u.includes("/text-to-speech")) {
    if (MOCK.ttsFail) return errorResponse(500);
    return jsonResponse({ audios: [MOCK.fakeAudio] });
  }

  if (u.includes("/v1/chat/completions")) {
    if (MOCK.chatFail) return errorResponse(500);
    const body = JSON.parse(options.body);
    const isReport = (body.messages[0]?.content || "").includes(
      "clinical documentation assistant"
    );

    if (isReport) {
      const report = {
        patientName: "Riya",
        chiefComplaint: "Severe headache",
        onsetDuration: "About two days",
        severity: "6 out of 10",
        associatedSymptoms: ["nausea", "light sensitivity"],
        summary:
          "Patient reports a two-day history of severe headache with associated nausea and light sensitivity.",
        redFlags: "None identified",
        recommendedFollowUp: "Advise clinician review within 24 hours.",
      };
      // Wrapped in reasoning + prose to exercise stripReasoning + extractJson.
      return jsonResponse({
        choices: [
          { message: { content: `<think>summarizing</think>Report:\n${JSON.stringify(report)}` } },
        ],
      });
    }

    return jsonResponse({
      choices: [
        {
          message: {
            content:
              "<think>decide next question</think>Thanks for sharing that. How long has it been going on?",
          },
        },
      ],
    });
  }

  throw new Error(`Unexpected fetch to ${u}`);
};

// --- Fake ws / wss ---------------------------------------------------------

class FakeWs extends EventEmitter {
  constructor() {
    super();
    this.OPEN = 1;
    this.readyState = 1;
    this.sent = [];
    this.handlers = {};
  }
  on(event, cb) {
    this.handlers[event] = cb;
    return this;
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  events() {
    return this.sent.map((m) => m.event);
  }
  last(event) {
    return [...this.sent].reverse().find((m) => m.event === event);
  }
  count(event) {
    return this.sent.filter((m) => m.event === event).length;
  }
}

// Set the key BEFORE importing the module graph (config reads it at import).
process.env.SARVAM_API_KEY = "test-key";

const { setupCallWebSocket } = await import(pathToFileURL(SERVER).href);

function newConnection() {
  const wss = new EventEmitter();
  setupCallWebSocket(wss);
  const ws = new FakeWs();
  wss.emit("connection", ws); // registers handlers + sends CONNECTED
  return ws;
}

const send = (ws, event) =>
  ws.handlers.message(Buffer.from(JSON.stringify({ event })), false);
const sendAudio = (ws) => ws.handlers.message(Buffer.from([1, 2, 3, 4]), true);
async function turn(ws, transcript) {
  MOCK.sttQueue.push(transcript);
  await sendAudio(ws);
  await send(ws, "END_TURN");
}

// --- Assertions ------------------------------------------------------------

let passed = 0;
function ok(label, cond) {
  assert.ok(cond, `FAILED: ${label}`);
  console.log(`  ✓ ${label}`);
  passed += 1;
}
function reset() {
  MOCK.sttQueue = [];
  MOCK.sttFail = MOCK.ttsFail = MOCK.chatFail = false;
}

// Quiet the handler's expected console.error noise during failure scenarios.
const realError = console.error;
const hushErrors = () => {
  console.error = () => {};
};
const restoreErrors = () => {
  console.error = realError;
};

// --- Scenarios -------------------------------------------------------------

async function scenarioFullCall() {
  console.log("\n[A] Full multi-turn call");
  reset();
  const ws = newConnection();

  ok("CONNECTED sent on connect", ws.events()[0] === "CONNECTED");

  await send(ws, "START_CALL");
  ok("CALL_STARTED emitted", ws.count("CALL_STARTED") === 1);
  const greeting = ws.last("AGENT_REPLY");
  ok("greeting AGENT_REPLY has kind 'greeting'", greeting.kind === "greeting");
  ok("greeting has audio clips", greeting.clips.length === 1 && greeting.audioAvailable === true);
  ok("greeting text mentions Aria", /aria/i.test(greeting.text));

  await turn(ws, "Hi, my name is Riya");
  ok("STATUS THINKING during turn", ws.count("STATUS") >= 1);
  ok("user transcript captured", ws.last("TRANSCRIPT_UPDATE").text === "Hi, my name is Riya");
  const r1 = ws.last("AGENT_REPLY");
  ok("agent reply is a 'reply' turn", r1.kind === "reply");
  ok("reasoning <think> stripped from reply", !/think/i.test(r1.text));

  await turn(ws, "I have a really bad headache");
  await turn(ws, "About two days now");
  await turn(ws, "Maybe six out of ten, and I feel nauseous");
  ok("four user transcripts recorded", ws.count("TRANSCRIPT_UPDATE") === 4);

  await send(ws, "END_CALL");
  ok("CALL_ENDED emitted", ws.count("CALL_ENDED") === 1);
  ok("REPORT_PENDING emitted", ws.count("REPORT_PENDING") === 1);

  const report = ws.last("FINAL_REPORT").report;
  ok("report status COMPLETE", report.status === "COMPLETE");
  ok("report has patient name", report.patientName === "Riya");
  ok("report has chief complaint", /headache/i.test(report.chiefComplaint));
  ok("associated symptoms parsed as array", Array.isArray(report.associatedSymptoms) && report.associatedSymptoms.length === 2);

  const ended = ws.last("CALL_ENDED");
  ok("server kept 4 user turns", ended.transcript.filter((t) => t.role === "user").length === 4);
  ok("server kept greeting + 4 replies", ended.transcript.filter((t) => t.role === "assistant").length === 5);
}

async function scenarioSilence() {
  console.log("\n[B] Silence / unclear audio");
  reset();
  const ws = newConnection();
  await send(ws, "START_CALL");
  const before = ws.count("TRANSCRIPT_UPDATE");

  await turn(ws, ""); // STT returns empty

  ok("no TRANSCRIPT_UPDATE added on silence", ws.count("TRANSCRIPT_UPDATE") === before);
  const reply = ws.last("AGENT_REPLY");
  ok("re-prompt AGENT_REPLY emitted", reply.kind === "reprompt");
  ok("re-prompt asks to repeat", /catch that|once more/i.test(reply.text));

  await turn(ws, "Sorry, my name is Alex");
  ok("recovers after silence", ws.last("TRANSCRIPT_UPDATE").text === "Sorry, my name is Alex");
}

async function scenarioEmptyCall() {
  console.log("\n[C] Immediate End Call (no answers)");
  reset();
  const ws = newConnection();
  await send(ws, "START_CALL");
  await send(ws, "END_CALL");

  const report = ws.last("FINAL_REPORT").report;
  ok("FINAL_REPORT still emitted", Boolean(report));
  ok("status INCOMPLETE", report.status === "INCOMPLETE");
  ok("no crash — fields defaulted", report.chiefComplaint === "Not provided");
}

async function scenarioSttFailure() {
  console.log("\n[D] STT upstream failure");
  reset();
  const ws = newConnection();
  await send(ws, "START_CALL");

  hushErrors();
  MOCK.sttFail = true;
  await sendAudio(ws);
  await send(ws, "END_TURN");
  restoreErrors();

  ok("TURN_ERROR emitted", ws.count("TURN_ERROR") === 1);
  ok("no FINAL_REPORT / no crash", ws.count("FINAL_REPORT") === 0);

  MOCK.sttFail = false;
  await turn(ws, "My name is Sam");
  ok("call recovers after STT failure", ws.last("TRANSCRIPT_UPDATE").text === "My name is Sam");
}

async function scenarioTtsFailure() {
  console.log("\n[E] TTS failure -> text-only");
  reset();
  hushErrors();
  MOCK.ttsFail = true;
  const ws = newConnection();
  await send(ws, "START_CALL");

  const greeting = ws.last("AGENT_REPLY");
  ok("greeting still delivered as text", Boolean(greeting.text));
  ok("no audio clips when TTS fails", greeting.clips.length === 0 && greeting.audioAvailable === false);

  await turn(ws, "My name is Jordan");
  restoreErrors();
  const reply = ws.last("AGENT_REPLY");
  ok("reply text present without audio", Boolean(reply.text) && reply.clips.length === 0);
}

async function scenarioReportFailure() {
  console.log("\n[F] Report generation failure -> fallback");
  reset();
  const ws = newConnection();
  await send(ws, "START_CALL");
  await turn(ws, "My name is Priya and I have chest pain");

  hushErrors();
  MOCK.chatFail = true; // report LLM call fails
  await send(ws, "END_CALL");
  restoreErrors();

  const report = ws.last("FINAL_REPORT").report;
  ok("FINAL_REPORT emitted despite LLM failure", Boolean(report));
  ok("fallback status PARTIAL", report.status === "PARTIAL");
  ok("fallback preserves first user utterance", /chest pain/i.test(report.chiefComplaint));
}

await scenarioFullCall();
await scenarioSilence();
await scenarioEmptyCall();
await scenarioSttFailure();
await scenarioTtsFailure();
await scenarioReportFailure();

console.log(`\n✅ All ${passed} assertions passed.`);
