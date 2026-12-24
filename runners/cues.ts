import { prepareCustomCues, stopCustomCues, useCustomCue } from "../personal-sounds";
import { signal } from "ziran";
import { duration, play, stop } from "ziran/audio/audio";
import bellSound from "../sounds/bell.opus";
import breathInSound from "../sounds/breath-in.opus";
import breathOutSound from "../sounds/breath-out.opus";
import holdSound from "../sounds/hold.opus";
import { stopNarration } from "../narration";
import { stopMusic } from "../music";
import { numberSetting } from "../settings";

// The session sounds: one voice per cue, mixed by the audio service. When
// the service is absent (a host without sound) every play returns 0 and
// the session stays silent.
let bellVoice = 0;
let inhaleVoice = 0;
let exhaleVoice = 0;
let holdVoice = 0;

// Set while the asked-for hold tone cannot be played; shown as a notice.
export const cueNotice = signal("");

// Resolve and decode the clips before starting the animation clock.
export function prepareBreathCues(): void {
  prepareCustomCues();
  duration(breathInSound);
  duration(breathOutSound);
  duration(bellSound);
  duration(holdSound);
}

export function playBell(): void {
  stop(bellVoice);
  if (useCustomCue("bell")) return;
  bellVoice = play(bellSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function playBreathIn(): void {
  stop(inhaleVoice);
  if (useCustomCue("breath_in")) return;
  inhaleVoice = play(breathInSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function playBreathOut(): void {
  stop(exhaleVoice);
  if (useCustomCue("breath_out")) return;
  exhaleVoice = play(breathOutSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function playHold(): void {
  stop(holdVoice);
  holdVoice = play(holdSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
  const notice = holdVoice === 0 ? "practice_cue_failed" : "";
  if (cueNotice.value !== notice) {
    cueNotice.value = notice;
  }
}

export function stopSessionSounds(): void {
  stopMusic();
  stopNarration();
  stopCues();
}

export function stopCues(): void {
  stopCustomCues();
  stop(bellVoice);
  stop(inhaleVoice);
  stop(exhaleVoice);
  stop(holdVoice);
  bellVoice = 0;
  inhaleVoice = 0;
  exhaleVoice = 0;
  holdVoice = 0;
}
