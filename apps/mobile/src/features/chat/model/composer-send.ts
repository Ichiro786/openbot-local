// Native blur and clear events end these holds. Let typing resume if an event is lost.
const FIELD_EVENT_LIMIT_MS = 500;

export function createComposerSendGate() {
  let submitted = false;
  let closingUntil = 0;
  let resetUntil = 0;
  return {
    focus() {
      submitted = false;
      closingUntil = 0;
      resetUntil = 0;
    },
    edit() {
      submitted = false;
    },
    allowRetry() {
      submitted = false;
    },
    submit(fieldFocused: boolean): boolean {
      if (submitted) return false;
      submitted = true;
      closingUntil = fieldFocused ? performance.now() + FIELD_EVENT_LIMIT_MS : 0;
      return true;
    },
    holdFieldText() {
      resetUntil = performance.now() + FIELD_EVENT_LIMIT_MS;
    },
    releaseFieldText() {
      resetUntil = 0;
    },
    ignoresFieldText(): boolean {
      return performance.now() < Math.max(closingUntil, resetUntil);
    },
    endEditing(): boolean {
      const sentDraft = closingUntil > 0;
      closingUntil = 0;
      return sentDraft;
    },
  };
}
