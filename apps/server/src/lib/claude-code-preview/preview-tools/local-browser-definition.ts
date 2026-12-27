// How `local_browser` is described to agents. It is sent with every turn, so it stays short.
export const ACTIONS = [
  'act',
  'read',
  'tabs',
  'click',
  'double_click',
  'move',
  'hover',
  'scroll',
  'drag',
  'type',
  'press',
  'select',
  'snapshot',
  'wait',
  'back',
  'forward',
  'reload',
  'open',
  'navigate',
  'download',
  'eval',
  'fill',
  'screenshot',
  'show',
  'close',
  'replay_start',
  'replay_stop',
  'record_start',
  'record_stop',
] as const

/** What one step of `act` does. */
export const STEPS = [
  'click',
  'double_click',
  'hover',
  'type',
  'select',
  'press',
  'scroll',
  'wait',
] as const
export const definition = {
  name: 'local_browser',
  description:
    "Operate this conversation's own tabs in the Ngertiin browser (not Chrome or Safari), 1440x900 and in the background, while the user can follow live. Use it whenever the user asks to open a browser, a page or a website, and for interactive website testing. " +
    'open and navigate return the page as lines: ref, role, "name", ="value", state. act runs steps in order with real input, each on a ref (or CSS selector), and returns only what changed plus failed requests (!), so do not take a snapshot or screenshot to verify it. Put every step you already know into one act, the submit included; it stops at a failure or when the page changes. type replaces the whole value. ' +
    'snapshot lists the page again; with query, only controls whose name or row has those words. read returns the text; with query, only the passages that match. screenshot is for how things look; pass selector for one element. eval is for inspection the others cannot do. ' +
    'Single actions (click, type, press, select, wait and so on, with selector or point) work like one step; use them for drag (point to to) and for coordinates. ' +
    'A site or app named by the user ("open up TikTok") means its official URL (https://www.tiktok.com); search the web if unsure, then open it in the same turn, never an empty tab. show puts a tab on screen; close ends one you no longer need. ' +
    'Never use this observable browser for login fields, verification codes, session credentials, or saved website logins: use website_sign_in for its supported task when available, otherwise the owner signs in privately on a separate, unobserved device. Stop for user control and resume only after hand back. ' +
    'Enter details the user wrote in the conversation, such as a name, email or address, with act. ' +
    "fill is only for values a secure input card already saved to files: pass `fields`, each with the CSS `selector` of an input and the `path` the card's answer gave. Those values never pass through you, and it refuses any tab that is not on the site the card named. Never enter them with act or eval, read the files, or read the filled inputs back. " +
    'Only when the owner asks for a browser video, set replay=true on the first open or use replay_start on an existing tab; always call replay_stop on the last tab before replying or closing it, including after errors. In a bot DM use channel_post with the returned groupId in files. In a task the video appears automatically. Do not expose internal ids. ' +
    "record_start captures the tab's network traffic, cookies included, until record_stop writes it as a HAR file on the device; never use it for video. " +
    'When the user hands over a Code preview, tabs lists it with sharedPreview: use only screenshot, click with point or same-origin navigate on it. ' +
    'Only when asked to save a file on this computer, use download with a tab and CSS selector for one public same-origin link. It writes a new file in Downloads/Ngertiin, up to 100 MiB. Never rely on page clicks to save files. ' +
    'Use local_cua for other apps.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ACTIONS] },
      replay: {
        type: 'boolean',
        description:
          'Only on open, only when the owner explicitly requested a video. Start Browser Replay from the first page.',
      },
      steps: {
        type: 'array',
        description: 'For act.',
        minItems: 1,
        maxItems: 25,
        items: {
          type: 'object',
          properties: {
            do: { type: 'string', enum: [...STEPS] },
            ref: { type: 'string', maxLength: 512 },
            value: {
              type: 'string',
              maxLength: 4096,
              description:
                'Text to type, option to select, key to press (Enter, Tab, ...), pixels to scroll, or text to wait for.',
            },
          },
          required: ['do'],
          additionalProperties: false,
        },
      },
      query: { type: 'string', maxLength: 200, description: 'For snapshot and read.' },
      dx: { type: 'number' },
      dy: { type: 'number' },
      to: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' } },
        required: ['x', 'y'],
        additionalProperties: false,
      },
      selector: { type: 'string', maxLength: 512 },
      value: { type: 'string', maxLength: 4096 },
      point: {
        type: 'object',
        properties: { x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 } },
        required: ['x', 'y'],
        additionalProperties: false,
        description: 'Viewport pixel coordinates from a screenshot.',
      },
      tab: {
        type: 'integer',
        description:
          'Tab id from "open" or "tabs" in this conversation; required by every action except tabs and open.',
      },
      url: { type: 'string', description: 'http(s) URL for open and navigate.' },
      script: { type: 'string', description: 'JavaScript expression or IIFE for eval.' },
      fields: {
        type: 'array',
        description:
          'For non-login forms only: the inputs to set, each from a file a secure input card saved.',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          properties: {
            selector: { type: 'string', description: 'CSS selector of the input or select.' },
            path: {
              type: 'string',
              description: "The file path the card's answer gave for this value, unchanged.",
            },
          },
          required: ['selector', 'path'],
          additionalProperties: false,
        },
      },
      device: {
        type: 'string',
        description:
          "deviceId to run on. Omit it to use the user's own screen (their one selected device that is not a Ngertiin computer); otherwise the error lists the current device ids.",
      },
    },
    required: ['action'],
    additionalProperties: false,
  },
}
