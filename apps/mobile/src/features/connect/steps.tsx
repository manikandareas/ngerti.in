import { useCameraPermissions } from 'expo-camera'
import { QrCode } from 'lucide-react-native'
import { useState } from 'react'
import { Linking, View } from 'react-native'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { T } from '../../kit/text'

import { Field } from './fields'
import { Frame, TextLink } from './frame'
import { Viewfinder } from './viewfinder'

import type { ConnectState } from './use-connect'

export type StepProps = { state: ConnectState; problem?: string; onClose?: () => void }

export function Workspace({ state, problem, onClose }: StepProps) {
  const [name, setName] = useState('')
  const w = copy().mobile

  return (
    <Frame
      title={w.workspace}
      about={w.workspaceHint}
      problem={problem}
      onBack={state.busy ? undefined : state.refuse}
      onClose={onClose}
      actions={
        <>
          {!state.joined && (
            <BigButton
              disabled={state.busy || !name.trim()}
              onPress={() => void state.workspace({ name })}
            >
              {w.createWorkspace}
            </BigButton>
          )}
          <BigButton disabled={state.busy} tone="quiet" onPress={() => void state.workspace()}>
            {copy().common.retry}
          </BigButton>
        </>
      }
    >
      {!state.joined && (
        <View className="gap-3">
          {state.invites.map((i) => (
            <BigButton
              tone="quiet"
              key={i.id}
              disabled={state.busy}
              onPress={() => void state.workspace({ invitation: i.id })}
            >
              {`${w.join} · ${i.team?.name}`}
            </BigButton>
          ))}
          <Field
            label={w.workspaceName}
            placeholder={w.workspaceName}
            value={name}
            autoFocus={false}
            maxLength={80}
            onChangeText={setName}
          />
        </View>
      )}
    </Frame>
  )
}

export function Scan({ state, problem, onClose }: StepProps) {
  const words = copy().connect
  const [permission, ask] = useCameraPermissions()
  const refused = permission && !permission.granted && !permission.canAskAgain

  return (
    <Frame
      hero={QrCode}
      title={words.scan.title}
      about={state.busy ? words.checking : words.scan.about}
      problem={problem ?? (refused ? words.problems.camera : undefined)}
      onClose={onClose}
      actions={
        <>
          {state.trouble === 'unreachable' && (
            <BigButton onPress={state.rescan}>{copy().common.retry}</BigButton>
          )}
          <BigButton tone="quiet" disabled={state.busy} onPress={() => state.go('address')}>
            {words.scan.type}
          </BigButton>
        </>
      }
    >
      <Viewfinder live={permission?.granted === true && !state.busy} onCode={state.scan}>
        {!state.busy && permission && !permission.granted && (
          <BigButton onPress={() => void (refused ? Linking.openSettings() : ask())}>
            {refused ? words.scan.settings : words.scan.camera}
          </BigButton>
        )}
      </Viewfinder>
    </Frame>
  )
}

export function Address({ state, problem, onClose }: StepProps) {
  const words = copy().connect
  const [address, setAddress] = useState(state.host)
  const open = () => state.open(address)

  return (
    <Frame
      title={words.address.title}
      about={state.busy ? words.checking : words.address.about}
      problem={problem}
      onBack={state.back}
      onClose={onClose}
      actions={
        <BigButton disabled={!address.trim() || state.busy} onPress={open}>
          {problem ? copy().common.retry : words.address.go}
        </BigButton>
      }
    >
      <T className="mb-1.5 self-start text-[14px] font-medium text-secondary">
        {words.address.label}
      </T>
      <Field
        label={words.address.label}
        placeholder="ngertiin.kantormu.id"
        value={address}
        onChangeText={(text) => {
          setAddress(text)
          state.clear()
        }}
        keyboardType="url"
        textContentType="URL"
        returnKeyType="go"
        onSubmitEditing={open}
      />
    </Frame>
  )
}

export function Email({ state, problem, onClose }: StepProps) {
  const words = copy().connect

  return (
    <Frame
      title={words.email.title}
      about={words.email.about(state.host)}
      problem={problem}
      onBack={state.back}
      onClose={onClose}
      actions={
        <>
          <BigButton
            disabled={!state.email.includes('@') || state.busy}
            onPress={() => void state.sendCode()}
          >
            {words.email.go}
          </BigButton>
          {state.providers.map((provider) => (
            <BigButton
              key={provider}
              tone="quiet"
              disabled={state.busy}
              onPress={() => void state.social(provider)}
            >
              {words.email.providers[provider]}
            </BigButton>
          ))}
          <TextLink onPress={() => state.go('password')}>{words.email.password}</TextLink>
        </>
      }
    >
      <T className="mb-1.5 self-start text-[14px] font-medium text-secondary">
        {words.email.label}
      </T>
      <Field
        label={words.email.label}
        placeholder={words.email.example}
        value={state.email}
        onChangeText={(text) => {
          state.setEmail(text)
          state.clear()
        }}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
        returnKeyType="go"
        onSubmitEditing={() => void state.sendCode()}
      />
    </Frame>
  )
}

export function Password({ state, problem, onClose }: StepProps) {
  const words = copy().connect
  const [secret, setSecret] = useState('')

  return (
    <Frame
      title={words.password.title}
      about={state.email || words.password.about}
      problem={problem}
      onBack={state.back}
      onClose={onClose}
      actions={
        <BigButton
          disabled={!secret || !state.email.includes('@') || state.busy}
          onPress={() => void state.password(secret)}
        >
          {words.enter}
        </BigButton>
      }
    >
      <View className="w-full gap-2.5">
        <T className="mb-1.5 self-start text-[14px] font-medium text-secondary">
          {words.email.label}
        </T>
        <Field
          label={words.email.label}
          placeholder={words.email.example}
          value={state.email}
          onChangeText={state.setEmail}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          autoFocus={!state.email}
        />
        <T className="mb-1.5 self-start text-[14px] font-medium text-secondary">
          {words.password.label}
        </T>
        <Field
          label={words.password.label}
          placeholder={words.password.label}
          value={secret}
          onChangeText={(text) => {
            setSecret(text)
            state.clear()
          }}
          secureTextEntry
          textContentType="password"
          autoComplete="current-password"
          autoFocus={Boolean(state.email)}
          returnKeyType="go"
          onSubmitEditing={() => void state.password(secret)}
        />
      </View>
    </Frame>
  )
}
