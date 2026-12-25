// Everything that is set up once and visited now and then.
import { Trash2 } from 'lucide-react'
import { useState } from 'react'

import { AgentProviderIcon } from '../components/agent/panel/icons'
import { Avatar } from '../components/Avatar'

import { SwipeRow } from './gestures'
import { Heading, Row, Toggle } from './kit'
import { PageFrame } from './PageFrame'
import { useApp } from './store'
import { lists } from './workData'

import type { Item, ListName } from './workData'

const quotas = [
  ['Claude Max', 41, 'Kembali penuh jam 18.00', 'claude-code'],
  ['ChatGPT Plus', 62, 'Kembali penuh hari Senin', 'codex'],
  ['Kredit AI tim', 78, 'Cukup sampai akhir bulan', null],
] as const
const week = [32, 54, 41, 88, 63, 18, 47]

export function Usage() {
  return (
    <PageFrame title="Pemakaian">
      {quotas.map(([name, left, note, provider]) => (
        <section key={name} className="px-5 pb-6 pt-3">
          <div className="flex items-center gap-2.5 text-[17px] font-medium text-primary">
            {provider ? (
              <AgentProviderIcon provider={provider} width={19} height={19} />
            ) : (
              <img src="/ngertiin.png" alt="" className="size-5" />
            )}
            <span className="grow">{name}</span>
            <span className="tabular-nums">sisa {left}%</span>
          </div>
          <div
            className="m-meter mt-2.5"
            role="meter"
            aria-label={name}
            aria-valuenow={left}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${String(left)}%` }} />
          </div>
          <p className="mt-2 text-[15px] text-tertiary">{note}</p>
        </section>
      ))}
      <Heading>Task tujuh hari terakhir</Heading>
      <div className="flex h-[150px] items-end gap-2.5 px-5 pt-4">
        {week.map((value, i) => (
          <div
            key={'JSMSSRK'[i] + String(value)}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 text-[13px] tabular-nums text-tertiary"
          >
            {value}
            <span
              className={`w-full rounded-t-[6px] ${i === 6 ? 'bg-accent-primary' : 'bg-line-control'}`}
              style={{ height: `${String(value)}%` }}
            />
            {['Jum', 'Sab', 'Min', 'Sen', 'Sel', 'Rab', 'Kam'][i]}
          </div>
        ))}
      </div>
    </PageFrame>
  )
}

export function List({ name }: { name: string }) {
  const { notify } = useApp()
  const list = lists[name in lists ? (name as ListName) : 'files']
  const [items, setItems] = useState<Item[]>(list.items)
  const forgets = name === 'memory' || name === 'logins'

  return (
    <PageFrame title={list.title}>
      <p className="px-5 pb-2 pt-2 text-[17px] leading-relaxed text-secondary">{list.intro}</p>
      {items.map((item, i) => {
        const row = (
          <Row
            lead={
              item.logo ? (
                <span className="grid size-11 shrink-0 place-items-center rounded-[12px] bg-white">
                  <img src={item.logo} alt="" className="size-6" />
                </span>
              ) : name === 'members' ? (
                <Avatar
                  userId={item.title.startsWith('Andra') ? 'andra' : item.title}
                  name={item.title}
                  size={48}
                />
              ) : undefined
            }
            title={item.title}
            note={item.note}
            end={
              item.on === undefined ? undefined : (
                <Toggle
                  label={item.title}
                  on={item.on}
                  onChange={() =>
                    setItems((now) =>
                      now.map((other) => (other === item ? { ...item, on: !item.on } : other)),
                    )
                  }
                />
              )
            }
          />
        )

        return (
          <div key={item.title}>
            {item.section && item.section !== items[i - 1]?.section && (
              <Heading>{item.section}</Heading>
            )}
            {forgets ? (
              <SwipeRow
                action="Hapus"
                icon={Trash2}
                tone="danger"
                onAction={() => {
                  const before = items

                  setItems((now) => now.filter((other) => other !== item))
                  notify('Dihapus', () => setItems(before))
                }}
              >
                {row}
              </SwipeRow>
            ) : (
              row
            )}
          </div>
        )
      })}
    </PageFrame>
  )
}
