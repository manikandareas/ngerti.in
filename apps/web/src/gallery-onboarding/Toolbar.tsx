import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Monitor,
  Moon,
  PanelLeft,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '../components/ui/button'
import { RadioGroup, RadioGroupItem } from '../components/ui/radio-group'
import { AppSelect } from '../components/ui/select'

import { JOURNEYS, OPTIONS, HINTS, stepsFor } from './settings'

import type { Settings, Step } from './settings'

type Update = (patch: Partial<Settings>) => void

function Picker({
  label,
  name,
  settings,
  update,
}: {
  label: string
  name: 'journey' | 'login' | 'invites' | 'runtimes' | 'access'
  settings: Settings
  update: Update
}) {
  return (
    <div className="space-y-1.5 text-xs font-medium text-secondary">
      <span>{label}</span>
      <AppSelect
        ariaLabel={label}
        value={settings[name]}
        onValueChange={(value) => update({ [name]: value })}
        options={OPTIONS[name].map(([value, text]) => ({ value, label: text }))}
      />
    </div>
  )
}

function stepHint({ step, login, journey }: Settings) {
  if (step === 'signin' && login === 'accounts') return 'Choose a saved account to continue.'
  if (step === 'complete' && journey === 'later')
    return 'Choose Create without an account to continue in the private chat.'
  if (step === 'home' && journey === 'recovery')
    return 'Select Resume computer to restore access. The account stays the same.'
  if (step === 'app' && journey === 'setup')
    return 'Start chat opens this example. Open workspace skips to New Task.'

  return HINTS[step]
}

export function Toolbar({
  settings,
  update,
  restart,
  light,
  toggleTheme,
}: {
  settings: Settings
  update: Update
  restart: () => void
  light: boolean
  toggleTheme: () => void
}) {
  const [open, setOpen] = useState(() => window.innerWidth >= 768)
  const { step, journey, mode } = settings
  const route = journey === 'free' ? null : JOURNEYS[journey]
  const steps = stepsFor(settings)
  const index = steps.indexOf(step)
  const go = (target: Step) => {
    update({ step: target })
    if (window.innerWidth < 768) setOpen(false)
  }
  const hint = stepHint(settings)

  return (
    <>
      <Header
        mode={mode}
        open={open}
        toggleOpen={() => setOpen(!open)}
        update={update}
        light={light}
        toggleTheme={toggleTheme}
        restart={restart}
      />
      <div className="col-span-2 col-start-1 row-start-2 z-10 flex h-11 items-center gap-2 border-b border-line-control bg-main px-3 md:hidden">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {index + 1}/{steps.length} · {OPTIONS.step.find(([id]) => id === step)?.[1]}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Previous step"
          disabled={!index}
          onClick={() => go(steps[index - 1])}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          size="sm"
          disabled={index === steps.length - 1}
          onClick={() => go(steps[index + 1])}
        >
          Next <ChevronRight className="size-4" />
        </Button>
      </div>
      {open && (
        <Button
          variant="plain"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
          className="col-span-2 col-start-1 row-start-2 z-[60] bg-black/20 md:hidden"
        />
      )}
      <aside
        id="gallery-navigation"
        hidden={!open}
        className="col-span-2 col-start-1 row-start-2 z-[61] flex min-h-0 w-[260px] flex-col border-r border-line-control bg-main [&[hidden]]:hidden md:col-span-1"
      >
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <div className="space-y-2">
            <Picker label="Journey" name="journey" settings={settings} update={update} />
            {route && <p className="text-xs leading-relaxed text-secondary">{route.about}</p>}
          </div>
          <nav aria-label="Steps">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-secondary">
              Steps
              {route && (
                <Button
                  variant="plain"
                  className="cursor-pointer hover:underline"
                  onClick={() => update({ journey: 'free' })}
                >
                  Show all steps
                </Button>
              )}
            </div>
            <ol className="-mx-1 space-y-0.5">
              {steps.map((target, at) => (
                <li key={target}>
                  <Button
                    variant="plain"
                    aria-current={index === at ? 'step' : undefined}
                    onClick={() => go(target)}
                    className="flex h-9 w-full cursor-pointer items-center gap-3 rounded-lg px-2 text-[13px] text-secondary hover:bg-surface-sunken aria-[current=step]:bg-state-selected aria-[current=step]:font-medium aria-[current=step]:text-main"
                  >
                    <span
                      className={`grid size-5 place-items-center rounded-full text-[11px] ${index === at ? 'bg-accent-primary text-onattention' : 'border border-line-control'}`}
                    >
                      {at + 1}
                    </span>
                    {OPTIONS.step.find(([id]) => id === target)?.[1]}
                  </Button>
                </li>
              ))}
            </ol>
          </nav>
          <ScenarioOptions settings={settings} update={update} />
        </div>
        <div className="space-y-1 px-4 py-3 text-xs leading-relaxed text-secondary">
          <p className="font-medium text-main">Local preview · Sample data</p>
          <p>{hint}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-line-control p-4">
          <Button
            variant="secondary"
            size="sm"
            disabled={index <= 0}
            onClick={() => go(steps[index - 1])}
          >
            <ChevronLeft className="size-4" /> Back
          </Button>
          <Button
            size="sm"
            disabled={index === steps.length - 1}
            onClick={() => go(steps[index + 1])}
          >
            Next <ChevronRight className="size-4" />
          </Button>
        </div>
      </aside>
    </>
  )
}

