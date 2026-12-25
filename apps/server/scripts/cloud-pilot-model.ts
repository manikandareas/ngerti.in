// A deterministic supplier for the isolated Computer exercise. It sends real
// tool requests to Pi and checks their replies without persisting any prompts.
import assert from 'node:assert/strict'

import { z } from 'zod'

const request = z.object({
  model: z.literal('deepseek-flash-test'),
  stream: z.literal(true),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
})

const scripts = 'bash .claude/skills/file-transfer/scripts/transfer-push.sh '
const reports = [
  { file: 'report.txt', text: 'Report total is 47.', value: '47' },
  { file: 'revision.txt', text: 'Revised total is 47.', value: 'Revised: 47' },
  { file: 'scheduled.txt', text: 'Scheduled sales check finished.', value: 'Revised: 47' },
] as const

export type Phase = keyof Pick<typeof reports, 0 | 1 | 2>
type Tool = { name: string; args: Record<string, unknown> }

function count(csv: string) {
  // Only the fixture's own installed test file is a permitted shell argument.
  const source = /\/data\/[a-zA-Z0-9_./-]*\/sales\.csv\b/u.exec(csv)?.[0]

  assert(source && !source.includes('..'), 'The channel did not provide the uploaded CSV')

  return `awk -F, 'NR>1 {s+=$2} END {print s}' "${source}" > report.txt`
}
function stream(call: number, phase: Phase, tool?: Tool) {
  const frame = {
    id: `chatcmpl-pilot-${phase}-${call}`,
    object: 'chat.completion.chunk',
    created: 1700000000,
    model: 'deepseek-flash-test',
  }
  const delta = tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: `pilot_${phase}_${call}`,
            type: 'function',
            function: { name: tool.name, arguments: JSON.stringify(tool.args) },
          },
        ],
      }
    : { role: 'assistant', content: reports[phase].text }
  const frames = [
    { choices: [{ index: 0, delta, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] },
    {
      choices: [],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 10,
        total_tokens: 110,
        prompt_tokens_details: { cached_tokens: 0 },
      },
    },
  ]
  const body = frames.map((value) => `data: ${JSON.stringify({ ...frame, ...value })}\n\n`).join('')

  return new Response(`${body}data: [DONE]\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  })
}

export class ReportModel {
  phase: Phase = 0
  calls = 0
  group?: string
  complete = false

  constructor(
    readonly team: string,
    readonly channel: string,
  ) {
    z.string()
      .regex(/^[0-9a-f]{24}$/u)
      .parse(team)
  }

  begin(phase: Phase) {
    this.phase = phase
    this.calls = 0
    this.complete = false
    this.group = undefined

    return reports[phase]
  }

  private calculate(result: string): Tool {
    const plan = () => {
      if (this.phase === 0) return count(result)
      if (this.phase === 1)
        return "printf 'Revised: ' > revision.txt && cat report.txt >> revision.txt"

      return 'cat revision.txt > scheduled.txt'
    }
    const { file } = reports[this.phase]
    const command = `${plan()} && cat ${file} && ${scripts}${this.team} ${file}`

    return { name: 'bash', args: { command } }
  }

  private next(tools: string[], result: string): Tool | undefined {
    const lookup = (suffix: string) => {
      const name = tools.find((n) => n.endsWith(suffix))

      assert(name, `Missing Pi tool ${suffix}`)

      return name
    }
    const channelId = this.channel

    if (this.calls === 1)
      return { name: lookup('tool_search'), args: { query: 'channel', limit: 6 } }
    if (this.calls === 2 && this.phase === 0)
      return { name: lookup('channel_read'), args: { channelId, label: 'Reading sales data' } }
    const step = this.calls - (this.phase === 0 ? 1 : 0)

    if (step === 2) return this.calculate(result)
    const { text, value } = reports[this.phase]

    if (step === 3) {
      const group = /Transfer group ([a-f0-9]{24}) is ready/u.exec(result)?.[1]

      assert(result.includes(value) && group, 'The runtime did not save the expected report')
      this.group = group
      // A scheduled check produces a private file. It has no authority to post as a chat turn.
      if (this.phase !== 2)
        return {
          name: lookup('channel_post'),
          args: { label: 'Sending report', channelId, text, files: [group] },
        }
    } else {
      assert(step === 4 && /"posted":\s*true/u.test(result), 'The private reply was not posted')
    }
    this.complete = true
  }

  respond(body: string) {
    assert(!this.complete, 'Unexpected additional inference')
    const { messages, tools } = request.parse(JSON.parse(body))
    const last = messages.at(-1)

    assert(last)
    this.calls++
    if (this.calls === 1 && this.phase === 0)
      assert(
        JSON.stringify(messages).includes('Calculate revenue'),
        'Missing authored Chief request',
      )
    if (this.calls > 1) assert.equal(last.role, 'tool')
    const action = this.next(
      tools.map((tool) => tool.function.name),
      String(last.content),
    )

    return stream(this.calls, this.phase, action)
  }
}
