// A form's fields as an object of strings, for the validators
// (data/validators.ts). A name ending in "[]" collects every value under the
// name without it.
export function formData(form: HTMLFormElement | null | undefined, submitter?: HTMLElement) {
  let o: Record<string, any> = {};
  if (!form) return o;
  let data: FormData;
  try {
    data = new FormData(form, submitter);
  } catch {
    // `submitter` isn't one of this form's submit buttons.
    data = new FormData(form);
  }
  for (let [key, value] of data.entries()) {
    if (key.endsWith("[]")) {
      key = key.slice(0, -2);
      (o[key] ??= []).push(value);
    } else {
      o[key] = value;
    }
  }
  return o;
}

// The form an element is in (or is).
export function formOf(el: Element): HTMLFormElement | undefined {
  return el instanceof HTMLFormElement
    ? el
    : ((el as HTMLInputElement).form ?? el.closest("form") ?? undefined);
}

// Asks the question in the data-confirm of the button that was pressed (the
// element with the handler, or the button that submitted its form). False:
// the coach said Cancel.
export function confirmed(e: Event, el: HTMLElement) {
  let button = e instanceof SubmitEvent && e.submitter instanceof HTMLElement ? e.submitter : el;
  let question = button.dataset.confirm;
  return !question || window.confirm(question);
}
