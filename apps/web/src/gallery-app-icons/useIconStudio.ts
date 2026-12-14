import { useEffect, useState } from 'react'
import { encodePixelAvatar } from '../../../../packages/pixel-avatar/recipe.ts'
import type { PixelAvatar } from '../lib/pixel-avatar/engine.ts'
import { CURATED_ICON_PRESETS } from './presets.ts'
import type { IconConfig } from './presets.ts'
import { renderIconDataUrl } from './renderer.ts'

export const newSeed = () => crypto.randomUUID().slice(0, 8)

export function useIconStudio() {
  const [studioTheme, setStudioTheme] = useState<'dark' | 'light'>('dark')
  const [stageSurface, setStageSurface] = useState<'wallpaper' | 'dark' | 'light'>('wallpaper')
  const [liveFavicon, setLiveFavicon] = useState(true)
  const [selectedPresetId, setSelectedPresetId] = useState<string>(CURATED_ICON_PRESETS[0]!.id)
  const [config, setConfig] = useState<IconConfig>(() => CURATED_ICON_PRESETS[0]!.config)
  const [wildBatch, setWildBatch] = useState<IconConfig[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.studioTheme = studioTheme
  }, [studioTheme])

  // Live-update this browser tab's favicon so you can judge real 16×16 legibility immediately
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')

    if (!link) return
    if (!liveFavicon) {
      link.href = '/ngertiin.png'

      return
    }
    link.href = renderIconDataUrl(config, 64, {
      frameOverride: config.frame === 'none' ? 'none' : 'rounded',
    })
  }, [config, liveFavicon])

  const updateConfig = (patch: Partial<IconConfig>) => {
    setSelectedPresetId('custom')
    setConfig((prev) => ({ ...prev, ...patch }))
  }

  const updateAvatar = (patch: Partial<PixelAvatar>) => {
    setSelectedPresetId('custom')
    // Editing the mascot switches a hand-drawn sprite back to the avatar engine
    setConfig((prev) => ({ ...prev, sprite: undefined, avatar: { ...prev.avatar, ...patch } }))
  }

  const slug = (config.avatar.name || 'ngertiin').toLowerCase().replace(/[^a-z0-9]+/g, '-')

  const handleCopyRecipe = async () => {
    const payload = {
      recipe: encodePixelAvatar(config.avatar),
      sprite: config.sprite,
      icon: {
        backdropId: config.backdropId,
        backdropStyle: config.backdropStyle,
        frame: config.frame,
        scale: config.scale,
        offsetY: config.offsetY,
        shadow: config.shadow,
        gloss: config.gloss,
      },
    }

    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in some contexts
    }
  }

  return {
    studioTheme,
    setStudioTheme,
    stageSurface,
    setStageSurface,
    liveFavicon,
    setLiveFavicon,
    selectedPresetId,
    setSelectedPresetId,
    config,
    setConfig,
    wildBatch,
    setWildBatch,
    copied,
    updateConfig,
    updateAvatar,
    slug,
    handleCopyRecipe,
  }
}

export type IconStudioModel = ReturnType<typeof useIconStudio>
