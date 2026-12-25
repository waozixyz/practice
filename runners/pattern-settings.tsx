import type { ReactNode } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import {
  clampPatternPart,
  patternMaxSeconds,
  patternPartMinimum
} from "./pattern-phases";

// The patterns runner's settings body — preset through duration — as one
// portable standard React Native component. The words, the palette colors and
// the change callbacks arrive from the caller; the sound and playback rows
// stay with the app. Test IDs carry the runner's element ids so the same
// names work in the compiled app, the stock benchmark and the tests.

/** The duration stepper: open-ended at the minimum, five-minute steps. */
export const durationMinMinutes = 0;
export const durationMaxMinutes = 120;
export const durationStepMinutes = 5;

export interface PatternSettingsTheme {
  /** Setting labels, phase names and the hint. */
  label: string;
  /** The stepper values and the open-ended duration word. */
  value: string;
  /** The saved-custom hint, muted. */
  hint: string;
  /** The tonal stepper buttons: surface and text, then the disabled pair. */
  button: string;
  buttonText: string;
  buttonDisabled: string;
  buttonDisabledText: string;
}

function Stepper(props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  openLabel?: string;
  theme: PatternSettingsTheme;
  onChange: (value: number) => void;
}) {
  const { value, min, max, step, theme } = props;
  function button(direction: number) {
    const decrease = direction < 0;
    const disabled = decrease ? value <= min : value >= max;
    const sign = decrease ? "−" : "+";
    return (
      <Pressable
        testID={props.id + (decrease ? "-minus" : "-plus")}
        accessibilityRole="button"
        accessibilityLabel={props.label + " " + sign}
        disabled={disabled}
        style={[
          styles.button,
          { backgroundColor: disabled ? theme.buttonDisabled : theme.button }
        ]}
        onPress={() =>
          props.onChange(Math.max(min, Math.min(max, value + direction * step)))
        }
      >
        <Text style={{ color: disabled ? theme.buttonDisabledText : theme.buttonText }}>
          {sign}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.stepper}>
      {button(-1)}
      <Text style={[styles.value, { color: theme.value }]}>
        {value === min && props.openLabel ? props.openLabel : String(value)}
      </Text>
      {button(1)}
    </View>
  );
}

export function PatternSettings(props: {
  /** The current preset's display name. */
  presetName: string;
  labels: {
    /** patterns_preset_label */
    preset: string;
    /** patterns_show_timer_label */
    timer: string;
    /** patterns_custom_label */
    custom: string;
    /** patterns_saved_hint */
    savedHint: string;
    /** patterns_duration_label */
    duration: string;
    /** patterns_duration_open */
    durationOpen: string;
    /** Inhale, hold, exhale and hold. */
    phases: readonly [string, string, string, string];
  };
  /** The custom pattern is selected, so its steppers show. */
  customVisible: boolean;
  showTimer: boolean;
  /** The four saved part seconds of the custom pattern. */
  customParts: readonly number[];
  durationMinutes: number;
  onCyclePreset: () => void;
  onShowTimerChange: (value: boolean) => void;
  onCustomPart: (part: number, value: number) => void;
  onDurationChange: (minutes: number) => void;
  theme: PatternSettingsTheme;
}): ReactNode {
  const labels = props.labels;
  const theme = props.theme;
  return (
    <View testID="practice-patterns-settings">
      <View testID="practice-patterns-preset" style={styles.setting}>
        <Text style={[styles.label, { color: theme.label }]}>{labels.preset}</Text>
        <Pressable
          testID="practice-patterns-preset-cycle"
          accessibilityRole="button"
          style={[styles.pill, { backgroundColor: theme.button }]}
          onPress={props.onCyclePreset}
        >
          <Text style={{ color: theme.buttonText }}>{props.presetName}</Text>
        </Pressable>
      </View>
      <View testID="practice-patterns-timer-setting" style={styles.setting}>
        <Text style={[styles.label, { color: theme.label }]}>{labels.timer}</Text>
        <Switch
          testID="practice-patterns-show-timer"
          accessibilityLabel={labels.timer}
          value={props.showTimer}
          onValueChange={props.onShowTimerChange}
        />
      </View>
      {props.customVisible ? (
        <View testID="practice-patterns-custom" style={styles.custom}>
          <Text style={[styles.label, { color: theme.label }]}>{labels.custom}</Text>
          {[0, 1, 2, 3].map((part) => {
            const value = clampPatternPart(part, props.customParts[part]);
            const min = patternPartMinimum(part);
            return (
              <View
                testID={"practice-patterns-custom-" + String(part)}
                key={String(part)}
                style={styles.stepperRow}
              >
                <Stepper
                  id={"practice-patterns-custom-" + String(part)}
                  label={labels.phases[part]}
                  value={value}
                  min={min}
                  max={patternMaxSeconds}
                  step={1}
                  theme={theme}
                  onChange={(next) => props.onCustomPart(part, next)}
                />
                <Text style={[styles.phase, { color: theme.label }]}>
                  {labels.phases[part]}
                </Text>
              </View>
            );
          })}
          <Text style={[styles.hint, { color: theme.hint }]}>{labels.savedHint}</Text>
        </View>
      ) : undefined}
      <View testID="practice-patterns-duration" style={styles.setting}>
        <Text style={[styles.label, { color: theme.label }]}>{labels.duration}</Text>
        <Stepper
          id="practice-patterns-duration"
          label={labels.duration}
          value={props.durationMinutes}
          min={durationMinMinutes}
          max={durationMaxMinutes}
          step={durationStepMinutes}
          theme={theme}
          openLabel={labels.durationOpen}
          onChange={props.onDurationChange}
        />
      </View>
    </View>
  );
}

// The measures of the settings body this component replaces: rows 44px tall
// with a growing label and 12px gap, steppers of 36px round tonal buttons
// 8px apart around a centered 36px-wide value, the custom block a column
// with 8px gaps, and a 20px-minimum muted hint.
const styles = StyleSheet.create({
  setting: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 44
  },
  label: { flexGrow: 1, flexShrink: 1 },
  value: { minWidth: 36, textAlign: "center" },
  stepperRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  button: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center"
  },
  pill: {
    borderRadius: 18,
    flexShrink: 1,
    paddingLeft: 16,
    paddingRight: 16,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center"
  },
  phase: { flexGrow: 1, flexShrink: 1, textAlign: "right" },
  custom: { flexDirection: "column", gap: 8, marginTop: 8, marginBottom: 8 },
  hint: { minHeight: 20 }
});
