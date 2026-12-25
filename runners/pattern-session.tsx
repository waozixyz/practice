import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

// Both hosts lay out the same session. Native image updates and the stock
// Animated driver supply the face without rerendering the rest of the screen.
export function patternDimensions(width: number, height: number) {
  const stage = Math.max(112, Math.min(height * 0.55, height - 315));
  return {
    stage,
    size: Math.max(112, Math.min(240, width - 48, Math.floor(stage) - 2))
  };
}

function Tool(props: {
  id: string;
  label: string;
  path: string;
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={props.id}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={styles.tool}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
        <Path
          d={props.path}
          stroke={props.color}
          strokeWidth={1.8}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

export function PatternSession(props: {
  title: string;
  color: string;
  divider: string;
  back: () => void;
  settings: () => void;
  minimize?: () => void;
  labels: { back: string; settings: string; minimize?: string };
  stageHeight: number;
  progress: ReactNode;
  face: ReactNode;
  controls: ReactNode;
}) {
  return (
    <View style={styles.screen}>
      <View style={[styles.toolbar, { borderBottomColor: props.divider }]}>
        <Tool
          id="practice-patterns-exit"
          color={props.color}
          label={props.labels.back}
          onPress={props.back}
          path="M20 12H4M11 5l-7 7 7 7"
        />
        {props.minimize && props.labels.minimize ? (
          <Tool
            id="practice-patterns-minimize"
            color={props.color}
            label={props.labels.minimize}
            onPress={props.minimize}
            path="M3 5H21V19H3ZM12 11H18V16H12Z"
          />
        ) : null}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.title, { color: props.color }]}
        >
          {props.title}
        </Text>
        <Tool
          id="practice-patterns-config"
          color={props.color}
          label={props.labels.settings}
          onPress={props.settings}
          path="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4h4V4zM13 10v4h4v-4zM7 16v4h4v-4z"
        />
      </View>
      {props.progress}
      <View style={[styles.stage, { height: props.stageHeight }]}>{props.face}</View>
      {props.controls}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { alignSelf: "stretch", alignItems: "center", gap: 12 },
  toolbar: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 56,
    borderBottomWidth: 1
  },
  title: { flex: 1, minWidth: 0, fontSize: 20, fontWeight: "600", lineHeight: 28 },
  tool: {
    width: 44,
    height: 44,
    minWidth: 44,
    minHeight: 44,
    padding: 0,
    borderWidth: 0,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center"
  },
  stage: { alignSelf: "stretch", alignItems: "center", justifyContent: "center" }
});
