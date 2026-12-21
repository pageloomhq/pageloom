import { t } from '../i18n';
import type { MarketplaceCategory } from '../lib/api';

/** A marketplace category's name in the studio's language. */
export function categoryName(category: MarketplaceCategory): string {
  switch (category) {
    case 'invoices':
      return t('marketplace.catInvoices', 'Invoices');
    case 'certificates':
      return t('marketplace.catCertificates', 'Certificates');
    case 'letters':
      return t('marketplace.catLetters', 'Letters');
    case 'reports':
      return t('marketplace.catReports', 'Reports');
    case 'resumes':
      return t('marketplace.catResumes', 'Resumes');
    case 'contracts':
      return t('marketplace.catContracts', 'Contracts');
    case 'labels':
      return t('marketplace.catLabels', 'Labels');
    default:
      return t('marketplace.catOther', 'Other');
  }
}
