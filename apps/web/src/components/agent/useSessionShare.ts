import { useEffect, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { toast } from '../ui/toast'

import { addableAgents, agentPeople, leaveSession, removePeople } from './channelPeople'
import { needsComputerUse } from './computerUse'
import { TIMELINE_CHANGED_EVENT, announceTimelineChange } from './panel/timelineEvents'

import type { ComputerUseRequest } from './computerUse'
import type { Pickable } from './PersonFace'
import type {
  AgentConversationParticipant,
  ChannelAgent,
  ConversationAccessState,
  GeneralAccess,
} from '../../api/agent-types'
import type { TeamMember } from '../../types'

/**
 * What the Share card shows and does: the session's people, who else sees it, and who is being
 * added. Whoever may use the session's computer replies, so inviting someone who may not asks to
 * give them use of it. Only the owner changes this.
 */
export function useSessionShare({
  sessionId,
  teamId,
  currentUserId,
  canManage,
  channel,
}: {
  sessionId: string
  teamId: string
  currentUserId: string
  /** The viewer owns this session, so they decide who has access. */
  canManage: boolean
  /** A channel: its agents are listed, picked and removed here like any teammate. */
  channel?: { agents: ChannelAgent[]; ownerId: string; onAgentsChange: () => void }
}) {
  const [participants, setParticipants] = useState<AgentConversationParticipant[]>([])
  const [generalAccess, setGeneralAccess] = useState<GeneralAccess>('none')
  // An invite waiting to also give its people use of the session's computer.
  const [computerUse, setComputerUse] = useState<ComputerUseRequest | null>(null)
  const [members, setMembers] = useState<TeamMember[] | null>(null)
  const [picked, setPicked] = useState<Pickable[]>([])
  // Set once an invite lands: the card shows its receipt instead of the picker.
  const [added, setAdded] = useState<Pickable[] | null>(null)
  // 'invite', 'undo', 'access', or the id of the participant being changed.
  const [pending, setPending] = useState<string | null>(null)

  // The pane keys this component by sessionId, so a session switch remounts it
  // and there is no stale list to clear here. An invite from elsewhere (the
  // composer's @mention prompt) announces itself, so the header reloads then.
  useEffect(() => {
    let cancelled = false
    const load = () =>
      api
        .agentGetConversationParticipants(sessionId, teamId)
        .then((result) => {
          if (!cancelled) apply(result)
        })
        .catch((err: unknown) => toast.apiError(t('Failed to load participants'), err))
    const reloadIfThisSession = (event: Event) => {
      if ((event as CustomEvent<string>).detail === sessionId) void load()
    }

    void load()
    window.addEventListener(TIMELINE_CHANGED_EVENT, reloadIfThisSession)

    return () => {
      cancelled = true
      window.removeEventListener(TIMELINE_CHANGED_EVENT, reloadIfThisSession)
    }
  }, [sessionId, teamId])

  // Every access call answers with the whole state, so the card never merges.
  function apply(result: ConversationAccessState) {
    setParticipants(result.participants)
    setGeneralAccess(result.generalAccess)
  }

  const onOpenChange = (open: boolean) => {
    if (!open) return
    setPicked([])
    setAdded(null)
    if (members) return
    api
      .atlasListTeamMembers(teamId)
      .then(setMembers)
      .catch((err: unknown) => toast.apiError(t('Failed to load team members'), err))
  }

  const togglePicked = (member: Pickable) =>
    setPicked((current) =>
      current.some((m) => m.id === member.id)
        ? current.filter((m) => m.id !== member.id)
        : [...current, member],
    )

  const invitePeople = (people: Pickable[], grantComputerUse = false) =>
    people.length > 0
      ? api
          .agentInviteConversationParticipants(
            sessionId,
            teamId,
            people.map((member) => member.id),
            grantComputerUse,
          )
          .then(apply)
      : Promise.resolve()

  const invited = () => {
    setAdded(picked)
    setPicked([])
    channel?.onAgentsChange()
    announceTimelineChange(sessionId)
  }

  // Someone who cannot use the computer yet is invited only once the owner confirms giving it.
  const confirmComputerUse = (people: Pickable[], then: () => void) => (err: unknown) => {
    if (!needsComputerUse(err)) return toast.apiError(t('Failed to add teammates'), err)
    setComputerUse({
      count: people.length,
      confirm: () => invitePeople(people, true).then(then),
    })
  }

  const invite = () => {
    const people = picked.filter((member) => !member.agent)

    setPending('invite')
    Promise.all([
      invitePeople(people),
      ...picked
        .filter((member) => member.agent)
        .map((agent) => api.agentAddChannelAgent(sessionId, teamId, agent.id)),
    ])
      .then(invited)
      .catch(confirmComputerUse(people, invited))
      .finally(() => setPending(null))
  }

  // Inviting a participant who reads only again offers them use of the computer.
  const allowReply = (person: AgentConversationParticipant) => {
    setPending(person.id)
    invitePeople([person])
      .catch(confirmComputerUse([person], () => announceTimelineChange(sessionId)))
      .finally(() => setPending(null))
  }

  const removeAll = (people: { id: string; agent?: unknown }[]) =>
    removePeople(people, { sessionId, teamId, apply, onAgentsChange: channel?.onAgentsChange })

  const remove = (person: AgentConversationParticipant) => {
    const { id, name } = person

    setPending(id)
    ;(id === currentUserId ? leaveSession(sessionId, teamId, id) : removeAll([person]))
      .catch((err: unknown) => toast.apiError(t('Failed to remove {name}', { name }), err))
      .finally(() => setPending(null))
  }

  const changeGeneralAccess = (value: GeneralAccess) => {
    setPending('access')
    api
      .agentSetConversationGeneralAccess(sessionId, teamId, value)
      .then(apply)
      .catch((err: unknown) => toast.apiError(t('Failed to change general access'), err))
      .finally(() => setPending(null))
  }

  const undo = () => {
    if (!added) return
    setPending('undo')
    removeAll(added)
      .then(() => {
        setPicked(added)
        setAdded(null)
      })
      .catch((err: unknown) => toast.apiError(t('Failed to undo'), err))
      .finally(() => setPending(null))
  }

  // A channel's agents count as people here, and so do the viewer's own that could join.
  const agents = channel?.agents ?? []
  const everyone = [...participants, ...agentPeople(agents, currentUserId, channel?.ownerId ?? '')]
  const addable = channel ? addableAgents(teamId, currentUserId, agents) : []
  // Anyone may add their own agent; only the owner invites people.
  const invitable: Pickable[] = [
    ...(canManage ? (members ?? []).filter((m) => !participants.some((p) => p.id === m.id)) : []),
    ...addable,
  ]
  const canPick = canManage || addable.length > 0

  return {
    everyone,
    generalAccess,
    members,
    invitable,
    canPick,
    picked,
    added,
    pending,
    computerUse,
    setComputerUse,
    onOpenChange,
    togglePicked,
    invite,
    allowReply,
    remove,
    changeGeneralAccess,
    undo,
  }
}
