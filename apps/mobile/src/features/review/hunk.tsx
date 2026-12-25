// One screen of a change: what it touches, then its lines.
import { MessageSquare } from 'lucide-react-native'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { Page } from './pages'
import type { Hunk } from './patch'

/** Longer than this is a new or generated file; the web is the place to read it. */
const MAX_LINES = 300
const fills = { add: 'bg-[#12372a]', del: 'bg-[#43202a]', same: '' } as const
const inks = { add: 'text-[#b6f5d0]', del: 'text-[#ffc4c8]', same: 'text-[#cfcbe0]' } as const

export type Line = Hunk['lines'][number]
export const lineKey = ({ kind, line }: Line): string =>
  `${kind === 'del' ? '-' : '+'}${String(line)}`

function Why({ why, onRetry }: { why: NonNullable<Page['why']>; onRetry: () => void }) {
  const words = copy()
  const text = {
    loading: words.common.loading,
    binary: words.review.binary,
    big: words.review.tooBig,
    empty: words.review.noText,
    offline: words.review.offline,
    failed: words.common.failed,
  }[why]

  return (
    <View className="mt-6 items-start gap-5 px-5">
      <T className="leading-relaxed text-secondary">{text}</T>
      {(why === 'offline' || why === 'failed') && (
        <BigButton tone="quiet" onPress={onRetry}>
          {words.common.retry}
        </BigButton>
      )}
    </View>
  )
}

export function HunkPage({
  page,
  height,
  width,
  marked,
  commented,
  onMark,
  onRetry,
}: {
  page: Page
  height: number
  width: number
  marked?: string
  /** Lines that already carry a comment. */
  commented: ReadonlySet<string>
  onMark: (line: Line) => void
  onRetry: () => void
}) {
  const [tall, setTall] = useState(false)
  const { file, hunk, why, nth, of } = page
  const words = copy().review
  const cut = file.path.lastIndexOf('/') + 1
  const place = [file.path.slice(0, cut), of > 1 && `${String(nth)}/${String(of)}`]
  const change =
    file.change === 'renamed'
      ? file.oldPath && words.file.renamed(file.oldPath)
      : file.change !== 'changed' && words.file[file.change]
  const lines = hunk?.lines.slice(0, MAX_LINES) ?? []
  const left = (hunk?.lines.length ?? 0) - lines.length

  return (
    // A long hunk scrolls first and then gives way; a short one goes straight to the next page.
    <ScrollView
      style={{ height, width }}
      scrollEnabled={tall}
      bounces={false}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      onContentSizeChange={(_, content) => setTall(content > height + 1)}
      contentContainerClassName="grow justify-center py-4"
    >
      <T accessibilityRole="header" className="px-5 text-[24px] font-semibold leading-[1.22]">
        {file.path.slice(cut)}
      </T>
      <T numberOfLines={1} className="mt-2 px-5 font-mono text-[13px] text-tertiary">
        {place.filter(Boolean).join('  ')}
      </T>
      {change && <T className="mt-1 px-5 text-[15px] text-secondary">{change}</T>}
      {hunk?.about ? (
        <T numberOfLines={1} className="mt-1 px-5 font-mono text-[13px] text-secondary">
          {hunk.about}
        </T>
      ) : null}
      {why && <Why why={why} onRetry={onRetry} />}
      {hunk && (
        <ScrollView
          horizontal
          bounces={false}
          showsHorizontalScrollIndicator={false}
          className="mt-6 grow-0"
        >
          <View style={{ minWidth: width }}>
            {lines.map((line) => {
              const key = lineKey(line)
              const said = commented.has(key)

              return (
                <Press
                  key={`${line.kind}${key}`}
                  still
                  accessibilityState={{ selected: marked === key }}
                  accessibilityLabel={[
                    line.kind === 'add' ? words.added : line.kind === 'del' && words.removed,
                    words.line(line.line),
                    line.text.trim(),
                    said && words.commented,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  onPress={() => onMark(line)}
                  className={`min-h-[34px] flex-row items-center gap-3 ${fills[line.kind]} ${
                    marked === key ? 'border-2 border-accent-primary px-2.5' : 'px-3'
                  }`}
                >
                  <View className="w-8 items-end">
                    {said ? (
                      <Icon of={MessageSquare} size={15} className="text-accent-primary" />
                    ) : (
                      <T
                        maxFontSizeMultiplier={1.3}
                        className="font-mono text-[12px] tabular-nums text-tertiary"
                      >
                        {line.line}
                      </T>
                    )}
                  </View>
                  <T
                    numberOfLines={1}
                    className={`font-mono text-[14px] leading-[1.45] ${inks[line.kind]}`}
                  >
                    {line.text.replaceAll('\t', '  ') || ' '}
                  </T>
                </Press>
              )
            })}
          </View>
        </ScrollView>
      )}
      {left > 0 && <T className="mt-4 px-5 text-[15px] text-secondary">{words.continues(left)}</T>}
    </ScrollView>
  )
}
