export const avatarColors = {
  mint: { label: 'Mint', light: '#9debc3', base: '#57d69f', shade: '#25976f' },
  lilac: { label: 'Lilac', light: '#d3a8f5', base: '#af77e4', shade: '#7944b2' },
  peach: { label: 'Peach', light: '#ffc59b', base: '#ff9c73', shade: '#d56a4c' },
  sky: { label: 'Sky', light: '#a1e1fc', base: '#64bdef', shade: '#3289c1' },
  butter: { label: 'Butter', light: '#ffe997', base: '#f8cf49', shade: '#c89724' },
  rose: { label: 'Rose', light: '#ffa8d4', base: '#ee78b0', shade: '#bd447e' },
  tangerine: { label: 'Tangerine', light: '#ffc079', base: '#ff963f', shade: '#d36628' },
  iris: { label: 'Iris', light: '#b0bdff', base: '#8498ef', shade: '#5164bd' },
  matcha: { label: 'Matcha', light: '#d3e989', base: '#accf57', shade: '#779b2f' },
  pearl: { label: 'Pearl', light: '#f8faff', base: '#cbd6e6', shade: '#8f9fb5' },
  seafoam: { label: 'Seafoam', light: '#9aebd8', base: '#50cfb6', shade: '#219681' },
  aqua: { label: 'Aqua', light: '#9beaf1', base: '#52cfdf', shade: '#259aa9' },
  pistachio: { label: 'Pistachio', light: '#dfef8b', base: '#bed856', shade: '#8da334' },
  lemon: { label: 'Lemon', light: '#fff68b', base: '#f2e34f', shade: '#c4b42a' },
  melon: { label: 'Coral', light: '#ffb0a3', base: '#ff8279', shade: '#d25151' },
  blush: { label: 'Bubblegum', light: '#ffb3cf', base: '#f98fb8', shade: '#cf5f91' },
  wisteria: { label: 'Orchid', light: '#e8acf2', base: '#cf80e1', shade: '#a049b6' },
  lavender: { label: 'Lavender', light: '#c5b3ff', base: '#a28aea', shade: '#7356bc' },
  oat: { label: 'Honey', light: '#f8d18a', base: '#e9b355', shade: '#b9812c' },
  mist: { label: 'Ocean', light: '#a0d5e8', base: '#6fb2ce', shade: '#3b7f9e' },
} as const

export type AvatarColor = keyof typeof avatarColors
