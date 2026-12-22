import { signal } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import type { Element } from "ziran";
import { t } from "./locale";

// Status and error messages never sit in the page: each is a toast, shown
// while its message is not empty. Dismissing it hides that message until it
// changes or the screen does. State lives here so a rebuild cannot undo that.
const messages: Record<string, () => string> = {};
const toasts: Record<string, Element> = {};
const dismissed: Record<string, string> = {};
const revision = signal(0);
let language: () => number = () => 0;

// The app's language, for the × button's accessible name.
export function setToastLocale(locale: () => number): void {
  language = locale;
}

export function closeToastLabel(): string {
  return t(language(), "toast_close");
}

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
        closeLabel={closeToastLabel}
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
