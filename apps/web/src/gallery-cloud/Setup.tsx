import DicesIcon from '@hugeicons/core-free-icons/DicesIcon'
import { HugeiconsIcon } from '@hugeicons/react'

import { ArrowRight, CircleCheck } from '../components/code/icons'
import { Scenery } from '../components/runtime/Scenery'
import { Button } from '../components/ui/button'
import { Portrait } from '../views/onboarding/setup/Portrait'

import { Accounts, ChooseAccount } from './Accounts'
import { Face } from './Shared'

import type { Demo } from './scenarios'

function PendingSetup({ demo }: { demo: Demo }) {
  const { t, go, name, request, screen } = demo
  const waiting = screen === 'access'

  return (
    <section className="m-auto w-full max-w-[410px] space-y-5 text-center">
      {waiting ? (
        <div className="overflow-hidden rounded-2xl">
          <Scenery scene="team" />
        </div>
      ) : (
        <div className="flex justify-center">
          <Face demo={demo} size={104} />
        </div>
      )}
      <h1 className="break-words text-[25px] font-semibold leading-8 tracking-tight">
        {waiting
          ? t('Akses Cloud untuk tim', 'Team Cloud access')
          : t(`Kenalan dengan ${name}`, `Meet ${name}`)}
      </h1>
      {waiting ? (
        <>
          <p className="text-sm leading-relaxed text-secondary">
            {t(
              'Kamu sudah bergabung dengan Studio Pagi. Minta akses ke admin untuk memakai Ngertiin AI dan komputer pribadi.',
              'You’ve joined Studio Pagi. Ask the admin for access to Ngertiin AI and a private Computer.',
            )}
          </p>
          {request ? (
            <p
              role="status"
              className="flex items-center justify-center gap-2 rounded-lg bg-success/10 p-3 text-sm text-success"
            >
              <CircleCheck />
              {t('Permintaan terkirim · Menunggu admin', 'Request sent · Waiting for admin')}
            </p>
          ) : (
            <Button className="w-full" onClick={() => demo.change({ request: true })}>
              {t('Minta akses Cloud', 'Request Cloud access')}
            </Button>
          )}
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => go('chat', { account: 'local', newAccount: true })}
          >
            {t('Pakai akun dan komputer sendiri', 'Use my own account and computer')}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-secondary">
            {t(
              'Profil Bot tersimpan. Pilih akun AI saat kamu siap mengirim pesan pertama.',
              'Your Bot profile is saved. Choose an AI account when you’re ready to send your first message.',
            )}
          </p>
          <Button onClick={() => go('account', { origin: 'later' })}>
            {t('Pilih akun AI', 'Choose AI account')}
            <ArrowRight />
          </Button>
        </>
      )}
    </section>
  )
}

export function Setup({ demo }: { demo: Demo }) {
  const { t, look, name, change, account, go } = demo
  const title = name.trim() || 'Bot'
  const names = ['Mochi', 'Nori', 'Pico', 'Kiko', 'Sora']
  const open = (later: boolean) => {
    if (name.trim()) go(later ? 'later' : 'chat', { name: title })
  }

  return (
    <div className="onb-setup flex h-full flex-col overflow-y-auto px-4 py-4 @[650px]:px-9 @[700px]:py-8">
      {demo.screen !== 'setup' ? (
        <PendingSetup demo={demo} />
      ) : (
        <div className="m-auto grid w-full max-w-[772px] shrink-0 items-center gap-3 @[700px]:grid-cols-[42%_1fr] @[700px]:gap-12">
          <div className="mx-auto w-full max-w-[194px] @[700px]:max-w-[320px]">
            <Portrait name={title} look={look} setLook={(value) => change({ look: value })} />
          </div>
          <form
            className="mx-auto w-full min-w-0 max-w-[400px] space-y-3 @[700px]:space-y-5"
            onSubmit={(event) => {
              event.preventDefault()
              open(false)
            }}
          >
            <header>
              <h1 className="break-words text-[26px] font-semibold leading-8 tracking-tight">
                {t('Buat Bot pertamamu', 'Create your first Bot')}
              </h1>
              <p className="mt-1.5 text-sm leading-5 text-secondary">
                {t(
                  'Beri nama dan pilih akun AI untuk chat pribadi ini.',
                  'Pick a name and an AI account for this private chat.',
                )}
              </p>
            </header>
            <div>
              <label htmlFor="bot-name" className="text-sm font-medium">
                {t('Nama Bot', 'Bot name')}
              </label>
              <div className="gb-field">
                <input
                  id="bot-name"
                  className="min-w-0 flex-1 bg-transparent outline-none"
                  value={name}
                  maxLength={32}
                  onChange={(event) => change({ name: event.target.value })}
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={t('Acak nama', 'Suggest a name')}
                  onClick={() => change({ name: names[(names.indexOf(title) + 1) % names.length] })}
                >
                  <HugeiconsIcon icon={DicesIcon} size={19} />
                </Button>
              </div>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t('Akun AI', 'AI account')}</legend>
              <Accounts demo={demo} value={account} choose={(next) => change({ account: next })} />
            </fieldset>
            <div className="space-y-3">
              <p className="text-[13px] leading-5 text-secondary">
                {t(
                  'Membuka chat gratis. Pemakaian baru dihitung saat kamu mengirim pesan.',
                  'Opening chat is free. Usage starts when you send a message.',
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-10"
                  disabled={!name.trim()}
                  onClick={() => open(true)}
                >
                  {t('Atur nanti', 'Set up later')}
                </Button>
                <Button type="submit" className="min-h-10 grow" disabled={!name.trim()}>
                  {t('Buat & mulai chat', 'Create & start chat')} <ArrowRight />
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
      {demo.screen === 'account' && <ChooseAccount demo={demo} />}
    </div>
  )
}
