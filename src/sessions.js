// What a Relay session looks like on a button.

const TOOLS = {
  codex: 'Codex',
  'claude-terminal': 'Claude',
};

const STATUS = {
  working: 'Working',
  in_progress: 'In progress',
  waiting_for_approval: 'Approval',
  needs_input: 'Needs input',
  idle: 'Idle',
  done: 'Done',
  failed: 'Failed',
  interrupted: 'Interrupted',
};

export const keyOf = ({ kind, id }) => `${kind}:${id}`;

const toolName = (kind) =>
  Object.hasOwn(TOOLS, kind) ? TOOLS[kind] : kind.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * The sessions worth a button, oldest first.
 * @param {readonly import('@agent-relay/core-bridge').Session[]} sessions
 * @param {(key: string) => boolean} [shown] Whether a session has a button now
 */
export function rows(sessions, shown = () => false) {
  return sessions
    // Only `false` means that nothing runs it here, as for old Codex threads.
    // Older cores leave it out, or say `true` for those threads; see `worth`.
    .filter((session) => session.running !== false)
    .map((session) => {
      const work = session.work_status;
      const known = work && !work.stale && Object.hasOwn(STATUS, work.state);
      return {
        key: keyOf(session.target),
        target: session.target,
        tool: toolName(session.target.kind),
        title: session.title,
        project: session.project ?? '',
        status: known ? STATUS[work.state] : 'Unknown',
        question: work?.has_pending_question === true,
        updated: session.updated_at_ms ?? 0,
        // Apps also list chats that are merely loaded: neither reachable nor
        // reporting. One that is shown stays while its evidence is only old.
        worth: session.live || known || (work?.stale === true && shown(keyOf(session.target))),
      };
    })
    .filter((row) => row.worth)
    .sort((a, b) => a.updated - b.updated || a.key.localeCompare(b.key));
}
