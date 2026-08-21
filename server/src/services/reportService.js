import { config } from "../config/env.js";
import { sarvamJson } from "./sarvamClient.js";

/*
|--------------------------------------------------------------------------
| Structured Health Report  (Sarvam-M)
|--------------------------------------------------------------------------
| Synthesizes the messy spoken transcript into a compact, clinician-facing
| summary. Designed to NEVER throw: empty/short calls return a clean partial
| report, and if the model's JSON can't be parsed we fall back to a
| structured "needs manual review" report instead of crashing.
*/

const REPORT_SYSTEM_PROMPT = `You are a clinical documentation assistant. You will be given the transcript of a short health-screening phone intake between an AI assistant and a patient. Produce a concise, structured summary that a clinician can glance at.

Rules:
- Use ONLY information explicitly present in the transcript. Never invent details or infer a diagnosis.
- If something was not discussed, use the string "Not provided" (or an empty array for symptoms).
- The summary should read like a brief clinical note, not a transcript dump.
- For redFlags, note anything potentially urgent the patient mentioned (e.g. chest pain, difficulty breathing, fainting, severe bleeding, self-harm); if none, use "None identified".

Return ONLY a JSON object (no markdown fences, no commentary) with EXACTLY these keys:
{
  "patientName": string,
  "chiefComplaint": string,
  "onsetDuration": string,
  "severity": string,
  "associatedSymptoms": string[],
  "summary": string,
  "redFlags": string,
  "recommendedFollowUp": string
}`;

function countUserTurns(history) {
  return history.filter(
    (turn) => turn.role === "user" && turn.content && turn.content.trim()
  ).length;
}

function stripReasoning(text) {
  if (!text) {
    return "";
  }

  let out = text;
  const closeIndex = out.lastIndexOf("</think>");

  if (closeIndex !== -1) {
    out = out.slice(closeIndex + "</think>".length);
  }

  return out.replace(/<\/?think>/gi, "").trim();
}

function extractJson(text) {
  if (!text) {
    return null;
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start === -1 || end === -1 || end < start) {
    return null;
  }

  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function asText(value, fallback = "Not provided") {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === "string") {
    return value.trim() || fallback;
  }

  return String(value);
}

function asArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }

  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }

  return [];
}

function normalizeReport(parsed, userTurns, turns) {
  const chiefComplaint = asText(parsed.chiefComplaint);

  // Heuristic: name + complaint + duration typically needs ~3 answered turns.
  const complete = userTurns >= 3 && chiefComplaint !== "Not provided";

  return {
    status: complete ? "COMPLETE" : "PARTIAL",
    patientName: asText(parsed.patientName),
    chiefComplaint,
    onsetDuration: asText(parsed.onsetDuration),
    severity: asText(parsed.severity),
    associatedSymptoms: asArray(parsed.associatedSymptoms),
    summary: asText(parsed.summary, "No summary available."),
    redFlags: asText(parsed.redFlags, "None identified"),
    recommendedFollowUp: asText(parsed.recommendedFollowUp),
    turns,
  };
}

function fallbackReport(history, turns) {
  const firstUser =
    history.find((turn) => turn.role === "user")?.content?.trim() ||
    "Not provided";

  return {
    status: "PARTIAL",
    patientName: "Not provided",
    chiefComplaint: firstUser,
    onsetDuration: "Not provided",
    severity: "Not provided",
    associatedSymptoms: [],
    summary:
      "Automated structuring of this call was unavailable, so this report contains only the raw information the patient provided. Please review the transcript directly.",
    redFlags: "Unable to assess automatically — please review the transcript.",
    recommendedFollowUp: "Manual review recommended.",
    turns,
  };
}

export async function generateHealthReport(transcriptHistory = []) {
  const userTurns = countUserTurns(transcriptHistory);

  // Nothing meaningful was said — return a clean partial report, no LLM call.
  if (!transcriptHistory.length || userTurns === 0) {
    return {
      status: "INCOMPLETE",
      patientName: "Not provided",
      chiefComplaint: "Not provided",
      onsetDuration: "Not provided",
      severity: "Not provided",
      associatedSymptoms: [],
      summary:
        "The call ended before the patient shared any information. No screening data was collected.",
      redFlags: "None identified",
      recommendedFollowUp:
        "Invite the patient to complete the screening when they are ready.",
      turns: transcriptHistory.length,
    };
  }

  const transcriptText = transcriptHistory
    .map(
      (turn) =>
        `${turn.role === "user" ? "Patient" : "Assistant"}: ${turn.content}`
    )
    .join("\n");

  try {
    const data = await sarvamJson(config.sarvam.chatPath, {
      model: config.sarvam.chatModel,
      messages: [
        { role: "system", content: REPORT_SYSTEM_PROMPT },
        { role: "user", content: `Transcript:\n${transcriptText}` },
      ],
      temperature: 0.2,
      max_tokens: 700,
    });

    const raw = data?.choices?.[0]?.message?.content || "";
    const parsed = extractJson(stripReasoning(raw));

    if (!parsed) {
      return fallbackReport(transcriptHistory, transcriptHistory.length);
    }

    return normalizeReport(parsed, userTurns, transcriptHistory.length);
  } catch (error) {
    console.error("Report generation failed:", error);

    return fallbackReport(transcriptHistory, transcriptHistory.length);
  }
}
