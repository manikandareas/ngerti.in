// What a card shows below its title, by the kind of decision.
import { Check, Square, ChevronRight, KeyRound, Terminal } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { elapsed } from '../../copy/time'
import { Choice } from '../../kit/choice'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { useNow } from '../../kit/use-now'
import { Field } from '../connect/fields'

import { answersOnTap, pick, questionsOf } from './draft'
import { secretsOf } from './secret'

import type { Decision, SignInAccount } from './decisions'
import type { Draft } from './draft'

export type BodyProps = {
  item: Decision
  locked: boolean
  draft: Draft
  onDraft: (next: Draft) => void
  /** A single choice is an answer by itself. */
  onOption: (option: string) => void
  account?: SignInAccount
  onAccount: (account: SignInAccount) => void
}

export function Body(props: BodyProps) {
  const { source, permission, signIn } = props.item

  if (source === 'question') return <Questions {...props} />
  if (permission) return <Command {...props} />
  if (signIn) return <Accounts {...props} />
  if (source === 'secret' && props.item.request?.secretName) return <Secrets {...props} />

  return null
}

function Questions({ item, locked, draft, onDraft, onOption }: BodyProps) {
  const words = copy().deck
  const tap = answersOnTap(item)

  return (
    <View className="mt-6 gap-6">
      {questionsOf(item).map(({ question, options, multiSelect }, i) => (
        <View key={question ?? i} className="gap-2.5">
          {question && <T className="font-semibold leading-snug">{question}</T>}
          {options?.map((option) =>
            tap ? (
              <Press
                key={option}
                haptic
                disabled={locked}
                onPress={() => onOption(option)}
                className="min-h-[52px] flex-row items-center gap-3 rounded-[16px] border border-line-control px-4 py-2.5 disabled:opacity-50"
              >
                <T className="flex-1 font-medium leading-snug">{option}</T>
                <Icon of={ChevronRight} size={17} className="text-tertiary" />
              </Press>
            ) : (
              <Choice
                key={option}
                role={multiSelect ? 'checkbox' : 'radio'}
                title={option}
                on={draft[i].picked.includes(option)}
                end={
                  draft[i].picked.includes(option) ? (
                    <Icon of={Check} size={20} />
                  ) : (
                    multiSelect && <Icon of={Square} size={19} className="text-secondary" />
                  )
                }
                onPress={() => onDraft(pick(draft, i, option, multiSelect))}
              />
            ),
          )}
          <Field
            label={question ?? item.title}
            placeholder={options?.length ? words.ownWords : words.answer}
            autoFocus={false}
            autoCapitalize="sentences"
            autoCorrect
            multiline
            editable={!locked}
            value={draft[i].text}
            onChangeText={(text) =>
              onDraft(draft.map((entry, at) => (at === i ? { ...entry, text } : entry)))
            }
            className="min-h-[54px] w-full rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary"
          />
        </View>
      ))}
    </View>
  )
}

/** Keep the exact command separate from the explanation. */
function Command({ item }: BodyProps) {
  const { command, truncated } = item.permission!
  const words = copy().deck

  return (
    <View className="mt-6 gap-3">
      {command ? (
        <View className="flex-row gap-3 rounded-[16px] bg-surface-sunken p-4">
          <View className="mt-0.5 opacity-60">
            <Icon of={Terminal} size={18} className="text-primary" />
          </View>
          <T selectable className="flex-1 font-mono text-[15px] leading-relaxed text-primary">
            {command}
          </T>
        </View>
      ) : (
        <T className="text-secondary">{words.unreadable}</T>
      )}
      {truncated && <T className="text-[15px] text-status-attention">{words.cut}</T>}
      {item.destructive && (
        <T className="text-[15px] leading-relaxed text-status-danger">{words.lost}</T>
      )}
    </View>
  )
}

function Accounts({ item, account, onAccount }: BodyProps) {
  const { accounts, device, available } = item.signIn!
  const words = copy().deck

  return (
    <View className="mt-6 gap-2.5">
      {accounts.length === 1 ? (
        <View className="flex-row items-center gap-3.5 rounded-[16px] bg-surface-sunken p-4">
          <View className="min-w-0 flex-1">
            <T className="font-medium">{accounts[0].maskedUsername}</T>
            <T className="text-[15px] text-tertiary">{words.keptOn(accounts[0].name, device)}</T>
          </View>
          <Icon of={KeyRound} size={20} className="text-tertiary" />
        </View>
      ) : (
        accounts.map((option) => (
          <Choice
            key={option.id}
            title={option.maskedUsername}
            note={words.keptOn(option.name, device)}
            on={account?.id === option.id}
            onPress={() => onAccount(option)}
          />
        ))
      )}
      {!available && (
        <T className="text-[15px] leading-relaxed text-status-attention">
          {words.deviceAway(device)}
        </T>
      )}
    </View>
  )
}

/** Goes to a file on the computer that asked. The Bot gets the place, not the value. */
function Secrets({ item, locked, draft, onDraft }: BodyProps) {
  const words = copy().deck

  return (
    <View className="mt-6 gap-2.5">
      {secretsOf(item).map(({ name, label }, i) => (
        <Field
          key={name}
          label={label}
          placeholder={label}
          autoFocus={false}
          secureTextEntry
          editable={!locked}
          value={draft[i]?.text ?? ''}
          onChangeText={(text) =>
            onDraft(draft.map((entry, at) => (at === i ? { ...entry, text } : entry)))
          }
          className="min-h-[54px] w-full rounded-[16px] bg-surface-sunken px-4 text-[17px] text-primary"
        />
      ))}
      <T className="text-[15px] leading-relaxed text-tertiary">{words.secretNote}</T>
    </View>
  )
}

const HURRY_MS = 60_000

export function Countdown({ until }: { until: number }) {
  const left = until - useNow(1000)

  return (
    <T
      className={`text-[15px] font-medium tabular-nums ${
        left < HURRY_MS ? 'text-status-danger' : 'text-tertiary'
      }`}
    >
      {copy().deck.left(elapsed(left))}
    </T>
  )
}
