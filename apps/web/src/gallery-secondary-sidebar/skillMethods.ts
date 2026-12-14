import type { TeamSkillSummary, TeamSkillMetadata } from '../api'

import { iso, USER, TEAM, TASK } from './sampleTeam.ts'
import { ok } from './sampleApi.ts'
import type { FixtureMethods } from './sampleApi.ts'

const metadata: TeamSkillMetadata = {
  createdAt: iso(40000),
  createdByUserId: USER.id,
  createdSource: 'desktop',
  updatedAt: iso(90),
  updatedByUserId: USER.id,
  updatedSource: 'agent',
  revision: 3,
  status: 'active',
  deletedAt: null,
  deletedByUserId: null,
  legacy: false,
}
let skills: TeamSkillSummary[] = [
  {
    name: 'release-checklist',
    displayName: 'Release checklist',
    description: 'Validate changes and prepare a release readiness summary.',
    fileCount: 3,
    hasSkillMd: true,
    totalBytes: 18432,
    lastModified: iso(90),
    metadata,
  },
  {
    name: 'design-review',
    displayName: 'Design review',
    description: 'Review typography, spacing, contrast, and responsive layouts.',
    fileCount: 2,
    hasSkillMd: true,
    totalBytes: 6144,
    lastModified: iso(180),
    metadata,
  },
  {
    name: 'legacy-notes',
    displayName: 'Legacy notes',
    description: 'A collection of notes pending migration.',
    fileCount: 1,
    hasSkillMd: false,
    totalBytes: 1024,
    lastModified: iso(240),
    metadata: { ...metadata, legacy: true },
  },
]
let files = skills.flatMap((skill) =>
  (skill.hasSkillMd
    ? ['SKILL.md', 'references/checklist.md', 'templates/report.md'].slice(0, skill.fileCount)
    : ['notes.md']
  ).map((name) => ({
    key: `skills/${skill.name}/${name}`,
    size: 2048,
    etag: 'demo-rev-3',
    lastModified: iso(90),
  })),
)

export const skillMethods: FixtureMethods = {
  teamSkillsGetManifest: async (_team, scope = 'team') => ({
    scope,
    skills,
    orphans: [],
    truncated: false,
    limit: 100,
  }),
  teamSkillsListObjects: async (_team, scope = 'team') => ({
    scope,
    objects: files,
    truncated: false,
  }),
  teamSkillsGetHistory: async (_team, name, scope = 'team') => ({
    scope,
    name,
    metadata,
    origin: {
      repo: 'gallery-example/skills',
      ref: 'main',
      path: name,
      commitSha: '5e9a3c7',
      installedAt: iso(40000),
    },
    events: [
      {
        id: 'change-1',
        mutationId: 'change-1',
        phase: 'result',
        scope,
        teamId: TEAM,
        skillName: name,
        action: 'update',
        status: 'applied',
        actorUserId: USER.id,
        source: 'agent',
        requestId: null,
        conversationId: TASK,
        toolCallId: null,
        changedKeys: [`skills/${name}/SKILL.md`],
        revision: 3,
        beforeEtags: {},
        afterEtags: {},
        error: null,
        createdAt: iso(90),
      },
    ],
  }),
  teamSkillsGetObject: async (_team, key, scope = 'team') => ({
    scope,
    key,
    size: 2048,
    etag: 'demo-rev-3',
    contentType: 'text/markdown',
    lastModified: iso(90),
    presignedUrl: '',
    text: '---\nname: release-checklist\ndescription: Review a release\n---\n\n# Release review\n\n1. Review changes.\n2. Verify tests.\n3. Prepare a concise report.',
    textTruncated: false,
  }),
  teamSkillsDeleteObject: async (_team, key) => {
    files = files.filter((f) => f.key !== key)

    return ok()
  },
  teamSkillsDeleteSkill: async (_team, name) => {
    skills = skills.filter((s) => s.name !== name)
    files = files.filter((f) => !f.key.startsWith(`skills/${name}/`))

    return ok()
  },
  teamSkillsPutObject: async (_team, key) => {
    files.push({ key, size: 1024, etag: 'demo-upload', lastModified: iso() })

    return ok()
  },
}
