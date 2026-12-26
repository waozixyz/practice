// The breathing pattern's face and progress strip as portable standard React
// Native, translated from the production view in runners/patterns.tsx and its
// practice.css layout. No Ziran imports: production keeps its native PaceDisc
// and injects it, every text slot takes a ReactNode so live bindings keep
// driving frames without rebuilding these components, and the strip reads its
// phase binding from an injected value.
import Svg, { Circle, Path } from "react-native-svg";
import type { ReactNode } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle
} from "react-native";

export interface PatternFaceProps {
  /** Face diameter in px. */
  size: number;
  /** Compact is the picture-in-picture face: no phase label, larger count. */
  compact: boolean;
  dark: boolean;
  /** The progressbar label, as the production aria-label. */
  title: string;
  /** The native wrapper binds the spoken value directly to the clock. */
  hostAccessibility?: boolean;
  ringValue: number;
  /** Spoken progressbar value, as the production aria-valuetext. */
  valueText: string;
  /** The injected disc, drawn under the cue; production keeps PaceDisc. */
  disc: ReactNode;
  /** The current phase name; hidden when compact. */
  phaseLabel?: ReactNode;
  /** The phase countdown slot. */
  countText: ReactNode;
  testID?: string;
}

// Keep the phase and count on the accent background even at empty lungs.
// The picture player shows only a count and can keep the full excursion.
export function minimumDiscScale(size: number, compact: boolean): number {
  return compact ? 0.5 : Math.max(0.5, Math.min(0.85, 82 / size));
}

/** The count font for a face of SIZE: larger when compact. */
export function countFontSize(size: number, compact: boolean): number {
  return Math.min(40, Math.floor(size * (compact ? 0.21 : 0.15)));
}

export function PatternFace(props: PatternFaceProps) {
  const ink = props.dark ? "#102e2b" : "#ffffff";
  return (
    <View
      testID={props.testID ?? "practice-patterns-circle"}
      accessible={!props.hostAccessibility}
      accessibilityRole={props.hostAccessibility ? undefined : "progressbar"}
      accessibilityLabel={props.hostAccessibility ? undefined : props.title}
      accessibilityValue={
        props.hostAccessibility
          ? undefined
          : {
              min: 0,
              max: 100,
              now: Math.round(props.ringValue),
              text: props.valueText
            }
      }
      style={[styles.face, { width: props.size, height: props.size }]}
    >
      {props.disc}
      <View
        pointerEvents="none"
        style={[styles.cue, { width: Math.max(68, Math.floor(props.size * 0.48)) }]}
      >
        {props.compact ? undefined : (
          <Text style={[styles.label, { color: ink, fontSize: props.size < 168 ? 14 : 16 }]}>
            {props.phaseLabel}
          </Text>
        )}
        <Text
          style={[
            styles.count,
            { color: ink, fontSize: countFontSize(props.size, props.compact) }
          ]}
        >
          {props.countText}
        </Text>
      </View>
    </View>
  );
}

export interface PatternPhaseStyles {
  /** A phase before the injected one. */
  complete: ViewStyle;
  /** The injected phase itself. */
  current: ViewStyle;
  /** A phase after the injected one. */
  idle: ViewStyle;
}

export interface PatternProgressProps {
  /** The cycle label slot. */
  cycleText: ReactNode;
  showTimer: boolean;
  /** Ink for the cycle counter and clock. */
  color: string;
  /** Native hosts can bind the bar directly to the clock. */
  renderBar?: (part: number) => ReactNode;
  /** The elapsed-time slot beside the icon. */
  timeText?: ReactNode;
  /** Color and font for the timer text, from the caller's theme. */
  timerStyle?: StyleProp<TextStyle>;
  /** The four part seconds; phases with none are not drawn. */
  parts: readonly number[];
  /** The injected current phase that drives the strip styles. */
  phase: number;
  /** Injected strip styles: complete, current and idle bars. */
  phaseStyles: PatternPhaseStyles;
}

/** The strip style for PART at the injected PHASE: earlier phases are
 * complete, the current one is highlighted and the rest stay idle. */
export function phaseBarStyle(
  part: number,
  phase: number,
  phaseStyles: PatternPhaseStyles
): ViewStyle {
  if (part < phase) {
    return phaseStyles.complete;
  }
  if (part === phase) {
    return phaseStyles.current;
  }
  return phaseStyles.idle;
}

export function PatternProgress(props: PatternProgressProps) {
  return (
    <View style={styles.progress}>
      <View style={styles.summary}>
        <Text
          testID="practice-patterns-cycle"
          style={[styles.summaryText, { color: props.color }]}
        >
          {props.cycleText}
        </Text>
        {props.showTimer ? (
          <View testID="practice-patterns-timer" style={styles.clock}>
            <Svg width={18} height={18} viewBox="0 0 24 24" aria-hidden={true}>
              <Circle
                cx={12}
                cy={12}
                r={9}
                fill="none"
                stroke={props.color}
                strokeWidth={1.8}
              />
              <Path
                d="M12 7v5l3 2"
                fill="none"
                stroke={props.color}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </Svg>
            {props.timeText === undefined ? undefined : (
              <Text style={[styles.time, props.timerStyle]}>{props.timeText}</Text>
            )}
          </View>
        ) : undefined}
      </View>
      <View
        style={styles.phases}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        {props.parts.map((part, index) =>
          part > 0 ? (
            props.renderBar ? (
              props.renderBar(index)
            ) : (
              <View
                key={String(index)}
                style={[
                  styles.bar,
                  phaseBarStyle(index, props.phase, props.phaseStyles)
                ]}
              />
            )
          ) : undefined
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  face: {
    alignItems: "center",
    justifyContent: "center"
  },
  cue: {
    position: "absolute",
    top: 0,
    bottom: 0,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: 3
  },
  label: {
    textAlign: "center",
    fontWeight: "600",
    letterSpacing: 0
  },
  count: {
    textAlign: "center",
    fontWeight: "600",
    letterSpacing: 0
  },
  progress: {
    width: "100%",
    maxWidth: 400,
    paddingVertical: 4,
    paddingHorizontal: 8,
    gap: 10
  },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6
  },
  summaryText: {
    fontSize: 18,
    fontWeight: "600"
  },
  clock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  time: {
    fontSize: 16,
    fontWeight: "500"
  },
  phases: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  bar: {
    flex: 1,
    height: 5,
    borderRadius: 3
  }
});
