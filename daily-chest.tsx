import { BreathBackground } from "./runners/breath-background";

// One sky, two lid positions. The star rises once, only after the claim is saved.
export function DailyChest(props: { open: boolean; rise: number }) {
  const y = Math.round(35 * (1 - props.rise) ** 2);
  return (
    <div className="skin-scene skin-treasure" aria-hidden={true}>
      <BreathBackground background={1} preview={true} />
      <svg width={240} height={148} viewBox="0 0 240 148">
        <path d="M42 129a78 8 0 1 0 156 0 78 8 0 1 0-156 0" fill="#0b1f42" />
        <path d="M59 126a61 5 0 1 0 122 0 61 5 0 1 0-122 0" fill="#081632" />
        {props.open ? (
          <g>
            <path d="M67 84 62 49Q61 40 71 40H169Q179 40 178 49L173 84Z" fill="#ffd784" />
            <path d="M72 79 68 49Q68 46 72 46H168Q172 46 172 49L168 79Z" fill="#743c30" />
            <path d="M74 77 71 51H169L166 77Z" fill="#402840" />
            <path d="M73 85 45 17 102 66 120 4 138 66 195 17 167 85Z" fill="#ffca61" fill-opacity={0.23} />
            <path d="M68 83Q120 49 172 83Z" fill="#ffc34c" />
            <path d="M72 83Q120 59 168 83Z" fill="#fff4af" />
            <g transform={"translate(0 " + y + ")"}>
              <circle cx={120} cy={35} r={32} fill="#ffc44f" fill-opacity={0.16} />
              <path d="M120 9 128 25 146 28 133 41 136 59 120 50 104 59 107 41 94 28 112 25Z" fill="#ffcf57" stroke="#fff4b9" stroke-width={2} />
              <path d="M120 14V37L99 30 114 27Z" fill="#fff7bd" />
              <path d="M120 37 132 41 134 55 120 48 106 55Z" fill="#ee9237" />
            </g>
          </g>
        ) : (
          <g>
            <path d="M65 84V69Q65 45 88 45H152Q175 45 175 69V84Z" fill="#f5b65c" />
            <path d="M69 78V69Q69 49 88 49H152Q171 49 171 69V78Z" fill="#147a81" />
            <path d="M70 70Q70 51 89 51H151Q170 51 170 70Q161 61 148 61H92Q79 61 70 70Z" fill="#42b5ad" />
            <path d="M81 79V66Q81 51 92 46H102Q91 54 91 66V79ZM159 79V66Q159 51 148 46H138Q149 54 149 66V79Z" fill="#ffd986" />
            <path d="M117 40 120 25 123 40 120 37ZM101 41 94 31 105 39ZM139 41 146 31 135 39Z" fill="#ffdf8e" />
          </g>
        )}
        <path d="M65 79H175V117Q175 126 166 126H74Q65 126 65 117Z" fill="#c47b37" />
        <path d="M69 85H171V116Q171 121 166 121H74Q69 121 69 116Z" fill="#115165" />
        <path d="M69 86H171V94H69ZM69 97H171V106H69ZM69 109H171V117H69Z" fill="#13717b" />
        <path d="M81 84H91V123H81ZM149 84H159V123H149Z" fill="#fac66a" />
        <path d="M64 78H176V85H64ZM70 120H170V123H70Z" fill="#ffe39a" />
        <path d="M106 78H134V98L120 106 106 98Z" fill="#eca04c" />
        <path d="M108 78H132V95L120 102 108 95Z" fill="#ffe193" />
        <path d="M120 80 123 86 130 87 125 92 126 98 120 95 114 98 115 92 110 87 117 86Z" fill="#864b32" />
        <path d="M44 49 47 59 55 62 47 65 44 75 41 65 33 62 41 59ZM193 85 195 92 202 94 195 96 193 103 191 96 184 94 191 92ZM169 16 171 23 178 25 171 27 169 34 167 27 160 25 167 23Z" fill="#fff0ae" />
      </svg>
    </div>
  );
}
