import { signal } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import type { Element } from "ziran";

// Status and error messages never sit in the page: each is a toast, shown
// while its message is not empty. Dismissing it hides that message until it
// changes or the screen does. State lives here so a rebuild cannot undo that.
const messages: Record<string, () => string> = {};
const toasts: Record<string, Element> = {};
const dismissed: Record<string, string> = {};
const revision = signal(0);

// A new screen is a new occasion: let its messages appear again.
export function resetToasts(): void {
  for (const id in dismissed) {
    dismissed[id] = "";
  }
  revision.value++;
}

export function toast(id: string, message: () => string): Element {
  messages[id] = message;
  let element = toasts[id];
  if (element === undefined) {
    element = (
      <Snackbar
        id={id}
        open={() => {
          revision.value;
          const text = messages[id]();
          if (text === "") {
            dismissed[id] = "";
          }
          return text !== "" && text !== dismissed[id];
        }}
        message={() => messages[id]()}
        autoHideDuration={6000}
        onClose={() => {
          dismissed[id] = messages[id]();
          revision.value++;
        }}
      />
    );
    toasts[id] = element;
  }
  return element;
}
