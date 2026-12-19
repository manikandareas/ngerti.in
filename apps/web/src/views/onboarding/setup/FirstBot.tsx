import { ArrowRight, Dices } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../../components/ui/button'
import { Portrait } from './Portrait'
import type { Look } from './Portrait'
import type { ReactNode } from 'react'

const names = ['Mochi', 'Nori', 'Pico', 'Kiko', 'Milo', 'Sora']

export function FirstBot({
  picker,
  connected,
  disabled,
  onBack,
  onCreate,
}: {
  picker: ReactNode
  connected: boolean
  disabled?: boolean
  onBack: () => void
  onCreate: (bot: { name: string; look: Look; message: string }) => void
}) {
  const [name, setName] = useState(names[0])
  const [look, setLook] = useState({ ears: 0, color: 0 })
  const display = name.trim() || 'Bot'
  const message = `Hi ${display}! Help me set up my workspace and get started.`

  return (
    <div className="@container m-auto w-full max-w-[720px] shrink-0">
      <div className="grid items-center gap-8 @xl:grid-cols-[45%_1fr] @xl:gap-12">
        <div className="mx-auto w-full max-w-[324px]">
          <Portrait name={display} look={look} setLook={setLook} />
        </div>
        <form
          className="min-w-0 space-y-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (disabled || !name.trim()) return
            onCreate({ name: display, look, message })
          }}
        >
          <header>
            <h1 className="text-[27px] font-semibold tracking-tight">Create your first Bot</h1>
            <p className="mt-1 text-sm text-secondary">
              {connected
                ? 'Pick a face, a name, and a model.'
                : 'Pick a face and a name. You can connect a model later.'}
            </p>
          </header>
          <div>
            <label htmlFor="gb-name" className="text-sm font-medium">
              Name
            </label>
            <div className="gb-field">
              <input
                id="gb-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={32}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
              <button
                type="button"
                className="cursor-pointer p-1 text-secondary"
                aria-label="Suggest a name"
                onClick={() => {
                  const pool = names.filter((n) => n !== name)

                  setName(pool[crypto.getRandomValues(new Uint8Array(1))[0] % pool.length])
                }}
              >
                <Dices size={18} />
              </button>
            </div>
          </div>
          <div>
            <p className="text-sm font-medium">Model</p>
            {picker}
          </div>
          <div className="text-[13px] leading-5 text-secondary">
            <p className="mb-1 text-xs font-medium">
              {connected ? 'Your first message' : 'Your message when you start the chat'}
            </p>
            <p className="break-words">“{message}”</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Button type="button" variant="ghost" onClick={onBack}>
              Back
            </Button>
            <Button type="submit" className="min-w-0" disabled={disabled || !name.trim()}>
              <span className="truncate">Create {display}</span>
              <ArrowRight size={15} />
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
