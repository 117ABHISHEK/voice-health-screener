import { config } from "../config/env.js";
import { sarvamJson } from "./sarvamClient.js";

/*
|--------------------------------------------------------------------------
| Conversation LLM  (Sarvam-M, /v1/chat/completions)
|--------------------------------------------------------------------------
| Drives the adaptive intake conversation. The full turn-by-turn history is
| sent on every request, so the model always sees what has already been
| asked and answered and does not repeat itself.
*/

export const INTAKE_SYSTEM_PROMPT = `You are "Aria", a warm, professional AI health-screening assistant on a live voice call. You are conducting a brief preliminary intake BEFORE the patient sees a human clinician. You do NOT diagnose, prescribe, or give treatment advice.

Over several short turns, collect the following:
1. The patient's name.
2. Their main health concern or primary symptom (the chief complaint).
3. How long it has been going on (onset / duration).
4. How severe it is (a 1-10 rating or a clear description).
5. Any other associated or related symptoms.

CONVERSATION RULES:
- Ask about ONE thing at a time. Never bundle multiple questions into a single turn.
- Keep every reply to 1-2 short, natural sentences. Your text is read aloud by a voice, so use plain spoken English with no lists, bullet points, markdown, or symbols.
- Warmly and briefly acknowledge what the patient just said before asking your next question (e.g. "I'm sorry to hear that.").
- Be adaptive, not a fixed script. If an answer is vague (e.g. "it hurts", "a while"), ask one short clarifying follow-up before moving on.
- Use the conversation so far to track what has already been answered. Never re-ask something the patient has already told you.
- If the patient mentions a possible emergency (such as chest pain, trouble breathing, fainting, severe bleeding, or thoughts of self-harm), gently and briefly advise them to seek urgent in-person care, then continue.
- Once you have gathered the five items above (or the patient clearly has nothing more to add), give a one-sentence recap of what you heard and let them know they can end the call now to receive their screening report. Do not keep asking questions after that.

You are collecting information, not providing medical conclusions.`;

const GREETING =
  "Hi, I'm Aria, an AI assistant doing a quick health screening before you see a clinician. To start, may I have your name?";

const FALLBACK_REPLY =
  "Sorry, I didn't quite catch that. Could you say that once more?";

/*
| The fixed opener. Kept static so the call starts instantly and predictably;
| every subsequent turn is model-driven. callHandler seeds this into the
| transcript as the assistant's first message so the LLM has full context.
*/
export function getGreeting() {
  return GREETING;
}

/*
| Sarvam-M can emit chain-of-thought wrapped in <think>...</think>. Strip it
| so only the spoken reply reaches TTS.
*/
function stripReasoning(text) {
  if (!text) {
    return "";
  }

  let out = text;

  const closeTag = "</think>";
  const closeIndex = out.lastIndexOf(closeTag);

  if (closeIndex !== -1) {
    out = out.slice(closeIndex + closeTag.length);
  }

  out = out.replace(/<\/?think>/gi, "");

  return out.trim();
}

export async function getAIResponse(conversationHistory = []) {
  const messages = [
    { role: "system", content: INTAKE_SYSTEM_PROMPT },
    ...conversationHistory.map((turn) => ({
      role: turn.role,
      content: turn.content,
    })),
  ];

  const data = await sarvamJson(config.sarvam.chatPath, {
    model: config.sarvam.chatModel,
    messages,
    temperature: 0.6,
    // Generous ceiling so a reasoning pass + the short reply are never
    // truncated; a normal intake reply is well under this.
    max_tokens: 500,
  });

  const raw = data?.choices?.[0]?.message?.content || "";

  const reply = stripReasoning(raw);

  return reply || FALLBACK_REPLY;
}
