import { useIsFocused } from 'expo-router'
import { UserPlus, UserX } from 'lucide-react-native'
import { useState } from 'react'
import { Alert, Share, TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { ApiError } from '../../api/client'
import { copy } from '../../copy'
import { ago } from '../../copy/time'
import { BigButton, IconButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { Page, Ready } from '../../kit/page'
import { Person } from '../../kit/person'
import { Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { SwipeRow } from '../../kit/swipe-row'
import { useNow } from '../../kit/use-now'

import { useMembers } from './members'
import { say } from './say'

import type { Role } from './roles'

const ROLES: Role[] = ['EDITOR', 'VIEWER', 'ADMINISTRATOR']

export function Members() {
  const members = useMembers()
  const { status, rows, pending, canInvite, refetch } = members
  const now = useNow(60_000, useIsFocused())
  const [inviting, setInviting] = useState(false)
  const words = copy().members
  const roles = copy().account.roles

  return (
    <>
      <Page
        title={words.title}
        refresh={refetch}
        right={
          canInvite && (
            <IconButton icon={UserPlus} label={words.invite} onPress={() => setInviting(true)} />
          )
        }
      >
        <Ready status={status} onRetry={() => void refetch()}>
          {rows.map(({ id, name, email, photo, role, isYou, canRemove }) => {
            const row = (
              <Row
                lead={<Person name={name || email} photo={photo} />}
                title={isYou ? words.you(name) : name || email}
                note={roles[role]}
                end={null}
              />
            )

            if (!canRemove) return <View key={id}>{row}</View>

            return (
              <SwipeRow
                key={id}
                action={words.remove}
                icon={UserX}
                tone="danger"
                onAction={() =>
                  Alert.alert(words.removeTitle(name || email), words.removeNote, [
                    { text: copy().common.cancel, style: 'cancel' },
                    {
                      text: words.remove,
                      style: 'destructive',
                      onPress: () =>
                        void say(members.remove(id), {
                          done: words.removed(name || email),
                          failed: words.failed,
                        }),
                    },
                  ])
                }
              >
                {row}
              </SwipeRow>
            )
          })}
          {pending.length > 0 && <Heading>{words.pending}</Heading>}
          {pending.map(({ id, email, role, invitedAt, link, canCancel }) => {
            const row = (
              <Row
                lead={<Person name={email} />}
                title={email}
                note={`${roles[role]} · ${ago(Date.parse(invitedAt), now)}`}
                end={link ? undefined : null}
                label={link && `${email}, ${roles[role]}. ${words.shareLink}`}
                onPress={link ? () => void Share.share({ message: link }) : undefined}
              />
            )

            return canCancel ? (
              <SwipeRow
                key={id}
                action={words.cancel}
                icon={UserX}
                tone="danger"
                onAction={() =>
                  void say(members.cancel(id), { done: words.cancelled, failed: words.failed })
                }
              >
                {row}
              </SwipeRow>
            ) : (
              <View key={id}>{row}</View>
            )
          })}
        </Ready>
      </Page>
      <InviteSheet
        open={inviting}
        onClose={() => setInviting(false)}
        onInvite={async (email, role) => {
          let link: string | undefined
          let sent = false
          const done = await say(
            members.invite(email, role).then((made) => {
              link = made.link
              sent = made.emailSent
            }),
            {
              failed: (error) =>
                error instanceof ApiError && error.code === 'invitation_already_exists'
                  ? words.alreadyInvited
                  : words.failed,
            },
          )

          if (!done) return
          setInviting(false)
          // Without an e-mail the link is the only way in, so it is offered at once.
          if (link && !sent) setTimeout(() => void Share.share({ message: link ?? '' }), 400)
        }}
      />
    </>
  )
}

type Invite = (email: string, role: Role) => Promise<void>

const InviteSheet = ({
  open,
  onClose,
  onInvite,
}: {
  open: boolean
  onClose: () => void
  onInvite: Invite
}) => (
  <BottomSheet open={open} title={copy().members.invite} onClose={onClose}>
    <InviteForm onInvite={onInvite} />
  </BottomSheet>
)

/** Inside the sheet, so the next person starts from an empty one. */
function InviteForm({ onInvite }: { onInvite: Invite }) {
  const hint = useCSSVariable('--color-tertiary') as string
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('EDITOR')
  const [busy, setBusy] = useState(false)
  const words = copy().members
  const { roles, rolesAbout } = copy().account

  return (
    <View className="gap-2.5 px-6 pb-2">
      <TextInput
        value={email}
        onChangeText={setEmail}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
        accessibilityLabel={words.email}
        placeholder={words.email}
        placeholderTextColor={hint}
        className="mb-2 min-h-14 rounded-[18px] bg-surface-sunken px-5 text-[19px] text-primary"
      />
      {ROLES.map((one) => (
        <Choice
          key={one}
          on={one === role}
          title={roles[one]}
          note={rolesAbout[one]}
          onPress={() => setRole(one)}
        />
      ))}
      <BigButton
        className="mt-3"
        disabled={busy || !/^[^\s@]+@[^\s@]+$/.test(email.trim())}
        onPress={() => {
          setBusy(true)
          void onInvite(email, role).finally(() => setBusy(false))
        }}
      >
        {words.send}
      </BigButton>
    </View>
  )
}
