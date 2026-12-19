import clsx from 'clsx'
import { Blocks, ChevronRight, Laptop, Loader2, X } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { Menu, MenuContent, MenuTrigger } from '../../ui/menu'
import { SummaryMenuRow } from '../summary/ChatSummaryRows'

import { AccessOption } from './AccessOption'
import { allCredentialAccess, emptyCredentialAccess } from './credentialAccess'
import { buildDeviceCredentialSections, selectAllDevices, shownDevices } from './credentialSections'
import { countSelectedCredentials, countTotalCredentials } from './credentialSelectorButtonCounts'
import { useCredentialSections } from './credentialSelectorButtonHooks'
import { CredentialSelectorSectionList } from './credentialSelectorButtonSections'

import type { CredentialSelectorControl } from './credentialSections'

type SelectorProps = CredentialSelectorControl & {
  hero: boolean
  positionerClassName?: string
  /** Two rows of a details panel, each opening its picker under it, instead of composer chips. */
  asRow?: boolean
}

export function CredentialSelectorButton(props: SelectorProps) {
  return (
    <>
      <SelectionButton {...props} devices={false} />
      <SelectionButton {...props} devices />
    </>
  )
}

function SelectionButton({
  options,
  value,
  saving,
  unseen,
  onOpen,
  onChange,
  hero,
  positionerClassName,
  asRow,
  devices,
}: SelectorProps & { devices: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const listedDevices = shownDevices(options.devices, value.deviceIds)
  const selectedCount = devices ? value.deviceIds.length : countSelectedCredentials(value, options)
  const totalCount = devices ? listedDevices.length : countTotalCredentials(options)
  const hasNew =
    unseen !== undefined &&
    (devices
      ? listedDevices.some((device) => unseen.deviceIds.includes(device.deviceId))
      : countSelectedCredentials(unseen) > 0)
  const title = devices ? t('Computers') : t('Connectors')
  const Icon = devices ? Laptop : Blocks
  const hint = hasNew
    ? t('{title} ({selected}/{total} selected) · new options available', {
        title,
        selected: selectedCount,
        total: totalCount,
      })
    : t('{title} ({selected}/{total} selected)', {
        title,
        selected: selectedCount,
        total: totalCount,
      })
  const changeAll = (select: boolean) => {
    const next = select ? allCredentialAccess(options) : emptyCredentialAccess()

    onChange(
      devices
        ? { ...value, deviceIds: select ? selectAllDevices(value.deviceIds, options.devices) : [] }
        : {
            ...next,
            deviceIds: value.deviceIds,
            teamIdentity: value.teamIdentity,
            personalCredentialIds: [],
          },
    )
  }

  return (
    <Menu
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open)
        if (open) onOpen()
      }}
    >
      {asRow ? (
        <SummaryMenuRow
          title={hint}
          icon={<Icon className="size-3.5" strokeWidth={1.8} />}
          label={title}
          note={
            <span className="flex items-center gap-0.5 tabular-nums">
              {selectedCount}
              <ChevronRight className="size-3.5" strokeWidth={1.8} />
            </span>
          }
        />
      ) : (
        <MenuTrigger
          className={clsx(
            'relative flex flex-shrink-0 items-center justify-center gap-1.5 transition-colors text-secondary hover:text-main hover:bg-state-hover data-[popup-open]:bg-state-selected data-[popup-open]:text-main',
            hero ? 'h-8 min-w-8 rounded-full px-2' : 'h-7 min-w-7 rounded-md px-1.5',
          )}
          title={hint}
          aria-label={title}
        >
          <Icon className="size-4" strokeWidth={1.8} />
          {selectedCount > 0 && (
            <span className="text-[11.5px] leading-none tabular-nums">{selectedCount}</span>
          )}
          {hasNew && (
            <span
              aria-hidden
              className="absolute -left-0.5 -top-0.5 h-2 w-2 rounded-full bg-action-primary"
            />
          )}
        </MenuTrigger>
      )}
      <MenuContent
        side={asRow ? 'bottom' : 'top'}
        align={asRow ? 'end' : 'start'}
        className="flex w-[320px] max-w-[calc(100vw-24px)] flex-col rounded-xl"
        positionerClassName={positionerClassName}
      >
        <div className="flex shrink-0 items-center gap-2 py-1.5 pl-2.5 pr-1">
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold tracking-[-0.02em] text-primary">
            {title}
          </span>
          {saving && (
            <Loader2
              className="size-3.5 animate-spin text-tertiary"
              aria-label={t('Updating selection')}
            />
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Close')}
            onClick={() => setMenuOpen(false)}
          >
            <X className="size-3.5" strokeWidth={1.8} />
          </Button>
        </div>
        <div className="min-h-0 max-h-80 overflow-y-auto scrollbar-thin">
          {totalCount === 0 && (
            <p className="px-2.5 pb-3 pt-1 text-[13px] leading-5 text-secondary">
              {devices
                ? t('No computers available to this team yet.')
                : t('No connectors available yet.')}
            </p>
          )}
          {menuOpen &&
            (devices ? (
              <DeviceOptions options={options} value={value} unseen={unseen} onChange={onChange} />
            ) : (
              <CredentialOptionsBody
                options={options}
                value={value}
                unseen={unseen}
                onChange={onChange}
              />
            ))}
        </div>
        {totalCount > 0 && (
          <div className="mt-1 flex shrink-0 flex-wrap items-center gap-x-1 border-t border-line-control/60 pb-0.5 pl-2.5 pr-1 pt-1.5">
            <span className="mr-auto py-1 text-xs tabular-nums text-tertiary" role="status">
              {t('{selected}/{total} selected', { selected: selectedCount, total: totalCount })}
            </span>
            {selectedCount < totalCount && (
              <Button variant="ghost" size="sm" onClick={() => changeAll(true)}>
                {t('Select all')}
              </Button>
            )}
            {selectedCount > 0 && (
              <Button variant="ghost" size="sm" onClick={() => changeAll(false)}>
                {t('Clear all')}
              </Button>
            )}
          </div>
        )}
      </MenuContent>
    </Menu>
  )
}

