// Shows each message for a few seconds in #toasts, as
// <dialog class=toast open><p class=message>, set as text.
export function toast(...messages: string[]) {
  let box = document.getElementById("toasts");
  if (!box) return;
  for (let message of messages) {
    if (!message) continue;
    let el = document.createElement("dialog");
    el.className = "toast";
    el.open = true;
    let p = el.appendChild(document.createElement("p"));
    p.className = "message";
    p.textContent = message;
    box.append(el);
    setTimeout(() => el.remove(), 3e3);
  }
}
