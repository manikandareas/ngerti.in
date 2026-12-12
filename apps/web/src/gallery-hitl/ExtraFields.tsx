import { Check, KeyRound, LockKeyhole, Plug, ShieldCheck } from 'lucide-react'

import { Select } from '../components/ui/decision-select'

export function ExtraFields({
  kind,
  value,
  onChange,
}: {
  kind: string
  value: string
  onChange: (value: string) => void
}) {
  if (kind === 'form') {
    const [audience = '', duration = ''] = value.split(' · ')

    return (
      <div className="fields">
        <label>
          Who’s the audience?
          <Select
            label="Who’s the audience?"
            value={audience}
            placeholder="Choose an audience"
            options={['Our team', 'New clients', 'Investors']}
            onValueChange={(next) => onChange([next, duration].join(' · '))}
          />
        </label>
        <label>
          How long is the presentation?
          <Select
            label="How long is the presentation?"
            value={duration}
            placeholder="Choose a duration"
            options={['5 minutes', '15 minutes', '30 minutes']}
            onValueChange={(next) => onChange([audience, next].join(' · '))}
          />
        </label>
      </div>
    )
  }
  if (kind === 'plan')
    return (
      <ol className="plan">
        {['Group photos by date', 'Flag exact duplicates', 'Create an album for you to review'].map(
          (step) => (
            <li key={step}>{step}</li>
          ),
        )}
      </ol>
    )
  if (kind === 'connect')
    return (
      <div className="access">
        <div>
          <img alt="" src="/notion-light.svg" width="28" />
          <b>Notion</b>
          <Plug />
        </div>
        <p>Studio workspace · Read selected pages</p>
      </div>
    )
  if (kind === 'personal')
    return (
      <div className="accounts">
        {['Rani · Personal', 'Rani · Work'].map((account) => (
          <button key={account} aria-pressed={value === account} onClick={() => onChange(account)}>
            <img width="22" src="/github-light.svg" alt="" />
            {account}
            {value === account && <Check />}
          </button>
        ))}
      </div>
    )
  if (kind === 'secret' || kind === 'login')
    return (
      <div className="access">
        <div>
          <LockKeyhole />
          <b>{kind === 'login' ? 'studio.example.com' : 'Weather Studio'}</b>
          <ShieldCheck />
        </div>
        {kind === 'login' && (
          <div>
            Email <span>rani@example.com</span>
          </div>
        )}
        <div>
          <KeyRound />
          {kind === 'login' ? 'Password' : 'Access key'}
          <span>••••••••••••</span>
        </div>
        <small>These sample credentials are read-only.</small>
      </div>
    )

  return null
}