function CredentialOptionsBody({
  options,
  value,
  unseen,
  onChange,
}: Pick<CredentialSelectorControl, 'options' | 'value' | 'unseen' | 'onChange'>) {
  const sections = useCredentialSections(options)

  return (
    <>
      {(options.composioConnections ?? []).map((row) => (
        <AccessOption
          key={row.id}
          icon={row.logo}
          label={row.label}
          description={row.scope === 'personal' ? t('Personal') : t('Workspace')}
          isNew={unseen?.composioConnectionIds?.includes(row.id)}
          checked={(value.composioConnectionIds ?? []).includes(row.id)}
          onCheckedChange={(checked) =>
            onChange({
              ...value,
              composioConnectionIds: checked
                ? [...(value.composioConnectionIds ?? []), row.id]
                : (value.composioConnectionIds ?? []).filter((id) => id !== row.id),
            })
          }
        />
      ))}
      <CredentialSelectorSectionList
        sections={sections}
        value={value}
        unseen={unseen}
        onChange={onChange}
      />
    </>
  )
}

function DeviceOptions({
  options,
  value,
  unseen,
  onChange,
}: Pick<CredentialSelectorControl, 'options' | 'value' | 'unseen' | 'onChange'>) {
  return (
    <>
      {buildDeviceCredentialSections(options.devices, value.deviceIds)
        .flatMap((section) => section.items)
        .map((device) => (
          <AccessOption
            key={device.id}
            icon={<Laptop size={17} strokeWidth={1.8} />}
            label={device.label}
            description={device.sublabel}
            isNew={unseen?.deviceIds.includes(device.id)}
            checked={value.deviceIds.includes(device.id)}
            onCheckedChange={(checked) =>
              onChange({
                ...value,
                deviceIds: checked
                  ? [...value.deviceIds, device.id]
                  : value.deviceIds.filter((id) => id !== device.id),
              })
            }
          />
        ))}
    </>
  )
}
