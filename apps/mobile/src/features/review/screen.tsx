// Reading a change on a phone: one hunk fills the screen, a flick up brings the next.
import { useRouter } from 'expo-router'
import { Folder, MessageCircle, SquareTerminal } from 'lucide-react-native'
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { FlatList, useWindowDimensions, View } from 'react-native'

import { useConversations, useSession } from '../../api/hooks'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton, IconButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { snack } from '../../kit/snack'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { organize } from '../code/groups'
import { taskMemory } from '../code/task-memory'

import { CommentBar } from './comment-bar'
import { reviewComments } from './comments'
import { Done } from './done'
import { HunkPage, lineKey } from './hunk'
import { pagesOf } from './pages'
import { Progress } from './progress'
import { ShipSheet } from './ship-sheet'
import { usePatches } from './use-patches'
import { useReview } from './use-review'

import type { Comment } from './comments'
import type { Line } from './hunk'
import type { Page } from './pages'

type Loaded = ReturnType<typeof useReview> & { revision: string }
type Item = Page | { key: 'done' }

/** Files read ahead of the open page. */
const AHEAD = 2
// shortcut: what was marked as read lives as long as the app, move it to kv-store if people lose it.
const marks = taskMemory<ReadonlySet<string>>()

export function Review({ id }: { id: string }) {
  const router = useRouter()
  const task = useConversations().data?.find(({ sessionId }) => sessionId === id)
  const review = useReview(id)
  // A person reads one version. A newer one is offered, never swapped in under the thumb.
  const [open, setOpen] = useState<Loaded>()
  const words = copy().review
  const { revision, status } = review

  if (!open && status === 'ready' && revision !== undefined) setOpen({ ...review, revision })
  const stale = open && revision !== undefined && revision !== open.revision

  return (
    <View className="flex-1 bg-surface-canvas">
      <NavBar
        title={words.title}
        note={[open?.branch, open?.base].filter(Boolean).join(' → ')}
        right={
          <>
            <IconButton
              icon={SquareTerminal}
              label={copy().code.terminal}
              onPress={() => router.push(`/terminal/${id}`)}
            />
            <IconButton
              icon={Folder}
              label={copy().mobile.files}
              onPress={() => router.navigate(`/project/${id}`)}
            />
            <IconButton
              icon={MessageCircle}
              label={words.chat}
              onPress={() => router.navigate(`/chat/${id}`)}
            />
          </>
        }
      />
      {stale && (
        <View className="flex-row items-center gap-3 px-5 py-1">
          <T className="flex-1 text-[15px] text-status-warning">{words.stale}</T>
          <BigButton
            tone="quiet"
            className="min-h-11 px-4"
            onPress={() => setOpen({ ...review, revision })}
          >
            {words.reload}
          </BigButton>
        </View>
      )}
      {open?.files.length ? (
        <Reader key={open.revision} id={id} title={task?.title ?? ''} review={open} />
      ) : (
        <View className="flex-1 justify-center">
          {open ? (
            <Empty>{words.nothing}</Empty>
          ) : (
            status !== 'loading' &&
            status !== 'ready' && (
              <Empty action={copy().common.retry} onAction={review.refresh}>
                {status === 'failed' ? copy().common.failed : words[status]}
              </Empty>
            )
          )}
        </View>
      )}
    </View>
  )
}

