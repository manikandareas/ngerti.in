import { Star, StarOff } from 'lucide-react'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useCodePreferences, setCodePreferences } from '../../../app/workspace/code/codePreferences'
import { t } from '../../../i18n'
import { modelChoiceLabel } from '../../../lib/configLabels'
import { concreteModelChoices } from '../../../lib/modelChoices'
import { claudeModelGroups, isClaudeCatalog } from '../../../lib/modelGroups'
import { MenuGroup, MenuGroupLabel, MenuItem } from '../../ui/menu'

import { ModelRow } from './ModelRow'
import { splitProvider } from './modelSelectorParts'

import type { SessionConfigOption } from '../../../api/session-config-types'

/**
 * The model list. Claude chats number the newest model of each family for the
 * keyboard and list older ones in a "More models" group at the end; other
 * runtimes list every model, grouped under the provider its name starts with
 * ("OpenCode/Big Pickle"). A runtime's "Default" alias is never a row: the list
 * checks the model it runs.
 */
export function ModelMenu({
  model,
  blocked,
  onSelect,
}: {
  model: SessionConfigOption
  blocked: boolean
  onSelect: (value: string) => void
}) {
  const { choices, current } = concreteModelChoices(
    model.options.map((choice) => ({ ...choice, id: choice.value })),
    model.currentValue,
  )
  const code = useCodeHost()
  const { favoriteModels } = useCodePreferences()
  const favorites = code
    ? favoriteModels.flatMap((id) => choices.filter((choice) => choice.id === id))
    : []
  const selected = choices.find((choice) => choice.id === current)
  const pinned = !!selected && favoriteModels.includes(selected.id)
  const claude = isClaudeCatalog(model.options)
  const { latest, older } = claude
    ? claudeModelGroups(choices, modelChoiceLabel)
    : { latest: choices, older: [] }
  const groups = new Map<string, typeof latest>()

  for (const choice of latest) {
    if (favorites.includes(choice)) continue
    const [provider] = splitProvider(choice.name)

    groups.set(provider, [...(groups.get(provider) ?? []), choice])
  }
  const row = (choice: (typeof choices)[number], hint?: string) => (
    <ModelRow
      key={choice.id}
      label={splitProvider(modelChoiceLabel(choice))[1]}
      description={choice.description}
      hint={hint}
      checked={choice.id === current}
      disabled={blocked}
      onSelect={() => onSelect(choice.value)}
    />
  )

  return (
    <div
      onKeyDown={(event) => {
        const numbered = claude && /^[1-9]$/.test(event.key) && latest[Number(event.key) - 1]

        if (!numbered || blocked || event.metaKey || event.ctrlKey || event.altKey) return
        onSelect(numbered.value)
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {code && selected && (
        <MenuItem
          closeOnClick={false}
          icon={pinned ? <StarOff size={14} /> : <Star size={14} />}
          disabled={!pinned && favoriteModels.length >= 32}
          onClick={() =>
            setCodePreferences({
              favoriteModels: pinned
                ? favoriteModels.filter((id) => id !== selected.id)
                : [selected.id, ...favoriteModels],
            })
          }
        >
          {pinned
            ? t('Remove {model} from favorites', { model: modelChoiceLabel(selected) })
            : t('Favorite {model}', { model: modelChoiceLabel(selected) })}
        </MenuItem>
      )}
      {favorites.length > 0 && (
        <MenuGroup>
          <MenuGroupLabel className="text-xs font-normal normal-case tracking-normal">
            {t('Favorite models')}
          </MenuGroupLabel>
          {favorites.map((choice) =>
            row(
              choice,
              claude && latest.includes(choice) ? String(latest.indexOf(choice) + 1) : undefined,
            ),
          )}
        </MenuGroup>
      )}
      {[...groups].map(([provider, rows]) => (
        <MenuGroup key={provider}>
          <MenuGroupLabel className="text-xs font-normal normal-case tracking-normal">
            {provider || t('Select model')}
          </MenuGroupLabel>
          {rows.map((choice) =>
            row(choice, claude ? String(latest.indexOf(choice) + 1) : undefined),
          )}
        </MenuGroup>
      ))}
      {older.some((choice) => !favorites.includes(choice)) && (
        <MenuGroup>
          <MenuGroupLabel className="text-xs font-normal normal-case tracking-normal">
            {t('More models')}
          </MenuGroupLabel>
          {older.filter((choice) => !favorites.includes(choice)).map((choice) => row(choice))}
        </MenuGroup>
      )}
    </div>
  )
}
