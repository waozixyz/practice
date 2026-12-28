import { viewport } from "ziran";
import pavilion from "../content/places/pavilion.webp";
import garden from "../content/places/garden.webp";
import studio from "../content/places/studio.webp";
import tallPavilion from "../content/places/pavilion-portrait.webp";
import tallGarden from "../content/places/garden-portrait.webp";
import tallStudio from "../content/places/studio-portrait.webp";
import "../content/figure-background.css";

// Keep the saved background slots in dark, dark, light order for the runner ink.
export const figureBackgroundLabels = ["skin_theme", "place_pavilion", "place_garden", "place_studio"];
const scenes = [pavilion, garden, studio];
const portraits = [tallPavilion, tallGarden, tallStudio];

export function FigureBackground(props: { background: number; preview?: boolean }) {
  if (props.background === 0) return null;
  const index = props.background - 1;
  if (props.preview) {
    return <img className="place-preview" src={scenes[index]} aria-hidden={true} alt="" />;
  }
  const size = viewport();
  const image = size.height > size.width * 1.33 ? portraits[index] : scenes[index];
  return (
    <div className="figure-place" aria-hidden={true}>
      <img id={"practice-place-" + props.background} src={image} alt="" />
      <div className="place-top" />
      <div className="place-bottom" />
    </div>
  );
}