function Reader({ id, title, review }: { id: string; title: string; review: Loaded }) {
  const router = useRouter()
  const { width } = useWindowDimensions()
  const list = useRef<FlatList<Item>>(null)
  const { files, revision, branch = '' } = review
  const kept = useMemo(() => reviewComments(id, revision), [id, revision])
  const comments = useSyncExternalStore(kept.subscribe, kept.list)
  const [height, setHeight] = useState(0)
  const [at, setAt] = useState(0)
  const [line, setLine] = useState<Line>()
  const server = useSession()?.server
  const [read, setRead] = useState(
    () => marks.get(server, `${id} ${revision}`) ?? new Set<string>(),
  )
  const [shipping, setShipping] = useState(false)
  const [url, setUrl] = useState<string>()
  // Grows only, so going back never empties a page.
  const [near, setNear] = useState(AHEAD + 1)
  const { patches, again } = usePatches(id, files, revision, near)
  const pages = useMemo(() => pagesOf(files, patches), [files, patches])
  const items = useMemo<Item[]>(() => [...pages, { key: 'done' }], [pages])
  const page = pages.at(at)
  const words = copy().review
  const canPrepare = !url && !review.truncated && review.hasRemote && !comments.length
  const { hunk } = page ?? {}
  // Without a chosen line a comment is about the part as a whole, which its first line stands for.
  const target = line ?? hunk?.lines[0]
  const about = (one: Comment) =>
    one.path === page?.file.path && one.line === target?.line && one.quote === target.text
  const commented = useMemo(() => {
    const of = new Map<string, Set<string>>()

    for (const { file, hunk: part } of pages)
      for (const row of part?.lines ?? [])
        if (
          comments.some(
            (one) => one.path === file.path && one.line === row.line && one.quote === row.text,
          )
        )
          of.set(file.path, (of.get(file.path) ?? new Set()).add(lineKey(row)))

    return of
  }, [pages, comments])

  function turn(to: number) {
    if (to === at) return
    setAt(to)
    setLine(undefined)
    const file = items.at(to)

    if (file && 'at' in file) setNear((now) => Math.max(now, file.at + AHEAD + 1))
  }

  function mark(key: string, checked: boolean) {
    haptics.select()
    const next = new Set(read)

    if (checked) next.add(key)
    else next.delete(key)

    if (server) marks.set(server, `${id} ${revision}`, next)
    setRead(next)
  }

  function okay() {
    if (!page) return
    mark(page.key, true)
    list.current?.scrollToOffset({ offset: (at + 1) * height, animated: true })
  }

  return (
    <>
      <Progress
        changes={files}
        current={page?.at ?? -1}
        read={files.map((_, i) => pages.every(({ at: of, key }) => of !== i || read.has(key)))}
        label={words.pages(at + 1, items.length)}
      />
      <View className="flex-1" onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
        {height > 0 && (
          <FlatList
            ref={list}
            data={items}
            keyExtractor={({ key }) => key}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            windowSize={3}
            initialNumToRender={2}
            getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
            scrollEventThrottle={32}
            onScroll={({ nativeEvent }) =>
              turn(
                Math.min(
                  items.length - 1,
                  Math.max(0, Math.round(nativeEvent.contentOffset.y / height)),
                ),
              )
            }
            extraData={[line, commented, comments, read, url]}
            renderItem={({ item }) =>
              'file' in item ? (
                <View style={{ height }}>
                  <HunkPage
                    page={item}
                    read={read.has(item.key)}
                    onRead={() => mark(item.key, !read.has(item.key))}
                    height={height}
                    width={width}
                    marked={item.key === page?.key && line ? lineKey(line) : undefined}
                    commented={commented.get(item.file.path) ?? new Set()}
                    onMark={(row) =>
                      setLine(line && lineKey(line) === lineKey(row) ? undefined : row)
                    }
                    onRetry={again}
                  />
                </View>
              ) : (
                <Done
                  height={height}
                  width={width}
                  files={files.length}
                  branch={branch}
                  left={pages.filter(({ key }) => !read.has(key)).length}
                  truncated={review.truncated}
                  hasRemote={review.hasRemote}
                  comments={comments}
                  url={url}
                  onRemove={(one) => kept.remove(one.path, one.line, one.quote)}
                  onShip={() => setShipping(true)}
                  onSettle={() => {
                    organize(id, { settled: true }).then(
                      () => {
                        snack.show({ text: words.settled })
                        router.back()
                      },
                      () => snack.show({ text: copy().code.failed }),
                    )
                  }}
                />
              )
            }
          />
        )}
      </View>
      <CommentBar
        key={`${page?.key ?? ''} ${line ? lineKey(line) : ''}`}
        hidden={!page}
        line={line?.line}
        onDismiss={() => setLine(undefined)}
        quote={target?.text}
        said={comments.find(about)?.text ?? ''}
        onSay={(text) => {
          if (!page) return
          kept.set(page.file.path, target?.line ?? 1, target?.text ?? '', text)
          setLine(undefined)
        }}
        onOkay={okay}
        summaryLabel={canPrepare ? copy().ship.title : words.summary}
        onSummary={() =>
          canPrepare
            ? setShipping(true)
            : list.current?.scrollToOffset({ offset: pages.length * height, animated: true })
        }
      />
      <ShipSheet
        open={shipping}
        id={id}
        title={title}
        review={review}
        comments={comments}
        onClose={() => setShipping(false)}
        onSent={() => {
          kept.clear()
          setShipping(false)
          snack.show({ text: copy().ship.fixed })
          router.back()
        }}
        onShipped={(made) => {
          setShipping(false)
          setUrl(made)
          list.current?.scrollToOffset({ offset: pages.length * height, animated: false })
          haptics.success()
          snack.show({ text: copy().ship.done })
        }}
      />
    </>
  )
}
