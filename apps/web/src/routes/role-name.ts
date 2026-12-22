import { t } from '../i18n';

/** A workspace role in the studio's language (roles are IDs, kept in English). */
export function roleName(role: string): string {
  switch (role) {
    case 'owner':
      return t('role.owner', 'Owner');
    case 'admin':
      return t('role.admin', 'Admin');
    case 'editor':
      return t('role.editor', 'Editor');
    case 'viewer':
      return t('role.viewer', 'Viewer');
    default:
      return role;
  }
}
