import { duration, play, stop } from "ziran/audio/audio";
import bellSound from "../sounds/bell.opus";
import breathInSound from "../sounds/breath-in.opus";
import breathOutSound from "../sounds/breath-out.opus";
import { stopNarration } from "../narration";
import { stopMusic } from "../music";
import { numberSetting } from "../settings";

// The session sounds: one voice per cue, mixed by the audio service. When
// the service is absent (a host without sound) every play returns 0 and
// the session stays silent.
let bellVoice = 0;
let inhaleVoice = 0;
let exhaleVoice = 0;

// Resolve and decode the three clips before starting the animation clock.
export function prepareBreathCues(): void {
  duration(breathInSound);
  duration(breathOutSound);
  duration(bellSound);
}

export function playBell(): void {
  stop(bellVoice);
  bellVoice = play(bellSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function playBreathIn(): void {
  stop(inhaleVoice);
  inhaleVoice = play(breathInSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function playBreathOut(): void {
  stop(exhaleVoice);
  exhaleVoice = play(breathOutSound, {
    volume: numberSetting("sound_volume", 100, 0, 100) / 100
  });
}

export function stopSessionSounds(): void {
  stopMusic();
  stopNarration();
  stopCues();
}

export function stopCues(): void {
  stop(bellVoice);
  stop(inhaleVoice);
  stop(exhaleVoice);
  bellVoice = 0;
  inhaleVoice = 0;
  exhaleVoice = 0;
}
