import { t } from '../../i18n'

/** Who can change a setting a member cannot; said in the row, not hidden in a tooltip. */
export function adminOnlyText(admin: string | null | undefined): string {
  return admin
    ? t('Only {name} can change this.', { name: admin })
    : t('Only workspace administrators can change this')
}
