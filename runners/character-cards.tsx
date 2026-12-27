import { native, viewport, type Element } from "ziran";
import { figureFileReady, figureRead, loadFigure, type FigureFrame, type Wardrobe } from "./figure";
import { BreathBackground } from "./breath-background";
import { FigureScene } from "./scene";
import { viewFrame, type NativeViewFrame } from "./framing";
import { phaseIntro } from "./salutation_rules";

// A still pose from the same rig and wardrobe as the practice. Keep these
// separate from the runner's changing pose, including during live settings.
const standing = native("practice.salutationFrame") as (
  phase: number,
  step: number,
  side: number,
  ticks: number,
  breathTicks: number,
  stepTicks: number,
  character: number,
  width: number,
  height: number
) => NativeViewFrame;
let previews: Element[] = [];
let poses: FigureFrame[] = [];
let previewWidth = 0;
let outfit = "";
// Reading a figure takes a moment on a phone. The page appears first, then one figure
// a frame, each once its file is read beside the program.
let allowed = 0;

function allowNext(time: number, count: number): boolean | { nextFrame: number } {
  if (allowed >= count) {
    return false;
  }
  if (!figureRead(allowed)) {
    return { nextFrame: time + 16 };
  }
  allowed++;
  return true;
}

function portrait(index: number, wardrobe: Wardrobe, id: string) {
  const width = Math.max(64, Math.min(164, Math.floor((viewport().width - 128) / 2)));
  const height = Math.min(184, Math.floor(width * 1.35));
  if (wardrobe !== outfit) {
    previews = [];
    allowed = 0;
    outfit = wardrobe;
  }
  if (previewWidth !== width) {
    // The pose changes with framing. A resize must not unload either model.
    poses = [];
    previewWidth = width;
  }
  if (previews[index] === undefined && index >= allowed) {
    figureFileReady(index);
    return <div style={{ width, height }} />;
  }
  if (poses[index] === undefined) {
    poses[index] = viewFrame(
      standing(phaseIntro, 0, 0, 0, 240, 480, index, width, height),
      height
    );
  }
  const frame = poses[index];
  if (previews[index] === undefined) {
    previews[index] = loadFigure(index, wardrobe, () => poses[index]);
  }
  return (
    <FigureScene
      id={id + "-model-" + String(index)}
      width={width}
      height={height}
      frame={() => frame}
      model={previews[index]}
    />
  );
}

export function CharacterCards(props: {
  id: string;
  wardrobe: Wardrobe;
  label: string;
  options: string[];
  selected: number;
  background?: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div
      className="character-cards"
      role="group"
      aria-label={props.label}
      onFrame={(time) => allowNext(time, props.options.length)}
    >
      {props.options.map((label, index) => (
        <button
          key={String(index)}
          id={props.id + "-" + String(index)}
          className={
            props.selected === index
              ? "character-card mui-tonal"
              : "character-card mui-outlined"
          }
          aria-pressed={props.selected === index}
          onClick={() => props.onSelect(index)}
        >
          <div style="position:relative;overflow:hidden;border-radius:10px;pointer-events:none;">
            <BreathBackground background={props.background ?? 0} preview />
            <div style="position:relative;">{portrait(index, props.wardrobe, props.id)}</div>
          </div>
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
