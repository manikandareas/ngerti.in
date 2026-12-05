/* eslint-disable max-lines, max-lines-per-function -- interactive state controller for composer redesign gallery */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  ALL_RUNTIMES,
  CONTEXT_META,
  EXISTING_WORKTREES,
  MENTION_OPTIONS,
  MODEL_OPTIONS,
  SAMPLE_ATTACHMENTS,
  SLASH_COMMANDS,
} from './types'

import type {
  AuthMode,
  BannerStateId,
  CheckoutMode,
  ComposerContextId,
  ComposerPresetId,
  DemoAttachment,
  DemoLocalSession,
  DemoMentionChip,
  DemoMentionOption,
  DemoQueuedItem,
  DemoSlashCommand,
  EffortLevel,
  FastMode,
} from './types'

export type VoicePhase = 'idle' | 'recording' | 'transcribing'

export type ComposerDemoController = ReturnType<typeof useComposerDemo>

type PresetSeed = {
  text: string
  mentions: DemoMentionChip[]
  attachments: DemoAttachment[]
  running: boolean
  queued: DemoQueuedItem[]
  replying: { author: string; text: string } | null
  banner: BannerStateId
  readOnly: boolean
}

function buildPresetSeed(
  context: ComposerContextId,
  preset: ComposerPresetId,
  bannerOverride?: BannerStateId,
): PresetSeed {
  const isChat = context === 'bot' || context === 'group'

  if (preset === 'draft') {
    return {
      text:
        context === 'group'
          ? 'Please review the softer border tokens before we ship the gallery.'
          : 'Compare the dark and light sheet border contrast and check hover states across narrow widths.',
      mentions:
        context === 'group'
          ? [{ id: 's-aria', kind: 'session', label: 'Aria' }]
          : [{ id: 'd-mbp', kind: 'device', label: 'MacBook Pro' }],
      attachments: SAMPLE_ATTACHMENTS,
      running: false,
      queued: [],
      replying: isChat
        ? {
            author: 'Aria',
            text: 'I can include the mobile layout as well. Let me know which scope you prefer.',
          }
        : null,
      banner: 'none',
      readOnly: false,
    }
  }

  if (preset === 'running') {
    return {
      text: 'Also double-check focus ring contrast in light theme',
      mentions: [],
      attachments: [],
      running: true,
      queued: [
        { id: 'q-1', text: 'Update screenshots after the spacing pass', files: [] },
        {
          id: 'q-2',
          text: 'Verify keyboard navigation on Effort slider',
          files: ['ModelEffortPanel.tsx'],
        },
      ],
      replying: null,
      banner: 'none',
      readOnly: false,
    }
  }

  if (preset === 'banner') {
    const fallbackBanner: BannerStateId = context === 'group' ? 'offline' : 'signIn'

    return {
      text: '',
      mentions: [],
      attachments: [],
      running: false,
      queued: [],
      replying: isChat
        ? {
            author: 'Aria',
            text: 'Release notes are ready; accessibility check is still running.',
          }
        : null,
      banner: bannerOverride && bannerOverride !== 'none' ? bannerOverride : fallbackBanner,
      readOnly: false,
    }
  }

  if (preset === 'readonly') {
    return {
      text: '',
      mentions: [],
      attachments: [],
      running: false,
      queued: [],
      replying: null,
      banner: 'none',
      readOnly: true,
    }
  }

  return {
    text: '',
    mentions: [],
    attachments: [],
    running: false,
    queued: [],
    replying: null,
    banner: 'none',
    readOnly: false,
  }
}

function getBlockedReason(
  banner: BannerStateId,
  showRuntime: boolean,
  hasRuntime: boolean,
): string | null {
  if (banner === 'offline') return 'Computer is offline'
  if (banner === 'signIn') return 'Runtime needs sign-in'
  if (showRuntime && !hasRuntime) return 'Attach a computer first'

  return null
}

function sampleAttachmentFor(kind: 'file' | 'folder' | 'image'): DemoAttachment {
  if (kind === 'image') return SAMPLE_ATTACHMENTS[0]
  if (kind === 'folder') return SAMPLE_ATTACHMENTS[2]

  return SAMPLE_ATTACHMENTS[1]
}

