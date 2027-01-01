import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

interface PlaybackColors {
  step: string;
  stepDisabled: string;
  center: string;
  centerText: string;
  centerPressed?: string;
  // Native SVG inherits the theme-dependent foreground from the button.
  centerIcon?: string;
}

export function PlaybackRow(props: {
  ids: { previous: string; pause: string; next: string };
  labels: { previous: string; pause: string; resume: string; next: string };
  visible: boolean;
  paused: boolean;
  previous: () => void;
  toggle: () => void;
  next: () => void;
  disablePrevious?: boolean;
  disableNext?: boolean;
  colors: PlaybackColors;
}) {
  // Keep Resume reachable when the preference changes while paused.
  if (!props.visible && !props.paused) return null;
  const { colors, ids, labels } = props;
  // In a direct ZX view, CSS supplies the pressed color. The React host
  // owns the Pressable state callback when mounted through AppRegistry.
  const centerStyle = (backgroundColor: string) => [
    styles.center,
    { backgroundColor, color: colors.centerText }
  ];
  const pressedColor = colors.centerPressed;
  function step(forward: boolean) {
    const disabled = (forward ? props.disableNext : props.disablePrevious) === true;
    // Without the disabled property: it takes the handlers away, and a button that
    // turns on during a session would then build the whole page again.
    const ink = disabled ? colors.stepDisabled : colors.step;
    return (
      <Pressable
        testID={forward ? ids.next : ids.previous}
        accessibilityRole="button"
        accessibilityLabel={forward ? labels.next : labels.previous}
        accessibilityState={{ disabled }}
        onPress={() => {
          if (!disabled) (forward ? props.next : props.previous)();
        }}
        style={[styles.step, { opacity: disabled ? 0.4 : 1 }]}
      >
        <Svg height={24} width={24} viewBox="0 0 24 24" aria-hidden={true}>
          <Path
            d={forward ? "M6 5L15 12L6 19ZM18 5V19" : "M18 5L9 12L18 19ZM6 5V19"}
            fill={ink}
            stroke={ink}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Pressable>
    );
  }
  return (
    <View style={styles.row}>
      {props.visible ? step(false) : null}
      <Pressable
        testID={ids.pause}
        accessibilityRole="button"
        accessibilityLabel={props.paused ? labels.resume : labels.pause}
        onPress={props.toggle}
        style={
          pressedColor
            ? ({ pressed }) => centerStyle(pressed ? pressedColor : colors.center)
            : centerStyle(colors.center)
        }
      >
        <Svg height={26} width={26} viewBox="0 0 24 24" aria-hidden={true}>
          <Path
            d={props.paused ? "M7 4L20 12L7 20Z" : "M5 4H10V20H5ZM14 4H19V20H14Z"}
            fill={colors.centerIcon ?? colors.centerText}
          />
        </Svg>
      </Pressable>
      {props.visible ? step(true) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    alignSelf: "stretch",
    gap: 28
  },
  step: {
    width: 48,
    minWidth: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    backgroundColor: "transparent"
  },
  center: {
    width: 58,
    minWidth: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    padding: 16
  }
});
