import { play, stop } from "ziran/audio/audio";
import bellSound from "../sounds/bell.opus";
import breathInSound from "../sounds/breath-in.opus";
import breathOutSound from "../sounds/breath-out.opus";

// The session sounds: one voice per cue, mixed by the audio service. When
// the service is absent (a host without sound) every play returns 0 and
// the session stays silent.
let bellVoice = 0;
let inhaleVoice = 0;
let exhaleVoice = 0;

export function playBell(): void {
  stop(bellVoice);
  bellVoice = play(bellSound, { volume: 1 });
}

export function playBreathIn(): void {
  stop(inhaleVoice);
  inhaleVoice = play(breathInSound, { volume: 1 });
}

export function playBreathOut(): void {
  stop(exhaleVoice);
  exhaleVoice = play(breathOutSound, { volume: 1 });
}

export function stopSessionSounds(): void {
  stop(bellVoice);
  stop(inhaleVoice);
  stop(exhaleVoice);
  bellVoice = 0;
  inhaleVoice = 0;
  exhaleVoice = 0;
}
