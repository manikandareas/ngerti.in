// What the screen of a chat works with.
import type { Draft } from './outbox'
import type { Message } from './stored'
import type { FaceOf } from '../../kit/face'

export type Member = { id: string; name: string; face: FaceOf; lead: boolean; mine: boolean }

/** One row of the chat, oldest first. History, what runs now and what is not sent yet. */
export type Post = Message & {
  /** Written by the person who holds this phone. */
  mine: boolean
  /** Who wrote it. A person has no face. */
  sender?: { id: string; name: string; face?: FaceOf }
  reply?: { id?: string; author: string; text: string }
  /** Not on the server yet. `draft.state === 'failed'`: refused, with `errorCode`. */
  draft?: Draft
}

/** A step of the run. `label` never holds a command, a path or a query. */
export type Step = {
  id: string
  kind: string
  label?: string
  state: 'running' | 'done' | 'failed'
}

export type Run = {
  /** The conversation whose agent works, which is not the channel itself. */
  sessionId: string
  name: string
  face: FaceOf
  startedAt?: number
  steps: Step[]
  /** It waits for a person: a command to approve, or a question. */
  asks: boolean
  canStop: boolean
  /** `steer` can reach it now. */
  canSteer: boolean
}

export type Chat = {
  id: string
  kind: 'bot' | 'group' | 'task'
  title: string
  /** The Bot of a one-to-one chat, or the one a task works under. */
  botId?: string
  needsSetup?: boolean
  members: Member[]
  /** Where the agent works, when the server says. */
  device?: { name: string; online: boolean }
  /** This person may write here. */
  canWrite: boolean
  archived: boolean
  /** A Task in a project has code to read. */
  code: boolean
  progress?: string
}

export type Outgoing = {
  text: string
  files: { uri: string; fileName: string; size: number; mediaType?: string }[]
  /** Ids of the people and Bots that were picked with `@`. */
  mentions?: string[]
  workId?: string
  reply?: { id: string; author: string; text: string }
}
