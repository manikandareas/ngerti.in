export const en = {
  payer: 'Private Computer · Paid by {payer}',
  title: 'Computer time estimate',
  setup: 'Choose a Computer and send your first message before enabling check-ins.',
  checkIns:
    'Scheduled check-ins use your active hours. Alerts and manual checks may use extra time.',
  next: 'Next runs, {zone}',
  none: 'No upcoming runs for this schedule.',
  invalid: 'Enter a valid schedule to see its next runs.',
  length: 'Time per run (your estimate)',
  minutes: '{n} min',
  total:
    'Up to {runs} runs and {time} of Computer time before {end}. This includes 2 idle minutes after each run.',
  outside: 'No runs are due before this period ends on {end}.',
  webhook:
    'Webhook runs depend on incoming requests, so the total is unknown. One request may use about {time}, including 2 idle minutes.',
  capacity: 'Your available time covers about {n} separate requests.',
  available: 'Available now: {time}',
  unknown:
    'Available time couldn’t be checked. Keep this Routine paused if you want to review it first.',
  inactive: 'There is no active Cloud period, so the total can’t be estimated.',
  short:
    'This may need more Computer time than you have. Run it less often, or keep it paused until you’re ready.',
  scope:
    'Applies when this Routine runs on the computer in your Cloud plan. Chats and other Routines share this time. AI credits vary and aren’t included.',
  savePaused: 'Save paused',
} as const

export type ImpactKey = keyof typeof en
