import { Button } from '../components/ui/button'
import { t } from '../i18n'

import { Heading, Panorama } from './onboarding/Artwork'

/**
 * Taken from the address while modules load, before analytics starts reporting
 * where the page is. The code signs a phone in, so it must not stay in history.
 */
const secret = takeSecret()

function takeSecret(): string {
  if (typeof location === 'undefined' || location.pathname !== '/pair') return ''
  const value = location.hash.slice(1)

  if (value) history.replaceState(null, '', location.pathname)

  return value
}

/** Where the phone's own camera lands when it reads the code outside the app. */
export function PairLanding() {
  return (
    <main className="sidebar-surface flex h-full overflow-y-auto px-5 py-12">
      <div className="onb-login m-auto w-full max-w-[384px]">
        <Panorama scene="code" />
        <div className="mb-6 mt-5">
          <Heading title={secret ? t('Almost there') : t('This page needs a code')} />
          <p className="mt-2 text-[14.5px] leading-relaxed text-secondary">
            {secret
              ? t('This code connects your phone. Open it in the Ngertiin app.')
              : t('On your computer, open Settings, Security and choose Show code.')}
          </p>
        </div>
        {secret && (
          <Button
            className="w-full"
            onClick={() => {
              location.href = `ngertiin://pair?server=${encodeURIComponent(location.origin)}#${secret}`
            }}
          >
            {t('Open Ngertiin')}
          </Button>
        )}
      </div>
    </main>
  )
}
