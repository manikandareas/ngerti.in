import { strToU8, zipSync } from 'fflate'

import { sourceText } from '../../i18n'

import { skillMarkdown } from './catalogContent'

import type { BotTemplate, CatalogSkill } from './catalogContent'

export function templateBundle(
  bot: BotTemplate,
  skill: CatalogSkill,
  name: string,
  instructions: string,
  avatar: string,
) {
  const version = '1.0.0'
  const directory = `skills/${skill.slug}`
  const manifest = {
    format: 'ngertiin-bot-bundle',
    version: 1,
    source: { application: 'ngertiin-template', templateId: bot.slug, version },
    requirements: bot.providers.map((provider) => ({
      provider,
      required: false,
      reason: sourceText(bot.summary),
    })),
    bots: [
      {
        key: bot.slug,
        name,
        instructions,
        pixelAvatar: avatar,
        skills: [{ key: skill.slug, directory, version }],
        schedules: bot.routine
          ? [
              {
                ...bot.routine,
                key: 'morning-briefing',
                requestedEnabled: false,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                schedule: { kind: 'cron', expression: '0 8 * * 1-5' },
              },
            ]
          : [],
      },
    ],
  }
  const bytes = zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest)),
      [`${directory}/SKILL.md`]: strToU8(skillMarkdown(skill)),
    },
    { level: 0, mtime: new Date(2025, 0, 1) },
  )

  return new File([new Uint8Array(bytes)], `${bot.slug}.zip`, { type: 'application/zip' })
}
