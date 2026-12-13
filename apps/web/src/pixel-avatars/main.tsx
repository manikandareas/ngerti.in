import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { avatarColors } from '../../../../packages/pixel-avatar/palette.ts'
import {
  GRID,
  paint,

  pixelAccessories,
  pixelAnimations,
  pixelFaces,
  pixelShapes,
  randomPixelAvatar,
  renderPixels,
  samplePose
} from '../lib/pixel-avatar/engine.ts'
import type {PixelAvatar} from '../lib/pixel-avatar/engine.ts';

import './pixel-avatars.css'

import { subscribeAvatarFrame } from '../lib/pixel-avatar/clock'

const newSeed = () => Math.random().toString(36).slice(2, 10)
const batch = (n = 24) => Array.from({ length: n }, () => randomPixelAvatar(newSeed()))

function Sprite({
  avatar,
  size,
  loading,
}: {
  avatar: PixelAvatar
  size: number
  loading: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const boopAt = useRef(-Infinity)

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const phase = [...avatar.seed].reduce((n, ch) => n + ch.charCodeAt(0) * 97, 0) % 3600
    const draw = (t: number, reducedMotion: boolean) => {
      const boop = (t - boopAt.current) / 650

      paint(
        ctx,
        renderPixels(
          avatar,
          samplePose(
            reducedMotion ? 'still' : avatar.animation,
            reducedMotion ? 0 : t,
            phase,
            !reducedMotion && boop < 1 ? boop : -1,
            loading,
          ),
        ),
      )
    }

    draw(performance.now(), matchMedia('(prefers-reduced-motion: reduce)').matches)

    return subscribeAvatarFrame(ref.current!, draw)
  }, [avatar, loading])

  return (
    <canvas
      ref={ref}
      width={GRID}
      height={GRID}
      className="pa-sprite"
      style={{ width: size, height: size }}
      onPointerDown={() => (boopAt.current = performance.now())}
      aria-label={`${avatar.name}, a pixel avatar`}
      role="img"
    />
  )
}

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<T, string | { label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="pa-field">
      <legend>{label}</legend>
      <div className="pa-chips">
        {(Object.keys(options) as T[]).map((key) => {
          const option = options[key]

          return (
            <button
              key={key}
              type="button"
              aria-pressed={key === value}
              className="pa-chip"
              onClick={() => onChange(key)}
            >
              {typeof option === 'string' ? option : option.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

function download(avatar: PixelAvatar) {
  const scale = 16
  const canvas = document.createElement('canvas')

  canvas.width = canvas.height = GRID * scale
  paint(canvas.getContext('2d')!, renderPixels(avatar, samplePose('still', 0)), scale)
  canvas.toBlob((blob) => {
    if (!blob) return
    const link = document.createElement('a')

    link.href = URL.createObjectURL(blob)
    link.download = `${avatar.name || 'avatar'}.png`
    link.click()
    URL.revokeObjectURL(link.href)
  })
}

function PixelAvatarLab() {
  const [gallery, setGallery] = useState(() => batch())
  const [selected, setSelected] = useState(0)
  const [loading, setLoading] = useState(false)
  const avatar = gallery[selected]!
  const update = (patch: Partial<PixelAvatar>) =>
    setGallery((all) => all.map((a, i) => (i === selected ? { ...a, ...patch } : a)))

  return (
    <main className="pa-page">
      <header className="pa-header">
        <h1>Pixel Avatar Lab</h1>
        <p>
          Pick a buddy from the gallery, then tweak its shape, face, color and motion. Click the big
          one to boop it.
        </p>
      </header>

      <section className="pa-editor">
        <div className="pa-stage">
          <Sprite avatar={avatar} size={288} loading={loading} />
          <div className="pa-meet">
            <span>Meet</span>
            <input
              value={avatar.name}
              maxLength={20}
              aria-label="Name"
              onChange={(e) => update({ name: e.target.value })}
            />
            <button
              type="button"
              className="pa-round"
              title="Shuffle this avatar"
              aria-label="Shuffle this avatar"
              onClick={() => update(randomPixelAvatar(newSeed()))}
            >
              ⤨
            </button>
          </div>
          <button
            type="button"
            className="pa-chip"
            aria-pressed={loading}
            onClick={() => setLoading(!loading)}
          >
            {loading ? 'Loading…' : 'Loading state'}
          </button>
          <button type="button" className="pa-chip" onClick={() => download(avatar)}>
            Download PNG
          </button>
        </div>

        <div className="pa-controls">
          <Chips
            label="Shape"
            options={pixelShapes}
            value={avatar.shape}
            onChange={(shape) => update({ shape })}
          />
          <fieldset className="pa-field">
            <legend>Color</legend>
            <div className="pa-chips">
              {(Object.keys(avatarColors) as (keyof typeof avatarColors)[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="pa-swatch"
                  aria-pressed={key === avatar.color}
                  title={avatarColors[key].label}
                  aria-label={avatarColors[key].label}
                  style={{
                    background: avatarColors[key].base,
                    borderColor: avatarColors[key].shade,
                  }}
                  onClick={() => update({ color: key })}
                />
              ))}
            </div>
          </fieldset>
          <Chips
            label="Face"
            options={pixelFaces}
            value={avatar.face}
            onChange={(face) => update({ face })}
          />
          <Chips
            label="Animation"
            options={pixelAnimations}
            value={avatar.animation}
            onChange={(animation) => update({ animation })}
          />
          <Chips
            label="Accessory"
            options={pixelAccessories}
            value={avatar.accessory}
            onChange={(accessory) => update({ accessory })}
          />
          <fieldset className="pa-field">
            <legend>Details</legend>
            <div className="pa-chips">
              <button
                type="button"
                className="pa-chip"
                aria-pressed={avatar.blush}
                onClick={() => update({ blush: !avatar.blush })}
              >
                Blush
              </button>
              <button
                type="button"
                className="pa-chip"
                aria-pressed={avatar.outline}
                onClick={() => update({ outline: !avatar.outline })}
              >
                Outline
              </button>
            </div>
          </fieldset>
        </div>
      </section>

      <section>
        <div className="pa-gallery-head">
          <h2>Gallery</h2>
          <button
            type="button"
            className="pa-chip"
            onClick={() => {
              setGallery(batch())
              setSelected(0)
            }}
          >
            New batch
          </button>
        </div>
        <div className="pa-gallery">
          {gallery.map((a, i) => (
            <button
              key={a.seed}
              type="button"
              className="pa-card"
              aria-pressed={i === selected}
              onClick={() => setSelected(i)}
            >
              <Sprite avatar={a} size={112} loading={loading} />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PixelAvatarLab />
  </StrictMode>,
)
