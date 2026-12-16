/** The turn the agent gets when the commit message is left blank: it writes the message and runs Git itself. */
export function agentCommitPrompt(paths: string[] | null, newBranch: string, push: boolean) {
  const files = paths?.map((path) => '`' + path + '`').join(', ')

  return [
    newBranch && 'Create and switch to a new branch named `' + newBranch + '`.',
    files
      ? 'Commit only these files: ' + files + '.'
      : 'Commit all current changes, including new and deleted files.',
    'Write a concise commit message that describes the change.',
    push && 'Then push the branch to its remote.',
  ]
    .filter(Boolean)
    .join(' ')
}
