import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  ThemeMenu,
} from '@pageloom/ui';
import { Languages } from 'lucide-react';
import { LOCALES, type Locale, locale, setLocale, t } from './index';

/** A button that opens the studio's languages; picking one reloads the page in it. */
export function LanguageMenu() {
  const now = LOCALES.find((l) => l.id === locale()) ?? LOCALES[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('language.button', 'Language: {name}', { name: now.name })}
        >
          <Languages />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('language.title', 'Language')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={now.id}
          onValueChange={(value) => value !== now.id && setLocale(value as Locale)}
        >
          {LOCALES.map((option) => (
            <DropdownMenuRadioItem
              key={option.id}
              value={option.id}
              lang={option.id}
              dir={option.dir}
            >
              {option.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The theme menu in the studio's language. */
export function StudioThemeMenu() {
  return (
    <ThemeMenu
      labels={{
        title: t('theme.title', 'Theme'),
        system: t('theme.system', 'System'),
        light: t('theme.light', 'Light'),
        dark: t('theme.dark', 'Dark'),
        contrast: t('theme.contrast', 'High contrast'),
      }}
    />
  );
}
