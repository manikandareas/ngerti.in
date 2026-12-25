// The rooms and desks, drawn on a 100 by 100 pixel grid with the office palette.

type Box = [x: number, y: number, w: number, h: number]

function Fill({ color, boxes, className }: { color: string; boxes: Box[]; className?: string }) {
  return (
    <path
      className={className}
      fill={color}
      d={boxes
        .map(
          ([x, y, w, h]) => `M${String(x)} ${String(y)}h${String(w)}v${String(h)}h-${String(w)}z`,
        )
        .join('')}
    />
  )
}

const v = (name: string) => `var(--office-${name})`

export function Shell() {
  return (
    <>
      <Fill color={v('wall')} boxes={[[-40, 0, 180, 70]]} />
      <Fill color={v('trim')} boxes={[[-40, 62, 180, 6]]} />
      <Fill color={v('floor')} boxes={[[-40, 68, 180, 40]]} />
      <Fill
        color={v('shadow')}
        boxes={[
          [-40, 67, 180, 1],
          [-40, 78, 180, 1],
          [-40, 91, 180, 1],
        ]}
      />
      <Fill
        color={v('polish')}
        boxes={[
          [8, 73, 15, 1],
          [60, 72, 21, 1],
          [34, 84, 18, 1],
          [78, 86, 13, 1],
        ]}
      />
    </>
  )
}

function Sky({ box: [x, y, w, h] }: { box: Box }) {
  return (
    <>
      <Fill color={v('frame')} boxes={[[x - 2, y - 2, w + 4, h + 4]]} />
      <Fill color={v('glass')} boxes={[[x, y, w, h]]} />
      <Fill color={v('horizon')} boxes={[[x, y + h - 8, w, 8]]} />
      <g className="office-day">
        <Fill
          color="#fff6db"
          boxes={[
            [x + 4, y + 5, 11, 2],
            [x + 7, y + 3, 5, 2],
            [x + w - 15, y + 9, 10, 2],
            [x + w - 12, y + 7, 5, 2],
          ]}
        />
      </g>
      <g className="office-night">
        <Fill
          color="#ffefd8"
          boxes={[
            [x + 5, y + 4, 1, 1],
            [x + 14, y + 8, 1, 1],
            [x + 23, y + 3, 1, 1],
            [x + w - 6, y + 9, 1, 1],
          ]}
        />
        <Fill
          color="#ffe8af"
          boxes={[
            [x + w - 12, y + 3, 4, 1],
            [x + w - 13, y + 4, 2, 4],
            [x + w - 12, y + 8, 5, 1],
          ]}
        />
      </g>
    </>
  )
}

export function StudyRoom() {
  return (
    <>
      <Sky box={[31, 27, 38, 27]} />
      <Fill
        color={v('far')}
        boxes={[
          [31, 45, 8, 9],
          [39, 41, 6, 13],
          [45, 47, 9, 7],
          [54, 43, 7, 11],
          [61, 46, 8, 8],
        ]}
      />
      <Fill
        color={v('city')}
        boxes={[
          [33, 49, 7, 5],
          [42, 46, 5, 8],
          [51, 50, 9, 4],
          [62, 48, 5, 6],
        ]}
      />
      <Fill
        color={v('frame')}
        boxes={[
          [49, 27, 2, 27],
          [31, 39, 38, 1],
        ]}
      />
      <Fill color={v('sill')} boxes={[[28, 56, 44, 2]]} />
      <Fill
        color={v('frame')}
        boxes={[
          [3, 42, 21, 2],
          [78, 36, 19, 2],
        ]}
      />
      <Fill
        color="#dd8261"
        boxes={[
          [4, 33, 3, 9],
          [85, 28, 3, 8],
        ]}
      />
      <Fill
        color="#649ea3"
        boxes={[
          [8, 35, 4, 7],
          [80, 27, 4, 9],
        ]}
      />
      <Fill
        color="#efb864"
        boxes={[
          [13, 32, 3, 10],
          [90, 30, 5, 6],
        ]}
      />
      <Fill
        color="#64a66f"
        boxes={[
          [18, 36, 5, 3],
          [19, 34, 2, 2],
        ]}
      />
      <Fill color="#bf6654" boxes={[[19, 39, 3, 3]]} />
    </>
  )
}

export function CloudRoom() {
  return (
    <>
      <Sky box={[8, 24, 84, 33]} />
      <Fill
        color={v('sill')}
        className="m-drift"
        boxes={[
          [14, 44, 26, 4],
          [18, 41, 15, 3],
          [22, 39, 7, 2],
        ]}
      />
      <Fill
        color={v('sill')}
        className="m-drift m-drift-slow"
        boxes={[
          [56, 49, 30, 4],
          [62, 46, 17, 3],
          [67, 44, 7, 2],
        ]}
      />
      <Fill
        color={v('frame')}
        boxes={[
          [35, 24, 2, 33],
          [63, 24, 2, 33],
        ]}
      />
      <Fill color={v('sill')} boxes={[[5, 59, 90, 2]]} />
    </>
  )
}

export function ServerRoom() {
  const racks = [5, 25, 57, 77]

  return (
    <>
      <Fill color={v('shadow')} boxes={racks.map((x) => [x + 1, 24, 18, 42])} />
      <Fill color="#2c2b3d" boxes={racks.map((x) => [x, 22, 18, 42])} />
      <Fill
        color="#454560"
        boxes={racks.flatMap((x) => [26, 33, 40, 47, 54].map((y): Box => [x + 2, y, 14, 5]))}
      />
      <Fill
        color="#96edb9"
        className="m-led"
        boxes={racks.flatMap((x) => [28, 42, 56].map((y): Box => [x + 4, y, 1, 1]))}
      />
      <Fill
        color="#ffcc81"
        className="m-led m-led-late"
        boxes={racks.flatMap((x) => [35, 49].map((y): Box => [x + 6, y, 1, 1]))}
      />
      <Fill color={v('frame')} boxes={[[45, 26, 10, 10]]} />
      <Fill color={v('paper')} boxes={[[46, 27, 8, 8]]} />
      <Fill
        color={v('frame')}
        boxes={[
          [49, 28, 1, 4],
          [50, 31, 3, 1],
        ]}
      />
    </>
  )
}

export function Desk({ busy }: { busy: boolean }) {
  return (
    <svg
      viewBox="0 0 38 17"
      className="relative -mt-7 block w-full"
      shapeRendering="crispEdges"
      aria-hidden
    >
      <Fill color="#2c2b3d" boxes={[[12, 0, 14, 8]]} />
      <Fill color="#6d6c86" boxes={[[13, 1, 12, 6]]} />
      <Fill
        color={busy ? '#96edb9' : '#454560'}
        className={busy ? 'm-led' : undefined}
        boxes={[[18, 3, 2, 2]]}
      />
      <Fill color={v('polish')} boxes={[[0, 8, 38, 1]]} />
      <Fill
        color={v('wood')}
        boxes={[
          [0, 9, 38, 2],
          [3, 12, 32, 3],
        ]}
      />
      <Fill
        color={v('edge')}
        boxes={[
          [0, 11, 38, 1],
          [3, 15, 3, 2],
          [32, 15, 3, 2],
        ]}
      />
    </svg>
  )
}
