// Redesign: a memory's panel on the Memories page, from the props the page gives its own panel.
import { Brain, Dna, RotateCcw, Trash2 } from 'lucide-react'

import { GeneDetail } from '../../views/memories/GeneDetail'

import { DetailPanel, Fact, Facts, PanelAction, PanelHero, tag } from './DetailPanel'
import { Section } from './rows'
import { fromNow } from './rowLabels'

import type { AgentMemoryScore } from '../../api'
import type { MemoryDetailPaneProps } from '../../views/memories/MemoryDetailPane'

const plural = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? '' : 's'}`
const when = (at: string) => new Date(at).toLocaleString()

function UsageSection({ score }: { score: AgentMemoryScore }) {
  return (
    <Section id="usage" title="Usage, last 90 days">
      <Facts>
        <Fact label="Verified used">
          {score.applied} of {plural(score.turns, 'observed turn')}
        </Fact>
        <Fact label="Reach">
          {plural(score.reachConversations, 'conversation')} · {plural(score.reachUsers, 'user')}
        </Fact>
        <Fact label="Corrected">
          {score.corrections > 0 ? `${String(score.corrections)}×` : 'Never'}
        </Fact>
        <Fact label="Last used">
          {score.lastAppliedAt ? fromNow(score.lastAppliedAt) : 'Never'}
        </Fact>
      </Facts>
    </Section>
  )
}

/** Stand-ins for the sections while the memory loads, shaped as they will be. */
function Loading() {
  return (
    <div aria-busy="true" className="ssr-stack flex animate-pulse flex-col">
      {[72, 40, 120].map((height) => (
        <div key={height} className="ssr-sec">
          <div className="mx-[10px] mb-2 h-3 w-20 rounded bg-state-selected" />
          <div className="ssr-group" style={{ height }} />
        </div>
      ))}
    </div>
  )
}

export function MemoryPanel({
  memory,
  score,
  scope,
  loading,
  onRestore,
  onDelete,
  onClose,
}: MemoryDetailPaneProps) {
  return (
    <DetailPanel
      label="Memory details"
      kind={scope === 'team' ? 'Team memory' : 'Personal memory'}
      onClose={onClose}
      actions={
        <>
          {onRestore && <PanelAction label="Restore" icon={<RotateCcw />} onClick={onRestore} />}
          {onDelete && <PanelAction label="Remove" icon={<Trash2 />} danger onClick={onDelete} />}
        </>
      }
    >
      <PanelHero
        icon={memory.gene ? <Dna /> : <Brain />}
        title={memory.title || memory.type}
        note={`Updated ${fromNow(memory.updatedAt)}`}
      >
        <span className={tag}>{memory.type}</span>
        {/* Only a removed memory can be restored. */}
        {onRestore && <span className={tag}>Removed</span>}
      </PanelHero>
      {loading ? (
        <Loading />
      ) : (
        <div key={memory.id} className="ssr-stack flex flex-col">
          {memory.gene ? (
            // shortcut: the strategy's own blocks, as production draws them; redraw if genes stay.
            <div className="space-y-4 px-[10px] text-[12.5px]">
              <GeneDetail gene={memory.gene} />
            </div>
          ) : (
            <Section id="content" title="Content">
              <p className="px-3 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-main">
                {memory.text}
              </p>
            </Section>
          )}
          {memory.categories.length > 0 && (
            <Section id="categories" title="Categories" count={memory.categories.length}>
              <div className="flex flex-wrap gap-1.5 p-2">
                {memory.categories.map((category) => (
                  <span
                    key={category}
                    className="rounded-full bg-[rgb(var(--color-surface-sheet))] px-2.5 py-1 text-[12px] text-secondary"
                  >
                    {category}
                  </span>
                ))}
              </div>
            </Section>
          )}
          {score && score.turns > 0 && <UsageSection score={score} />}
          <Section id="details" title="Details">
            <Facts>
              {memory.disabledReason && (
                <Fact label="Removed because">{memory.disabledReason}</Fact>
              )}
              <Fact label="ID" mono>
                {memory.id}
              </Fact>
              <Fact label="Task" mono>
                {memory.convId ?? '—'}
              </Fact>
              <Fact label="User scope" mono>
                {memory.userId ?? '—'}
              </Fact>
              <Fact label="App scope" mono>
                {memory.appId ?? '—'}
              </Fact>
              <Fact label="Group IDs" mono>
                {memory.groupIds.join(', ') || '—'}
              </Fact>
              <Fact label="Created">{when(memory.createdAt)}</Fact>
              <Fact label="Updated">{when(memory.updatedAt)}</Fact>
            </Facts>
          </Section>
        </div>
      )}
    </DetailPanel>
  )
}
