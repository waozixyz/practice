import { Pressable, StyleSheet, Text, View } from "react-native";

interface Colors {
  primary: string;
  onPrimary: string;
  tonal: string;
  onTonal: string;
}

export function canSavePattern(seconds: number): boolean {
  return seconds >= 60;
}

export function PatternAction(props: {
  id: string;
  label: string;
  colors: Colors;
  kind?: "tonal" | "text";
  onPress: () => void;
}) {
  const colors = props.colors;
  const backgroundColor =
    props.kind === "tonal"
      ? colors.tonal
      : props.kind === "text"
        ? "transparent"
        : colors.primary;
  const color =
    props.kind === "tonal"
      ? colors.onTonal
      : props.kind === "text"
        ? colors.primary
        : colors.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      testID={props.id}
      onPress={props.onPress}
      style={[styles.action, { backgroundColor }]}
    >
      <Text style={[styles.label, { color }]}>{props.label}</Text>
    </Pressable>
  );
}

export function PatternExitActions(props: {
  seconds: number;
  colors: Colors;
  labels: { save: string; discard: string; cancel: string };
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.row}>
      {canSavePattern(props.seconds) ? (
        <PatternAction
          id="practice-patterns-exit-save"
          label={props.labels.save}
          colors={props.colors}
          onPress={props.onSave}
        />
      ) : null}
      <PatternAction
        id="practice-patterns-exit-discard"
        kind="tonal"
        label={props.labels.discard}
        colors={props.colors}
        onPress={props.onDiscard}
      />
      <PatternAction
        id="practice-patterns-exit-cancel"
        kind="text"
        label={props.labels.cancel}
        colors={props.colors}
        onPress={props.onCancel}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 8,
    flexShrink: 1
  },
  action: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center"
  },
  label: { fontSize: 15, fontWeight: "600", textAlign: "center" }
});
