// WINNIE-AI-01: opt-in test-account observation only.
// No message content, user ID, token, or reply is recorded or sent.
type ObserveEvent = {
  type?: string;
  source?: { type?: string; userId?: string };
  message?: { type?: string; text?: string };
};

export function observeAiEvent(event: ObserveEvent): void {
  try {
    if (process.env.WINNIE_AI_CAPTURE_MODE !== "observe") return;
    const allowed = process.env.WINNIE_AI_TEST_USER_ID?.trim();
    if (!allowed || event.source?.type !== "user" ||
        event.source.userId !== allowed || event.type !== "message" ||
        event.message?.type !== "text" ||
        typeof event.message.text !== "string" ||
        !event.message.text.trim()) return;
    console.info("WINNIE_AI01_TEST_TEXT_RECEIVED", {
      characters: Array.from(event.message.text).length
    });
  } catch {
    // Observation must never interrupt the existing webhook.
  }
}
