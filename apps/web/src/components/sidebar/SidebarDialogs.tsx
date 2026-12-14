import { t } from '../../i18n'
import { RenameConversationDialog } from '../agent/panel/ConversationTitleEditor'
import { ChiefSelectionDialog } from './ChiefSelectionDialog'
import { triage } from './codeTriage'
import { AppAlertDialog } from '../ui/alert-dialog'
import { SidebarItemContextMenu } from './item-context-menu'
import { useSidebarNavigation } from './useSidebarModes'

export function SidebarDialogs({
  navigation,
}: {
  navigation: ReturnType<typeof useSidebarNavigation>
}) {
  const {
    renameTarget,
    setRenameTarget,
    teamId,
    chiefTarget,
    setChiefTarget,
    archiveChat,
    unlinkChat,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    snooze,
    setSnooze,
    until,
    setUntil,
    itemMenu,
    setItemMenu,
    confirms,
  } = navigation

  return (
    <>
      {renameTarget && (
        <RenameConversationDialog
          key={renameTarget.sessionId}
          {...renameTarget}
          teamId={teamId}
          onClose={() => setRenameTarget(null)}
        />
      )}
      {confirms.dialogs}
      {chiefTarget !== null && (
        <ChiefSelectionDialog
          teamId={teamId}
          target={chiefTarget}
          onClose={() => setChiefTarget(null)}
        />
      )}
      {snooze && (
        <AppAlertDialog
          open
          title={t('Snooze until…')}
          description={
            <input
              type="datetime-local"
              value={until}
              aria-label={t('Wake time')}
              onChange={(event) => setUntil(event.target.value)}
              className="mt-2 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-primary"
            />
          }
          confirmLabel={t('Snooze')}
          onClose={() => setSnooze(undefined)}
          onConfirm={async () => {
            const value = Date.parse(until)

            if (!Number.isFinite(value) || value <= Date.now())
              throw new Error(t('Choose a future time.'))
            await triage(teamId, [
              { item: snooze, changes: { snoozedUntil: new Date(value).toISOString() } },
            ])
          }}
        />
      )}
      {itemMenu && (
        <SidebarItemContextMenu
          onCustomSnooze={(item) => {
            setUntil('')
            setSnooze(item)
          }}
          menu={itemMenu}
          onChangeChief={setChiefTarget}
          teamId={teamId}
          onClose={() => setItemMenu(null)}
          canFavorite={canFavorite}
          favoriteMatch={favoriteMatch}
          toggleFavorite={toggleFavorite}
          archiveChat={archiveChat}
          {...confirms.menuProps}
          unlinkChat={unlinkChat}
          renameChat={(sessionId, title) => setRenameTarget({ sessionId, title })}
        />
      )}
    </>
  )
}