function Header({
  mode,
  open,
  toggleOpen,
  update,
  light,
  toggleTheme,
  restart,
}: {
  mode: Settings['mode']
  open: boolean
  toggleOpen: () => void
  update: Update
  light: boolean
  toggleTheme: () => void
  restart: () => void
}) {
  const themeLabel = light ? 'Ink' : 'Paper'

  return (
    <header className="col-span-2 flex flex-wrap items-center gap-2 border-b border-line-control bg-main px-3 py-2.5 sm:px-4">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls="gallery-navigation"
        aria-label="Toggle journey and steps"
        title="Journey and steps"
        onClick={toggleOpen}
      >
        <PanelLeft className="size-4" />
        <span className="hidden min-[430px]:block md:hidden">Steps</span>
      </Button>
      <h1 className="hidden text-[15px] font-semibold tracking-tight md:block">
        Onboarding gallery
      </h1>
      <div className="flex justify-center gap-2 md:ml-5">
        <RadioGroup<Settings['mode']>
          value={mode}
          onValueChange={(next) => update({ mode: next })}
          aria-label="Mode"
          className="flex rounded-lg bg-surface-sunken p-0.5 text-xs"
        >
          {OPTIONS.mode.map(([id, text]) => (
            <RadioGroupItem
              key={id}
              value={id}
              className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-secondary hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:bg-main data-[checked]:font-medium data-[checked]:text-main data-[checked]:shadow-sm sm:px-3"
            >
              {id === 'web' && <Globe className="size-3.5" />}
              {id === 'desktop' && <Monitor className="size-3.5" />}
              {text}
            </RadioGroupItem>
          ))}
        </RadioGroup>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          title={themeLabel}
          aria-label={themeLabel}
          onClick={toggleTheme}
        >
          {!light ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <Button variant="secondary" size="sm" aria-label="Restart" onClick={restart}>
          <RotateCcw className="size-3.5" /> <span className="hidden sm:inline">Restart</span>
        </Button>
      </div>
    </header>
  )
}

function ScenarioOptions({ settings, update }: { settings: Settings; update: Update }) {
  const { step, mode } = settings
  const signingIn = step === 'signin' || step === 'code' || step === 'mfa'
  const account = step === 'workspace'
  const access = ['complete', 'intro', 'runtimes', 'welcome', 'task', 'review', 'ready'].includes(
    step,
  )
  const mac =
    mode === 'desktop' &&
    ['complete', 'connect', 'intro', 'home', 'runtimes', 'welcome'].includes(step)
  const pickByHand: Update = (patch) => {
    let target = step

    if (step === 'review') target = 'complete'
    if (step === 'ready') target = 'intro'

    update({ ...patch, journey: 'free', step: target })
  }

  if (!signingIn && !account && !mac && !access) return null

  return (
    <div className="space-y-4 border-t border-line-control pt-4">
      {signingIn && <Picker label="Sign-in" name="login" settings={settings} update={pickByHand} />}
      {account && <Picker label="Account" name="invites" settings={settings} update={pickByHand} />}
      {access && (
        <Picker label="Initial access" name="access" settings={settings} update={pickByHand} />
      )}
      {mac && <Picker label="This Mac" name="runtimes" settings={settings} update={update} />}
    </div>
  )
}
