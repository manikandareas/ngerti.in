// The team's real animated avatars, sampled from the product's own pixel engine.
import { writeFileSync } from 'node:fs'
import { avatar, team } from '../../../www/src/team'
import { renderPixels, samplePose } from '../../../../packages/pixel-avatar/engine'

const moves = { work: ['jelly', 24, 66], hop: ['bounce', 18, 40] } as const
const bots = Object.fromEntries(
  team.map(({ name, color }) => {
    const look = { ...avatar(color), outline: true }
    const film = Object.entries(moves).map(([move, [animation, count, ms]]) => [
      move,
      Array.from({ length: count }, (_, i) => {
        const pose = { ...samplePose(animation, i * ms + 200), closed: false }
        const colors: string[] = []
        const cells = renderPixels(look, pose).map((color) => {
          if (!color) return '.'
          if (!colors.includes(color)) colors.push(color)
          return colors.indexOf(color).toString(36)
        })
        return [colors, cells.join('')]
      }),
    ])
    return [name, Object.fromEntries(film)]
  }),
)
writeFileSync('build/got-it/bots.json', JSON.stringify(bots))
