import { Dices } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Button } from '../../components/ui/button'
import { firstAvatar } from '../../views/onboarding/setup/firstAvatar'
import { Portrait } from '../../views/onboarding/setup/Portrait'
import { openingText } from '../firstChatSamples'

import { Field } from './Fields'
import { useFlow } from './flow'
import { Action } from './ui'

import type { ReactNode } from 'react'

export function Face({ size = 44 }: { size?: number }) {
  const { id, data } = useFlow()

  return (
    <AgentAvatar
      agentId="prototype"
      avatar={id === 'bot' ? data.avatar : firstAvatar(data.look)}
      size={size}
      animated
      showBadge={false}
    />
  )
}

type PageProps = { title: string; detail?: ReactNode; children?: ReactNode; actions?: ReactNode }

export function SetupPage({ title, detail, children, actions }: PageProps) {
  const { data, patch } = useFlow()

  return (
    <article
      data-surface="setup"
      className="mx-auto grid w-full max-w-[750px] items-center gap-6 py-3 @[650px]:grid-cols-[43%_1fr] @[650px]:gap-10"
    >
      <div className="mx-auto w-full max-w-[215px] @[650px]:max-w-[320px]">
        <Portrait
          name={data.name.trim() || 'Bot'}
          look={data.look}
          setLook={(look) => patch({ look })}
        />
      </div>
      <div className="mx-auto w-full min-w-0 max-w-[400px] space-y-5">
        <div>
          <h3 className="break-words text-[26px] font-semibold leading-8 tracking-tight">
            {title}
          </h3>
          {detail && (
            <p className="mt-1.5 text-pretty text-sm leading-5 text-secondary">{detail}</p>
          )}
        </div>
        {children}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </article>
  )
}

const names = ['Mochi', 'Nori', 'Pico', 'Kiko', 'Milo', 'Sora']

export function GreetingPreview({ pending = false }: { pending?: boolean }) {
  const { data } = useFlow()

  return (
    <div className="space-y-1.5 text-left">
      <p className="text-[13px] font-medium">
        {pending ? 'Pesan saat kamu memulai chat' : 'Pesan yang langsung dikirim'}
      </p>
      <p className="break-words border-l-2 border-accent-primary pl-3 text-sm leading-5 text-secondary">
        {openingText(data.name)}
      </p>
    </div>
  )
}

export function FirstProfile() {
  const { data, patch, go, next } = useFlow()
  const valid = Boolean(data.name.trim())

  return (
    <SetupPage
      title="Kenalkan Bot pertamamu"
      detail="Pilih wajah dan nama Bot. Kamu bisa mengubahnya lagi nanti."
    >
      <div className="flex items-end gap-2">
        <Field label="Nama Bot" value={data.name} set={(name) => patch({ name })} />
        <Button
          title="Saran nama"
          aria-label="Saran nama"
          className="min-h-10"
          variant="secondary"
          onClick={() => patch({ name: names[(names.indexOf(data.name) + 1) % names.length] })}
        >
          <Dices size={17} />
        </Button>
      </div>
      <GreetingPreview pending />
      <div className="flex flex-wrap items-center gap-2">
        <Action arrow disabled={!valid} onClick={next}>
          Hubungkan akun
        </Action>
        <Action secondary disabled={!valid} onClick={() => go('intro', 'later')}>
          Buat tanpa akun
        </Action>
      </div>
    </SetupPage>
  )
}

export function Welcome({ title, detail, children, actions }: PageProps) {
  const { id, screen, data } = useFlow()

  if (screen === 'first' || (id === 'workspace' && screen === 'homeReady'))
    return (
      <SetupPage title={title} detail={detail} actions={actions}>
        {children}
      </SetupPage>
    )
  if (screen === 'intro')
    return (
      <article
        data-surface="chat"
        className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-5 text-sm"
      >
        <div className="flex items-center gap-2.5 border-b border-line-control pb-3">
          <Face size={38} />
          <h3 className="truncate text-base font-semibold">{data.name}</h3>
        </div>
        <div className="mt-auto w-full max-w-[480px] space-y-3 pb-3">
          <p className="text-base font-semibold">{title}</p>
          {detail && <p className="text-secondary">{detail}</p>}
          {children}
          {actions && <div className="flex w-fit gap-2">{actions}</div>}
        </div>
      </article>
    )
  const home = ['home', 'homeReady', 'restoredBot', 'pendingBot'].includes(screen)

  return (
    <article
      data-surface={home ? 'home' : 'onboarding'}
      className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-4 py-5"
    >
      <Face size={84} />
      <div className="text-center">
        <h3 className="break-words text-[26px] font-semibold leading-8 tracking-tight">{title}</h3>
        {detail && (
          <p className="mx-auto mt-2 max-w-[360px] text-pretty text-sm leading-5 text-secondary">
            {detail}
          </p>
        )}
      </div>
      {children && <div className="w-full space-y-3">{children}</div>}
      {actions && <div className="flex max-w-full flex-wrap justify-center gap-2">{actions}</div>}
    </article>
  )
}

export function Result({
  title,
  detail,
  back,
}: {
  title: string
  detail: string
  back: () => void
}) {
  const { restart } = useFlow()

  return (
    <Welcome
      title={title}
      detail={detail}
      actions={
        <>
          <Action secondary onClick={back}>
            Kembali
          </Action>
          <Action onClick={restart}>Ulangi alur</Action>
        </>
      }
    />
  )
}
