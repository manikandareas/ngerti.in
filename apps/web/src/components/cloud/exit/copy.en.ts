export const en = {
  title: 'Your data',
  exportAbout: 'Download your private conversations and the files still saved with them.',
  export: 'Export my data',
  diskAbout: 'Download documents from this private Computer while it’s ready.',
  diskInactive:
    'Computer files are available for export only while the Computer is ready. Resuming uses Computer time.',
  diskExport: 'Export Computer files',
  diskScope:
    'One ZIP of documents, spreadsheets, presentations and images in your private workspace. Up to 256 files, 24 MiB each and 64 MiB in total.',
  diskExcluded:
    'Hidden folders, imported attachments, links, sign-ins and system files are excluded. Check your own documents for sensitive content.',
  diskSafe:
    'Your existing Computer timer keeps running. A pause or a file change can interrupt the download.',
  diskOmitted: '{files} items exceeded the size, depth or count limits.',
  documents: 'Documents',
  exportTitle: 'Export your private data',
  exportScope:
    'One ZIP with your private conversations in this workspace, artifacts, and attachments that haven’t expired.',
  exportExcluded:
    'Not included: shared conversations and files, sign-ins, system settings, and files saved only on your Computer. Ask your Bot to send those files to you in a chat first.',
  exportSafe: 'Exporting doesn’t start your Computer or use credits.',
  prepare: 'Prepare export',
  preparing: 'Preparing…',
  ready: 'Your export is ready.',
  conversations: 'Conversations',
  files: 'Attachments',
  size: 'Size',
  available: 'Available until',
  omitted:
    'Left out: {conversations} conversations and {files} attachments that didn’t fit or couldn’t be read. Download them from their chats.',
  sensitive: 'The ZIP isn’t encrypted. Keep it somewhere private.',
  download: 'Download ZIP',
  downloading: 'Downloading…',
  started: 'Download started. Check your browser’s downloads.',
  saved: 'ZIP saved.',
  saveFailed: 'Couldn’t save the ZIP. Check the available space or choose another folder.',
  gone: 'This export is no longer available. Prepare a new one.',
  close: 'Close',
  cancel: 'Cancel',
  deleteAbout: 'Permanently delete your private Computer and everything saved on it.',
  delete: 'Delete Computer',
  deleteTitle: 'Delete private Computer now?',
  workspace: 'Workspace',
  generation: 'Computer version',
  lost: 'Files, apps and sign-ins saved on this Computer will be permanently deleted. This can’t be undone.',
  busy: 'Your Computer has active or waiting work. Deleting stops all of it.',
  stops: 'Any work in progress stops now, and existing export links stop working.',
  kept: 'Your conversations, their attachments, your plan and billing records are kept. They follow separate retention schedules.',
  routines:
    'Routines tied to this Computer cannot run after deletion. Review their settings before resuming.',
  exportFirst:
    'Save any Computer files you need first. A conversation export only includes files saved in the app.',
  confirm: 'Type DELETE to confirm',
  deleting: 'Sending…',
  changed: 'Your Computer changed. Close and review it again.',
  pending: 'Deletion pending. This stays here until the Computer is confirmed deleted.',
  signIn:
    'For your security, this needs a sign-in from the last 10 minutes. Sign out, sign in again, then come back here.',
  verify: 'Confirm it’s you to continue, then try again.',
  failed: 'Couldn’t confirm this request. Check your connection and try again.',
} as const

export type ExitKey = keyof typeof en