export function useComposerDemo({
  context,
  preset,
  bannerOverride,
}: {
  context: ComposerContextId
  preset: ComposerPresetId
  bannerOverride?: BannerStateId
}) {
  const meta = CONTEXT_META[context]
  const seed = useMemo(
    () => buildPresetSeed(context, preset, bannerOverride),
    [context, preset, bannerOverride],
  )
  const [text, setText] = useState(seed.text)
  const [mentions, setMentions] = useState<DemoMentionChip[]>(seed.mentions)
  const [attachments, setAttachments] = useState<DemoAttachment[]>(seed.attachments)
  const [runtimeId, setRuntimeId] = useState<string | null>('rt-mbp-claude')
  const [modelId, setModelId] = useState('claude-opus-4-6')
  const [effort, setEffort] = useState<EffortLevel>('high')
  const [fastMode, setFastMode] = useState<FastMode>('off')
  const [authMode, setAuthMode] = useState<AuthMode>('auto')
  const [credentialIds, setCredentialIds] = useState<string[]>([
    'cred-github',
    'cred-linear',
    'cred-slack',
  ])
  const [accessComputerIds, setAccessComputerIds] = useState<string[]>(['dev-mbp', 'dev-studio'])
  const [unseenCreds, setUnseenCreds] = useState(true)
  const [unseenDevices, setUnseenDevices] = useState(true)

  const [checkoutMode, setCheckoutMode] = useState<CheckoutMode>('worktree')
  const [baseRef, setBaseRef] = useState('main')
  const [existingWorktree, setExistingWorktree] = useState(EXISTING_WORKTREES[0].path)

  const [running, setRunning] = useState(seed.running)
  const [queued, setQueued] = useState<DemoQueuedItem[]>(seed.queued)
  const [replying, setReplying] = useState<{ author: string; text: string } | null>(seed.replying)
  const [banner, setBanner] = useState<BannerStateId>(seed.banner)
  const [readOnly, setReadOnly] = useState(seed.readOnly)
  const [modelLocked, setModelLocked] = useState(false)

  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [slashQuery, setSlashQuery] = useState<string | null>(null)
  const [pickerIndex, setPickerIndex] = useState(0)

  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle')
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0)
  const [voiceLevels, setVoiceLevels] = useState<number[]>([])
  const transcribeTimer = useRef<number | null>(null)

  const [feedback, setFeedback] = useState<string | null>(null)
  const feedbackTimer = useRef<number | null>(null)

  const notify = useCallback((msg: string) => {
    setFeedback(msg)
    if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current)
    feedbackTimer.current = window.setTimeout(() => setFeedback(null), 2400)
  }, [])

  useEffect(() => {
    if (voicePhase !== 'recording') return
    const started = Date.now()
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - started

      setVoiceElapsedMs(elapsed)
      setVoiceLevels((prev) => {
        const t = elapsed / 240
        const next = Math.min(
          0.95,
          Math.max(0.14, 0.42 + 0.34 * Math.sin(t) + 0.2 * Math.cos(t * 2.3)),
        )

        return [...prev.slice(-48), next]
      })
    }, 110)

    return () => window.clearInterval(interval)
  }, [voicePhase])

  useEffect(
    () => () => {
      if (transcribeTimer.current) window.clearTimeout(transcribeTimer.current)
      if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current)
    },
    [],
  )

  const selectedRuntime = useMemo(
    () => (runtimeId ? (ALL_RUNTIMES.find((r) => r.id === runtimeId) ?? null) : null),
    [runtimeId],
  )
  const selectedModel = useMemo(
    () => MODEL_OPTIONS.find((m) => m.id === modelId) ?? MODEL_OPTIONS[0],
    [modelId],
  )

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.trim().toLowerCase()

    return MENTION_OPTIONS.filter(
      (item) => !q || item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q),
    )
  }, [mentionQuery])

  const filteredSlash = useMemo(() => {
    if (slashQuery === null) return []
    const q = slashQuery.trim().toLowerCase()

    return SLASH_COMMANDS.filter(
      (cmd) =>
        !q || cmd.name.toLowerCase().includes(q) || cmd.description.toLowerCase().includes(q),
    )
  }, [slashQuery])

  const hasPayload = text.trim().length > 0 || attachments.length > 0 || mentions.length > 0
  const sendBlockedReason = getBlockedReason(banner, meta.showRuntime, Boolean(selectedRuntime))
  const canSend = !readOnly && hasPayload && !sendBlockedReason

  const handleTextChange = useCallback((next: string) => {
    setText(next)
    const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(next)
    const mentionMatch = /(?:^|\s)@([a-zA-Z0-9 _-]*)$/.exec(next)

    if (slashMatch) {
      setSlashQuery(slashMatch[1])
      setMentionQuery(null)
      setPickerIndex(0)
    } else if (mentionMatch) {
      setMentionQuery(mentionMatch[1])
      setSlashQuery(null)
      setPickerIndex(0)
    } else {
      setSlashQuery(null)
      setMentionQuery(null)
    }
  }, [])

  const insertMention = useCallback((option: DemoMentionOption) => {
    setText((prev) =>
      prev.replace(/(?:^|\s)@[a-zA-Z0-9 _-]*$/, (m) => (m.startsWith(' ') ? ' ' : '')),
    )
    setMentions((prev) =>
      prev.some((chip) => chip.id === option.id)
        ? prev
        : [...prev, { id: option.id, kind: option.kind, label: option.label }],
    )
    setMentionQuery(null)
  }, [])

  const removeMention = useCallback((id: string) => {
    setMentions((prev) => prev.filter((chip) => chip.id !== id))
  }, [])

  const runSlashCommand = useCallback(
    (cmd: DemoSlashCommand) => {
      setText((prev) => prev.replace(/(?:^|\s)\/[a-zA-Z0-9_-]*$/, '').trimStart())
      setSlashQuery(null)
      if (cmd.id === 'cmd-clear') {
        setText('')
        setAttachments([])
        setMentions([])
        notify('Draft cleared')
      } else {
        setText((prev) => `${cmd.name} ${prev}`.trim() + ' ')
        notify(`Applied ${cmd.name}`)
      }
    },
    [notify],
  )

  const addSampleFile = useCallback(
    (kind: 'file' | 'folder' | 'image') => {
      const sample = sampleAttachmentFor(kind)
      const uniqueId = `${sample.id}-${String(Date.now()).slice(-4)}`

      setAttachments((prev) => [...prev, { ...sample, id: uniqueId }])
      notify(kind === 'folder' ? `Attached folder ${sample.name}` : `Attached ${sample.name}`)
    },
    [notify],
  )

  const addPickedFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return
      const added: DemoAttachment[] = [...files].map((file, idx) => {
        const isImg = file.type.startsWith('image/')
        const parts = file.name.split('.')
        const ext = parts.length > 1 ? (parts.at(-1)?.toUpperCase() ?? 'FILE') : 'FILE'

        return {
          id: `picked-${String(Date.now())}-${String(idx)}`,
          name: file.name,
          kind: isImg ? 'image' : 'file',
          ext,
          thumbUrl: isImg ? URL.createObjectURL(file) : undefined,
          path: file.name,
        }
      })

      setAttachments((prev) => [...prev, ...added])
      const noun = added.length === 1 ? 'file' : 'files'

      notify(`Attached ${String(added.length)} ${noun}`)
    },
    [notify],
  )

  const attachLocalSession = useCallback(
    (session: DemoLocalSession) => {
      setAttachments((prev) => [
        ...prev,
        {
          id: `sess-${session.id}-${String(Date.now()).slice(-3)}`,
          name: `${session.title.slice(0, 26)}.session`,
          kind: 'file',
          ext: session.source === 'codex' ? 'CODEX' : 'CLAUDE',
          path: `~/.${session.source}/${session.id}`,
        },
      ])
      notify(`Linked "${session.title}"`)
    },
    [notify],
  )

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const submit = useCallback(
    (mode: 'send' | 'steer' | 'queue' = 'send') => {
      if (!canSend) return
      const trimmed = text.trim() || `${String(attachments.length)} attachment(s)`

      if (running && mode === 'queue') {
        setQueued((prev) => [
          ...prev,
          {
            id: `q-${String(Date.now())}`,
            text: trimmed,
            files: attachments.map((a) => a.name),
          },
        ])
        setText('')
        setAttachments([])
        setMentions([])
        notify('Queued after this turn')

        return
      }
      if (running && mode === 'steer') {
        setText('')
        setAttachments([])
        setMentions([])
        notify('Steered into running turn')

        return
      }
      setText('')
      setAttachments([])
      setMentions([])
      setReplying(null)
      notify(`Sent to ${meta.label}`)
    },
    [attachments, canSend, meta.label, notify, running, text],
  )

  const stopRun = useCallback(() => {
    setRunning(false)
    notify('Stopped current run')
  }, [notify])

  const removeQueuedItem = useCallback(
    (id: string) => {
      setQueued((prev) => prev.filter((item) => item.id !== id))
      notify('Removed queued message')
    },
    [notify],
  )

  const steerQueuedItem = useCallback(
    (id: string) => {
      setQueued((prev) => prev.filter((item) => item.id !== id))
      notify('Sent queued message into running turn')
    },
    [notify],
  )

  const startVoice = useCallback(() => {
    setVoiceElapsedMs(0)
    setVoiceLevels([0.22, 0.45, 0.3, 0.62, 0.48])
    setVoicePhase('recording')
  }, [])

  const cancelVoice = useCallback(() => {
    if (transcribeTimer.current) window.clearTimeout(transcribeTimer.current)
    setVoicePhase('idle')
  }, [])

  const finishVoice = useCallback(
    (andSend: boolean) => {
      setVoicePhase('transcribing')
      if (transcribeTimer.current) window.clearTimeout(transcribeTimer.current)
      transcribeTimer.current = window.setTimeout(() => {
        const transcript = 'Check the light-mode border contrast and align the toolbar rhythm.'

        setVoicePhase('idle')
        if (andSend && !sendBlockedReason) {
          setText('')
          notify('Voice message sent')
        } else {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript))
          notify('Inserted voice transcript')
        }
      }, 650)
    },
    [notify, sendBlockedReason],
  )

  const acceptSuggestion = useCallback(() => {
    if (!text && meta.suggestion) {
      setText(meta.suggestion)
    }
  }, [meta.suggestion, text])

  const triggerMentionMenu = useCallback(() => {
    setSlashQuery(null)
    setMentionQuery((prev) => (prev === null ? '' : null))
    setPickerIndex(0)
  }, [])

  const triggerSlashMenu = useCallback(() => {
    setMentionQuery(null)
    setSlashQuery((prev) => (prev === null ? '' : null))
    setPickerIndex(0)
  }, [])

  return {
    context,
    meta,
    text,
    setText: handleTextChange,
    mentions,
    insertMention,
    removeMention,
    attachments,
    addSampleFile,
    addPickedFiles,
    attachLocalSession,
    removeAttachment,
    runtimeId,
    setRuntimeId,
    selectedRuntime,
    modelId,
    setModelId,
    selectedModel,
    effort,
    setEffort,
    fastMode,
    setFastMode,
    modelLocked,
    setModelLocked,
    authMode,
    setAuthMode,
    credentialIds,
    setCredentialIds,
    accessComputerIds,
    setAccessComputerIds,
    unseenCreds,
    clearUnseenCreds: () => setUnseenCreds(false),
    unseenDevices,
    clearUnseenDevices: () => setUnseenDevices(false),
    checkoutMode,
    setCheckoutMode,
    baseRef,
    setBaseRef,
    existingWorktree,
    setExistingWorktree,
    running,
    setRunning,
    queued,
    removeQueuedItem,
    steerQueuedItem,
    replying,
    setReplying,
    banner,
    setBanner,
    readOnly,
    setReadOnly,
    mentionQuery,
    setMentionQuery,
    slashQuery,
    setSlashQuery,
    filteredMentions,
    filteredSlash,
    pickerIndex,
    setPickerIndex,
    runSlashCommand,
    triggerMentionMenu,
    triggerSlashMenu,
    voicePhase,
    voiceElapsedMs,
    voiceLevels,
    startVoice,
    cancelVoice,
    finishVoice,
    hasPayload,
    canSend,
    sendBlockedReason,
    submit,
    stopRun,
    acceptSuggestion,
    feedback,
    notify,
  }
}
