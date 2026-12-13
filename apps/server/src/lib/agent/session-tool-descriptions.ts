export const LIST_DESCRIPTION =
  'List the most recent conversations in this workspace (newest first), optionally filtered by a substring of their title or first message. ' +
  'Pages with cursor — pass the returned next_cursor to continue. ' +
  'Use it when the user refers to an earlier conversation — "what did we decide last time", "the chat from this morning about billing", "that cluster we set up" — to find it by title, topic or recency before asking them to repeat themselves, then read_conversation to read it. ' +
  'Set bots to list only Bots, however long ago they were active: the way to find another Bot to message with send_message_to_thread.'

export const READ_DESCRIPTION =
  "Read one conversation's transcript in compact form: one line per message (`#index role: text`), tool calls summarized as `[tool: name]`. " +
  'A Ngertiin session link (`/teams/<team>/agent/<session_id>`) in a message names a conversation; pass its last segment as session_id. ' +
  'Pages by message index — pass the returned next_index to continue. Read only the window you need. ' +
  'A turn still running is the last line of the last page, marked in progress with its start and last update times, and returned in in_progress; once it ends it is replaced by the stored message. ' +
  "A Bot's current standing instructions are returned in full in instructions, whatever its transcript shows. " +
  'Turn termination records are returned separately in turn_diagnostics, even when transcript text is truncated; timestamps describe backend observations and missing fields were not recorded. ' +
  'Tool inputs/outputs are omitted by default to keep the transcript small; set include_tool_details only when the exact command or result matters.'

export const UPDATE_SELF_DESCRIPTION =
  'Change who you are, when this conversation is a Bot: your name, your face, or your standing instructions. ' +
  'People see the new name and face in the sidebar and titlebar; the instructions apply from your next turn. ' +
  'Use it when the person you work for tells you what you are for, what to call you, how to behave, or asks you to change any of that — draft the instructions from the conversation, in the second person, and send the whole new text. ' +
  'Pass only the fields that change. Only the owner of a Bot can change it, and a Task (a conversation without a face) cannot use it.'

export const CREATE_BOT_DESCRIPTION =
  'Create a new Bot: a persistent agent with its own name, face and standing instructions, as "+ New Bot" does. ' +
  'Use it only when the person you work for explicitly asks for a new Bot; to delegate or background work, use create_thread instead. ' +
  'The Bot belongs to that person and is their 1:1 chat with it; it starts idle on their default agent, in your own permission mode. ' +
  'Pass instructions in the second person, drafted from what they asked for. Use a stable requestId for each Bot to avoid duplicate creation. Returns its session_id.'
