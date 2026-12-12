import { ArrowDown, ChevronRight, Keyboard, Palette, Sparkles } from 'lucide-react'
import { useState } from 'react'

import { DevPalette } from '../../devtools/palette'
import { t } from '../../i18n'
import { ConfirmDialog } from '../ConfirmDialog'
import { Kbd } from '../ui/kbd'
import {
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
} from '../ui/menu'
import { StatusDot } from '../ui/status-dot'
import { useChangelog } from '../useChangelog'
import { useReadyUpdate } from '../useReadyUpdate'
import { WhatsNewReader } from '../WhatsNewReader'

import { UpdateItems, WhatsNewGroup } from './help-items'

/**
 * What the old help button held, for the account menu: the update a restart
 * installs, what's new, and keyboard shortcuts. `items` go inside a menu;
 * `overlays` render beside it, since they outlive the menu closing.
 */
export function useSidebarHelp(onOpenShortcutsHelp?: () => void) {
  const changelog = useChangelog()
  const update = useReadyUpdate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [asking, setAsking] = useState(false)

  // A newer release that starts downloading takes the offer back until it is ready.
  if (asking && update?.percent !== null) setAsking(false)

  const items = (
    <>
      {update && (
        <>
          <UpdateItems update={update} onUpdate={() => setAsking(true)} />
          <MenuSeparator />
        </>
      )}
      {changelog.entries.length > 0 && (
        <MenuSubmenu>
          <MenuSubmenuTrigger
            icon={<Sparkles className="h-3.5 w-3.5" />}
            chevron={<ChevronRight className="w-3 h-3" />}
          >
            <span className="flex items-center gap-2">
              {t("What's new")}
              {changelog.unread && <StatusDot tone="unread" label={t("What's new")} />}
            </span>
          </MenuSubmenuTrigger>
          <MenuContent align="start" className="w-[300px]">
            <WhatsNewGroup entries={changelog.entries} onOpenEntry={changelog.openEntry} />
          </MenuContent>
        </MenuSubmenu>
      )}
      {onOpenShortcutsHelp && (
        <MenuItem
          icon={<Keyboard className="h-3.5 w-3.5" />}
          hint={<Kbd combo="mod+/" />}
          onClick={() => onOpenShortcutsHelp()}
        >
          {t('Keyboard shortcuts')}
        </MenuItem>
      )}
      {import.meta.env.DEV && (
        <MenuItem
          icon={<Palette className="h-3.5 w-3.5" />}
          onClick={() => setPaletteOpen((open) => !open)}
        >
          Color palette (dev)
        </MenuItem>
      )}
    </>
  )
  const overlays = (
    <>
      {update && (
        <ConfirmDialog
          open={asking}
          title={t('Update ready')}
          description={t(
            'Restart to finish installing Ngertiin {version}. Bots and tasks on this computer stop, so replies still running there are cut off.',
            { version: update.version },
          )}
          confirmLabel={t('Update')}
          cancelLabel={t('Not now')}
          icon={<ArrowDown className="h-4 w-4" strokeWidth={2} />}
          onConfirm={update.install}
          onClose={() => setAsking(false)}
        />
      )}
      {changelog.readerEntry && (
        <WhatsNewReader entry={changelog.readerEntry} onClose={changelog.closeReader} />
      )}
      {import.meta.env.DEV && (
        <DevPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      )}
    </>
  )

  return { update, unread: changelog.unread, markSeen: changelog.markSeen, items, overlays }
}
